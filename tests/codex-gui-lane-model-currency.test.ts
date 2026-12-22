import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analyzeCodexHookAdapter } from "../src/lint/codex-hook-adapter.ts";
import { evaluateAgentGuard } from "../src/runtime/agent-guard.ts";
import type { GuiCodexModelPorts } from "../src/runtime/codex-model/gui-lookup.ts";
import {
  buildCodexLaneNotice,
  isCodexGuiRootTranscript,
  runCodexLaneNotice,
} from "../src/runtime/codex-model/lane-notice.ts";
import { resolveGuiCodexCommand } from "../src/runtime/codex-model/node-ports.ts";
import { createCodexModelRecordStore } from "../src/runtime/codex-model/record-store.ts";
import type { CodexModelResolution } from "../src/runtime/codex-model/resolution.ts";
import {
  CODEX_SPAWN_CHECK_LIMIT_MS,
  checkCodexSpawn,
} from "../src/runtime/codex-model/spawn-check.ts";
import { BUILTIN_GITHUB_TEMPLATES } from "../src/setup/templates.ts";
import type { CodexModelSeries } from "../src/shared/codex-model-series.ts";
import {
  bundledOutput,
  type CodexSandbox,
  createCodexSandbox,
  DAY_MS,
  HOUR_MS,
  LIST_A,
  LIST_B,
  memoryPorts,
  NOW,
  type RecordTable,
  recordOf,
  refreshedOutput,
} from "./support/codex-model-fixture.ts";
import { ensureTrackedProjectIdentity } from "./support/project-identity-fixture.ts";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const MATCHER = "collaborationspawn_agent|spawn_agent|spawn_agents_on_csv";
const LATEST: Readonly<Record<CodexModelSeries, string>> = {
  astra: "gpt-6.3-astra",
  sol: "gpt-6.2-sol",
  terra: "gpt-6.1-terra",
  luna: "gpt-6-luna",
};
const freshRecords = (ageMs = 0): RecordTable => ({
  astra: recordOf(LATEST.astra, ageMs),
  sol: recordOf(LATEST.sol, ageMs),
  terra: recordOf(LATEST.terra, ageMs),
  luna: recordOf(LATEST.luna, ageMs),
});
const resolved = (overrides: Partial<Record<CodexModelSeries, string>> = {}) =>
  Object.entries({ ...LATEST, ...overrides }).map(
    ([series, model]): CodexModelResolution => ({
      ok: true,
      series: series as CodexModelSeries,
      model,
      source: "refreshed",
      resolvedAt: NOW.toISOString(),
    }),
  );

/** GUI に同梱の engine 0.179.0 が渡す形 (L6 §2.2)。値は作り直したもの。 */
const spawnInput = (model?: string, effort?: string) => ({
  session_id: "00000000-0000-7000-8000-000000000001",
  hook_event_name: "PreToolUse",
  model: "gpt-6.3-astra",
  tool_name: "collaborationspawn_agent",
  tool_input: {
    task_name: "fixture",
    fork_turns: "none",
    message: "gAAAAABfixture-encrypted",
    ...(model === undefined ? {} : { model }),
    ...(effort === undefined ? {} : { reasoning_effort: effort }),
  },
});

const check = (model: string | undefined, ports: GuiCodexModelPorts) =>
  checkCodexSpawn(model === undefined ? {} : { model }, () => ports);

const temporary: string[] = [];
const temporaryDirectory = (): string => {
  const path = mkdtempSync(join(tmpdir(), "codex-lane-"));
  temporary.push(path);
  return path;
};
afterAll(() => {
  for (const path of temporary) rmSync(path, { recursive: true, force: true });
});

const sessionMeta = (payload: Record<string, unknown>): string =>
  `${JSON.stringify({ type: "session_meta", payload })}\n`;
const GUI_ROOT = { originator: "codex_vscode", source: "vscode", thread_source: "user" };
const turnContext = (effort: string): string =>
  `${JSON.stringify({ type: "turn_context", payload: { model: "gpt-6.3-astra", effort } })}\n`;

describe("Codex GUI lane の subagent の検査 (Issue #2939)", () => {
  it("CANDIDATE-U-CXGUI-001: matcher は実際の tool_name に一致する", () => {
    const own = readFileSync(join(REPO, ".codex", "hooks.json"), "utf8");
    const mirror = readFileSync(join(REPO, "docs/templates/adapter/.codex/hooks.json"), "utf8");
    for (const text of [own, mirror, BUILTIN_GITHUB_TEMPLATES["adapter/.codex/hooks.json"] ?? ""]) {
      const hooks = (JSON.parse(text) as { hooks: { PreToolUse: Array<{ matcher: string }> } })
        .hooks;
      expect(hooks.PreToolUse.map((entry) => entry.matcher)).toContain(MATCHER);
      for (const name of ["collaborationspawn_agent", "spawn_agent", "spawn_agents_on_csv"]) {
        expect(new RegExp(`^(?:${MATCHER})$`).test(name)).toBe(true);
      }
      expect(analyzeCodexHookAdapter({ codexHooksJson: text }).ok).toBe(true);
      const old = text.replace(MATCHER, "spawn_agent|spawn_agents_on_csv");
      expect(analyzeCodexHookAdapter({ codexHooksJson: old }).violations).toEqual([
        { hook: "agent-guard", reason: "missing_hook" },
      ]);
    }
    expect(own).toContain("hook user-prompt-submit");
  });

  it("CANDIDATE-U-CXGUI-004: 指定なしと未知は拒否し、指定なしには Luna の最新を返す", () => {
    const ports = memoryPorts({ gui: freshRecords() });
    for (const model of [undefined, "", "  "]) {
      const decision = check(model, ports);
      expect(decision.code).toBe(2);
      expect(decision.message).toContain(LATEST.luna);
      expect(decision.message).toContain('fork_turns: "none"');
    }
    for (const model of ["gpt-reserve", "luna", "sonnet", "gpt-6-toString"]) {
      expect(check(model, ports).code, model).toBe(2);
    }
    expect(checkCodexSpawn(null, () => ports).code).toBe(2);
    expect(ports.calls.fetch).toBe(0);
  });

  it("CANDIDATE-U-CXGUI-005: 記録より新しい ID は、一覧を 1 回だけ取得し直して決める", () => {
    const newer = "gpt-6.2-luna";
    const run = (output: Parameters<typeof memoryPorts>[0]["outputs"]) => {
      const ports = memoryPorts({ outputs: output, gui: freshRecords() });
      const decision = check(newer, ports);
      expect(ports.calls.fetch).toBe(1);
      return decision;
    };
    expect(run([refreshedOutput([{ slug: newer, visibility: "list" }, ...LIST_A])])).toEqual({
      code: 0,
    });
    const hidden = run([refreshedOutput([{ slug: newer, visibility: "hide" }, ...LIST_A])]);
    expect(hidden.code).toBe(2);
    expect(hidden.message).toContain(LATEST.luna);
    const unknown = run([undefined]);
    expect(unknown.code).toBe(0);
    expect(unknown.message).toContain("WARN");
  });

  it("CANDIDATE-U-CXGUI-007: Claude の道具と spawn_agents_on_csv の判定は変わらない", () => {
    const codexSpawn = () => {
      throw new Error("Codex の規則を Claude の道具に当ててはならない");
    };
    for (const tool_name of ["Agent", "Task", "spawn_agents_on_csv"]) {
      const run = (tool_input: Record<string, string>) =>
        evaluateAgentGuard({ tool_name, tool_input }, { allowRaw: false, codexSpawn }).code;
      expect(run({ subagent_type: "Explore", model: "sonnet" })).toBe(0);
      expect(run({ subagent_type: "Explore" })).toBe(2);
      expect(run({ subagent_type: "custom", model: "sonnet" })).toBe(2);
      expect(run({ subagent_type: "Explore", model: "fable" })).toBe(2);
      expect(run({ subagent_type: "Explore", model: LATEST.luna })).toBe(2);
    }
    for (const tool_name of ["collaborationspawn_agent", "spawn_agent"]) {
      const input = { tool_name, tool_input: { model: LATEST.luna } };
      expect(evaluateAgentGuard(input, { allowRaw: false }).code).toBe(2);
      expect(
        evaluateAgentGuard(input, { allowRaw: false, codexSpawn: () => ({ code: 0 }) }).code,
      ).toBe(0);
      expect(
        evaluateAgentGuard(input, {
          allowRaw: true,
          codexSpawn: () => ({ code: 2, message: "x" }),
        }),
      ).toMatchObject({ code: 0, bypassed: true });
    }
  });

  it("CANDIDATE-U-CXGUI-014: 系列の削除・提供終了・期限切れは、理由と直し方を返して拒否する", () => {
    const past = new Date(NOW.getTime() - 1).toISOString();
    const deniedWith = (reason: string, ports: GuiCodexModelPorts, remedy: string) => {
      for (const model of [LATEST.luna, "gpt-5.6-luna"]) {
        const decision = check(model, ports);
        expect(decision.code, `${reason}/${model}`).toBe(2);
        expect(decision.message).toContain(reason);
        expect(decision.message).toContain(remedy);
      }
    };
    const removed = memoryPorts({
      outputs: [refreshedOutput(LIST_A.filter((entry) => !entry.slug.endsWith("-luna")))],
      gui: { luna: recordOf(LATEST.luna, 2 * HOUR_MS) },
    });
    // 1 回目は最新の一覧、2 回目以降は取得できない状態になる。
    deniedWith("codex_model_series_not_listed", removed, "control lane");
    deniedWith("codex_model_series_not_listed", removed, "役割の割当");
    deniedWith(
      "codex_model_latest_unavailable",
      memoryPorts({ gui: { luna: recordOf(LATEST.luna, 0, past) } }),
      "取得し直せれば",
    );
    deniedWith(
      "codex_model_record_expired",
      memoryPorts({ gui: { luna: recordOf(LATEST.luna, 7 * DAY_MS + 1) } }),
      "ログイン",
    );
  });

  it("CANDIDATE-U-CXGUI-016: CLI の記録・汚染・例外・時間切れ", () => {
    // (a) GUI の記録が無いときだけ CLI の記録と比べ、GUI の記録としては保存しない。
    const fromCli = memoryPorts({ cli: { luna: recordOf(LATEST.luna, DAY_MS) } });
    expect(check(LATEST.luna, fromCli)).toMatchObject({ code: 0 });
    expect(check(LATEST.luna, fromCli).message).toContain("24 時間前");
    expect(check("gpt-5.6-luna", fromCli).code).toBe(2);
    expect(fromCli.gui).toEqual({});
    // (b) 両方あるなら GUI を使う。
    const both = memoryPorts({
      gui: { luna: recordOf(LATEST.luna, DAY_MS) },
      cli: { luna: recordOf("gpt-7-luna", 0) },
    });
    expect(check(LATEST.luna, both).code).toBe(0);
    // (c) 指定された ID は記録を変えない。
    const polluted = memoryPorts({ gui: freshRecords(DAY_MS) });
    const before = structuredClone(polluted.gui);
    check("gpt-9-luna", polluted);
    expect(polluted.gui).toEqual(before);
    expect(check(LATEST.luna, polluted).code).toBe(0);
    // (d) 記録の読み取りの例外は「記録なし」。比べるものが無ければ拒否する。
    const throwing = {
      ...memoryPorts({}),
      readRecord: () => {
        throw new Error("EIO");
      },
    };
    expect(check(LATEST.luna, throwing).code).toBe(2);
    expect(
      checkCodexSpawn({ model: LATEST.luna }, () => {
        throw new Error("no ports");
      }).code,
    ).toBe(2);
    // (e) 内部の制限時間は hook の 60 秒より短く、超えたら最新でも拒否する。
    let clock = NOW.getTime();
    const slow: GuiCodexModelPorts = {
      ...memoryPorts({ now: () => new Date(clock) }),
      fetchList: () => {
        clock += CODEX_SPAWN_CHECK_LIMIT_MS + 1;
        return refreshedOutput(LIST_A, new Date(clock));
      },
    };
    expect(CODEX_SPAWN_CHECK_LIMIT_MS).toBeLessThan(60_000);
    expect(check(LATEST.luna, slow).code).toBe(2);
  });
});

describe("Codex GUI lane への知らせ (Issue #2939)", () => {
  it("CANDIDATE-U-CXGUI-008: 旧世代と基準外の effort だけを知らせ、系列の選び方は問わない", () => {
    const notice = (model: string, effort: string) =>
      buildCodexLaneNotice({ root: { model, effort }, latest: resolved() }) ?? "";
    const older = notice("gpt-6.2-astra", "medium");
    expect(older).toContain("gpt-6.2-astra");
    expect(older).toContain("最新は gpt-6.3-astra");
    expect(older).toContain("選択欄");
    expect(older).toContain("PO に 1 回");
    const effort = notice("gpt-6.3-astra", "low");
    expect(effort).toContain("effort は low");
    expect(effort).not.toContain("古い世代");
    const clean = notice("gpt-6.3-astra", "medium");
    for (const model of Object.values(LATEST)) expect(clean).toContain(model);
    expect(clean).not.toContain("古い世代");
    expect(clean).not.toContain("PO に");
    for (const text of [older, effort, clean])
      expect(text).not.toMatch(/切り替えました|変更しました/);
  });

  it("CANDIDATE-U-CXGUI-009: 同じ内容は 1 回だけ出し、最新が変われば出し直す", () => {
    const directory = temporaryDirectory();
    const transcriptPath = join(directory, "rollout.jsonl");
    writeFileSync(transcriptPath, sessionMeta(GUI_ROOT) + turnContext("medium"), "utf8");
    const records = memoryPorts({ gui: freshRecords() });
    const prompt = () =>
      runCodexLaneNotice({
        event: "UserPromptSubmit",
        sessionId: "s1",
        transcriptPath,
        model: "gpt-6.3-astra",
        stateDir: join(directory, "state"),
        configPath: join(directory, "config.toml"),
        ports: records,
      });
    expect(prompt()).toContain("gpt-6.3-astra");
    expect(prompt()).toBe("");
    records.gui.astra = recordOf("gpt-6.4-astra");
    expect(prompt()).toContain("最新は gpt-6.4-astra");
    expect(prompt()).toBe("");
    appendFileSync(transcriptPath, turnContext("low"));
    expect(prompt()).toContain("effort は low");
  });

  it("CANDIDATE-U-CXGUI-010: 知らせは GUI の root だけに出す", () => {
    const directory = temporaryDirectory();
    const isTarget = (name: string, text: string) => {
      const path = join(directory, name);
      writeFileSync(path, text, "utf8");
      return isCodexGuiRootTranscript(path);
    };
    expect(
      isTarget("root", sessionMeta({ ...GUI_ROOT, base_instructions: "x".repeat(200_000) })),
    ).toBe(true);
    expect(isTarget("sub", sessionMeta({ ...GUI_ROOT, thread_source: "subagent" }))).toBe(false);
    expect(
      isTarget("sub-old", sessionMeta({ originator: "codex_vscode", source: { subagent: {} } })),
    ).toBe(false);
    expect(isTarget("exec", sessionMeta({ originator: "codex_exec", source: "exec" }))).toBe(false);
    expect(isTarget("claude", `${JSON.stringify({ type: "user" })}\n`)).toBe(false);
    expect(isTarget("broken", "{")).toBe(false);
    expect(isCodexGuiRootTranscript(undefined)).toBe(false);
  });
});

describe("hook の command を通した検査 (Issue #2939)", () => {
  let box: CodexSandbox;
  let engine: string;
  const recordDirectory = () => join(box.repo, ".git", "ut-tdd-runtime", "codex-models");
  const seed = (route: "gui" | "cli", series: CodexModelSeries, model: string, ageMs: number) => {
    const at = new Date(Date.now() - ageMs).toISOString();
    createCodexModelRecordStore(recordDirectory(), route).write(series, {
      model,
      retirementAt: null,
      fetchedAt: at,
      resolvedAt: at,
    });
  };
  const reset = () => {
    for (const path of [
      recordDirectory(),
      join(box.repo, ".ut-tdd", "state", "codex-lane-notice"),
      join(box.codexHome, "calls.jsonl"),
      join(box.codexHome, "models_cache.json"),
    ]) {
      rmSync(path, { recursive: true, force: true });
    }
  };
  const run = (args: string[], input: unknown) =>
    spawnSync(process.execPath, [join(REPO, "src/cli.ts"), ...args], {
      cwd: box.repo,
      env: box.env,
      input: JSON.stringify(input),
      encoding: "utf8",
      windowsHide: true,
    });
  const spawnAgent = (model?: string, effort?: string) =>
    run(["hook", "agent-guard"], spawnInput(model, effort));
  const transcript = (name: string, text: string): string => {
    const path = join(box.root, name);
    writeFileSync(path, text, "utf8");
    return path;
  };
  const lane = (sessionId: string, transcriptPath: string, model = "gpt-6.3-astra") => ({
    session_id: sessionId,
    transcript_path: transcriptPath,
    model,
  });

  beforeAll(() => {
    box = createCodexSandbox((repo) => ensureTrackedProjectIdentity(repo));
    box.installGuiEngine("26.9.1-fixture");
    engine = box.installGuiEngine("26.10.2-fixture");
  }, 120_000);
  afterAll(() => box?.dispose(), 120_000);

  it("CANDIDATE-U-CXGUI-002: 最新の Luna は effort によらず通る", () => {
    reset();
    seed("gui", "luna", LATEST.luna, 0);
    for (const effort of [undefined, "medium", "high"]) {
      const result = spawnAgent(LATEST.luna, effort);
      expect(result.status, result.stderr).toBe(0);
    }
    expect(box.calls()).toEqual([]);
  }, 120_000);

  it("CANDIDATE-U-CXGUI-003: 古い世代は、同じ系列の最新を示して拒否する", () => {
    reset();
    seed("gui", "luna", LATEST.luna, 0);
    seed("gui", "sol", LATEST.sol, 0);
    for (const [old, latest, other] of [
      ["gpt-5.6-luna", LATEST.luna, LATEST.sol],
      ["gpt-6.1-sol", LATEST.sol, LATEST.luna],
    ] as const) {
      const result = spawnAgent(old);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain(latest);
      expect(result.stderr).toContain("fork_turns");
      expect(result.stderr).not.toContain(other);
    }
  }, 120_000);

  it("CANDIDATE-U-CXGUI-006: 取得が時間切れでも、7 日以内の記録と比べて続ける", () => {
    reset();
    box.setEngine({ sleepMs: 60_000 });
    seed("gui", "luna", LATEST.luna, 3 * DAY_MS);
    const allowed = spawnAgent(LATEST.luna);
    expect(allowed.status, allowed.stderr).toBe(0);
    expect(allowed.stderr).toContain("72 時間前");
    expect(spawnAgent("gpt-5.6-luna").status).toBe(2);
  }, 180_000);

  it("CANDIDATE-U-CXGUI-013: 比べるものが無ければ、最新の ID でも拒否する", () => {
    for (const stub of [
      { exitCode: 1, refreshed: true, models: LIST_A },
      { refreshed: false, models: LIST_B },
    ]) {
      reset();
      box.setEngine(stub);
      for (const model of ["gpt-5.6-luna", LATEST.luna]) {
        const result = spawnAgent(model);
        expect(result.status).toBe(2);
        expect(result.stderr).toContain("codex_model_list_unavailable");
        expect(result.stderr).toContain("ログイン");
      }
    }
    for (const output of [undefined, bundledOutput(LIST_B)]) {
      expect(check(LATEST.luna, memoryPorts({ outputs: [output] })).code).toBe(2);
    }
    box.setEngine({ refreshed: true, models: LIST_A });
    const recovered = spawnAgent(LATEST.luna);
    expect(recovered.status, recovered.stderr).toBe(0);
  }, 180_000);

  it("CANDIDATE-U-CXGUI-012: 既定を知らせ、設定は書き換えず、最も新しい同梱の engine を使う", () => {
    reset();
    box.setEngine({ refreshed: true, models: LIST_A });
    const configPath = join(box.codexHome, "config.toml");
    const config =
      'model = "gpt-6.2-astra"\nmodel_reasoning_effort = "low"\n\n[profiles.x]\nmodel = "gpt-6.1-sol"\n';
    writeFileSync(configPath, config, "utf8");
    const path = transcript("defaults.jsonl", sessionMeta(GUI_ROOT) + turnContext("medium"));
    const started = run(["session", "start"], lane("defaults", path));
    expect(started.status, started.stderr).toBe(0);
    expect(started.stdout).toContain("新しい thread の既定のモデルは古い世代の gpt-6.2-astra");
    expect(started.stdout).toContain("新しい thread の既定の effort は low");
    expect(started.stdout).not.toContain("gpt-6.1-sol");
    expect(readFileSync(configPath, "utf8")).toBe(config);
    expect(resolveGuiCodexCommand(box.env)).toBe(engine);
    expect(box.calls()).toHaveLength(1);
    // 1 時間以内の記録があれば取得しない。
    const again = run(["session", "start"], lane("defaults-2", path));
    expect(again.stdout).toContain(LATEST.sol);
    expect(box.calls()).toHaveLength(1);
    rmSync(configPath);
  }, 180_000);

  it("CANDIDATE-U-CXGUI-011: 失敗と大きな transcript でも止まらない", () => {
    reset();
    box.setEngine({ exitCode: 1 });
    const path = transcript("failure.jsonl", sessionMeta(GUI_ROOT) + turnContext("medium"));
    const failed = run(["hook", "user-prompt-submit"], lane("failure", path));
    expect(failed.status, failed.stderr).toBe(0);
    expect(failed.stdout).toContain("最新を確かめられません");
    expect(failed.stdout).toContain("起動は拒否されることがあります");
    expect(failed.stdout).not.toMatch(/gpt-\d/);
    const absent = run(
      ["hook", "user-prompt-submit"],
      lane("absent", join(box.root, "missing.jsonl")),
    );
    expect(absent.status, absent.stderr).toBe(0);
    expect(absent.stdout).not.toContain("effort は");
    const filler = `${JSON.stringify({ type: "event_msg", payload: "x".repeat(1000) })}\n`;
    const large = transcript(
      "large.jsonl",
      sessionMeta(GUI_ROOT) + turnContext("low") + filler.repeat(10_000),
    );
    const big = run(["hook", "user-prompt-submit"], lane("large", large));
    expect(big.status, big.stderr).toBe(0);
    expect(big.stdout).toContain("[ut-tdd codex-lane]");
    expect(big.stdout).not.toContain("effort は");
  }, 180_000);

  it("CANDIDATE-U-CXGUI-015: SessionStart が 1 回の取得で 4 系列の記録を作る", () => {
    reset();
    box.setEngine({ refreshed: true, models: LIST_A });
    const path = transcript("prepare.jsonl", sessionMeta(GUI_ROOT) + turnContext("medium"));
    expect(run(["session", "start"], lane("prepare", path)).status).toBe(0);
    expect(box.calls()).toHaveLength(1);
    for (const series of Object.keys(LATEST)) {
      expect(existsSync(join(recordDirectory(), "gui", `${series}.json`)), series).toBe(true);
    }
    box.setEngine({ exitCode: 1 });
    const allowed = spawnAgent(LATEST.luna);
    expect(allowed.status, allowed.stderr).toBe(0);
    expect(box.calls()).toHaveLength(1);
  }, 180_000);

  it("CANDIDATE-U-CXGUI-015: 取得に失敗したら 5 分待ち、次の prompt で記録を作る", () => {
    const directory = temporaryDirectory();
    const transcriptPath = join(directory, "rollout.jsonl");
    mkdirSync(directory, { recursive: true });
    writeFileSync(transcriptPath, sessionMeta(GUI_ROOT) + turnContext("medium"), "utf8");
    let clock = NOW.getTime();
    const records = memoryPorts({ now: () => new Date(clock) });
    let available = false;
    let fetched = 0;
    const ports: GuiCodexModelPorts = {
      ...records,
      fetchList: () => {
        fetched += 1;
        return available ? refreshedOutput(LIST_A, new Date(clock)) : undefined;
      },
    };
    const event = (name: "SessionStart" | "UserPromptSubmit") =>
      runCodexLaneNotice({
        event: name,
        sessionId: "s1",
        transcriptPath,
        model: "gpt-6.3-astra",
        stateDir: join(directory, "state"),
        configPath: join(directory, "config.toml"),
        ports,
      });
    expect(event("SessionStart")).toContain("ログイン");
    available = true;
    clock += 5 * 60_000 - 1;
    expect(event("UserPromptSubmit")).toBe("");
    expect(fetched).toBe(1);
    clock += 1;
    expect(event("UserPromptSubmit")).toContain(LATEST.luna);
    expect(fetched).toBe(2);
    expect(Object.keys(records.gui).sort()).toEqual(["astra", "luna", "sol", "terra"]);
  });
});
