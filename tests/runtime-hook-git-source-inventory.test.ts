import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  hookInventoryCliPath as cliPath,
  type GitFinding,
  inspectHookGitInventory,
} from "./support/hook-git-inventory.ts";
import { workspaceRead } from "./support/workspace-roots.ts";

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

describe("hook Git launch inventory", () => {
  let findings: GitFinding[];

  beforeAll(() => {
    const root = workspaceRead({
      id: "HGIT-004",
      mode: "head_snapshot",
      reason: "Inspect the committed hook source in the independent reference checkout.",
    });
    const inventory = inspectHookGitInventory(root, entryPaths, cliActions);
    expect([...inventory.actions].sort()).toEqual([...cliActions].sort());
    findings = inventory.findings;
  }, 60_000);

  it.fails("CANDIDATE-U-HGIT-004: hook Git reads use the common runner", () => {
    expect(findings).toEqual([]);
  });
});

function inspectFixture(sources: Record<string, string>, entries = Object.keys(sources)) {
  return inspectHookGitInventory(
    resolve("hgit-fixture"),
    entries,
    cliActions,
    new Map(Object.entries(sources)),
  );
}

describe("hook Git inventory controls", () => {
  it("checks privileged runner references at the use site", () => {
    const runnerPath = "src/runtime/hook-read-only-git.ts";
    const runner = [
      'import { execFileSync } from "node:child_process";',
      'export function runHookReadOnlyGit(args) { return execFileSync("git", args); }',
    ].join("\n");
    const uses = [
      "const alias = run; alias(['add', 'p']);",
      "invoke(run);",
      "run.call(null, ['add', 'p']);",
      "run.apply(null, [['add', 'p']]);",
      "run.bind(null)(['add', 'p']);",
      "const stored = { run };",
      "const indirect = ns.runHookReadOnlyGit;",
    ];
    const scan = (statement: string, implementation = runner) => {
      const cli = [
        'import { runHookReadOnlyGit as run } from "./runtime/hook-read-only-git.ts";',
        'import * as ns from "./runtime/hook-read-only-git.ts";',
        'session.command("start").action(() => {',
        statement,
        "});",
      ].join("\n");
      return inspectFixture({ [cliPath]: cli, [runnerPath]: implementation }, [cliPath]).findings;
    };
    for (const use of uses) {
      expect(scan(use), use).toContainEqual({ path: cliPath, line: 4, command: "unresolved" });
    }
    expect(scan('run(["status"]);')).toEqual([]);
    const mutated = runner.replace(
      "return execFileSync",
      'args = ["add", "p"]; return execFileSync',
    );
    expect(scan('run(["status"]);', mutated)).toContainEqual({
      path: runnerPath,
      line: 2,
      command: "unresolved",
    });
  });

  it("follows executed module functions, IIFEs, executors and callback members", () => {
    const init = "src/runtime/eager.ts";
    const cli = [
      'import { warmup } from "./runtime/eager.ts";',
      'import { execFileSync as run } from "node:child_process";',
      'function local() { run("git", ["status"]); }',
      "warmup();",
      "local();",
      '(() => run("git", ["log"]))();',
      'new Promise(() => run("git", ["show"]));',
      'const handlers = { flush() { run("git", ["ls-files"]); } };',
      'process.on("exit", handlers.flush);',
      'program.command("setup").action(() => run("git", ["add", "p"]));',
    ].join("\n");
    const eager = [
      'import { execFileSync } from "node:child_process";',
      'function nested() { execFileSync("git", ["rev-parse", "HEAD"]); }',
      "export function warmup() { nested(); }",
      'export function dormant() { execFileSync("git", ["commit"]); }',
    ].join("\n");
    const { findings } = inspectFixture({ [cliPath]: cli, [init]: eager }, [cliPath]);
    expect(findings).toHaveLength(5);
    for (const [path, line, command] of [
      [cliPath, 3, "status"],
      [cliPath, 6, "log"],
      [cliPath, 7, "show"],
      [cliPath, 8, "ls-files"],
      [init, 2, "rev-parse"],
    ])
      expect(findings).toContainEqual({ path, line, command });
  });

  it("rejects native loads and recognizes executors introduced by binding elements", () => {
    const path = "src/runtime/builtin.ts";
    const sources = [
      'const { execFileSync: run } = process.getBuiltinModule("node:child_process");',
      'const { execFileSync: run } = process.getBuiltinModule("child_process");',
      'import * as cp from "node:child_process";\nconst { execFileSync: run } = cp;',
    ];
    for (const declaration of sources) {
      const lines = [declaration, 'run("git", ["status"]);'].join("\n");
      const { findings } = inspectFixture({ [path]: lines });
      expect(findings, declaration).toContainEqual({
        path,
        line: lines.split("\n").length,
        command: "status",
      });
    }
  });

  it("distinguishes registration work from a deferred Commander action", () => {
    const path = "src/commands/register.ts";
    const cli = 'import { register } from "./commands/register.ts"; register(program);';
    const module = [
      'import type { Command } from "commander";',
      'import { execFileSync as run } from "node:child_process";',
      "export function register(program: Command) {",
      '  run("git", ["status"]);',
      '  program.command("setup").action(() => run("git", ["add", "p"]));',
      "}",
    ].join("\n");
    expect(inspectFixture({ [cliPath]: cli, [path]: module }, [cliPath]).findings).toEqual([
      { path, line: 4, command: "status" },
    ]);
  });

  it("rejects native child_process launches through aliases, loaders, exports, and callbacks", () => {
    const ordinaryPath = "src/runtime/ordinary-regexp.ts";
    const sources = {
      [cliPath]: [
        'import { runDestructured } from "./runtime/native-destructure.ts";',
        'import { runAwaitedDynamic } from "./runtime/awaited-dynamic.ts";',
        'import { runCreateRequire } from "./runtime/create-require.ts";',
        'import { runEscapedCallback } from "./runtime/escaped-callback.ts";',
        'import { runReassigned } from "./runtime/reassigned.ts";',
        'import "./runtime/ordinary-regexp.ts";',
        'import { runExportStar } from "./runtime/export-star-caller.ts";',
        'import { execFileSync as directGit } from "node:child_process";',
        'hook.command("work-guard").action(() => {',
        '  directGit("git", ["status"]);',
        "  runDestructured();",
        "  runAwaitedDynamic();",
        "  runCreateRequire();",
        "  runEscapedCallback();",
        "  runReassigned();",
        "  runExportStar();",
        "});",
      ].join("\n"),
      "src/runtime/native-destructure.ts": [
        'import * as childProcess from "node:child_process";',
        "const { execFileSync: runGit } = childProcess;",
        'export function runDestructured() { runGit("git", ["status"]); }',
      ].join("\n"),
      "src/runtime/awaited-dynamic.ts": [
        "export async function runAwaitedDynamic() {",
        '  const { execFileSync: runGit } = await import("node:child_process");',
        '  runGit("git", ["status"]);',
        "}",
      ].join("\n"),
      "src/runtime/create-require.ts": [
        'import { createRequire } from "node:module";',
        "const requireHere = createRequire(import.meta.url);",
        'const { execFileSync: runGit } = requireHere("node:child_process");',
        'export function runCreateRequire() { runGit("git", ["status"]); }',
      ].join("\n"),
      "src/runtime/escaped-callback.ts": [
        'import { execFileSync } from "node:child_process";',
        'function invokeCallback(callback) { callback("git", ["status"]); }',
        "export function runEscapedCallback() { invokeCallback(execFileSync); }",
      ].join("\n"),
      "src/runtime/reassigned.ts": [
        'import { execFileSync } from "node:child_process";',
        "let runner;",
        "runner = execFileSync;",
        'export function runReassigned() { runner("git", ["status"]); }',
      ].join("\n"),
      "src/runtime/native-executor-star.ts": 'export * from "node:child_process";',
      "src/runtime/export-star-caller.ts": [
        'import { execFileSync as runGit } from "./native-executor-star.ts";',
        'export function runExportStar() { runGit("git", ["status"]); }',
      ].join("\n"),
      [ordinaryPath]: [
        'const ordinaryMatch = /git/.exec("git status");',
        "void ordinaryMatch;",
      ].join("\n"),
    };
    const { findings } = inspectFixture(sources, [cliPath]);
    const rejectedPaths = [
      cliPath,
      "src/runtime/native-destructure.ts",
      "src/runtime/awaited-dynamic.ts",
      "src/runtime/create-require.ts",
      "src/runtime/escaped-callback.ts",
      "src/runtime/reassigned.ts",
      "src/runtime/native-executor-star.ts",
    ];

    for (const path of rejectedPaths) {
      expect(
        findings.some(
          (finding) => finding.path === path && ["status", "unresolved"].includes(finding.command),
        ),
        `expected a native Git binding or launch finding for ${path}`,
      ).toBe(true);
    }
    expect(findings.filter((finding) => finding.path === ordinaryPath)).toEqual([]);
  });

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

  it("checks module-top registered callbacks separately from selected command handlers", () => {
    const sources = {
      [cliPath]: [
        'import { execFileSync } from "node:child_process";',
        'hook.on("ready", () => execFileSync("git", ["add", "path"]));',
        'program.command("setup").action(() => {});',
      ].join("\n"),
    };
    expect(inspectFixture(sources, [cliPath]).findings).toEqual([
      { path: cliPath, line: 2, command: "add" },
    ]);
  });

  it("allows only the canonical read-only runner and rejects unsafe runner uses", () => {
    const runnerPath = "src/runtime/hook-read-only-git.ts";
    const otherPath = "src/runtime/other-hook-read-only-git.ts";
    const importRunner = 'import { runHookReadOnlyGit } from "./runtime/hook-read-only-git.ts";';
    const runner = [
      'import { execFileSync } from "node:child_process";',
      "export function runHookReadOnlyGit(args: string[]) {",
      '  return execFileSync("git", args);',
      "}",
    ].join("\n");
    const safe = {
      [cliPath]: [
        importRunner,
        'hook.command("work-guard").action(() => runHookReadOnlyGit(["status"]));',
      ].join("\n"),
      [runnerPath]: runner,
    };
    expect(inspectFixture(safe, [cliPath]).findings).toEqual([]);

    const sources = {
      [cliPath]: [
        importRunner,
        'import { runHookReadOnlyGit as runOtherRunner } from "./runtime/other-hook-read-only-git.ts";',
        'hook.command("work-guard").action(() => {',
        '  runHookReadOnlyGit(["status"]);',
        '  runHookReadOnlyGit(["add", "path"]);',
        "  runHookReadOnlyGit(args);",
        '  runOtherRunner(["status"]);',
        "});",
      ].join("\n"),
      [runnerPath]: runner.replace(
        '  return execFileSync("git", args);',
        [
          '  execFileSync("git", args);',
          "  // ut-tdd:git-write add: this marker cannot authorize a write in the read-only runner",
          '  return execFileSync("git", ["add", "path"]);',
        ].join("\n"),
      ),
      [otherPath]: runner.replace('execFileSync("git", args)', 'execFileSync("git", ["status"])'),
    };
    const { findings } = inspectFixture(sources, [cliPath]);
    expect(findings).toHaveLength(4);
    expect(findings).toContainEqual({ path: cliPath, line: 5, command: "unresolved" });
    expect(findings).toContainEqual({ path: cliPath, line: 6, command: "unresolved" });
    expect(findings).toContainEqual({ path: runnerPath, line: 5, command: "add" });
    expect(findings).toContainEqual({ path: otherPath, line: 3, command: "status" });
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
  it("reserves Git apply markers for calls that apply the patch", () => {
    const path = "src/runtime/example.ts";
    const invocationOptions = [
      '"--check"',
      '"--stat"',
      '"--numstat"',
      '"--summary"',
      '"--check", "--apply"',
      '"--check", "--apply", "--no-apply"',
      '"--apply", "--no-apply"',
      '"--check", "--no-check"',
    ];
    const source = [
      'import { execFileSync } from "node:child_process";',
      ...invocationOptions.flatMap((options) => [
        "// ut-tdd:git-write apply: update the working tree",
        `execFileSync("git", ["apply", ${options}, patch]);`,
      ]),
    ].join("\n");
    expect(
      inspectFixture({ [path]: source }).findings.map(({ line, command }) => [line, command]),
    ).toEqual([
      [3, "apply"],
      [5, "apply"],
      [7, "apply"],
      [9, "apply"],
      [13, "apply"],
    ]);
  });

  it("skips the external digest fallback only for a verified not-checked call", () => {
    const digestPath = "src/handover/session-start-digest.ts";
    const cli = (secondCall = "") =>
      [
        'import { selectSessionStartDigest } from "./handover/session-start-digest.ts";',
        'session.command("start").action(() => {',
        '  selectSessionStartDigest({ path: "db" }, [], { externalObservationsStatus: "not_checked" });',
        secondCall,
        "});",
      ].join("\n");
    const digest = [
      'import { execFileSync } from "node:child_process";',
      "export function selectSessionStartDigest(db: { path: string }, _commits: string[], input: { externalObservationsStatus?: string }) {",
      '  const observed = db.path === ":memory:" || input.externalObservationsStatus === "not_checked"',
      '    ? undefined : execFileSync("git", ["status"]);',
      "  return observed;",
      "}",
    ].join("\n");

    const safe = { [cliPath]: cli(), [digestPath]: digest };
    expect(inspectFixture(safe, [cliPath]).findings).toEqual([]);
    const withExternalCall = {
      ...safe,
      [cliPath]: cli('  selectSessionStartDigest({ path: "db" }, [], {});'),
    };
    expect(inspectFixture(withExternalCall, [cliPath]).findings).toEqual([
      { path: digestPath, line: 4, command: "status" },
    ]);
    const mutated = {
      ...safe,
      [digestPath]: digest.replace(
        "  const observed = db.path",
        "  input.externalObservationsStatus = undefined;\n  const observed = db.path",
      ),
    };
    expect(inspectFixture(mutated, [cliPath]).findings).toEqual([
      { path: digestPath, line: 5, command: "status" },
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
