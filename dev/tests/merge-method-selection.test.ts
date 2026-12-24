import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createGhPrMergePorts, runPrMerge } from "../../src/feedback/review-merge-gate.ts";
import {
  head,
  now,
  openGhView,
  otherHead,
  ports,
  seedReview,
} from "./support/review-merge-gate-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

/** 契約: merge-gate-consumer.md §5.1。repo が許す合流の方式を使い、head の束縛は方式によらず保つ。 */
const mergeCommit = "c".repeat(40);

interface Scenario {
  /** `gh repo view` が返す合流の方式の許可。 */
  allowed: Record<string, boolean>;
  /** 合流の応答の失敗。null は正常応答。 */
  failure?: Error | null;
  /** 失敗の後の `gh pr view` の応答。 */
  after?: Record<string, unknown>;
  /** 合流 commit の応答。 */
  commit?: Record<string, unknown>;
}

function mergeWith(scenario: Scenario) {
  const { allowed, failure = null } = scenario;
  const after = { state: "MERGED", mergeCommit: { oid: mergeCommit }, headRefOid: head };
  const commit = { sha: mergeCommit, parents: [{ sha: otherHead }] };
  const calls: string[][] = [];
  const respond = (command: string, args: string[]): string => {
    if (command === "git") return "";
    calls.push(args);
    const [area, verb] = args;
    if (area === "repo") return JSON.stringify({ defaultBranchRef: { name: "main" }, ...allowed });
    if (area === "api") return JSON.stringify({ ...commit, ...scenario.commit });
    if (verb === "merge") {
      if (failure) throw failure;
      return "";
    }
    if (args.some((arg) => arg.startsWith("state,mergeCommit")))
      return JSON.stringify({ ...after, ...scenario.after });
    const check = { __typename: "CheckRun", name: "build", conclusion: "SUCCESS" };
    return JSON.stringify({ ...openGhView, statusCheckRollup: [check] });
  };
  const gh = createGhPrMergePorts({ execFileSync: respond as never });
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-merge-method-"));
  try {
    seedReview(root, "PASS");
    const { getPullRequest, mergePullRequest, readGateConfig, reconcileMerge } = gh;
    const result = runPrMerge({
      repoRoot: root,
      pr: 465,
      now: () => now,
      ports: { ...ports(), getPullRequest, mergePullRequest, readGateConfig, reconcileMerge },
    });
    return { result, merges: calls.filter(([area, verb]) => area === "pr" && verb === "merge") };
  } finally {
    removeTestTree(root);
  }
}

const allow = (merge: boolean, squash: boolean, rebase: boolean) => ({
  mergeCommitAllowed: merge,
  squashMergeAllowed: squash,
  rebaseMergeAllowed: rebase,
});

describe("合流の方式の選択 (L6 merge-gate-consumer §5.1)", () => {
  it.each([
    ["3 方式とも許す", allow(true, true, true), "--merge"],
    ["squash と rebase だけを許す", allow(false, true, true), "--squash"],
    ["rebase だけを許す", allow(false, false, true), "--rebase"],
    ["許可を読み取れない", {}, "--merge"],
  ])("CANDIDATE-U-MGCONS-019: %s repo では許された方式を使う", (_name, allowed, flag) => {
    const { result, merges } = mergeWith({ allowed });
    expect(result).toMatchObject({ ok: true, reason: "merge_ready" });
    expect(merges).toEqual([["pr", "merge", "465", flag, "--match-head-commit", head]]);
  });
});

describe("squash / rebase の応答失敗後の照合 (L6 merge-gate-consumer §5.1)", () => {
  const failure = Object.assign(new Error("merge timed out"), { code: "ETIMEDOUT" });
  const squash = allow(false, true, false);

  it.each([
    ["squash", squash],
    ["rebase", allow(false, false, true)],
  ])("CANDIDATE-U-MGCONS-020: %s は PR の head が承認済み head なら成功とする", (_name, allowed) => {
    const { result, merges } = mergeWith({ allowed, failure });
    expect(result).toMatchObject({ ok: true, reason: "merge_reconciled_after_gh_timeout" });
    expect(merges).toHaveLength(1);
  });

  it.each([
    ["別の head が合流した", { after: { headRefOid: otherHead } }, "approved_head_not_merged"],
    ["head を読めない", { after: { headRefOid: null } }, "approved_head_not_merged"],
    ["まだ OPEN", { after: { state: "OPEN", mergeCommit: null } }, "pr_state_OPEN"],
    ["合流 commit が一致しない", { commit: { sha: otherHead } }, "merge_commit_oid_mismatch"],
  ])("CANDIDATE-U-MGCONS-020: %s なら失敗のままにする", (_name, scenario, reason) => {
    const { result } = mergeWith({ allowed: squash, failure, ...scenario });
    expect(result).toMatchObject({ ok: false, decision: "merge_failed" });
    expect(result.reason).toContain(reason);
  });

  it("CANDIDATE-U-MGCONS-020: merge 方式は従来どおり、直接の親に承認済み head を求める", () => {
    const { result } = mergeWith({ allowed: allow(true, true, true), failure });
    expect(result.reason).toContain("approved_head_not_direct_parent");
  });
});
