import { describe, expect, it, vi } from "vitest";
import {
  laneFromEnv,
  runSessionStartRoadmapNext,
  SESSION_START_ROADMAP_NEXT_TIMEOUT_MS,
} from "../src/cli/roadmap-next.ts";
import {
  buildReport,
  invalidResult,
  type RoadmapNextResult,
  selectNext,
} from "../src/roadmap/next.ts";
import { makeInput } from "./support/roadmap-next-red-fixture.ts";

function selectedResult(): RoadmapNextResult {
  return buildReport(selectNext(makeInput([])), { fetchedAt: "x", stale: false, stalls: [] });
}

async function run(
  laneEnv: string | undefined,
  roadmapNext: (lane: string) => Promise<RoadmapNextResult>,
  timeoutMs?: number,
) {
  const out: string[] = [];
  const err: string[] = [];
  await runSessionStartRoadmapNext({
    laneEnv,
    roadmapNext,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    timeoutMs,
  });
  return { out: out.join(""), err: err.join("") };
}

describe("#2097 session start の roadmap next 配線 (L6 §8.4)", () => {
  it("CANDIDATE-U-RMNEXT-026: lane の解釈は / の前だけで、control / claude / codex 以外は undefined", () => {
    expect(laneFromEnv("claude/worker")).toBe("claude");
    expect(laneFromEnv("control")).toBe("control");
    expect(laneFromEnv("pack/x")).toBeUndefined();
    expect(laneFromEnv(undefined)).toBeUndefined();
    expect(SESSION_START_ROADMAP_NEXT_TIMEOUT_MS).toBe(10_000);
  });

  it("CANDIDATE-U-RMNEXT-026: 結果を標準出力に出し、lane を渡して 1 回だけ呼ぶ", async () => {
    const result = selectedResult();
    const next = vi.fn(async () => result);
    const r = await run("claude/worker", next);
    expect(next).toHaveBeenCalledExactlyOnceWith("claude");
    expect(r.out.length).toBeGreaterThan(0);
    expect(r.err).not.toContain("skipped");
  });

  it("CANDIDATE-U-RMNEXT-026: roadmap-invalid (終了コード 3) でも例外を投げず skipped を 1 行出す", async () => {
    const r = await run("codex", async () => invalidResult("codex"));
    expect(r.out.length).toBeGreaterThan(0);
    expect(r.err.match(/roadmap next: skipped \(exit 3\)/g)).toHaveLength(1);
  });

  it("CANDIDATE-U-RMNEXT-026: 例外でも続行し skipped を 1 行出す", async () => {
    const r = await run("claude", async () => {
      throw new Error("boom");
    });
    expect(r.out).toBe("");
    expect(r.err).toBe("roadmap next: skipped (boom)\n");
  });

  it("CANDIDATE-U-RMNEXT-026: 10 秒を超えて解決しなければ打ち切って続行する", async () => {
    vi.useFakeTimers();
    try {
      const pending = run("claude", () => new Promise<RoadmapNextResult>(() => {}));
      await vi.advanceTimersByTimeAsync(SESSION_START_ROADMAP_NEXT_TIMEOUT_MS);
      const r = await pending;
      expect(r.err).toBe("roadmap next: skipped (timeout)\n");
    } finally {
      vi.useRealTimers();
    }
  });

  it("CANDIDATE-U-RMNEXT-026: UT_TDD_LANE が未設定または lane でないときは取得を呼ばない", async () => {
    const next = vi.fn(async () => selectedResult());
    expect(await run(undefined, next)).toEqual({ out: "", err: "" });
    expect(await run("pack/x", next)).toEqual({ out: "", err: "" });
    expect(next).not.toHaveBeenCalled();
  });
});
