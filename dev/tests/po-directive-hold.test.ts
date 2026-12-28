import type { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { evaluateHold, type HoldFacts, type HoldIssueFact } from "../../src/feedback/merge-hold.ts";
import { readGhHoldFacts } from "../../src/feedback/merge-hold-github.ts";
import { publishHoldStatus } from "../../src/feedback/merge-hold-status.ts";
import { runPrMergeCli } from "./support/po-directive-merge-fixture.ts";

// 契約: dev/docs/design/harness/L6-function-design/po-directive-tracking.md §5 (issue #3039)

interface GhIssue {
  state: string;
  labels: string[];
}

/** PR の本文と閉じる Issue、参照先の Issue から `gh` の応答を作る。 */
function ghFacts(
  view: { body: string; closing?: number[]; labels?: string[] },
  issues: Record<string, GhIssue>,
): (pr: number) => HoldFacts {
  const named = (labels: string[]) => labels.map((name) => ({ name }));
  const exec = ((_command: string, args: readonly string[]) => {
    if (args[0] === "pr") {
      return JSON.stringify({
        labels: named(view.labels ?? []),
        body: view.body,
        closingIssuesReferences: (view.closing ?? []).map((number) => ({ number })),
      });
    }
    const issue = issues[String(args[2])];
    if (issue === undefined) throw new Error(`unexpected issue ${String(args[2])}`);
    return JSON.stringify({ state: issue.state, labels: named(issue.labels) });
  }) as unknown as typeof execFileSync;
  return (pr) => readGhHoldFacts(pr, exec as never);
}

const directive: GhIssue = { state: "OPEN", labels: ["po-directive"] };

describe("po-directive の Issue を閉じる PR の deny", () => {
  it("CANDIDATE-U-PODIR-018: 閉じる参照だけを deny し、直し方を出す", async () => {
    for (const view of [{ body: "Closes #10" }, { body: "", closing: [10] }]) {
      const denied = await runPrMergeCli(ghFacts(view, { 10: directive }));
      expect(denied.merges).toBe(0);
      expect(denied.exitCode).toBe(1);
      const [verdict, fix] = denied.stdout.trimEnd().split("\n");
      expect(verdict).toMatch(/^pr merge — DENY .*reason=po_directive_closing:#10$/);
      expect(fix).toContain("Refs");
    }
    const allowed: Array<[string, Record<string, GhIssue>]> = [
      ["Refs #10", { 10: directive }],
      ["Closes #10", { 10: { ...directive, state: "CLOSED" } }],
      ["Closes #11", { 11: { state: "OPEN", labels: [] } }],
    ];
    for (const [body, issues] of allowed) {
      const result = await runPrMergeCli(ghFacts({ body }, issues));
      expect({ merges: result.merges, exitCode: result.exitCode }).toEqual({
        merges: 1,
        exitCode: 0,
      });
    }
  });

  it("CANDIDATE-U-PODIR-019: 理由を打ち切らず固定の並びで返す", () => {
    const issue = (number: number, labels: string[], closing: boolean): HoldIssueFact => ({
      number,
      state: "OPEN",
      labels,
      closing,
    });
    const facts = (issues: HoldIssueFact[], prLabels: string[] = []): HoldFacts => ({
      prLabels,
      issues,
      unreadable: [],
      labelsReadable: true,
    });
    // 証拠の有無は入力に無い。閉じる参照だけで deny する。
    expect(evaluateHold(facts([issue(10, ["po-directive"], true)])).deny).toBe(true);
    const all = [
      issue(12, ["po-directive"], true),
      issue(5, ["hold"], false),
      issue(3, ["po-directive"], true),
    ];
    expect(evaluateHold(facts(all, ["hold"])).reasons.join(",")).toBe(
      "hold_issue:#5,po_directive_closing:#3,po_directive_closing:#12,hold_pr_label",
    );
  });

  it("CANDIDATE-U-PODIR-020: 2 回の読み取りの間に閉じる参照へ変わったら failure にする", async () => {
    const read = (closing: boolean): HoldFacts => ({
      prLabels: [],
      issues: [{ number: 10, state: "OPEN", labels: [], closing }],
      unreadable: [],
      labelsReadable: true,
    });
    const run = async (reads: HoldFacts[]) => {
      let count = 0;
      const posted: Array<{ context: string; state: string; description: string }> = [];
      return publishHoldStatus({
        pr: 9,
        now: () => "2026-12-23T00:00:00.000Z",
        ports: {
          viewPullRequest: () => ({ headRefOid: "b".repeat(40), state: "OPEN" }),
          listOpenPullRequestsWithHead: () => [9],
          readHoldFacts: () => reads[Math.min(count++, reads.length - 1)] as HoldFacts,
          listCommitStatuses: () => [...posted].reverse(),
          createCommitStatus: (status) => void posted.push(status),
        },
      }).then((result) => ({ result, first: posted[0] }));
    };
    const changed = await run([read(false), read(true)]);
    expect(changed.first).toMatchObject({ state: "failure" });
    expect(changed.first?.description).toContain("hold_facts_changed");
    const same = await run([read(false)]);
    expect(same.result).toMatchObject({ state: "success", reason: "no hold" });
  });
});
