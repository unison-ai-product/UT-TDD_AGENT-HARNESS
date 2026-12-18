import { describe, expect, it } from "vitest";
import { prepareReviewPolicy } from "../src/cli/review-policy.ts";
import type { GitCommandPort } from "../src/github/git-diff.ts";
import { runPolicyStageACommand } from "../src/github/policy-guard-cli.ts";
import { DECISION_LEDGER_PATH, sha256Hex } from "../src/github/policy-guard-provenance.ts";

/**
 * 出どころの検査の配線 (UTV4-FR-001、L6 §12)。oracle: CANDIDATE-U-HPG-038 (head の束縛)、
 * CANDIDATE-U-HPG-002 (採用した行を段 B の request へ渡す)。network・LLM・実 git を使わない。
 */
const POLICY = "docs/governance/harness-policy.md";
const BASE = "1".repeat(40);
const MB = "2".repeat(40);
const MERGE = "3".repeat(40);
const PR_HEAD = "4".repeat(40);
const PR = 2700;
const MERGE_TEXT = "# policy (merge commit: base 側の変更を含む)\n";
const PR_HEAD_TEXT = "# policy (PR head)\n### HP-001 x\n";
const SOURCE_QUOTE = "ポリシーを改訂してよい (PO の発話の引用)";

const ledger = (digest: string) =>
  JSON.stringify([
    {
      decision_id: "V4D-900",
      status: "active",
      verified: true,
      source: { kind: "issue", issue: 2556, quote: SOURCE_QUOTE },
      summary_ja: SOURCE_QUOTE,
      policy_changes: [{ path: POLICY, pr: PR, target_digest: digest }],
    },
  ]);

function fakeGit(blobs: Record<string, string>, reads: string[]): GitCommandPort {
  const enc = (value: string) => new TextEncoder().encode(value);
  return {
    run(args) {
      const last = String(args.at(-1));
      if (args[0] === "rev-parse")
        return enc(`${last.replace(/\^\{commit\}$/u, "").replace("origin/main", BASE)}\n`);
      if (args[0] === "merge-base") return enc(`${MB}\n`);
      if (args[0] === "diff") return enc(`M\0${POLICY}\0`);
      if (args[0] === "ls-tree") {
        const commit = String(args[3]);
        return enc(`${commit}:${last}` in blobs ? `100644 blob x\t${last}\0` : "");
      }
      if (args[0] === "cat-file") {
        reads.push(last);
        return enc(blobs[last] ?? "");
      }
      throw new Error(`unexpected git ${args.join(" ")}`);
    },
  };
}

const runStageA = async (digest: string, reads: string[]) => {
  const blobs = {
    [`${MB}:${DECISION_LEDGER_PATH}`]: ledger(digest),
    [`${MB}:${POLICY}`]: "# base\n",
    [`${MERGE}:${POLICY}`]: MERGE_TEXT,
    [`${PR_HEAD}:${POLICY}`]: PR_HEAD_TEXT,
  };
  const lines: string[] = [];
  const code = await runPolicyStageACommand(
    ["--base", BASE, "--head", MERGE, "--pr", String(PR), "--pr-head-sha", PR_HEAD],
    { git: fakeGit(blobs, reads), write: (line) => lines.push(line), status: null },
  );
  return { code, lines };
};

describe("段 A の配線: digest は PR head の blob から取る (CANDIDATE-U-HPG-038)", () => {
  it("--head (merge commit) と --pr-head-sha が異なるとき、PR head の本文の digest と一致する行だけが通る", async () => {
    const reads: string[] = [];
    expect((await runStageA(sha256Hex(PR_HEAD_TEXT), reads)).code).toBe(0);
    expect(reads).toContain(`${PR_HEAD}:${POLICY}`);
    expect((await runStageA(sha256Hex(MERGE_TEXT), [])).code).toBe(1);
  });
});

describe("段 B の request に採用した台帳の行を入れる (L6 §12)", () => {
  const prepare = (digest: string) => {
    const blobs = {
      [`${MB}:${DECISION_LEDGER_PATH}`]: ledger(digest),
      [`${MB}:${POLICY}`]: "# base\n### HP-001 x\n",
      [`${PR_HEAD}:${POLICY}`]: PR_HEAD_TEXT,
    };
    return prepareReviewPolicy({ git: fakeGit(blobs, []), pr: PR, head: PR_HEAD });
  };

  it("ポリシー文書だけを変える PR でも、変更の本文と、行の source と summary が同じ節に入る", () => {
    const prepared = prepare(sha256Hex(PR_HEAD_TEXT));
    expect(prepared.kind).toBe("section");
    if (prepared.kind !== "section") return;
    expect(prepared.context.section).toContain(PR_HEAD_TEXT.trim().split("\n")[0]);
    expect(prepared.context.section).toContain(SOURCE_QUOTE);
    expect(prepared.context.section).toContain("V4D-900");
  });

  it("採用できる行が無ければ、行は付かず、その旨が書かれる (行を捏造しない)", () => {
    const prepared = prepare(sha256Hex("別の本文"));
    expect(prepared.kind).toBe("section");
    if (prepared.kind !== "section") return;
    expect(prepared.context.section).toContain("該当する行なし");
    expect(prepared.context.section).not.toContain(SOURCE_QUOTE);
  });
});

/**
 * #2840: 再実行 / 先行 review の後でも、同じ head の最新 status が success なら段 A は pending に戻さない。
 * 後発の FLAG / violation (最新が failure / error) や、別 head・status 無しは従来どおり pending。
 */
describe("段 A は同じ head の review 済み success を pending で上書きしない (CANDIDATE-U-HPG-039)", () => {
  const run = async (latest: string | null | "throw") => {
    const posted: { sha: string; state: string }[] = [];
    const asked: string[] = [];
    const blobs = {
      [`${MB}:${DECISION_LEDGER_PATH}`]: ledger(sha256Hex(PR_HEAD_TEXT)),
      [`${MB}:${POLICY}`]: "# base\n",
      [`${MERGE}:${POLICY}`]: MERGE_TEXT,
      [`${PR_HEAD}:${POLICY}`]: PR_HEAD_TEXT,
    };
    const code = await runPolicyStageACommand(
      ["--base", BASE, "--head", MERGE, "--pr", String(PR), "--pr-head-sha", PR_HEAD],
      {
        git: fakeGit(blobs, []),
        write: () => undefined,
        status: {
          async post(input) {
            posted.push({ sha: input.sha, state: input.state });
          },
          async latestState(sha) {
            asked.push(sha);
            if (latest === "throw") throw new Error("gh failed");
            return latest;
          },
        },
      },
    );
    return { code, posted, asked };
  };

  it("最新が success なら再実行しても何も投稿しない (PASS を失わない)", async () => {
    const r = await run("success");
    expect(r.code).toBe(0);
    expect(r.posted).toEqual([]);
    expect(r.asked).toEqual([PR_HEAD]);
  });

  it.each([
    "failure",
    "error",
    "pending",
    null,
    "throw",
  ] as const)("最新が %s なら従来どおり pending を投稿する", async (latest) => {
    const r = await run(latest);
    expect(r.code).toBe(0);
    expect(r.posted).toEqual([{ sha: PR_HEAD, state: "pending" }]);
  });
});
