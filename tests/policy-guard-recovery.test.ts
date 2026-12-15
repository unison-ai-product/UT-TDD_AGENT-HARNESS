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
const FINDING = "policy violation";
const tuple = (n: string) => ({
  requestDigest: n.repeat(64),
  attempt: 1,
  receiptFileDigest: n.repeat(64).replace(/^./u, "f"),
});
const R1 = tuple("1");
const R2 = tuple("2");
const R3 = tuple("3");
const ref = (t: ReturnType<typeof tuple>, head = HEAD, finding = FINDING) =>
  `REFUTES: requestDigest=${t.requestDigest} attempt=${t.attempt} receiptFileDigest=${t.receiptFileDigest} exactHead=${head}\nREFUTES-FINDING: ${finding}\n`;

const VIOLATION = [
  "POLICY: VIOLATION HP-001",
  "POLICY-TEXT: 承認専用アカウントを新設する",
  "VERDICT: FLAG",
  "FINDING[correctness]: policy violation",
].join("\n");
const rebuttal = (target: ReturnType<typeof tuple>, extra = "") =>
  `${ref(target)}POLICY: PASS\n${extra}VERDICT: PASS\n`;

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
    const custody = [record({ verdictText: VIOLATION, ...R1 })];
    const { posts } = run("POLICY: PASS\nVERDICT: PASS\n", [
      ...custody,
      record({ verdictText: "POLICY: PASS\nVERDICT: PASS\n", ...R2 }),
    ]);
    expect(posts[0]?.state).toBe("failure");
  });

  it("CANDIDATE-U-HPG-037: 元 receipt を明示反証した再審の PASS は success に更新できる", () => {
    const text = rebuttal(R1);
    const { posts } = run(text, [
      record({ verdictText: VIOLATION, ...R1 }),
      record({ verdictText: text, ...R2 }),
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
  const violation = record({ verdictText: VIOLATION, ...R1 });
  const pass = (r: ReturnType<typeof tuple>, text = "POLICY: PASS\nVERDICT: PASS\n") =>
    record({ verdictText: text, ...r });
  const denied = { ok: false, reasons: ["policy_violation"] };

  it("CANDIDATE-U-HPG-032: 同じ head の後発 PASS 単独では拒否を維持する", () => {
    expect(gate([violation, pass(R2)])).toEqual(denied);
  });

  it("CANDIDATE-U-HPG-033: 元 tuple と対象 finding を引用して明示反証した独立再審は、元の policy finding を解消する", () => {
    expect(gate([violation, pass(R2, rebuttal(R1))])).toEqual({ ok: true, reasons: [] });
  });

  it("CANDIDATE-U-HPG-033: medium/preference (PASS-WEAK) は merge を止めない", () => {
    const text = "POLICY: PASS\nVERDICT: PASS-WEAK\nFINDING[preference]: scope を絞る\n";
    expect(gate([pass(R1, text)])).toEqual({ ok: true, reasons: [] });
  });

  it("CANDIDATE-U-HPG-022: 通常 review の correctness finding は policy gate の対象外 (evaluateMergeGate が扱う)", () => {
    const text = "POLICY: PASS\nVERDICT: FLAG\nFINDING[correctness]: コードの欠陥\n";
    expect(gate([pass(R1, text)])).toEqual({ ok: true, reasons: [] });
  });

  it("CANDIDATE-U-HPG-036: 参照が無い / 別 tuple / 自分自身 / finding 本文の不一致は解消しない", () => {
    const cases = [
      "POLICY: PASS\nVERDICT: PASS\n",
      rebuttal(R3),
      rebuttal(R2),
      `${ref(R1, HEAD, "別の finding")}POLICY: PASS\nVERDICT: PASS\n`,
      `${ref({ ...R1, attempt: 2 })}POLICY: PASS\nVERDICT: PASS\n`,
      `${ref({ ...R1, receiptFileDigest: "e".repeat(64) })}POLICY: PASS\nVERDICT: PASS\n`,
      `${ref(R1, OLD)}POLICY: PASS\nVERDICT: PASS\n`,
    ];
    for (const text of cases) expect(gate([violation, pass(R2, text)])).toEqual(denied);
  });

  it("CANDIDATE-U-HPG-036: 複数一致 (同じ tuple の audit event が 2 件) は解消しない", () => {
    expect(gate([violation, violation, pass(R2, rebuttal(R1))])).toEqual(denied);
  });

  it("CANDIDATE-U-HPG-036: 別 head・独立性が確認できない・tuple の無い再審は解消しない", () => {
    expect(gate([violation, record({ verdictText: rebuttal(R1), ...R2, exactHead: OLD })])).toEqual(
      denied,
    );
    expect(
      gate([violation, record({ verdictText: rebuttal(R1), ...R2, independent: false })]),
    ).toEqual(denied);
    expect(gate([violation, { exactHead: HEAD, verdictText: rebuttal(R1), ...R2 }])).toEqual(
      denied,
    );
    // 元の記録に tuple が無い (audit event と突合できない) 場合は解消できない。
    expect(gate([record({ verdictText: VIOLATION }), pass(R2, rebuttal(R1))])).toEqual(denied);
  });

  it("CANDIDATE-U-HPG-036: 再審が PASS でない (VIOLATION) なら解消しない。別の未解決 policy finding が残れば拒否", () => {
    const stillViolating = `${ref(R1)}${VIOLATION}\n`;
    expect(gate([violation, pass(R2, stillViolating)])).toEqual(denied);
    const second = record({ verdictText: VIOLATION, ...R3 });
    expect(gate([violation, second, pass(R2, rebuttal(R1))])).toEqual(denied);
    expect(
      gate([violation, second, pass(R2, rebuttal(R1)), pass({ ...R2, attempt: 2 }, rebuttal(R3))]),
    ).toEqual({ ok: true, reasons: [] });
  });

  it("CANDIDATE-U-HPG-036: 複数の対象 finding は全件の引用が要る。反証が違反より前にあっても解消にならない", () => {
    const two = record({
      verdictText: `${VIOLATION}\nFINDING[correctness]: 二つ目\n`,
      ...R1,
    });
    expect(gate([two, pass(R2, rebuttal(R1))])).toEqual(denied);
    const both = `${ref(R1)}${ref(R1, HEAD, "二つ目")}POLICY: PASS\nVERDICT: PASS\n`;
    expect(gate([two, pass(R2, both)])).toEqual({ ok: true, reasons: [] });
    expect(gate([pass(R2, rebuttal(R1)), violation])).toEqual(denied);
  });

  it("CANDIDATE-U-HPG-037: 最新の有効 receipt が PASS でなければ通らない", () => {
    expect(gate([pass(R1), pass(R2, "VERDICT: PASS")]).reasons).toEqual([
      "policy_judgement_missing",
    ]);
  });

  it("古い head の判断は新しい head に作用しない (CANDIDATE-U-HPG-019 / 036)", () => {
    const oldPass = record({ verdictText: "POLICY: PASS\nVERDICT: PASS", ...R1, exactHead: OLD });
    expect(gate([oldPass]).reasons).toEqual(["policy_status_unbacked"]);
    // 旧 head の違反は新 head の gate を止めない (新 head の判定だけを見る)。
    const oldViolation = record({ verdictText: VIOLATION, ...R1, exactHead: OLD });
    expect(gate([oldViolation, pass(R2)])).toEqual({ ok: true, reasons: [] });
    // 旧 head の反証は、新 head の違反を解消しない。
    const stale = record({ verdictText: rebuttal(R1), ...R2, exactHead: OLD });
    expect(gate([violation, stale])).toEqual(denied);
  });
});
