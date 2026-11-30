import { readFileSync } from "node:fs";
import { join } from "node:path";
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
const cliHelpers = new Set([
  "attemptEscalationBlock",
  "gitHead",
  "hookTargetPaths",
  "observeClaudeInboxPullRequest",
  "readHookInput",
  "readMemoryThroughService",
  "recentHeadCommits",
  "runSessionStartSideEffects",
  "sessionLogTargetCandidates",
  "sessionTouchedFilesForGuard",
  "surfaceSessionStartDigestToStdout",
  "writeHandoverWarnings",
]);

// Include the action leaves shared with other entrypoints, and the detached Stop worker.
// Adapter command strings are outside this inventory. They only resolve the bootstrap root.
const hookSources = [
  cliPath,
  ".claude/hooks/agent-guard.ts",
  ".claude/hooks/session-log.ts",
  ".claude/hooks/work-guard.ts",
  "src/disposition/adapters/git-authoring-provenance.ts",
  "src/disposition/adapters/tracked-target-registry.ts",
  "src/handover/index.ts",
  "src/kernel/project-identity.ts",
  "src/lint/change-impact.ts",
  "src/lint/write-encoding-guard.ts",
  "src/memory/project-memory-root.ts",
  "src/runtime/agent-guard.ts",
  "src/runtime/agent-slots.ts",
  "src/runtime/agent-slots-roster.ts",
  "src/runtime/claude-memory-wake.ts",
  "src/runtime/claude-version-warning.ts",
  "src/runtime/repo-root.ts",
  "src/runtime/session-log.ts",
  "src/shared/embedded-skills.ts",
  "src/state-db/projection-writer.ts",
  "src/state-db/stop-refresh.ts",
  "src/state-db/stop-refresh-coordinator.ts",
  "src/state-db/vmodel-projections.ts",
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

function executorName(node: ts.Expression, imported: ReadonlyMap<string, string>): string {
  if (ts.isIdentifier(node)) return imported.get(node.text) ?? node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node)) return literal(node.argumentExpression) ?? "";
  return "";
}

function importAliases(file: ts.SourceFile): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const moduleName = literal(statement.moduleSpecifier);
    const bindings = statement.importClause?.namedBindings;
    if (
      (moduleName === "node:child_process" || moduleName === "child_process") &&
      bindings &&
      ts.isNamedImports(bindings)
    ) {
      for (const binding of bindings.elements) {
        aliases.set(binding.name.text, binding.propertyName?.text ?? binding.name.text);
      }
    }
  }
  return aliases;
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

function inspectSource(
  path: string,
  source: string,
): { findings: GitFinding[]; actions: Set<string> } {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.ES2022, true);
  const imported = importAliases(file);
  const lines = source.split(/\r?\n/);
  const findings: GitFinding[] = [];
  const actions = new Set<string>();
  const visitedLines = new Set<number>();

  function visit(node: ts.Node, withinScope = path !== cliPath): void {
    let inScope = withinScope;
    if (ts.isFunctionDeclaration(node) && node.name && cliHelpers.has(node.name.text)) {
      inScope = true;
    }
    if (ts.isCallExpression(node)) {
      const route = path === cliPath ? actionRoute(node) : undefined;
      if (route && cliActions.has(route)) {
        actions.add(route);
        inScope = true;
      }
      const executor = executorName(node.expression, imported);
      const binary = literal(node.arguments[0]) ?? "";
      const isGit = argumentExecutors.has(executor) && /(?:^|[\\/])git(?:\.exe)?$/i.test(binary);
      const isShellGit =
        shellExecutors.has(executor) && /(?:^|[\s"'\\/])git(?:\.exe)?(?=[\s"']|$)/i.test(binary);
      if (inScope && (isGit || isShellGit)) {
        const args = isGit ? subcommandArguments(node.arguments[1]) : [];
        const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
        const marker = /^\s*\/\/ ut-tdd:git-write ([a-z][a-z0-9-]*):[ \t]+\S/.exec(
          lines[line - 1] ?? "",
        );
        const command = literal(args[0]) ?? "unresolved";
        const write = writeSubcommand(args);
        if (visitedLines.has(line) || !write || marker?.[1] !== write) {
          findings.push({ path, line: line + 1, command });
        }
        visitedLines.add(line);
      }
    }
    ts.forEachChild(node, (child) => visit(child, inScope));
  }

  visit(file);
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
    const inventory = hookSources.map((path) =>
      inspectSource(path, readFileSync(join(root, path), "utf8")),
    );
    expect([...inventory[0].actions].sort()).toEqual([...cliActions].sort());
    findings = inventory.flatMap((entry) => entry.findings);
  });

  it.fails("CANDIDATE-U-HGIT-004: hook Git reads use the common runner", () => {
    expect(findings).toEqual([]);
  });
});

describe("hook Git inventory controls", () => {
  it("rejects raw status in a shared caller and sees only selected CLI actions", () => {
    const shared = [
      'import { execFileSync as run } from "node:child_process";',
      'export function changedFiles(repo: string) { return run("git", ["-C", repo, "status", "--porcelain"]); }',
    ].join("\n");
    expect(inspectSource("src/lint/change-impact.ts", shared).findings).toEqual([
      { path: "src/lint/change-impact.ts", line: 2, command: "status" },
    ]);
    const cli = [
      'session.command("start").description("hook").action(() => { spawn("git.exe", ["status"]); });',
      'program.command("setup").action(() => { spawn("git", ["status"]); });',
    ].join("\n");
    expect(inspectSource(cliPath, cli)).toEqual({
      findings: [{ path: cliPath, line: 1, command: "status" }],
      actions: new Set(["session.start"]),
    });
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
    ].join("\n");
    expect(
      inspectSource("src/runtime/example.ts", source).findings.map(({ line, command }) => [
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
