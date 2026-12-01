/**
 * issue #2117 (UTV4-FR-071 / UTV4-AC-084、親 #2066 slice A) Red tests。
 * 契約: docs/design/harness/L6-function-design/release-harness-development.md §3.1・§4
 * test-design: docs/test-design/harness/L7-release-harness-development-test-design.md §4
 * (CANDIDATE-U-RELDEV-001〜006。formal ID への昇格は Green の後)。
 *
 * 判定の関数 (`assertHooksResolveToLauncher` / `probeHooksWithSentinel`) は未実装なので、
 * それを呼ぶ oracle は `it.fails` (期待 Red)。各 oracle の最初の assertion は「関数が存在すること」
 * で、Red の理由は「未実装」に固定される。fixture の健全性は実装に依存しない通常テストで先に確かめる。
 *
 * 既存の挙動で既に成り立つ oracle は通常の `it`:
 *   - 003 (陰性対照): sentinel 自身の性質で、実装に依存しない。
 *   - 005 の launcher 欠落・pointer 欠落・壊れた JSON: 生成された bootstrap が既に exit 2 で block する。
 * 005 の「必須 field を欠く active.json」は、bootstrap が launcher の 78 を透過するため Red
 * (control の決定: hook の文脈では 78 を block = exit 2 に写す、#2069 のコメント 7297884950)。
 *
 * 範囲外: slice B (CANDIDATE-U-CIUPG-*)。実 bundle (PR head の 5 asset) の導入は Green の fixture。
 */
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadIfPresent } from "./support/human-free-acceptance-fixtures.ts";
import {
  allHookEntries,
  type GuardId,
  generatedHookConfigs,
  type HookConfig,
  LAUNCHER_REL,
  MARKER,
  makeSentinelConsumer,
  mutateHook,
  readText,
  runClaudeGuard,
  runLauncher,
  SENTINEL_PATHS,
  type SentinelConsumer,
  writeActivePointer,
  writeFile,
} from "./support/release-harness-development-red-fixture.ts";

type Finding = { path: string; command: string };
type ProbeSpec = {
  id: string;
  kind: "hook" | "guard" | "gate";
  argv: string[];
  stdin?: string;
  expect: "allow" | "deny";
};
type ProbeOutcome = { id: string; decision: "allow" | "deny"; generation_id: string };
type ProbeResult = {
  probes: ProbeOutcome[];
  markerCount: number;
  activeGenerationId: string;
  negativeControl: { markerWritten: boolean; threw: boolean };
};
type Mod = {
  assertHooksResolveToLauncher?: (hookConfigs: HookConfig[], launcherPath: string) => Finding[];
  probeHooksWithSentinel?: (consumerRoot: string, probes: ProbeSpec[]) => ProbeResult;
};

const MODULE_PATH = "src/setup/release-harness-development.ts";
const MODULE_SPEC = ["..", "src", "setup", "release-harness-development.ts"].join("/");
const loadModule = () => import(/* @vite-ignore */ MODULE_SPEC);
const load = () => loadIfPresent<Mod>(MODULE_PATH, loadModule);

const made: SentinelConsumer[] = [];
afterAll(() => {
  for (const c of made) rmSync(c.root, { recursive: true, force: true });
});
function consumer(): SentinelConsumer {
  const c = makeSentinelConsumer();
  made.push(c);
  return c;
}

async function assertStatic(configs: HookConfig[]): Promise<Finding[]> {
  const mod = await load();
  expect(mod.assertHooksResolveToLauncher).toBeTypeOf("function");
  return (mod.assertHooksResolveToLauncher as NonNullable<Mod["assertHooksResolveToLauncher"]>)(
    configs,
    LAUNCHER_REL,
  );
}

async function probe(root: string, probes: ProbeSpec[]): Promise<ProbeResult> {
  const mod = await load();
  expect(mod.probeHooksWithSentinel).toBeTypeOf("function");
  return (mod.probeHooksWithSentinel as NonNullable<Mod["probeHooksWithSentinel"]>)(root, probes);
}

const PROBES: ProbeSpec[] = [
  { id: "hook-allow", kind: "hook", argv: ["hook", "post-tool-use"], expect: "allow" },
  { id: "guard-deny", kind: "guard", argv: ["hook", "work-guard"], expect: "deny" },
  {
    id: "gate-scope",
    kind: "gate",
    argv: ["doctor", "--scope", "source-doc-lane"],
    expect: "allow",
  },
];

const [CLAUDE, CODEX] = generatedHookConfigs() as [HookConfig, HookConfig];
const PROJECT_DIR = ["$", "{CLAUDE_PROJECT_DIR}"].join("");
const SOURCE_CLI = `${PROJECT_DIR}/src/cli.ts`;

describe("issue #2117 precondition: fixture soundness (independent of the implementation)", () => {
  it("the generated hook configs have 7 Claude and 7 Codex commands, all via the launcher", () => {
    expect(allHookEntries(CLAUDE)).toHaveLength(7);
    expect(allHookEntries(CODEX)).toHaveLength(7);
    for (const config of [CLAUDE, CODEX]) {
      expect(config.text).toContain(LAUNCHER_REL);
      expect(config.text).not.toMatch(/src\/cli\.ts|\.claude\/hooks\/[a-z-]+\.ts/);
    }
  });

  it("mutateHook rewrites exactly one hook and leaves the others as generated", () => {
    const mutated = mutateHook(CLAUDE, "work-guard", (entry) => {
      entry.args = [SOURCE_CLI, "hook", "work-guard"];
    });
    expect(allHookEntries(mutated)).toHaveLength(7);
    expect(mutated.text.match(/src\/cli\.ts/g)).toHaveLength(1);
  });

  it("CANDIDATE-U-RELDEV-003 (negative control): loading a sentinel writes the marker and throws", () => {
    const c = consumer();
    expect(existsSync(join(c.root, MARKER))).toBe(false);
    SENTINEL_PATHS.forEach((rel, index) => {
      const run = spawnSync(process.execPath, [join(c.root, rel)], {
        cwd: c.root,
        encoding: "utf8",
        windowsHide: true,
        env: { ...process.env, CLAUDE_PROJECT_DIR: c.root },
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain("sentinel: development code was loaded");
      expect(readText(c.root, MARKER).split("\n").filter(Boolean)).toHaveLength(index + 1);
    });
  });

  it("the launcher answers 78 / consumer_runtime_resolution_denied for a pointer lacking required fields", () => {
    const c = consumer();
    for (const pointer of ["{}", JSON.stringify({ bundle_path: join(c.root, "x") })]) {
      writeActivePointer(c.root, pointer);
      const run = runLauncher(c.root, ["status"]);
      expect(run.status).toBe(78);
      expect(run.stderr).toContain("consumer_runtime_resolution_denied");
    }
  });
});

describe("issue #2117 Red: static resolution (RELDEV-001, 006)", () => {
  it.fails("CANDIDATE-U-RELDEV-001: the generated Claude and Codex configs resolve to the launcher only", async () => {
    expect(await assertStatic([CLAUDE, CODEX])).toEqual([]);
  });

  it.fails("CANDIDATE-U-RELDEV-001: one source-wired command among the generated ones is reported (not only a representative)", async () => {
    const last = mutateHook(CLAUDE, "subagent-stop", (entry) => {
      entry.args = [SOURCE_CLI, "hook", "subagent-stop"];
    });
    const findings = await assertStatic([last, CODEX]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.path).toBe(".claude/settings.json");
    expect(findings[0]?.command).toContain("src/cli.ts");
  });

  it.fails("CANDIDATE-U-RELDEV-001: a development-code path passed as an argument next to the launcher is reported", async () => {
    const withArg = mutateHook(CLAUDE, "session-log: session start", (entry) => {
      entry.args = [...(entry.args ?? []), SOURCE_CLI];
    });
    const findings = await assertStatic([withArg, CODEX]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.path).toBe(".claude/settings.json");
  });

  it.fails("CANDIDATE-U-RELDEV-001: a Codex command that runs .claude/hooks/*.ts directly is reported", async () => {
    const codex = mutateHook(CODEX, "work-guard", (entry) => {
      entry.command = "node .claude/hooks/work-guard.ts";
    });
    const findings = await assertStatic([CLAUDE, codex]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.path).toBe(".codex/hooks.json");
    expect(findings[0]?.command).toContain(".claude/hooks/work-guard.ts");
  });

  it.fails("CANDIDATE-U-RELDEV-006: the verdict does not depend on where the development code lives", async () => {
    // 設定は src/ の path に依存しないので、置き場が変わっても結果は同じ (空)。
    expect(await assertStatic([CLAUDE, CODEX])).toEqual([]);
    const moved = mutateHook(CLAUDE, "work-guard", (entry) => {
      entry.args = [`${PROJECT_DIR}/product/engine/cli.ts`, "hook", "work-guard"];
    });
    const findings = await assertStatic([moved, CODEX]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.command).toContain("product/engine/cli.ts");
  });
});

describe("issue #2117 Red: dynamic resolution with sentinels (RELDEV-002, 004, 006)", () => {
  it.fails("CANDIDATE-U-RELDEV-002: hook, guard and gate verdicts are as expected and no sentinel is loaded", async () => {
    const c = consumer();
    const result = await probe(c.root, PROBES);
    expect(result.probes.map((p) => [p.id, p.decision])).toEqual(
      PROBES.map((p) => [p.id, p.expect]),
    );
    expect(result.markerCount).toBe(0);
    // 実装の自己申告ではなく、disk 上の marker と対象 file の bytes で確かめる。
    expect(existsSync(join(c.root, MARKER))).toBe(false);
    expect(readText(c.root, c.target)).toBe(c.targetBytes);
  });

  it.fails("CANDIDATE-U-RELDEV-002: the negative control runs inside the probe (a dead sentinel invalidates the check)", async () => {
    const c = consumer();
    const result = await probe(c.root, PROBES);
    expect(result.negativeControl).toEqual({ markerWritten: true, threw: true });
  });

  it.fails("CANDIDATE-U-RELDEV-004: every verdict records the generation_id that active.json names", async () => {
    const c = consumer();
    const result = await probe(c.root, PROBES);
    expect(typeof result.activeGenerationId).toBe("string");
    expect(result.activeGenerationId).not.toBe("");
    for (const outcome of result.probes)
      expect(outcome.generation_id).toBe(result.activeGenerationId);
  });

  it.fails("CANDIDATE-U-RELDEV-006: the verdicts are the same when the development code lives under a registry path", async () => {
    const c = consumer();
    writeFile(c.root, "product/engine/cli.ts", readText(c.root, "src/cli.ts"));
    const result = await probe(c.root, PROBES);
    expect(result.probes.map((p) => p.decision)).toEqual(PROBES.map((p) => p.expect));
    expect(result.markerCount).toBe(0);
  });
});

describe("issue #2117: Claude fail-close when the launcher or the active pointer is unusable (RELDEV-005)", () => {
  const guards: GuardId[] = ["agent-guard", "work-guard"];

  function expectBlockedWithoutFallback(c: SentinelConsumer, id: GuardId, stderr: string): void {
    const run = runClaudeGuard(c.root, id);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain(stderr);
    expect(readText(c.root, c.target)).toBe(c.targetBytes);
    expect(existsSync(join(c.root, MARKER))).toBe(false);
  }

  for (const id of guards) {
    it(`CANDIDATE-U-RELDEV-005 (a): ${id} blocks with exit 2 when the launcher is absent`, () => {
      const c = consumer();
      rmSync(join(c.root, LAUNCHER_REL));
      expectBlockedWithoutFallback(c, id, "consumer_runtime_absent");
    });

    it(`CANDIDATE-U-RELDEV-005 (b): ${id} blocks with exit 2 when active.json is absent`, () => {
      expectBlockedWithoutFallback(consumer(), id, "consumer_runtime_absent");
    });

    it(`CANDIDATE-U-RELDEV-005 (b): ${id} blocks with exit 2 when active.json is broken JSON`, () => {
      const c = consumer();
      writeActivePointer(c.root, "{not json");
      expectBlockedWithoutFallback(c, id, "consumer_runtime_absent");
    });

    it.fails(`CANDIDATE-U-RELDEV-005 (b): ${id} blocks with exit 2 (not 78) when active.json lacks required fields`, () => {
      const c = consumer();
      writeActivePointer(c.root, "{}");
      expectBlockedWithoutFallback(c, id, "consumer_runtime_resolution_denied");
    });
  }
});
