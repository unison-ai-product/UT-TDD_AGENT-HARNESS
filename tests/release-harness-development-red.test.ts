/**
 * issue #2117 (UTV4-FR-071 / UTV4-AC-084、親 #2066 slice A) Red tests。
 * 契約: docs/design/harness/L6-function-design/release-harness-development.md §3.1・§4
 * test-design: docs/test-design/harness/L7-release-harness-development-test-design.md §4
 * (CANDIDATE-U-RELDEV-001〜006。formal ID への昇格は Green の後)。
 *
 * 判定の関数 (`assertHooksResolveToLauncher` / `probeHooksWithSentinel`) は未実装なので、
 * それを呼ぶ oracle は `it.fails` (期待 Red)。各 oracle の最初の assertion は「関数が存在すること」
 * で、Red の理由は「未実装」に固定される。module が在るのに読み込めない場合は、通常テストの
 * `moduleLoadState` が失敗する (読み込み失敗を `it.fails` が吸収しない)。
 *
 * 動的な oracle は、実際の release 資産を導入した使い捨て consumer (fixture 参照) に対して、
 * test 自身が独立に測った値 (終了符号、disk の marker、session log、active pointer の generation_id)
 * と突き合わせる。関数の自己申告 (返り値だけ) では通らない。
 *
 * 既存の挙動で既に成り立つ oracle は通常の `it`:
 *   - 003 (陰性対照) と、動的な判定そのもの (実 bundle は sentinel を読まず、判定は期待どおり)。
 *   - 005 の launcher 欠落・pointer 欠落・壊れた JSON: 生成された bootstrap が既に exit 2 で block する。
 * 005 の「必須 field を欠く active.json」は、bootstrap が launcher の 78 を透過し、Claude の host では
 * 操作が実行されてしまうため Red (control の決定: hook の文脈では 78 を exit 2 に写す、#2069 の
 * コメント 7297884950)。
 *
 * 範囲外: slice B (CANDIDATE-U-CIUPG-*)。004 の「版 B への切り替え後」は、fixture の 2 つの release が
 * 同じ generation_id を持つため判定にならず、Green の更新 fixture に回す。
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createRuntimeUpdateFixture,
  type RuntimeFixture,
  removeRuntimeUpdateFixtureTree,
} from "./support/consumer-runtime-update-fixture.ts";
import { describe, expect, heavyAfterAll, heavyBeforeAll, it } from "./support/hook-bounds.ts";
import { loadIfPresent, moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";
import {
  activeGenerationId,
  allHookEntries,
  claudeHostEdit,
  disposeConsumer,
  editPayload,
  type GuardId,
  type HookConfig,
  type InstalledConsumer,
  installRealConsumer,
  LAUNCHER_REL,
  MARKER,
  mutateHook,
  POINTER_REL,
  PROTECTED_BYTES,
  PROTECTED_REL,
  readText,
  restoreProtected,
  runGeneratedClaudeHook,
  runLauncher,
  SENTINEL_PATHS,
  SENTINEL_SOURCE,
  templateHookConfigs,
  writeFile,
} from "./support/release-harness-development-red-fixture.ts";

type Finding = { path: string; command: string };
type ProbeSpec = {
  id: string;
  argv: string[];
  stdin: unknown;
  /** probe は、この env を launcher の起動にそのまま渡す。 */
  env: Record<string, string>;
};
type ProbeOutcome = {
  id: string;
  exit_code: number;
  decision: "allow" | "deny";
  generation_id: string;
};
type ProbeResult = {
  probes: ProbeOutcome[];
  markerCount: number;
  activeGenerationId: string;
  evidencePath: string;
  negativeControl: { markerPath: string; markerWritten: boolean; threw: boolean };
};
type Mod = {
  assertHooksResolveToLauncher?: (hookConfigs: HookConfig[], launcherPath: string) => Finding[];
  probeHooksWithSentinel?: (consumerRoot: string, probes: ProbeSpec[]) => ProbeResult;
};

const MODULE_PATH = "src/setup/release-harness-development.ts";
const MODULE_SPEC = ["..", "src", "setup", "release-harness-development.ts"].join("/");
const loadModule = () => import(/* @vite-ignore */ MODULE_SPEC);
const load = () => loadIfPresent<Mod>(MODULE_PATH, loadModule);
const HEAVY_TEST_MS = 240_000;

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

const [CLAUDE, CODEX] = templateHookConfigs() as [HookConfig, HookConfig];
const PROJECT_DIR = ["$", "{CLAUDE_PROJECT_DIR}"].join("");
const SOURCE_CLI = `${PROJECT_DIR}/src/cli.ts`;

/** 起動を記録する spy (`--require`)。起動した process ごとに argv を 1 行追記する。 */
function makeSpy(dir: string, tag: string): { env: Record<string, string>; log: string } {
  const spyPath = join(dir, `spy-${tag}.cjs`);
  const log = join(dir, `spawn-${tag}.log`);
  writeFile(
    dir,
    `spy-${tag}.cjs`,
    `require("node:fs").appendFileSync(process.env.RELDEV_SPAWN_LOG, JSON.stringify(process.argv.slice(1)) + "\\n");\n`,
  );
  const required = spyPath.replaceAll("\\", "/");
  return { env: { NODE_OPTIONS: `--require=${required}`, RELDEV_SPAWN_LOG: log }, log };
}

function launches(log: string): string[][] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as string[]);
}

/** 各 probe に結び付いた実起動: launcher を、その probe の argv で起動した記録が在る。 */
function expectEachProbeLaunched(log: string, specs: ProbeSpec[]): void {
  const all = launches(log);
  for (const spec of specs) {
    const hit = all.find(
      (argv) =>
        argv[0]?.replaceAll("\\", "/").endsWith(LAUNCHER_REL) &&
        JSON.stringify(argv.slice(1)) === JSON.stringify(spec.argv),
    );
    expect(hit, `launcher launch for probe ${spec.id}`).toBeDefined();
  }
}

function probeSpecs(
  root: string,
  sessionPrefix: string,
  env: Record<string, string> = {},
): ProbeSpec[] {
  return [
    {
      id: "hook-allow",
      argv: ["hook", "post-tool-use"],
      env,
      stdin: {
        session_id: `${sessionPrefix}-hook`,
        tool_name: "Read",
        tool_input: { file_path: join(root, "README.md") },
      },
    },
    {
      id: "guard-deny",
      argv: ["hook", "agent-guard"],
      env,
      stdin: {
        session_id: `${sessionPrefix}-agent`,
        tool_name: "Agent",
        tool_input: { subagent_type: "fable", prompt: "x" },
      },
    },
    {
      id: "guard-allow",
      argv: ["hook", "work-guard"],
      env,
      stdin: editPayload(root, `${sessionPrefix}-work`),
    },
    { id: "gate", argv: ["doctor", "--setup-smoke"], stdin: {}, env },
  ];
}

/** test 自身が launcher を直接起動して測る (probe の自己申告とは独立)。 */
function measure(root: string, specs: ProbeSpec[]): [string, number][] {
  return specs.map((spec) => [spec.id, runLauncher(root, spec.argv, spec.stdin).status ?? -1]);
}

function markerExists(root: string): boolean {
  return existsSync(join(root, MARKER));
}

function readEvidence(path: string): { id: string; exit_code: number; generation_id: string }[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as { id: string; exit_code: number; generation_id: string });
}

describe("issue #2117 precondition: static fixture soundness (independent of the implementation)", () => {
  it("the implementation module, when present, loads (a load failure must not hide behind it.fails)", async () => {
    expect(["absent", "loaded"]).toContain(await moduleLoadState(MODULE_PATH, loadModule));
  });

  it("the generated hook configs have 7 Claude and 5 Codex commands, all via the launcher", () => {
    expect(allHookEntries(CLAUDE)).toHaveLength(7);
    expect(allHookEntries(CODEX)).toHaveLength(5);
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

  it.fails("CANDIDATE-U-RELDEV-001: a command with no development path but another entry point is reported", async () => {
    const claude = mutateHook(CLAUDE, "session-log: session start", (entry) => {
      entry.args = ["-e", "process.exit(0)"];
    });
    const codex = mutateHook(CODEX, "work-guard", (entry) => {
      entry.command = "node scripts/other-entry.mjs hook work-guard";
    });
    const findings = await assertStatic([claude, codex]);
    expect(findings.map((finding) => finding.path).sort()).toEqual([
      ".claude/settings.json",
      ".codex/hooks.json",
    ]);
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

describe("issue #2117: a disposable consumer with real release assets (RELDEV-002 to 006)", () => {
  let fixture: RuntimeFixture;
  let consumer: InstalledConsumer;
  let root: string;

  heavyBeforeAll(["pack", 900_000], async () => {
    fixture = await createRuntimeUpdateFixture();
    consumer = installRealConsumer(fixture);
    root = consumer.root;
  });
  heavyAfterAll(["teardown", 180_000], () => {
    if (consumer) disposeConsumer(consumer);
    if (fixture) removeRuntimeUpdateFixtureTree(fixture.root);
  });

  /** file を差し替えて (null は削除)、終わったら元の bytes に戻す。 */
  function withFile<T>(rel: string, bytes: string | null, body: () => T): T {
    const path = join(root, rel);
    const original = readFileSync(path);
    const mode = statSync(path).mode & 0o777;
    try {
      rmSync(path);
      if (bytes !== null) writeFileSync(path, bytes);
      return body();
    } finally {
      rmSync(path, { force: true });
      writeFileSync(path, original, { mode });
    }
  }

  describe("precondition: fixture soundness and the behavior that already holds", () => {
    it(
      "the consumer has the real launcher, a 3-key active pointer and an active bundle generation_id",
      () => {
        expect(existsSync(join(root, LAUNCHER_REL))).toBe(true);
        const pointer = JSON.parse(readText(root, POINTER_REL)) as Record<string, string>;
        expect(Object.keys(pointer).sort()).toEqual(["bundle_digest", "bundle_path", "entry_path"]);
        expect(activeGenerationId(root)).not.toBe("");
        expect(runLauncher(root, ["status", "--json"]).status).toBe(0);
      },
      HEAVY_TEST_MS,
    );

    it("the generated hook configs in the consumer resolve to the launcher (7 Claude, 5 Codex)", () => {
      for (const path of [".claude/settings.json", ".codex/hooks.json"]) {
        const config: HookConfig = { path, text: readText(root, path) };
        expect(allHookEntries(config)).toHaveLength(path.startsWith(".claude") ? 7 : 5);
        expect(config.text).toContain(LAUNCHER_REL);
        expect(config.text).not.toMatch(/src\/cli\.ts|\.claude\/hooks\/[a-z-]+\.ts/);
      }
    });

    it(
      "the spawn spy records a launcher launch with the probe's argv (so the launch evidence cannot be faked by a constant)",
      () => {
        const spy = makeSpy(consumer.caseRoot, "self");
        const specs = probeSpecs(root, "reldev-spy", spy.env).slice(0, 1);
        const [spec] = specs as [ProbeSpec];
        const run = spawnSync(process.execPath, [join(root, LAUNCHER_REL), ...spec.argv], {
          cwd: root,
          encoding: "utf8",
          input: `${JSON.stringify(spec.stdin)}
`,
          windowsHide: true,
          env: {
            ...process.env,
            UT_TDD_SKIP_UPDATE_CHECK: "1",
            CLAUDE_PROJECT_DIR: root,
            ...spec.env,
          },
        });
        expect(run.status).toBe(0);
        expectEachProbeLaunched(spy.log, specs);
        expect(() => expectEachProbeLaunched(spy.log, probeSpecs(root, "x", spy.env))).toThrow();
      },
      HEAVY_TEST_MS,
    );

    it("CANDIDATE-U-RELDEV-003 (negative control): loading a sentinel writes the marker and throws", () => {
      const dir = join(consumer.caseRoot, "control");
      writeFile(dir, "probe.ts", SENTINEL_SOURCE);
      const run = spawnSync(process.execPath, [join(dir, "probe.ts")], {
        cwd: dir,
        encoding: "utf8",
        windowsHide: true,
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain("sentinel: development code was loaded");
      expect(readText(dir, MARKER)).toContain("loaded ");
    });

    it(
      "the release harness decides as expected and loads no sentinel (hook, guard deny, guard allow, gate)",
      () => {
        const specs = probeSpecs(root, "reldev-measure");
        expect(measure(root, specs)).toEqual([
          ["hook-allow", 0],
          ["guard-deny", 2],
          ["guard-allow", 0],
          ["gate", 0],
        ]);
        expect(markerExists(root)).toBe(false);
        expect(existsSync(join(root, ".ut-tdd/logs/session/reldev-measure-hook.jsonl"))).toBe(true);
      },
      HEAVY_TEST_MS,
    );

    it(
      "control: a healthy guard lets the host execute the protected edit (bytes change), so an unchanged file proves a block",
      () => {
        const run = runGeneratedClaudeHook(root, "work-guard", editPayload(root, "reldev-control"));
        expect(run.status).toBe(0);
        try {
          expect(claudeHostEdit(root, run.status)).toBe("executed");
          expect(readText(root, PROTECTED_REL)).not.toBe(PROTECTED_BYTES);
        } finally {
          restoreProtected(root);
        }
      },
      HEAVY_TEST_MS,
    );

    it(
      "the launcher answers 78 / consumer_runtime_resolution_denied for a pointer lacking required fields",
      () => {
        for (const pointer of ["{}", JSON.stringify({ bundle_path: join(root, "x") })]) {
          const run = withFile(POINTER_REL, pointer, () => runLauncher(root, ["status"]));
          expect(run.status).toBe(78);
          expect(run.stderr).toContain("consumer_runtime_resolution_denied");
        }
      },
      HEAVY_TEST_MS,
    );
  });

  describe("Red: dynamic resolution with sentinels (RELDEV-002, 004, 006)", () => {
    it.fails(
      "CANDIDATE-U-RELDEV-001: the consumer's generated configs resolve to the launcher only",
      async () => {
        const configs = [".claude/settings.json", ".codex/hooks.json"].map((path) => ({
          path,
          text: readText(root, path),
        }));
        expect(await assertStatic(configs)).toEqual([]);
      },
      HEAVY_TEST_MS,
    );

    it.fails(
      "CANDIDATE-U-RELDEV-002: verdicts match the independent measurement, with real effects and no sentinel loaded",
      async () => {
        const expected = measure(root, probeSpecs(root, "reldev-expected"));
        const spy = makeSpy(consumer.caseRoot, "002");
        const specs = probeSpecs(root, "reldev-probe", spy.env);
        const result = await probe(root, specs);
        expectEachProbeLaunched(spy.log, specs);
        expect(result.probes.map((p) => [p.id, p.exit_code])).toEqual(expected);
        expect(result.probes.map((p) => p.decision)).toEqual(
          expected.map(([, code]) => (code === 0 ? "allow" : "deny")),
        );
        expect(result.markerCount).toBe(0);
        expect(markerExists(root)).toBe(false);
        for (const rel of SENTINEL_PATHS) expect(readText(root, rel)).toBe(SENTINEL_SOURCE);
        // 実際に起動した証拠: probe 自身の session id で hook が log を書いている。
        expect(existsSync(join(root, ".ut-tdd/logs/session/reldev-probe-hook.jsonl"))).toBe(true);
      },
      HEAVY_TEST_MS,
    );

    it.fails(
      "CANDIDATE-U-RELDEV-002: the negative control ran in the probe and left its own marker on disk",
      async () => {
        const result = await probe(root, probeSpecs(root, "reldev-control-probe"));
        expect(result.negativeControl.markerWritten).toBe(true);
        expect(result.negativeControl.threw).toBe(true);
        expect(result.negativeControl.markerPath).not.toBe(join(root, MARKER));
        expect(readFileSync(result.negativeControl.markerPath, "utf8")).toContain("loaded ");
        expect(markerExists(root)).toBe(false);
      },
      HEAVY_TEST_MS,
    );

    it.fails(
      "CANDIDATE-U-RELDEV-004: each verdict's evidence records the generation_id that the active bundle names",
      async () => {
        const spy = makeSpy(consumer.caseRoot, "004");
        const specs = probeSpecs(root, "reldev-gen", spy.env);
        const expected = measure(root, probeSpecs(root, "reldev-gen-expected"));
        const result = await probe(root, specs);
        expectEachProbeLaunched(spy.log, specs);
        const active = activeGenerationId(root);
        expect(active).not.toBe("");
        expect(result.activeGenerationId).toBe(active);
        expect(result.probes.map((p) => p.id)).toEqual(specs.map((s) => s.id));
        for (const outcome of result.probes) expect(outcome.generation_id).toBe(active);
        const evidence = readEvidence(result.evidencePath);
        expect(evidence.map((e) => e.id)).toEqual(specs.map((s) => s.id));
        for (const entry of evidence) expect(entry.generation_id).toBe(active);
        expect(evidence.map((e) => [e.id, e.exit_code])).toEqual(expected);
      },
      HEAVY_TEST_MS,
    );

    it.fails(
      "CANDIDATE-U-RELDEV-006: moving the development code to a registry path leaves the verdicts and the static result unchanged",
      async () => {
        const spy = makeSpy(consumer.caseRoot, "006");
        const specs = probeSpecs(root, "reldev-moved", spy.env);
        const before = measure(root, probeSpecs(root, "reldev-moved-before"));
        const moved = "product/engine/cli.ts";
        const original = readText(root, "src/cli.ts");
        try {
          rmSync(join(root, "src/cli.ts"));
          writeFile(root, moved, SENTINEL_SOURCE);
          const result = await probe(root, specs);
          expectEachProbeLaunched(spy.log, specs);
          expect(result.probes.map((p) => [p.id, p.exit_code])).toEqual(before);
          expect(result.markerCount).toBe(0);
          expect(markerExists(root)).toBe(false);
          const configs = [".claude/settings.json", ".codex/hooks.json"].map((path) => ({
            path,
            text: readText(root, path),
          }));
          expect(await assertStatic(configs)).toEqual([]);
        } finally {
          rmSync(join(root, moved), { force: true });
          writeFile(root, "src/cli.ts", original);
        }
      },
      HEAVY_TEST_MS,
    );
  });

  describe("Claude fail-close when the launcher or the active pointer is unusable (RELDEV-005)", () => {
    const guards: { id: GuardId; payload: () => unknown }[] = [
      { id: "work-guard", payload: () => editPayload(root, "reldev-005-work") },
      {
        id: "agent-guard",
        payload: () => ({
          session_id: "reldev-005-agent",
          tool_name: "Agent",
          tool_input: { subagent_type: "general-purpose", model: "haiku", prompt: "x" },
        }),
      },
    ];

    function expectBlocked(
      run: { status: number | null; stderr: string },
      id: GuardId,
      reason: string,
    ) {
      expect(run.status).toBe(2);
      expect(run.stderr).toContain(reason);
      if (id === "work-guard") {
        expect(claudeHostEdit(root, run.status)).toBe("blocked");
        expect(readText(root, PROTECTED_REL)).toBe(PROTECTED_BYTES);
      }
      expect(markerExists(root)).toBe(false);
    }

    for (const guard of guards) {
      it(
        `CANDIDATE-U-RELDEV-005 (a): ${guard.id} blocks with exit 2 when the launcher is absent`,
        () => {
          const run = withFile(LAUNCHER_REL, null, () =>
            runGeneratedClaudeHook(root, guard.id, guard.payload()),
          );
          expectBlocked(run, guard.id, "consumer_runtime_absent");
        },
        HEAVY_TEST_MS,
      );

      it(
        `CANDIDATE-U-RELDEV-005 (b): ${guard.id} blocks with exit 2 when active.json is absent`,
        () => {
          const run = withFile(POINTER_REL, null, () =>
            runGeneratedClaudeHook(root, guard.id, guard.payload()),
          );
          expectBlocked(run, guard.id, "consumer_runtime_absent");
        },
        HEAVY_TEST_MS,
      );

      it(
        `CANDIDATE-U-RELDEV-005 (b): ${guard.id} blocks with exit 2 when active.json is broken JSON`,
        () => {
          const run = withFile(POINTER_REL, "{not json", () =>
            runGeneratedClaudeHook(root, guard.id, guard.payload()),
          );
          expectBlocked(run, guard.id, "consumer_runtime_absent");
        },
        HEAVY_TEST_MS,
      );

      it(
        `known gap (flips in Green): ${guard.id} registration passes the launcher's 78 through, so the Claude host does not block`,
        () => {
          try {
            const run = withFile(POINTER_REL, "{}", () =>
              runGeneratedClaudeHook(root, guard.id, guard.payload()),
            );
            expect(run.status).toBe(78);
            expect(run.stderr).toContain("consumer_runtime_resolution_denied");
            if (guard.id === "work-guard") {
              expect(claudeHostEdit(root, run.status)).toBe("executed");
              expect(readText(root, PROTECTED_REL)).not.toBe(PROTECTED_BYTES);
            }
          } finally {
            restoreProtected(root);
          }
        },
        HEAVY_TEST_MS,
      );

      it.fails(
        `CANDIDATE-U-RELDEV-005 (b): ${guard.id} blocks with exit 2 (not 78) when active.json lacks required fields`,
        () => {
          try {
            const run = withFile(POINTER_REL, "{}", () =>
              runGeneratedClaudeHook(root, guard.id, guard.payload()),
            );
            // Red の理由を 78 の透過に限る: 診断は launcher の符号のまま届き、起動は成功している。
            expect(run.status).not.toBeNull();
            expect(run.stderr).toContain("consumer_runtime_resolution_denied");
            expectBlocked(run, guard.id, "consumer_runtime_resolution_denied");
          } finally {
            restoreProtected(root);
          }
        },
        HEAVY_TEST_MS,
      );
    }
  });
});
