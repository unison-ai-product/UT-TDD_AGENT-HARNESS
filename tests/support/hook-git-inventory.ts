import { isAbsolute, join, relative } from "node:path";
import ts from "typescript";
import {
  argumentExecutors,
  childProcessBindings,
  isChildProcessModule,
  literal,
  shellExecutors,
} from "./hook-child-process-bindings.ts";
import { createSessionDigestScope } from "./hook-git-digest-scope.ts";

export const hookInventoryCliPath = "src/cli.ts";

const globalOptionsWithValue = new Set([
  "-C",
  "-c",
  "--config-env",
  "--exec-path",
  "--git-dir",
  "--namespace",
  "--work-tree",
]);
const globalFlags = new Set([
  "--bare",
  "--literal-pathspecs",
  "--no-optional-locks",
  "--no-pager",
  "--no-replace-objects",
  "--paginate",
]);
const readCommands = new Set([
  "status",
  "rev-parse",
  "log",
  "show",
  "ls-tree",
  "ls-files",
  "cat-file",
]);
const writeCommands = new Set([
  "add",
  "apply",
  "branch",
  "checkout",
  "cherry-pick",
  "commit",
  "merge",
  "mv",
  "rebase",
  "reset",
  "restore",
  "revert",
  "rm",
  "switch",
  "update-index",
  "update-ref",
]);
const stashWrites = new Set([
  "apply",
  "branch",
  "clear",
  "create",
  "drop",
  "pop",
  "push",
  "save",
  "store",
]);
const remoteWrites = new Set(["add", "remove", "rename", "set-branches", "set-head", "set-url"]);

function actionRoute(node: ts.CallExpression): string | undefined {
  if (!ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "action") {
    return undefined;
  }
  let chained: ts.Expression = node.expression.expression;
  while (ts.isCallExpression(chained) && ts.isPropertyAccessExpression(chained.expression)) {
    const property = chained.expression;
    const command = literal(chained.arguments[0]);
    if (property.name.text === "command" && ts.isIdentifier(property.expression) && command) {
      return `${property.expression.text}.${command}`;
    }
    chained = property.expression;
  }
  return undefined;
}

function subcommandArguments(argv: ts.Expression | undefined): readonly ts.Expression[] {
  if (!argv || !ts.isArrayLiteralExpression(argv)) return [];
  for (let index = 0; index < argv.elements.length; index++) {
    const token = literal(argv.elements[index]);
    if (!token) return [];
    if (globalOptionsWithValue.has(token)) {
      if (!argv.elements[index + 1] || ts.isSpreadElement(argv.elements[index + 1])) return [];
      index++;
    } else if (!globalFlags.has(token) && !globalOptionsWithValue.has(token.split("=")[0])) {
      return token.startsWith("-") ? [] : argv.elements.slice(index);
    }
  }
  return [];
}

function writeSubcommand(args: readonly ts.Expression[]): string | undefined {
  const command = literal(args[0]);
  if (!command) return undefined;
  const action = literal(args[1]);
  if (command === "remote") return action && remoteWrites.has(action) ? command : undefined;
  if (command === "stash") {
    return args.length === 1 || (action && stashWrites.has(action)) ? command : undefined;
  }
  if (!writeCommands.has(command)) return undefined;
  const flags = new Set(args.slice(1).map(literal));
  if (flags.has("--dry-run") || (command === "add" && flags.has("-n"))) return undefined;
  if (command === "apply") {
    const options = args.slice(1).map(literal);
    const applyMode = options.findLast((value) => value === "--apply" || value === "--no-apply");
    const reportOnly = ["check", "stat", "numstat", "summary"].some((name) => {
      const enabled = `--${name}`;
      const disabled = `--no-${name}`;
      return options.findLast((value) => value === enabled || value === disabled) === enabled;
    });
    if (applyMode !== "--apply" && reportOnly) return undefined;
  }
  if (command === "branch" && (!action || action.startsWith("-"))) return undefined;
  return command;
}

export interface GitFinding {
  path: string;
  line: number;
  command: string;
}

function createProgram(
  root: string,
  entries: readonly string[],
  sources?: ReadonlyMap<string, string>,
) {
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noLib: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  if (sources) {
    const sourceAt = (path: string) => sources.get(relative(root, path).replaceAll("\\", "/"));
    host.fileExists = (path) => sourceAt(path) !== undefined;
    host.directoryExists = (path) => {
      const directory = relative(root, path).replaceAll("\\", "/");
      return (
        directory === "" || [...sources.keys()].some((name) => name.startsWith(`${directory}/`))
      );
    };
    host.readFile = sourceAt;
    host.getSourceFile = (path, language) => {
      const source = sourceAt(path);
      return source === undefined ? undefined : ts.createSourceFile(path, source, language, true);
    };
  }
  return ts.createProgram(
    entries.map((path) => join(root, path)),
    options,
    host,
  );
}

export function inspectHookGitInventory(
  root: string,
  entries: readonly string[],
  cliActions: ReadonlySet<string>,
  sources?: ReadonlyMap<string, string>,
) {
  const program = createProgram(root, entries, sources);
  const checker = program.getTypeChecker();
  const {
    executorName,
    unresolvedLoad,
    unresolvedReference,
    exportDeclaration,
    executableDeclaration,
  } = childProcessBindings(checker);
  const findings: GitFinding[] = [];
  const actions = new Set<string>();
  const visited = new Set<ts.Node>();
  const visitedLocalDigest = new Set<ts.Node>();
  const visitedInitializers = new Set<ts.SourceFile>();
  const visitedLines = new Set<string>();
  const inspectedModules = new Set<ts.SourceFile>();
  const inspectedLaunches = new Set<ts.CallExpression>();
  const unresolvedSites = new Set<ts.Node>();
  const runnerLaunches = new Set<ts.FunctionDeclaration>();

  const pathOf = (file: ts.SourceFile) => relative(root, file.fileName).replaceAll("\\", "/");

  const { localDigestCall, skipsExternalObservations } = createSessionDigestScope(checker, pathOf);

  function local(file: ts.SourceFile): boolean {
    const path = pathOf(file);
    return (
      !file.isDeclarationFile &&
      !program.isSourceFileFromExternalLibrary(file) &&
      path !== ".." &&
      !path.startsWith("../") &&
      !isAbsolute(path)
    );
  }

  function isDetachedNodeWorker(node: ts.CallExpression, file: ts.SourceFile): boolean {
    if (
      pathOf(file) !== "src/state-db/stop-refresh.ts" ||
      node.getText(file) !== "spawn(command, args, opts)"
    )
      return false;
    let owner: ts.Node = node;
    while (owner.parent && !ts.isVariableStatement(owner)) owner = owner.parent;
    if (!ts.isVariableStatement(owner) || !ts.isBlock(owner.parent)) return false;
    const [adapter] = owner.declarationList.declarations;
    if (!adapter || adapter.name.getText(file) !== "spawnImpl") return false;

    const statements = owner.parent.statements;
    const index = statements.indexOf(owner);
    const guard = statements[index - 1];
    const dispatch = statements[index + 1];
    const guardExit =
      guard && ts.isIfStatement(guard) && ts.isBlock(guard.thenStatement)
        ? guard.thenStatement.statements.at(-1)
        : undefined;
    return (
      !!guard &&
      ts.isIfStatement(guard) &&
      guard.expression.getText(file) === "!isNodeWorkerEntrypoint(execPath, scriptPath)" &&
      guardExit !== undefined &&
      ts.isReturnStatement(guardExit) &&
      !!dispatch &&
      ts.isVariableStatement(dispatch) &&
      dispatch.declarationList.declarations.some(
        ({ initializer }) =>
          initializer &&
          ts.isCallExpression(initializer) &&
          initializer.expression.getText(file) === "spawnImpl" &&
          initializer.arguments[0]?.getText(file) === "execPath" &&
          initializer.arguments[1]?.getText(file) ===
            '[scriptPath, "session", "db-refresh", "--generation", generation]',
      )
    );
  }

  function reportUnresolved(node: ts.Node, file: ts.SourceFile): void {
    if (unresolvedSites.has(node)) return;
    unresolvedSites.add(node);
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    findings.push({ path: pathOf(file), line: line + 1, command: "unresolved" });
  }

  function inspectReference(node: ts.Node, file: ts.SourceFile): void {
    if (unresolvedReference(node, pathOf(file))) reportUnresolved(node, file);
  }

  function inspectRegisteredCallback(node: ts.Expression): void {
    if (ts.isFunctionExpression(node) || ts.isArrowFunction(node)) {
      visit(node);
      return;
    }
    if (!ts.isIdentifier(node)) return;
    const declaration = exportDeclaration(node);
    if (!declaration) return;
    const value = ts.isVariableDeclaration(declaration) ? declaration.initializer : declaration;
    if (value && ts.isFunctionLike(value)) visit(value);
  }

  function isSharedRunner(declaration: ts.Node | undefined): declaration is ts.FunctionDeclaration {
    return (
      !!declaration &&
      ts.isFunctionDeclaration(declaration) &&
      declaration.name?.text === "runHookReadOnlyGit" &&
      declaration.modifiers?.some((token) => token.kind === ts.SyntaxKind.ExportKeyword) === true &&
      pathOf(declaration.getSourceFile()) === "src/runtime/hook-read-only-git.ts"
    );
  }

  function isSharedRunnerLaunch(node: ts.CallExpression): boolean {
    let boundary: ts.Node | undefined = node.parent;
    while (boundary && !ts.isFunctionLike(boundary)) boundary = boundary.parent;
    if (!isSharedRunner(boundary) || runnerLaunches.has(boundary)) return false;
    const firstParameter = boundary.parameters[0]?.name;
    const argv = node.arguments[1];
    if (
      !firstParameter ||
      !ts.isIdentifier(firstParameter) ||
      !argv ||
      !ts.isIdentifier(argv) ||
      checker.getSymbolAtLocation(argv) !== checker.getSymbolAtLocation(firstParameter)
    )
      return false;
    runnerLaunches.add(boundary);
    return true;
  }

  function hasReadOnlyArgv(argv: ts.Expression | undefined): boolean {
    const args = subcommandArguments(argv);
    const command = literal(args[0]);
    if (command === "remote") return literal(args[1]) === "get-url";
    if (command === "diff") {
      return !args.slice(1).some((arg) => /^--output(?:=|$)/.test(literal(arg) ?? ""));
    }
    return command !== undefined && readCommands.has(command);
  }

  function inspectLaunch(node: ts.CallExpression, file: ts.SourceFile): void {
    if (inspectedLaunches.has(node)) return;
    inspectedLaunches.add(node);
    if (unresolvedLoad(node)) {
      reportUnresolved(node, file);
      return;
    }
    if (isSharedRunner(exportDeclaration(node.expression))) {
      if (!hasReadOnlyArgv(node.arguments[0])) reportUnresolved(node, file);
      return;
    }
    const executor = executorName(node.expression);
    if (!executor || (!argumentExecutors.has(executor) && !shellExecutors.has(executor))) return;
    const binary = literal(node.arguments[0]);
    if (executor === "execFileSync" && binary === "git" && isSharedRunnerLaunch(node)) return;
    const isGit =
      binary !== undefined &&
      (argumentExecutors.has(executor)
        ? /(?:^|[\\/])git(?:\.exe)?$/i.test(binary)
        : /(?:^|[\s"'\\/])git(?:\.exe)?(?=[\s"']|$)/i.test(binary));
    if (binary !== undefined && !isGit) return;
    if (binary === undefined && executor === "spawn" && isDetachedNodeWorker(node, file)) return;
    const args =
      isGit && argumentExecutors.has(executor) ? subcommandArguments(node.arguments[1]) : [];
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    const path = pathOf(file);
    const marker = /^\s*\/\/ ut-tdd:git-write ([a-z][a-z0-9-]*):[ \t]+\S/.exec(
      file.text.split(/\r?\n/)[line - 1] ?? "",
    );
    const key = `${path}:${line}`;
    const write = writeSubcommand(args);
    let owner: ts.Node | undefined = node.parent;
    while (owner && !isSharedRunner(owner)) owner = owner.parent;
    if (owner || visitedLines.has(key) || !write || marker?.[1] !== write) {
      findings.push({ path, line: line + 1, command: literal(args[0]) ?? "unresolved" });
    }
    visitedLines.add(key);
  }

  function inspectModuleLoad(file: ts.SourceFile): void {
    if (!local(file) || inspectedModules.has(file)) return;
    inspectedModules.add(file);

    function inspectImmediate(node: ts.Node): void {
      if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return;
      inspectReference(node, file);
      if (ts.isCallExpression(node)) {
        inspectLaunch(node, file);
        if (pathOf(file) !== hookInventoryCliPath || !actionRoute(node)) {
          for (const argument of node.arguments) inspectRegisteredCallback(argument);
        }
      }
      ts.forEachChild(node, inspectImmediate);
    }

    for (const statement of file.statements) {
      if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
        if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
        if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue;
        const specifier = statement.moduleSpecifier;
        if (
          ts.isExportDeclaration(statement) &&
          isChildProcessModule(specifier) &&
          (!statement.exportClause || ts.isNamespaceExport(statement.exportClause))
        )
          reportUnresolved(statement, file);
        if (!specifier) continue;
        const target = checker.getSymbolAtLocation(specifier)?.valueDeclaration;
        if (target && ts.isSourceFile(target)) inspectModuleLoad(target);
      } else {
        inspectImmediate(statement);
      }
    }
  }

  function visitInitializers(file: ts.SourceFile): void {
    if (!local(file) || visitedInitializers.has(file)) return;
    visitedInitializers.add(file);
    for (const statement of file.statements) {
      if (ts.isImportDeclaration(statement)) {
        // Explicit side-effect imports execute even without a referenced value.
        if (statement.importClause) continue;
        const target = checker.getSymbolAtLocation(statement.moduleSpecifier)?.valueDeclaration;
        if (target && ts.isSourceFile(target)) visitInitializers(target);
      } else if (!ts.isFunctionDeclaration(statement) && !ts.isExportDeclaration(statement)) {
        // Commander handlers are selected below. Other CLI registrations are outside the hook.
        if (pathOf(file) === hookInventoryCliPath) continue;
        visit(statement);
      }
    }
  }

  function visit(node: ts.Node, localDigest?: ts.FunctionDeclaration): void {
    const seen = localDigest ? visitedLocalDigest : visited;
    if (
      seen.has(node) ||
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    )
      return;
    const file = node.getSourceFile();
    if (!local(file)) return;
    seen.add(node);
    inspectReference(node, file);
    if (ts.isCallExpression(node)) inspectLaunch(node, file);
    if (
      ts.isIdentifier(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      const symbol =
        ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node);
      if (symbol) {
        const declaration = executableDeclaration(symbol);
        if (declaration && !ts.isSourceFile(declaration) && !ts.isImportDeclaration(declaration)) {
          if ((declaration as ts.NamedDeclaration).name !== node) {
            const withinDigest =
              localDigest &&
              declaration.getSourceFile() === localDigest.getSourceFile() &&
              declaration.pos >= localDigest.pos &&
              declaration.end <= localDigest.end;
            visit(
              declaration,
              localDigestCall(node, declaration)
                ? declaration
                : withinDigest
                  ? localDigest
                  : undefined,
            );
          }
        }
      }
    }
    if (
      localDigest &&
      ts.isConditionalExpression(node) &&
      skipsExternalObservations(node, localDigest)
    ) {
      visit(node.condition, localDigest);
      visit(node.whenTrue, localDigest);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, localDigest));
  }

  for (const path of entries) {
    const file = program.getSourceFile(join(root, path));
    if (!file) throw new Error(`Missing hook entry ${path}`);
    inspectModuleLoad(file);
    visitInitializers(file);
    if (path !== hookInventoryCliPath) continue;
    for (const statement of file.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression))
        continue;
      const registration = statement.expression;
      const route = actionRoute(registration);
      if (!route || !cliActions.has(route)) continue;
      if (actions.has(route) || registration.arguments.length !== 1) {
        throw new Error(`Expected exactly one handler for ${route}`);
      }
      actions.add(route);
      visit(registration.arguments[0]);
    }
  }
  return { findings, actions };
}
