import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  hookReadOnlyGitPath,
  inspectHookGitInventory,
  type GitSiteExemption,
} from "./support/hook-git-inventory.ts";
import {
  extractHookGitInvocations,
  readHookGitEntries,
} from "./support/hook-git-entry-closure.ts";
import { workspaceRead } from "./support/workspace-roots.ts";

const entryPath = "src/fixture-hook.ts";
const runnerReason = "runner is available only as a direct named import and call";
const nativeModuleReason = "native process module outside the runner import";
const nativeBindingReason = "native process binding used outside the single runner launch";
const loaderReason = "built-in module loader outside the runner import";
const childProcessSpecifier = "node:child_process";

const settingsFor = (entry: string) => ({
  hooks: {
    Stop: [
      {
        hooks: [
          {
            type: "command",
            command: "node",
            args: ["${CLAUDE_PROJECT_DIR}/" + entry],
          },
        ],
      },
    ],
  },
});

function inspectFixture(
  sources: Record<string, string>,
  exemptions: readonly GitSiteExemption[] = [],
) {
  const invocations = extractHookGitInvocations(settingsFor(entryPath));
  const entries = [...new Set(invocations.map(({ entry }) => entry))];
  return inspectHookGitInventory(
    resolve("hgit-fixture"),
    entries,
    new Map(Object.entries(sources)),
    exemptions,
  );
}

const runner = [
  'import { execFileSync } from "node:child_process";',
  "export function runHookReadOnlyGit(args: string[]) {",
  '  return execFileSync("git", args);',
  "}",
].join("\n");

const runnerImport = `import { runHookReadOnlyGit } from "./runtime/hook-read-only-git.ts";`;

describe("hook Git launch inventory", () => {
  let entries: string[] = [];
  let inventory: ReturnType<typeof inspectHookGitInventory> = {
    findings: [],
    exemptionCount: 0,
    processExecPathCount: 0,
  };

  beforeAll(() => {
    const root = workspaceRead({
      id: "HGIT-004",
      mode: "head_snapshot",
      reason: "Inspect hook entries extracted from the committed Claude settings.",
    });
    entries = readHookGitEntries(root);
    inventory = inspectHookGitInventory(root, entries);
  }, 60_000);

  it("derives the actual hook entry set and leaves no unused exemptions", () => {
    expect(entries.length).toBeGreaterThan(0);
    expect(inventory.exemptionCount).toBe(0);
    expect(inventory.findings.length).toBeGreaterThan(0);
  });

  it.fails("CANDIDATE-U-HGIT-004: hook Git reads use the common runner", () => {
    expect(inventory.findings).toEqual([]);
  });
});

describe("HGIT-004 rule 3: static deny-by-default corpus", () => {
  it("allows only the canonical unaliased named import and direct callee call", () => {
    const result = inspectFixture(
      {
        [entryPath]: `${runnerImport}\nhook.action(() => runHookReadOnlyGit(["status"]));`,
        [hookReadOnlyGitPath]: runner,
      },
    );
    expect(result).toEqual({ findings: [], exemptionCount: 0, processExecPathCount: 0 });
  });

  it("requires the runner's one native import to have exactly one Git launch", () => {
    const noLaunch = [
      'import { execFileSync } from "node:child_process";',
      "export function runHookReadOnlyGit(args: string[]) { return args; }",
    ].join("\n");
    const missing = inspectFixture(
      {
        [entryPath]: `${runnerImport}\nrunHookReadOnlyGit(["status"]);`,
        [hookReadOnlyGitPath]: noLaunch,
      },
    );
    expect(missing.findings).toContainEqual({
      path: hookReadOnlyGitPath,
      line: 1,
      symbol: "execFileSync",
      reason: "runner import has no matching Git launch",
    });

    const extraLaunch = runner.replace(
      '  return execFileSync("git", args);',
      '  execFileSync("git", args);\n  return execFileSync("git", args);',
    );
    const multiple = inspectFixture(
      {
        [entryPath]: `${runnerImport}\nrunHookReadOnlyGit(["status"]);`,
        [hookReadOnlyGitPath]: extraLaunch,
      },
    );
    expect(multiple.findings).toContainEqual({
      path: hookReadOnlyGitPath,
      line: 4,
      symbol: "execFileSync:git",
      reason: nativeBindingReason,
      category: "git",
    });
  });

  it("denies aliases, indirect uses, member calls, and unbound runner names", () => {
    const cases: Array<{
      readonly name: string;
      readonly source: string;
      readonly line: number;
      readonly path?: string;
    }> = [
      {
        name: "local alias",
        source: `${runnerImport}\nconst alias = runHookReadOnlyGit; alias(["status"]);`,
        line: 2,
      },
      {
        name: "argument passing",
        source: `${runnerImport}\ninvoke(runHookReadOnlyGit);`,
        line: 2,
      },
      {
        name: "call member",
        source: `${runnerImport}\nrunHookReadOnlyGit.call(null, ["status"]);`,
        line: 2,
      },
      {
        name: "apply member",
        source: `${runnerImport}\nrunHookReadOnlyGit.apply(null, [["status"]]);`,
        line: 2,
      },
      {
        name: "bind member",
        source: `${runnerImport}\nrunHookReadOnlyGit.bind(null)(["status"]);`,
        line: 2,
      },
      {
        name: "stored property",
        source: `${runnerImport}\nconst holder = { runHookReadOnlyGit };`,
        line: 2,
      },
      {
        name: "computed namespace member",
        source: `${runnerImport}\nnamespace["runHookReadOnlyGit"](["status"]);`,
        line: 2,
      },
      {
        name: "reassignment",
        source: `${runnerImport}\nrunHookReadOnlyGit = replacement;`,
        line: 2,
      },
      {
        name: "unbound default-denial",
        source: 'function unused() { runHookReadOnlyGit(["status"]); }',
        line: 1,
      },
      {
        name: "import alias",
        source: 'import { runHookReadOnlyGit as run } from "./runtime/hook-read-only-git.ts";\nrun(["status"]);',
        line: 1,
      },
      {
        name: "namespace import and property use",
        source: 'import * as runner from "./runtime/hook-read-only-git.ts";\nrunner.runHookReadOnlyGit(["status"]);',
        line: 2,
      },
      {
        name: "named re-export",
        source: 'export { runHookReadOnlyGit } from "./runtime/hook-read-only-git.ts";',
        line: 1,
      },
      {
        name: "star re-export",
        source: 'export * from "./runtime/hook-read-only-git.ts";',
        line: 1,
      },
      {
        name: "namespace re-export",
        source: 'export * as runner from "./runtime/hook-read-only-git.ts";',
        line: 1,
      },
      {
        name: "callback argument in a nested function",
        source: `${runnerImport}\nfunction register() { invoke(runHookReadOnlyGit); }`,
        line: 2,
      },
      {
        name: "IIFE call",
        source: `${runnerImport}\n(() => runHookReadOnlyGit(["status"]))();`,
        line: 2,
      },
      {
        name: "Promise callback",
        source: `${runnerImport}\nnew Promise(() => runHookReadOnlyGit(["status"]));`,
        line: 2,
      },
      {
        name: "registered callback member",
        source: `${runnerImport}\nprocess.on("exit", runHookReadOnlyGit);`,
        line: 2,
      },
    ];

    for (const fixture of cases) {
      const result = inspectFixture({
        [entryPath]: fixture.source,
        [hookReadOnlyGitPath]: runner,
      });
      expect(result.findings, fixture.name).toContainEqual({
        path: fixture.path ?? entryPath,
        line: fixture.line,
        symbol: "runHookReadOnlyGit",
        reason: runnerReason,
      });
    }
  });

  it("denies every native child_process binding outside the runner module", () => {
    const cases = [
      {
        name: "namespace import and destructuring",
        source: [
          'import * as childProcess from "node:child_process";',
          "const { execFileSync: runGit } = childProcess;",
          'runGit("git", ["status"]);',
        ].join("\n"),
        line: 1,
        symbol: childProcessSpecifier,
        reason: nativeModuleReason,
      },
      {
        name: "named import launch",
        source: [
          'import { execFileSync } from "node:child_process";',
          'execFileSync("git", ["status"]);',
        ].join("\n"),
        line: 2,
        symbol: "execFileSync:git",
        reason: nativeBindingReason,
        category: "git",
      },
      {
        name: "aliased named import launch",
        source: [
          'import { execFileSync as runGit } from "child_process";',
          'runGit("git", ["status"]);',
        ].join("\n"),
        line: 2,
        symbol: "runGit:git",
        reason: nativeBindingReason,
        category: "git",
      },
      {
        name: "native star export",
        source: 'export * from "node:child_process";',
        line: 1,
        symbol: childProcessSpecifier,
        reason: nativeModuleReason,
      },
      {
        name: "native namespace export",
        source: 'export * as childProcess from "node:child_process";',
        line: 1,
        symbol: childProcessSpecifier,
        reason: nativeModuleReason,
      },
      {
        name: "native dynamic import",
        source: 'import("node:child_process");',
        line: 1,
        symbol: childProcessSpecifier,
        reason: nativeModuleReason,
      },
      {
        name: "native require",
        source: 'require("node:child_process");',
        line: 1,
        symbol: childProcessSpecifier,
        reason: nativeModuleReason,
      },
      {
        name: "createRequire native load",
        source: [
          'import { createRequire } from "node:module";',
          "const requireHere = createRequire(import.meta.url);",
          'requireHere("node:child_process");',
        ].join("\n"),
        line: 3,
        symbol: childProcessSpecifier,
        reason: nativeModuleReason,
      },
      {
        name: "built-in module loader",
        source: 'process.getBuiltinModule("node:child_process");',
        line: 1,
        symbol: "getBuiltinModule",
        reason: loaderReason,
      },
      {
        name: "built-in loader destructuring",
        source: [
          'const { execFileSync: runGit } = process.getBuiltinModule("node:child_process");',
          'runGit("git", ["status"]);',
        ].join("\n"),
        line: 1,
        symbol: "getBuiltinModule",
        reason: loaderReason,
      },
      {
        name: "reassigned native executor",
        source: [
          'import { execFileSync } from "node:child_process";',
          "let runner;",
          "runner = execFileSync;",
          'runner("git", ["status"]);',
        ].join("\n"),
        line: 3,
        symbol: "execFileSync",
        reason: nativeBindingReason,
      },
    ];

    for (const fixture of cases) {
      const result = inspectFixture({ [entryPath]: fixture.source });
      expect(result.findings, fixture.name).toContainEqual({
        path: entryPath,
        line: fixture.line,
        symbol: fixture.symbol,
        reason: fixture.reason,
      });
    }
  });

  it("allows only literal non-Git non-shell named direct child-process calls", () => {
    const allowed = [
      [
        'import { execFileSync } from "node:child_process";',
        'execFileSync("gh", ["--version"]);',
      ].join("\n"),
      [
        'import { spawn } from "child_process";',
        'spawn("node", ["--version"]);',
      ].join("\n"),
      [
        'import { spawn } from "node:child_process";',
        'spawn("node", ["--version"], { shell: false });',
      ].join("\n"),
    ];
    for (const source of allowed) {
      expect(inspectFixture({ [entryPath]: source }).findings, source).toEqual([]);
    }

    const rejected = [
      {
        name: "git command",
        source: [
          'import { execFileSync } from "node:child_process";',
          'execFileSync("git", ["status"]);',
        ].join("\n"),
        line: 2,
        symbol: "execFileSync:git",
        category: "git",
      },
      {
        name: "git.exe command",
        source: [
          'import { spawn } from "node:child_process";',
          'spawn("git.exe", ["status"]);',
        ].join("\n"),
        line: 2,
        symbol: "spawn:git.exe",
        category: "git",
      },
      ...["bash", "sh", "cmd", "cmd.exe", "powershell", "pwsh"].map((shell) => ({
        name: `shell command ${shell}`,
        source: [
          'import { execFileSync } from "node:child_process";',
          `execFileSync("${shell}", ["-c", "echo test"]);`,
        ].join("\n"),
        line: 2,
        symbol: `execFileSync:${shell}`,
        category: "shell",
      })),
      {
        name: "shell option",
        source: [
          'import { spawn } from "node:child_process";',
          'spawn("gh", ["--version"], { shell: true });',
        ].join("\n"),
        line: 2,
        symbol: "spawn:gh",
        category: "shell",
      },
      {
        name: "nonliteral executable",
        source: [
          'import { execFileSync } from "node:child_process";',
          'execFileSync(binary, ["--version"]);',
        ].join("\n"),
        line: 2,
        symbol: "execFileSync:unresolved",
        category: "nonliteral",
      },
      {
        name: "process.execPath default-denial",
        source: [
          'import { execFileSync } from "node:child_process";',
          'execFileSync(process.execPath, ["--version"]);',
        ].join("\n"),
        line: 2,
        symbol: "execFileSync:unresolved",
        category: "nonliteral",
      },
      {
        name: "exec command string",
        source: [
          'import { exec } from "node:child_process";',
          'exec("gh --version");',
        ].join("\n"),
        line: 2,
        symbol: "exec:gh --version",
        category: "exec",
      },
      {
        name: "execSync command string",
        source: [
          'import { execSync } from "node:child_process";',
          'execSync("git status");',
        ].join("\n"),
        line: 2,
        symbol: "execSync:git status",
        category: "exec",
      },
    ];

    for (const fixture of rejected) {
      const result = inspectFixture({ [entryPath]: fixture.source });
      expect(result.findings, fixture.name).toContainEqual({
        path: entryPath,
        line: fixture.line,
        symbol: fixture.symbol,
        reason: nativeBindingReason,
        category: fixture.category,
      });
      expect(result.processExecPathCount).toBe(
        fixture.name === "process.execPath default-denial" ? 1 : 0,
      );
    }

    const aliased = inspectFixture({
      [entryPath]: [
        'import { execFileSync as run } from "node:child_process";',
        'run("gh", ["--version"]);',
      ].join("\n"),
    });
    expect(aliased.findings.some((finding) => finding.reason === nativeModuleReason)).toBe(true);
  });

  it("scans all files reachable from the hook settings entry without flow analysis", () => {
    const dependency = "src/runtime/initializer.ts";
    const result = inspectFixture({
      [entryPath]: [
        'import { warmup } from "./runtime/initializer.ts";',
        "warmup();",
      ].join("\n"),
      [dependency]: [
        'import { execFileSync } from "node:child_process";',
        "function dormant() { execFileSync(\"git\", [\"status\"]); }",
        "export function warmup() {}",
      ].join("\n"),
    });
    expect(result.findings).toContainEqual({
      path: dependency,
      line: 1,
      symbol: childProcessSpecifier,
      reason: nativeModuleReason,
    });
  });

  it("denies nonliteral import and require loads in the settings-derived closure", () => {
    const sources = {
      [entryPath]: [
        "const path = getPath();",
        "import(path);",
        "require(path);",
      ].join("\n"),
    };
    const result = inspectFixture(sources);
    expect(result.findings).toContainEqual({
      path: entryPath,
      line: 2,
      symbol: "import",
      reason: "nonliteral module load",
    });
    expect(result.findings).toContainEqual({
      path: entryPath,
      line: 3,
      symbol: "require",
      reason: "nonliteral module load",
    });
  });

  it("reports unused exemptions and applies a used exemption only to its exact site", () => {
    const source = 'process.getBuiltinModule("node:child_process");';
    const matching: GitSiteExemption = {
      path: entryPath,
      line: 1,
      symbol: "getBuiltinModule",
      reason: "temporary fixture exemption",
      issue: 1909,
    };
    const used = inspectFixture({ [entryPath]: source }, [matching]);
    expect(used.exemptionCount).toBe(1);
    expect(used.findings).toEqual([
      {
        path: entryPath,
        line: 1,
        symbol: childProcessSpecifier,
        reason: nativeModuleReason,
      },
    ]);

    const unused = inspectFixture(
      { [entryPath]: "const allowed = true;" },
      [{ ...matching, line: 99 }],
    );
    expect(unused.exemptionCount).toBe(0);
    expect(unused.findings).toEqual([
      {
        path: entryPath,
        line: 99,
        symbol: "getBuiltinModule",
        reason: "unused site exemption",
      },
    ]);
  });
});
