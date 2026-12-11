import type { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { buildReleasePublicationPlan } from "../src/github/ops-guard.ts";
import { checkPackMergeGate, evaluatePackMergeGate } from "../src/github/pack-merge-gate.ts";

const MERGE = "a".repeat(40);
const HEAD = "b".repeat(40);
const OTHER = "c".repeat(40);
const TAG_OBJ = "d".repeat(40);
const REPO = "owner/pack";
const TAG = "v0.2.0-canary.16";

const goodFacts = {
  pr: 45,
  tag: TAG,
  prState: "MERGED",
  baseRef: "main",
  headSha: HEAD,
  mergeSha: MERGE,
  tagTargetSha: MERGE,
  mergeOnMain: true,
};

interface World {
  state?: string;
  base?: string;
  merge?: string | null;
  tagObject?: { type: string; sha: string };
  annotatedTarget?: string;
  compare?: string;
  failOn?: string;
}

function fakeGh(w: World): typeof execFileSync {
  const calls: string[] = [];
  const fake = (_cmd: string, args: readonly string[]): string => {
    const joined = args.join(" ");
    calls.push(joined);
    if (w.failOn !== undefined && joined.includes(w.failOn)) throw new Error("gh failed");
    if (args[0] === "pr") {
      return JSON.stringify({
        state: w.state ?? "MERGED",
        baseRefName: w.base ?? "main",
        headRefOid: HEAD,
        mergeCommit: w.merge === null ? null : { oid: w.merge ?? MERGE },
      });
    }
    if (joined.includes("/git/ref/tags/")) {
      return JSON.stringify({ object: w.tagObject ?? { type: "commit", sha: MERGE } });
    }
    if (joined.includes("/git/tags/")) {
      return JSON.stringify({ object: { type: "commit", sha: w.annotatedTarget ?? MERGE } });
    }
    if (joined.includes("/compare/")) return JSON.stringify({ status: w.compare ?? "behind" });
    throw new Error(`unexpected gh call ${joined}`);
  };
  return Object.assign(fake, { calls }) as unknown as typeof execFileSync;
}

describe("CANDIDATE-U-HPR-038 pack merge gate (pure)", () => {
  it("passes a merged PR whose tag points at the merge commit and records evidence", () => {
    expect(evaluatePackMergeGate(goodFacts)).toEqual({
      ok: true,
      evidence: { pr: 45, tag: TAG, mergeSha: MERGE, headSha: HEAD, tagTargetSha: MERGE },
    });
  });

  it("rejects an unmerged PR", () => {
    for (const prState of ["OPEN", "CLOSED"]) {
      const d = evaluatePackMergeGate({ ...goodFacts, prState });
      expect(d).toMatchObject({ ok: false, reason: "pr_not_merged" });
    }
  });

  it("rejects a tag that points at the PR head instead of the merge result", () => {
    const d = evaluatePackMergeGate({ ...goodFacts, tagTargetSha: HEAD });
    expect(d).toMatchObject({ ok: false, reason: "tag_points_at_pr_head" });
    expect(d.evidence.tagTargetSha).toBe(HEAD);
  });

  it("rejects each missing or mismatching axis, one at a time", () => {
    const cases: Array<[Partial<typeof goodFacts>, string]> = [
      [{ baseRef: "develop" }, "base_not_main"],
      [{ mergeSha: undefined }, "merge_sha_invalid"],
      [{ mergeSha: "xyz" }, "merge_sha_invalid"],
      [{ tagTargetSha: undefined }, "tag_unresolved"],
      [{ tagTargetSha: OTHER }, "tag_not_merge_commit"],
      [{ mergeOnMain: false }, "merge_not_on_main"],
      [{ mergeOnMain: undefined }, "merge_not_on_main"],
      [{ prState: undefined }, "facts_unavailable"],
      [{ pr: 0 }, "facts_unavailable"],
    ];
    for (const [patch, reason] of cases) {
      expect(evaluatePackMergeGate({ ...goodFacts, ...patch })).toMatchObject({
        ok: false,
        reason,
      });
    }
  });

  it("reports the first failing reason in a fixed order when several fail", () => {
    const d = evaluatePackMergeGate({ ...goodFacts, prState: "OPEN", tagTargetSha: HEAD });
    expect(d).toMatchObject({ ok: false, reason: "pr_not_merged" });
  });
});

describe("CANDIDATE-U-HPR-038 pack merge gate (gh adapter)", () => {
  const input = { repo: REPO, pr: 45, tag: TAG };

  it("passes merged PR with tag at merge commit, also for an annotated tag", () => {
    expect(checkPackMergeGate(input, fakeGh({}))).toMatchObject({ ok: true });
    const annotated = fakeGh({ tagObject: { type: "tag", sha: TAG_OBJ } });
    expect(checkPackMergeGate(input, annotated)).toMatchObject({ ok: true });
  });

  it("fails for an unmerged PR and for a tag at the PR head", () => {
    expect(checkPackMergeGate(input, fakeGh({ state: "OPEN", merge: null }))).toMatchObject({
      ok: false,
      reason: "pr_not_merged",
    });
    expect(
      checkPackMergeGate(input, fakeGh({ tagObject: { type: "commit", sha: HEAD } })),
    ).toMatchObject({ ok: false, reason: "tag_points_at_pr_head" });
    expect(
      checkPackMergeGate(
        input,
        fakeGh({ tagObject: { type: "tag", sha: TAG_OBJ }, annotatedTarget: HEAD }),
      ),
    ).toMatchObject({ ok: false, reason: "tag_points_at_pr_head" });
  });

  it("fails when the merge commit is not reachable from main", () => {
    expect(checkPackMergeGate(input, fakeGh({ compare: "diverged" }))).toMatchObject({
      ok: false,
      reason: "merge_not_on_main",
    });
  });

  it("fails closed on every gh lookup failure and on invalid JSON", () => {
    for (const failOn of ["pr view", "/git/ref/tags/", "/compare/"]) {
      expect(checkPackMergeGate(input, fakeGh({ failOn }))).toMatchObject({
        ok: false,
        reason: "facts_unavailable",
      });
    }
    const garbage = (() => "not json") as unknown as typeof execFileSync;
    expect(checkPackMergeGate(input, garbage)).toMatchObject({
      ok: false,
      reason: "facts_unavailable",
    });
  });
});

describe("CANDIDATE-U-HPR-038 publish plan wiring", () => {
  it("places the merge gate before gh release create", () => {
    const plan = buildReleasePublicationPlan({ tag: "v0.2.0-canary.16", repo: REPO, packPr: "45" });
    const gate = plan.commands.findIndex((c) => c.includes("distribution pack-merge-gate"));
    const release = plan.commands.findIndex((c) => c.startsWith("gh release create"));
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(release);
    expect(plan.commands[gate]).toBe(
      `node src/cli.ts distribution pack-merge-gate --repo ${REPO} --pr 45 --tag v0.2.0-canary.16`,
    );
  });
});
