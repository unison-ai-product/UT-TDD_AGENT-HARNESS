import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { finalizeReviewPolicy, type ReviewPolicyPorts } from "../src/cli/review-policy.ts";
import type { PolicyGuardConfig } from "../src/github/policy-guard.ts";
import {
  classifyPolicyFindings,
  evaluatePolicyGate,
  type PolicyCustodyRecord,
  parsePolicyIds,
} from "../src/github/policy-guard-review.ts";
import { removeTestTree } from "./support/temp-tree.ts";

/**
 * Harness Policy Guard: 違反は merge を保留するだけで PR を close しない。重大度と回復 (issue #2556)。
 * L7: docs/test-design/harness/L7-harness-policy-guard-test-design.md (PR 2641) §4 / §6。
 * oracle: CANDIDATE-U-HPG-015 / 016 / 017 (保留・close しない) / 022 / 031〜033 / 036 / 037。
 */
const DEFAULT: PolicyGuardConfig = {
  policyPath: "docs/governance/harness-policy.md",
  idPrefix: "HP",
};
const IDS = parsePolicyIds(
  ["# Harness Policy", "### HP-001 a", "### HP-002 b", "### HP-008 c"].join("\n"),
  DEFAULT,
);
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const R1 = "1".repeat(64);
const R2 = "2".repeat(64);
const R3 = "3".repeat(64);

const VIOLATION = [
  "POLICY: VIOLATION HP-001",
  "POLICY-TEXT: 承認専用アカウントを新設する",
  "VERDICT: FLAG",
  "FINDING[correctness]: policy violation",
].join("\n");
const rebuttal = (ref: string, extra = "") =>
  `refutes: ${ref}\nPOLICY: PASS\n${extra}VERDICT: PASS\n`;

function record(overrides: Partial<PolicyCustodyRecord> & { verdictText: string }) {
  return { exactHead: HEAD, independent: true, ...overrides } satisfies PolicyCustodyRecord;
}
const gate = (custody: PolicyCustodyRecord[], headSha = HEAD) =>
  evaluatePolicyGate({
    config: DEFAULT,
    policyIds: IDS,
    headSha,
    targeted: true,
    statuses: [{ sha: headSha, context: "harness-policy", state: "success" }],
    custody,
  });

describe("違反は保留だけで close しない (CANDIDATE-U-HPG-015 / 016 / 017)", () => {
  function run(verdict: string, custody: PolicyCustodyRecord[] = []) {
    const root = mkdtempSync(join(tmpdir(), "ut-hpg-r-"));
    try {
      const file = join(root, "verdict.txt");
      writeFileSync(file, verdict, "utf8");
      const posts: Array<{ sha: string; state: string; description: string }> = [];
      const comments: Array<{ pr: number; comment: string }> = [];
      const closes: number[] = [];
      const ports: ReviewPolicyPorts & { closePr(pr: number): void } = {
        postStatus: (input) => void posts.push(input),
        commentPr: (pr, comment) => void comments.push({ pr, comment }),
        closePr: (pr) => void closes.push(pr),
      };
      const result = finalizeReviewPolicy({
        context: {
          config: DEFAULT,
          policyIds: IDS,
          section: "",
          pr: 7,
          headSha: HEAD,
          repoRoot: root,
        },
        verdictFile: file,
        ports,
        custody,
      });
      return { result, posts, comments, closes };
    } finally {
      removeTestTree(root);
    }
  }

  it("CANDIDATE-U-HPG-015: 違反は failure の status と HP id・引用のコメント。close しない", () => {
    const { result, posts, comments, closes } = run(VIOLATION);
    expect(posts).toEqual([{ sha: HEAD, state: "failure", description: "HP-001 に違反" }]);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.comment).toContain("HP-001");
    expect(comments[0]?.comment).toContain("承認専用アカウントを新設する");
    expect(comments[0]?.comment).not.toContain("close します");
    expect(closes).toEqual([]);
    expect(result).toMatchObject({ state: "failure", held: true });
    expect(result).not.toHaveProperty("closed");
  });

  it("CANDIDATE-U-HPG-016: HP-002 の違反も保留だけで PR は開いたまま", () => {
    const { posts, closes, result } = run(
      "POLICY: VIOLATION HP-002\nPOLICY-TEXT: baseline を上げる\n",
    );
    expect(posts[0]?.state).toBe("failure");
    expect(closes).toEqual([]);
    expect(result.held).toBe(true);
  });

  it("CANDIDATE-U-HPG-017: PASS は success、抽出の失敗は error。どちらも close も保留もしない", () => {
    const pass = run("POLICY: PASS\nVERDICT: PASS\n");
    expect(pass.posts[0]?.state).toBe("success");
    expect(pass.result.held).toBe(false);
    const failed = run("VERDICT: PASS\n");
    expect(failed.posts[0]?.state).toBe("error");
    expect(failed.closes).toEqual([]);
    expect(failed.comments).toEqual([]);
  });

  it("CANDIDATE-U-HPG-037: 同じ head に未解消の違反が残るまま後発 PASS が来ても success に上書きしない", () => {
    const custody = [record({ verdictText: VIOLATION, receiptId: R1 })];
    const { posts } = run("POLICY: PASS\nVERDICT: PASS\n", [
      ...custody,
      record({ verdictText: "POLICY: PASS\nVERDICT: PASS\n", receiptId: R2 }),
    ]);
    expect(posts[0]?.state).toBe("failure");
  });

  it("CANDIDATE-U-HPG-037: 元 receipt を明示反証した再審の PASS は success に更新できる", () => {
    const text = rebuttal(R1);
    const { posts } = run(text, [
      record({ verdictText: VIOLATION, receiptId: R1 }),
      record({ verdictText: text, receiptId: R2 }),
    ]);
    expect(posts[0]?.state).toBe("success");
  });
});

describe("status を投稿できない場合", () => {
  it("投稿失敗を結果に残し、保留の判断は変えない", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-hpg-r-"));
    try {
      const file = join(root, "v.txt");
      writeFileSync(file, "POLICY: PASS\n", "utf8");
      const ports: ReviewPolicyPorts = {
        postStatus: () => {
          throw new Error("403");
        },
        commentPr: () => {},
      };
      const context = {
        config: DEFAULT,
        policyIds: IDS,
        section: "",
        pr: 7,
        headSha: HEAD,
        repoRoot: root,
      };
      expect(finalizeReviewPolicy({ context, verdictFile: file, ports, custody: [] })).toEqual({
        state: "success",
        held: false,
        posted: false,
        nonBlocking: [],
      });
    } finally {
      removeTestTree(root);
    }
  });
});

describe("重大度の分類 (CANDIDATE-U-HPG-031)", () => {
  it("correctness + FLAG は blocking (critical/high)。preference + PASS-WEAK は blocking に数えない (medium/low)", () => {
    const high = classifyPolicyFindings("VERDICT: FLAG\nFINDING[correctness]: 認可迂回\n");
    expect(high).toMatchObject({ hold: true, blocking: ["認可迂回"] });
    const medium = classifyPolicyFindings(
      "POLICY: PASS\nVERDICT: PASS-WEAK\nFINDING[preference]: 範囲の適正化\nFINDING[preference]: 重複統合\n",
    );
    expect(medium).toEqual({
      hold: false,
      blocking: [],
      nonBlocking: ["範囲の適正化", "重複統合"],
    });
  });

  it("字下げされた例の行は finding に数えない", () => {
    expect(classifyPolicyFindings("    FINDING[correctness]: x\n    VERDICT: FLAG\n").hold).toBe(
      false,
    );
  });
});

describe("回復 (CANDIDATE-U-HPG-022 / 032 / 033 / 036 / 037)", () => {
  const violation = record({ verdictText: VIOLATION, receiptId: R1 });

  it("CANDIDATE-U-HPG-032: 同じ head の後発 PASS 単独では拒否を維持する", () => {
    const decision = gate([
      violation,
      record({ verdictText: "POLICY: PASS\nVERDICT: PASS", receiptId: R2 }),
    ]);
    expect(decision).toEqual({ ok: false, reasons: ["policy_violation"] });
  });

  it("CANDIDATE-U-HPG-033: 誤った correctness finding は、独立再審が元を明示反証すれば解消する", () => {
    const decision = gate([violation, record({ verdictText: rebuttal(R1), receiptId: R2 })]);
    expect(decision).toEqual({ ok: true, reasons: [] });
  });

  it("CANDIDATE-U-HPG-033: medium/preference (PASS-WEAK) は merge を止めない", () => {
    const text = "POLICY: PASS\nVERDICT: PASS-WEAK\nFINDING[preference]: scope を絞る\n";
    expect(gate([record({ verdictText: text, receiptId: R1 })])).toEqual({ ok: true, reasons: [] });
  });

  it("CANDIDATE-U-HPG-036: 参照が無い / 別の receipt を指す / 自分自身を指す再審は解消しない", () => {
    for (const ref of [undefined, R3, R2]) {
      const text = ref === undefined ? "POLICY: PASS\nVERDICT: PASS\n" : rebuttal(ref);
      expect(gate([violation, record({ verdictText: text, receiptId: R2 })]).reasons).toEqual([
        "policy_violation",
      ]);
    }
  });

  it("CANDIDATE-U-HPG-036: 別 head の再審・独立性が確認できない再審・receipt の無い再審は解消しない", () => {
    const other = record({ verdictText: rebuttal(R1), receiptId: R2, exactHead: OLD });
    expect(gate([violation, other]).reasons).toEqual(["policy_violation"]);
    const notIndependent = record({ verdictText: rebuttal(R1), receiptId: R2, independent: false });
    expect(gate([violation, notIndependent]).reasons).toEqual(["policy_violation"]);
    const unset = { exactHead: HEAD, verdictText: rebuttal(R1), receiptId: R2 };
    expect(gate([violation, unset]).reasons).toEqual(["policy_violation"]);
    const noId = record({ verdictText: rebuttal(R1) });
    expect(gate([violation, noId]).reasons).toEqual(["policy_violation"]);
  });

  it("CANDIDATE-U-HPG-036: 再審自身が FLAG / correctness finding を持つ、または別の未解決 finding が残るなら解消しない", () => {
    const flagged = record({
      verdictText: `refutes: ${R1}\nPOLICY: PASS\nVERDICT: FLAG\nFINDING[correctness]: 別の欠陥\n`,
      receiptId: R2,
    });
    expect(gate([violation, flagged]).reasons).toEqual(["policy_violation"]);
    const other = record({
      verdictText: "POLICY: PASS\nVERDICT: FLAG\nFINDING[correctness]: 別の欠陥\n",
      receiptId: R3,
    });
    expect(
      gate([violation, other, record({ verdictText: rebuttal(R1), receiptId: R2 })]).reasons,
    ).toEqual(["policy_violation"]);
  });

  it("CANDIDATE-U-HPG-036: 反証の後に新しい違反が出たら、最新の違反が残って拒否する (順序を入れ替えても同じ)", () => {
    const second = record({ verdictText: VIOLATION, receiptId: R3 });
    const refute = record({ verdictText: rebuttal(R1), receiptId: R2 });
    expect(gate([violation, refute, second]).reasons).toEqual(["policy_violation"]);
    // 反証が違反より前にある (まだ存在しない receipt の先行参照) は解消にならない。
    expect(gate([refute, violation]).reasons).toEqual(["policy_violation"]);
  });

  it("CANDIDATE-U-HPG-037: 最新の有効 receipt が PASS でなければ通らない (旧 PASS と status だけでは通らない)", () => {
    const pass = record({ verdictText: "POLICY: PASS\nVERDICT: PASS", receiptId: R1 });
    const broken = record({ verdictText: "VERDICT: PASS", receiptId: R2 });
    expect(gate([pass, broken]).reasons).toEqual(["policy_judgement_missing"]);
  });

  it("古い head の判断は新しい head に作用しない (CANDIDATE-U-HPG-019 / 036)", () => {
    const oldHead = [
      record({ verdictText: "POLICY: PASS\nVERDICT: PASS", receiptId: R1, exactHead: OLD }),
    ];
    expect(gate(oldHead).reasons).toEqual(["policy_status_unbacked"]);
    // 旧 head の違反は新 head の gate を止めない (新 head の判定だけを見る)。
    const mixed = [
      record({ verdictText: VIOLATION, receiptId: R1, exactHead: OLD }),
      record({ verdictText: "POLICY: PASS\nVERDICT: PASS", receiptId: R2 }),
    ];
    expect(gate(mixed)).toEqual({ ok: true, reasons: [] });
    // 旧 head の反証は、新 head の違反を解消しない。
    const stale = [violation, record({ verdictText: rebuttal(R1), receiptId: R2, exactHead: OLD })];
    expect(gate(stale).reasons).toEqual(["policy_violation"]);
  });
});
