/**
 * Issue #2108: 滞留の検出の取得・キャッシュ・表示の組み立て (UTV4-FR-083、L6 §8.1)。
 * `CANDIDATE-U-STALL-018` (loadStalls) と `CANDIDATE-U-STALL-019` (c) (formatStallSection)。
 * port はフェイクで、`gh` もファイルも使わない。
 */
import { describe, expect, it } from "vitest";
import { formatStallLines } from "../src/handover/stall-detection.ts";
import {
  formatStallSection,
  loadStalls,
  STALL_CACHE_MAX_AGE_MIN,
  STALL_FETCH_TIMEOUT_MS,
  type StallCache,
  type StallGithubSnapshot,
  type StallLoadPorts,
  type StallReviewRecords,
} from "../src/handover/stall-load.ts";
import { ago, NOW, pr, receipt, request } from "./support/stall-detection-fixture.ts";

const NOW_ISO = new Date(NOW).toISOString();

/** T-61m の未応答の依頼が 1 件ある PR #301 (review-unanswered)。 */
function stalledGithub(): StallGithubSnapshot {
  return { prs: [pr()], issues: [] };
}

function stalledRecords(): StallReviewRecords {
  return { reviewRequests: [request({ requestedAt: ago(61) })], reviewReceipts: [] };
}

interface Calls {
  fetch: number[];
  writes: StallCache[];
  records: number;
}

function fakePorts(overrides: Partial<StallLoadPorts> = {}): {
  ports: StallLoadPorts;
  calls: Calls;
} {
  const calls: Calls = { fetch: [], writes: [], records: 0 };
  const ports: StallLoadPorts = {
    fetchGithub: (timeoutMs) => {
      calls.fetch.push(timeoutMs);
      return stalledGithub();
    },
    readReviewRecords: () => {
      calls.records += 1;
      return stalledRecords();
    },
    readCache: () => undefined,
    writeCache: (cache) => {
      calls.writes.push(cache);
    },
    ...overrides,
  };
  return { ports, calls };
}

function failingFetch(): StallLoadPorts["fetchGithub"] {
  return () => {
    throw new Error("gh: timed out");
  };
}

function cacheAt(min: number, sec = 0): StallCache {
  return { fetchedAt: ago(min, sec), github: stalledGithub() };
}

describe("Issue #2108: loadStalls (FR-083, L6 §8.1)", () => {
  it("CANDIDATE-U-STALL-018: a successful fetch is current and caches the input only", () => {
    const { ports, calls } = fakePorts();
    const result = loadStalls(ports, NOW);
    expect(result).toEqual({
      items: [
        expect.objectContaining({ kind: "review-unanswered", elapsedMin: 61, status: "stalled" }),
      ],
      fetchedAt: NOW_ISO,
      stale: false,
    });
    expect(calls.writes).toEqual([{ fetchedAt: NOW_ISO, github: stalledGithub() }]);
    expect(Object.keys(calls.writes[0] ?? {}).sort()).toEqual(["fetchedAt", "github"]);
  });

  it("CANDIDATE-U-STALL-018: the fetch is given the 30 second budget", () => {
    const { ports, calls } = fakePorts();
    loadStalls(ports, NOW);
    expect(STALL_FETCH_TIMEOUT_MS).toBe(30_000);
    expect(calls.fetch).toEqual([30_000]);
  });

  it("CANDIDATE-U-STALL-018: a failed fetch uses the cache, recomputed at the current time", () => {
    const { ports, calls } = fakePorts({
      fetchGithub: failingFetch(),
      readCache: () => cacheAt(20),
    });
    const result = loadStalls(ports, NOW);
    expect(result).toEqual({
      items: [expect.objectContaining({ kind: "review-unanswered", elapsedMin: 61 })],
      fetchedAt: ago(20),
      stale: true,
    });
    expect(calls.writes).toEqual([]);
    // 同じキャッシュを 10 分後の now で読むと、経過は 10 分進む (出力は固めない)。
    const later = loadStalls(ports, NOW + 10 * 60_000);
    expect("items" in later && later.items[0]?.elapsedMin).toBe(71);
  });

  it("CANDIDATE-U-STALL-018: a failed fetch without a cache is unavailable, not empty", () => {
    const { ports } = fakePorts({ fetchGithub: failingFetch() });
    expect(loadStalls(ports, NOW)).toEqual({ unavailable: true });
  });

  it("CANDIDATE-U-STALL-018: the cache is usable up to 180 minutes and no longer", () => {
    expect(STALL_CACHE_MAX_AGE_MIN).toBe(180);
    const at = (min: number, sec: number) =>
      loadStalls(
        fakePorts({ fetchGithub: failingFetch(), readCache: () => cacheAt(min, sec) }).ports,
        NOW,
      );
    expect(at(180, 0)).toEqual(expect.objectContaining({ stale: true, fetchedAt: ago(180) }));
    expect(at(180, 1)).toEqual({ unavailable: true });
  });

  it("CANDIDATE-U-STALL-018: a cache with an invalid or future fetchedAt is unavailable", () => {
    const bad = (fetchedAt: string) =>
      loadStalls(
        fakePorts({
          fetchGithub: failingFetch(),
          readCache: () => ({ fetchedAt, github: stalledGithub() }),
        }).ports,
        NOW,
      );
    expect(bad("not-a-date")).toEqual({ unavailable: true });
    expect(bad(ago(-1))).toEqual({ unavailable: true });
  });

  it("CANDIDATE-U-STALL-018: unreadable review records are unavailable and nothing is cached", () => {
    const { ports, calls } = fakePorts({
      readReviewRecords: () => {
        throw new Error("malformed receipt json");
      },
    });
    expect(loadStalls(ports, NOW)).toEqual({ unavailable: true });
    expect(calls.writes).toEqual([]);
  });

  it("CANDIDATE-U-STALL-018: a failing cache write does not change the result", () => {
    const base = loadStalls(fakePorts().ports, NOW);
    const broken = fakePorts({
      writeCache: () => {
        throw new Error("disk full");
      },
    });
    expect(loadStalls(broken.ports, NOW)).toEqual(base);
  });

  it("CANDIDATE-U-STALL-018: review records are read fresh, even with a stale GitHub cache", () => {
    const github: StallGithubSnapshot = { prs: [pr({ readyAt: ago(30) })], issues: [] };
    const cached: StallCache = { fetchedAt: ago(20), github };
    const noRequest = fakePorts({
      fetchGithub: failingFetch(),
      readCache: () => cached,
      readReviewRecords: () => ({ reviewRequests: [], reviewReceipts: [] }),
    });
    const before = loadStalls(noRequest.ports, NOW);
    expect("items" in before && before.items.map((item) => item.kind)).toEqual([
      "ready-no-request",
    ]);
    // キャッシュの後に依頼が付いた。今の記録で判定するので ready-no-request は出ない。
    const requested = fakePorts({
      fetchGithub: failingFetch(),
      readCache: () => cached,
      readReviewRecords: () => ({
        reviewRequests: [request({ requestedAt: ago(1) })],
        reviewReceipts: [receipt({ at: ago(0, 30) })],
      }),
    });
    expect(loadStalls(requested.ports, NOW)).toEqual({
      items: [],
      fetchedAt: ago(20),
      stale: true,
    });
  });

  it("CANDIDATE-U-STALL-018: never throws, even when a port returns garbage", () => {
    const garbage = fakePorts({ fetchGithub: () => undefined as unknown as StallGithubSnapshot });
    expect(loadStalls(garbage.ports, NOW)).toEqual({ unavailable: true });
    const brokenCache = fakePorts({
      fetchGithub: failingFetch(),
      readCache: () => {
        throw new Error("cache read failed");
      },
    });
    expect(loadStalls(brokenCache.ports, NOW)).toEqual({ unavailable: true });
    expect(loadStalls(fakePorts().ports, Number.NaN)).toEqual({ unavailable: true });
  });
});

describe("Issue #2108: formatStallSection (FR-083, L6 §8.1)", () => {
  const stalled = loadStalls(fakePorts().ports, NOW);
  const items = "items" in stalled ? stalled.items : [];

  it("CANDIDATE-U-STALL-019: unavailable is exactly one line and not a zero-stall line", () => {
    expect(formatStallSection({ unavailable: true })).toEqual([
      "stalls: unavailable (GitHub を読めない)",
    ]);
  });

  it("CANDIDATE-U-STALL-019: a fresh empty result says none", () => {
    expect(formatStallSection({ items: [], fetchedAt: NOW_ISO, stale: false })).toEqual([
      "stalls: none",
    ]);
  });

  it("CANDIDATE-U-STALL-019: a fresh result lists the stall lines unchanged", () => {
    expect(items).toHaveLength(1);
    expect(formatStallSection({ items, fetchedAt: NOW_ISO, stale: false })).toEqual(
      formatStallLines(items),
    );
  });

  it("CANDIDATE-U-STALL-019: a stale result starts with the snapshot time", () => {
    const header = `stalls: stale snapshot (fetchedAt=${ago(20)})`;
    expect(formatStallSection({ items, fetchedAt: ago(20), stale: true })).toEqual([
      header,
      ...formatStallLines(items),
    ]);
    expect(formatStallSection({ items: [], fetchedAt: ago(20), stale: true })).toEqual([
      header,
      "stalls: none",
    ]);
  });
});
