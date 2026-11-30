import { isAbsolute, join, relative, resolve } from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { workspaceRead } from "./support/workspace-roots.ts";

const cliPath = "src/cli.ts";
const hookActions = [
  "hook.agent-guard",
  "hook.work-guard",
  "session.start",
  "session.summary",
  "hook.post-tool-use",
  "hook.subagent-stop",
  "hook.claude-memory-wake",
] as const;
const cliActions = new Set<string>([...hookActions, "session.db-refresh"]);
const entryPaths = [
  cliPath,
  ".claude/hooks/agent-guard.ts",
  ".claude/hooks/session-log.ts",
  ".claude/hooks/work-guard.ts",
];

const argumentExecutors = new Set(["execFile", "execFileSync", "spawn", "spawnSync"]);
const shellExecutors = new Set(["exec", "execSync"]);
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

function literal(node: ts.Node | undefined): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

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
  if (command === "branch" && (!action || action.startsWith("-"))) return undefined;
  return command;
}

interface GitFinding {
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

function inspectProgram(
  root: string,
  entries: readonly string[],
  sources?: ReadonlyMap<string, string>,
) {
  const program = createProgram(root, entries, sources);
  const checker = program.getTypeChecker();
  const findings: GitFinding[] = [];
  const actions = new Set<string>();
  const visited = new Set<ts.Node>();
  const visitedInitializers = new Set<ts.SourceFile>();
  const visitedLines = new Set<string>();
  const inspectedModules = new Set<ts.SourceFile>();
  const inspectedLaunches = new Set<ts.CallExpression>();

  const pathOf = (file: ts.SourceFile) => relative(root, file.fileName).replaceAll("\\", "/");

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

  function executorName(
    node: ts.Expression,
    aliases = new Set<ts.Symbol>(),
    inheritedMember?: string,
  ): string | undefined {
    const member = ts.isPropertyAccessExpression(node)
      ? node.name.text
      : ts.isElementAccessExpression(node)
        ? literal(node.argumentExpression)
        : inheritedMember;
    const target =
      member && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
        ? node.expression
        : node;
    const symbol = checker.getSymbolAtLocation(target);
    if (!symbol || aliases.has(symbol)) return undefined;
    aliases.add(symbol);

    for (const declaration of symbol.declarations ?? []) {
      if (
        ts.isImportSpecifier(declaration) ||
        ts.isNamespaceImport(declaration) ||
        ts.isImportClause(declaration)
      ) {
        let owner: ts.Node = declaration;
        while (!ts.isImportDeclaration(owner) && owner.parent) owner = owner.parent;
        if (!ts.isImportDeclaration(owner)) continue;
        const specifier = literal(owner.moduleSpecifier);
        if (specifier === "node:child_process" || specifier === "child_process") {
          return ts.isImportSpecifier(declaration)
            ? (declaration.propertyName ?? declaration.name).text
            : member;
        }

        const original = checker.getImmediateAliasedSymbol(symbol);
        for (const origin of original?.declarations ?? []) {
          if (ts.isExportSpecifier(origin)) {
            const source = origin.parent.parent.moduleSpecifier;
            if (source && ["node:child_process", "child_process"].includes(literal(source) ?? "")) {
              return (origin.propertyName ?? origin.name).text;
            }
          }
          if (ts.isImportSpecifier(origin) || ts.isExportSpecifier(origin)) {
            const executor = executorName(origin.propertyName ?? origin.name, aliases);
            if (executor) return executor;
          }
        }
      }
      if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
        const executor = executorName(declaration.initializer, aliases, member);
        if (executor) return executor;
      }
    }
    return undefined;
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

  function inspectLaunch(node: ts.CallExpression, file: ts.SourceFile): void {
    if (inspectedLaunches.has(node)) return;
    inspectedLaunches.add(node);
    const executor = executorName(node.expression);
    if (!executor || (!argumentExecutors.has(executor) && !shellExecutors.has(executor))) return;
    const binary = literal(node.arguments[0]);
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
    if (visitedLines.has(key) || !write || marker?.[1] !== write) {
      findings.push({ path, line: line + 1, command: literal(args[0]) ?? "unresolved" });
    }
    visitedLines.add(key);
  }

  function inspectModuleLoad(file: ts.SourceFile): void {
    if (!local(file) || inspectedModules.has(file)) return;
    inspectedModules.add(file);

    function inspectImmediate(node: ts.Node): void {
      if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return;
      if (ts.isCallExpression(node)) inspectLaunch(node, file);
      ts.forEachChild(node, inspectImmediate);
    }

    for (const statement of file.statements) {
      if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
        if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
        if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue;
        const specifier = statement.moduleSpecifier;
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
        if (pathOf(file) === cliPath) continue;
        visit(statement);
      }
    }
  }

  function visit(node: ts.Node): void {
    if (
      visited.has(node) ||
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    )
      return;
    const file = node.getSourceFile();
    if (!local(file)) return;
    visited.add(node);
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
        const binding =
          symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        const declaration = binding.valueDeclaration;
        if (declaration && !ts.isSourceFile(declaration) && !ts.isImportDeclaration(declaration)) {
          visit(declaration);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  for (const path of entries) {
    const file = program.getSourceFile(join(root, path));
    if (!file) throw new Error(`Missing hook entry ${path}`);
    inspectModuleLoad(file);
    visitInitializers(file);
    if (path !== cliPath) continue;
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
describe("hook Git launch inventory", () => {
  let findings: GitFinding[];

  beforeAll(() => {
    const root = workspaceRead({
      id: "HGIT-004",
      mode: "head_snapshot",
      reason: "Inspect the committed hook source in the independent reference checkout.",
    });
    const inventory = inspectProgram(root, entryPaths);
    expect([...inventory.actions].sort()).toEqual([...cliActions].sort());
    findings = inventory.findings;
  }, 60_000);

  it.fails("CANDIDATE-U-HGIT-004: hook Git reads use the common runner", () => {
    expect(findings).toEqual([]);
  });
});

function inspectFixture(sources: Record<string, string>, entries = Object.keys(sources)) {
  return inspectProgram(resolve("hgit-fixture"), entries, new Map(Object.entries(sources)));
}

describe("hook Git inventory controls", () => {
  it("follows selected CLI handlers through a re-export to a new shared module", () => {
    const sources = {
      [cliPath]: [
        'import { changedFiles } from "./runtime/barrel.ts";',
        'import { spawn as launch } from "node:child_process";',
        'session.command("start").description("hook").action(start);',
        "function start() { changedFiles(); }",
        'program.command("setup").action(() => { launch("git", ["status"]); });',
      ].join("\n"),
      "src/runtime/barrel.ts": 'export { changedFiles } from "./new-caller.ts";',
      "src/runtime/new-caller.ts": [
        'import { execFileSync as run } from "node:child_process";',
        'export function changedFiles() { run("git", ["status"]); }',
      ].join("\n"),
    };
    expect(inspectFixture(sources, [cliPath])).toEqual({
      findings: [{ path: "src/runtime/new-caller.ts", line: 2, command: "status" }],
      actions: new Set(["session.start"]),
    });
  });

  it("checks directly executed module initializers without entering unrelated functions", () => {
    const sources = {
      [cliPath]: [
        'import { useGuard } from "./runtime/new-guard.ts";',
        'hook.command("work-guard").action(useGuard);',
      ].join("\n"),
      "src/runtime/new-guard.ts": [
        'import { spawnSync } from "node:child_process";',
        'spawnSync("git", ["status"]);',
        "export function useGuard() {}",
        'export function outsideHook() { spawnSync("git", ["log"]); }',
      ].join("\n"),
    };
    expect(inspectFixture(sources, [cliPath]).findings).toEqual([
      { path: "src/runtime/new-guard.ts", line: 2, command: "status" },
    ]);
  });

  it("rejects a dynamic executable even through a local executor alias", () => {
    const path = "src/runtime/example.ts";
    const source = [
      'import * as childProcess from "node:child_process";',
      "const executor = childProcess;",
      "const run = executor.spawnSync;",
      'const binary = "git";',
      'run(binary, ["status"]);',
      "const other = { exec: (value: string) => value };",
      "other.exec(binary);",
    ].join("\n");
    expect(inspectFixture({ [path]: source }).findings).toEqual([
      { path, line: 5, command: "unresolved" },
    ]);
  });
  it("allows only an adjacent, matching annotation for a known literal write", () => {
    const source = [
      "// ut-tdd:git-write add: stage a requested output",
      'execFileSync("git", ["-C", repo, "add", path]);',
      "// ut-tdd:git-write remote: change origin",
      'execFileSync("git", ["remote", "set-url", "origin", url]);',
      "// ut-tdd:git-write stash: save work",
      'execFileSync("git", ["stash", "push"]);',
      "// ut-tdd:git-write status: the annotation cannot authorize a read",
      'execFileSync("git", ["status"]);',
      "// ut-tdd:git-write remote: the annotation cannot authorize a read",
      'execFileSync("git", ["remote", "get-url", "origin"]);',
      "// ut-tdd:git-write stash: the annotation cannot authorize a read",
      'execFileSync("git", ["stash", "list"]);',
      "// ut-tdd:git-write commit: cannot infer the subcommand",
      'execFileSync("git", argv);',
      'execFileSync("git", ["commit"]);',
      "// ut-tdd:git-write add: annotation is separated from the call",
      "",
      'execFileSync("git", ["add", path]);',
      "// ut-tdd:git-write add: the first call only",
      'execFileSync("git", ["add", path]); execFileSync("git", ["add", other]);',
      "// ut-tdd:git-write apply: update the working tree",
      'execFileSync("git", ["apply", patch]);',
      'import { execFileSync } from "node:child_process";',
    ].join("\n");
    expect(
      inspectFixture({ "src/runtime/example.ts": source }).findings.map(({ line, command }) => [
        line,
        command,
      ]),
    ).toEqual([
      [8, "status"],
      [10, "remote"],
      [12, "stash"],
      [14, "unresolved"],
      [15, "commit"],
      [18, "add"],
      [20, "add"],
    ]);
  });
});
