/**
 * Issue #2108: session start の digest への滞留の節 (UTV4-FR-083、L6 §9-3)。
 * `CANDIDATE-U-STALL-023`。`:memory:` の DB と注入した結果だけを使い、`gh` は呼ばない。
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  EXTERNAL_OBSERVATIONS_NOT_CHECKED,
  renderSessionStartDigest,
  selectSessionStartDigest,
} from "../src/handover/session-start-digest.ts";
import { formatStallSection, type StallLoadResult } from "../src/handover/stall-load.ts";
import { type HarnessDb, openHarnessDb } from "../src/state-db/index.ts";
import { migrate } from "../src/state-db/migration.ts";

const opened: HarnessDb[] = [];

function db(): HarnessDb {
  const value = openHarnessDb(":memory:");
  migrate(value);
  opened.push(value);
  return value;
}

afterEach(() => {
  for (const database of opened.splice(0)) database.close();
});

const STALLED: StallLoadResult = {
  items: [
    {
      kind: "review-unanswered",
      subject: { type: "pr", number: 301 },
      lane: "codex",
      startedAt: "2026-11-30T10:59:00.000Z",
      elapsedMin: 61,
      thresholdMin: 60,
      status: "stalled",
    },
  ],
  fetchedAt: "2026-11-30T12:00:00.000Z",
  stale: false,
};

const BACKSTOP = { ok: true, detections: [], pagesScanned: 1 };

describe("Issue #2108: stall section of the session-start digest (FR-083)", () => {
  it("CANDIDATE-U-STALL-023: the stall lines follow the post-merge backstop line", () => {
    const digest = selectSessionStartDigest(db(), [], {
      postMergeBackstop: BACKSTOP,
      stalls: STALLED,
    });
    const lines = renderSessionStartDigest(digest).split("\n");
    const backstop = lines.findIndex((line) => line.startsWith("  post-merge backstop:"));
    expect(backstop).toBeGreaterThan(0);
    const expected = formatStallSection(STALLED).map((line) => `  ${line}`);
    expect(lines.slice(backstop + 1, backstop + 1 + expected.length)).toEqual(expected);
    expect(expected[0]).toContain("review-unanswered PR #301 lane=codex 61m");
    // 節の中身は formatStallSection の出力そのもの (digest に検出の規則を持たせない)。
    expect(lines.filter((line) => line.includes("review-unanswered"))).toEqual(expected);
  });

  it("CANDIDATE-U-STALL-023: unavailable and stale results are rendered by the same function", () => {
    for (const stalls of [
      { unavailable: true } satisfies StallLoadResult,
      { ...STALLED, stale: true, fetchedAt: "2026-11-30T11:40:00.000Z" } satisfies StallLoadResult,
    ]) {
      const digest = selectSessionStartDigest(db(), [], { postMergeBackstop: BACKSTOP, stalls });
      const text = renderSessionStartDigest(digest);
      for (const line of formatStallSection(stalls)) expect(text).toContain(`  ${line}\n`);
    }
  });

  it("CANDIDATE-U-STALL-023: not_checked marks the stalls as unobserved and shows no stall line", () => {
    expect(EXTERNAL_OBSERVATIONS_NOT_CHECKED).toContain("  stalls: not checked");
    const digest = selectSessionStartDigest(db(), [], {
      externalObservationsStatus: "not_checked",
    });
    expect(digest.stalls).toBeUndefined();
    const text = renderSessionStartDigest(digest);
    expect(text).toContain("  stalls: not checked\n");
    expect(text).not.toContain("stalls: none");
    expect(text).not.toContain("stalls: unavailable");
  });

  it("CANDIDATE-U-STALL-023: an injected result is kept in the digest", () => {
    const digest = selectSessionStartDigest(db(), [], {
      postMergeBackstop: BACKSTOP,
      stalls: STALLED,
    });
    expect(digest.stalls).toEqual(STALLED);
  });

  it("CANDIDATE-U-STALL-023: an in-memory DB without a result does not fetch and shows no section", () => {
    const digest = selectSessionStartDigest(db(), [], { postMergeBackstop: BACKSTOP });
    expect(digest.stalls).toBeUndefined();
    expect(renderSessionStartDigest(digest)).not.toContain("stalls:");
  });
});
