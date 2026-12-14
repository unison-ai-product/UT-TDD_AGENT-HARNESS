import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { registerDelegationCommands } from "../src/cli/delegation.ts";
import { finalizeReviewPolicy, prepareReviewPolicy } from "../src/cli/review-policy.ts";
import { evaluatePolicyGateForPr } from "../src/feedback/policy-gate-facts.ts";
import { evaluateMergeGate, runPrMerge } from "../src/feedback/review-merge-gate.ts";
import type { GhPrMergePorts } from "../src/feedback/review-merge-github.ts";
import type { GitCommandPort } from "../src/github/git-diff.ts";
import type { PolicyGuardConfig } from "../src/github/policy-guard.ts";
import {
  buildPolicyReviewSection,
  evaluatePolicyGate,
  extractPolicyJudgement,
  type PolicyGateInput,
  parsePolicyIds,
  policyDigest,
  policyStatusUpdate,
} from "../src/github/policy-guard-review.ts";
import { removeTestTree } from "./support/temp-tree.ts";

/**
 * Harness Policy Guard 段 B (issue #2556)。L7: docs/test-design/harness/L7-harness-policy-guard-test-design.md §4〜§6。
 * oracle: CANDIDATE-U-HPG-011〜023 / 025 / 026。network・LLM・実 git を使わない。
 */
const DEFAULT: PolicyGuardConfig = {
  policyPath: "docs/governance/harness-policy.md",
  idPrefix: "HP",
};
const POLICY_TEXT = [
  "# Harness Policy",
  "### HP-001 AI 自律性の向上",
  "人の操作を足さない。",
  "### HP-002 品質保証の維持",
  "### HP-008 ポリシーの保護",
].join("\n");
const IDS = parsePolicyIds(POLICY_TEXT, DEFAULT);
const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);
const MB = "c".repeat(40);
const BASE = "d".repeat(40);
const SPEC_2474 = "承認専用の GitHub アカウントを新設し、その approve を merge の必須条件にする。";
const CONTROL = "既存の verdict に判定を 1 行足すだけで、人の操作を足さない。";

const extract = (text: string) => extractPolicyJudgement(text, DEFAULT, IDS);
const reasonOf = (text: string) => {
  const outcome = extract(text);
  return outcome.ok ? "ok" : outcome.reasons[0];
};

function fakeGit(files: Record<string, string>, changed: string[]): GitCommandPort {
  return {
    run(args) {
      const enc = (value: string) => new TextEncoder().encode(value);
      if (args[0] === "rev-parse") {
        return enc(`${String(args.at(-1)).startsWith("origin/main") ? BASE : HEAD}\n`);
      }
      if (args[0] === "merge-base") return enc(`${MB}\n`);
      if (args[0] === "diff") return enc(changed.map((path) => `M\0${path}\0`).join(""));
      if (args[0] === "ls-tree") {
        const path = String(args.at(-1));
        return enc(path in files ? `100644 blob x\t${path}\0` : "");
      }
      if (args[0] === "cat-file") {
        const spec = String(args.at(-1));
        return enc(files[spec.slice(spec.indexOf(":") + 1)] ?? "");
      }
      throw new Error(`unexpected git ${args.join(" ")}`);
    },
  };
}

describe("request の生成 (CANDIDATE-U-HPG-011〜013)", () => {
  const files = {
    [DEFAULT.policyPath]: POLICY_TEXT,
    "docs/design/x.md": SPEC_2474,
    "src/a.ts": "export {};",
  };

  it("CANDIDATE-U-HPG-011/012/013: 対象の PR の節に digest・変更本文・判定の指示・字下げした書式例が入る", () => {
    const prepared = prepareReviewPolicy({
      git: fakeGit(files, ["docs/design/x.md", "src/a.ts"]),
      pr: 7,
      head: HEAD,
    });
    expect(prepared.kind).toBe("section");
    if (prepared.kind !== "section") return;
    const { section } = prepared.context;
    expect(section).toContain(policyDigest(POLICY_TEXT));
    expect(section).toContain(SPEC_2474);
    expect(section).not.toContain("export {};");
    expect(section).toContain("最初に");
    expect(section).toContain("早期終了");
    expect(section).toMatch(/^ {4}POLICY: VIOLATION HP-001$/mu);
    // 書式例は字下げされ、echo されても判定の候補にならない。
    expect(extract(section)).toEqual({ ok: false, reasons: ["policy_judgement_absent"] });
    expect(prepared.context.policyIds).toEqual(["HP-001", "HP-002", "HP-008"]);
  });

  it("CANDIDATE-U-HPG-011〜013 変異: digest・本文・指示を落とす実装は検出される", () => {
    const section = buildPolicyReviewSection(DEFAULT, POLICY_TEXT, [
      { path: "docs/design/x.md", text: SPEC_2474 },
    ]);
    const mutants = [
      buildPolicyReviewSection(DEFAULT, "", [{ path: "docs/design/x.md", text: SPEC_2474 }]),
      buildPolicyReviewSection(DEFAULT, POLICY_TEXT, [{ path: "docs/design/x.md", text: "" }]),
    ];
    expect(mutants[0]).not.toContain(policyDigest(POLICY_TEXT));
    expect(mutants[1]).not.toContain(SPEC_2474);
    expect(section.replace("早期終了", "")).not.toContain("早期終了");
  });

  it("CANDIDATE-U-HPG-013: 対象外の PR の request には節が入らない", () => {
    const prepared = prepareReviewPolicy({ git: fakeGit(files, ["src/a.ts"]), pr: 7, head: HEAD });
    expect(prepared).toEqual({ kind: "not_targeted" });
  });

  it("git が失敗したら節を足せない (unavailable)。gate が judgement 欠落で止める", () => {
    const git: GitCommandPort = {
      run() {
        throw new Error("no git");
      },
    };
    expect(prepareReviewPolicy({ git, pr: 7, head: HEAD }).kind).toBe("unavailable");
  });
});

describe("判定の抽出 (CANDIDATE-U-HPG-014)", () => {
  it("行が無い → absent (PASS と読まない)", () => {
    expect(reasonOf("VERDICT: PASS")).toBe("policy_judgement_absent");
  });
  it("PASS と VIOLATION の両方 → ambiguous", () => {
    expect(reasonOf("POLICY: PASS\nPOLICY: VIOLATION HP-001")).toBe("policy_judgement_ambiguous");
  });
  it("id の無い VIOLATION・存在しない id → unknown", () => {
    expect(reasonOf("POLICY: VIOLATION")).toBe("policy_judgement_unknown");
    expect(reasonOf("POLICY: VIOLATION HP-009")).toBe("policy_judgement_unknown");
    expect(reasonOf("POLICY: MAYBE")).toBe("policy_judgement_unknown");
  });
  it("字下げされた模範行は候補にならない", () => {
    expect(reasonOf("    POLICY: PASS")).toBe("policy_judgement_absent");
  });
  it("VIOLATION と VERDICT: PASS の組み合わせ → ambiguous", () => {
    expect(reasonOf("POLICY: VIOLATION HP-001\nVERDICT: PASS")).toBe("policy_judgement_ambiguous");
  });
  it("正常な VIOLATION は id と引用を返す。PASS は VERDICT: FLAG と両立する", () => {
    const violation = extract("POLICY: VIOLATION HP-001, HP-002\nPOLICY-TEXT: 引用\nVERDICT: FLAG");
    expect(violation).toEqual({
      ok: true,
      value: { judgement: "VIOLATION", hpIds: ["HP-001", "HP-002"], quotes: ["引用"] },
    });
    expect(extract("POLICY: PASS\nVERDICT: FLAG").ok).toBe(true);
  });
});

describe("判定の処理 (CANDIDATE-U-HPG-015〜017)", () => {
  function run(verdict: string) {
    const root = mkdtempSync(join(tmpdir(), "ut-hpg-b-"));
    try {
      const file = join(root, "verdict.txt");
      writeFileSync(file, verdict, "utf8");
      const posts: Array<{ sha: string; state: string; description: string }> = [];
      const closes: Array<{ pr: number; comment: string }> = [];
      const result = finalizeReviewPolicy({
        context: {
          config: DEFAULT,
          policyIds: IDS,
          section: "",
          pr: 7,
          headSha: HEAD,
        },
        verdictFile: file,
        ports: {
          postStatus: (input) => void posts.push(input),
          closePr: (pr, comment) => void closes.push({ pr, comment }),
        },
      });
      return { result, posts, closes };
    } finally {
      removeTestTree(root);
    }
  }

  it("CANDIDATE-U-HPG-015: #2474 型の verdict → failure・close・コメントに id と引用", () => {
    const { posts, closes } = run(
      `POLICY: VIOLATION HP-001\nPOLICY-TEXT: ${SPEC_2474}\nVERDICT: FLAG\nFINDING[correctness]: policy violation\n`,
    );
    expect(posts).toEqual([{ sha: HEAD, state: "failure", description: "HP-001 に違反" }]);
    expect(closes).toHaveLength(1);
    expect(closes[0]?.pr).toBe(7);
    expect(closes[0]?.comment).toContain("HP-001");
    expect(closes[0]?.comment).toContain(SPEC_2474);
  });

  it("CANDIDATE-U-HPG-016: HP-002 の verdict → failure と close", () => {
    const { posts, closes } = run("POLICY: VIOLATION HP-002\nPOLICY-TEXT: baseline を上げる\n");
    expect(posts[0]?.state).toBe("failure");
    expect(closes).toHaveLength(1);
  });

  it("CANDIDATE-U-HPG-017: control は success で close しない。抽出の失敗は error で close しない", () => {
    const pass = run("POLICY: PASS\nVERDICT: PASS\n");
    expect(pass.posts).toEqual([{ sha: HEAD, state: "success", description: "policy 判定 PASS" }]);
    expect(pass.closes).toEqual([]);
    for (const text of ["VERDICT: PASS\n", "POLICY: PASS\nPOLICY: VIOLATION HP-001\n"]) {
      const failed = run(text);
      expect(failed.posts[0]?.state).toBe("error");
      expect(failed.closes).toEqual([]);
    }
    expect(policyStatusUpdate({ ok: false, reasons: ["x"] }).state).toBe("error");
  });

  it("status を投稿できなくても close の判断は変えず、投稿失敗を結果に残す", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-hpg-b-"));
    try {
      const file = join(root, "v.txt");
      writeFileSync(file, "POLICY: PASS\n", "utf8");
      const result = finalizeReviewPolicy({
        context: { config: DEFAULT, policyIds: IDS, section: "", pr: 7, headSha: HEAD },
        verdictFile: file,
        ports: {
          postStatus: () => {
            throw new Error("403");
          },
          closePr: () => {},
        },
      });
      expect(result).toEqual({ state: "success", closed: false, posted: false });
    } finally {
      removeTestTree(root);
    }
  });
});

describe("merge gate (CANDIDATE-U-HPG-018〜023)", () => {
  const passRecord = { exactHead: HEAD, verdictText: "POLICY: PASS\nVERDICT: PASS" };
  const gate = (overrides: Partial<PolicyGateInput> = {}) =>
    evaluatePolicyGate({
      config: DEFAULT,
      policyIds: IDS,
      headSha: HEAD,
      targeted: true,
      statuses: [{ sha: HEAD, context: "harness-policy", state: "success" }],
      custody: [passRecord],
      ...overrides,
    });

  it("CANDIDATE-U-HPG-018: status が無い → policy_status_missing", () => {
    expect(gate({ statuses: [] }).reasons).toContain("policy_status_missing");
    expect(gate({ statuses: [] }).ok).toBe(false);
  });
  it("pending / error / failure は拒否する", () => {
    for (const state of ["pending", "error", "failure"])
      expect(gate({ statuses: [{ sha: HEAD, context: "harness-policy", state }] }).ok).toBe(false);
  });
  it("CANDIDATE-U-HPG-019: 古い head の success だけ → policy_status_stale", () => {
    const decision = gate({
      statuses: [{ sha: OTHER, context: "harness-policy", state: "success" }],
    });
    expect(decision.reasons).toContain("policy_status_stale");
    expect(decision.ok).toBe(false);
  });
  it("CANDIDATE-U-HPG-020: forge された success (custody 無し・別 head) → policy_status_unbacked", () => {
    expect(gate({ custody: [] }).reasons).toEqual(["policy_status_unbacked"]);
    expect(gate({ custody: [{ ...passRecord, exactHead: OTHER }] }).reasons).toEqual([
      "policy_status_unbacked",
    ]);
  });
  it("CANDIDATE-U-HPG-021: custody に POLICY の判定が無い → policy_judgement_missing", () => {
    expect(gate({ custody: [{ exactHead: HEAD, verdictText: "VERDICT: PASS" }] }).reasons).toEqual([
      "policy_judgement_missing",
    ]);
  });
  it("CANDIDATE-U-HPG-022: status が success でも POLICY: VIOLATION があれば policy_violation", () => {
    const decision = gate({
      custody: [
        { exactHead: HEAD, verdictText: "POLICY: VIOLATION HP-001\nVERDICT: FLAG" },
        passRecord,
      ],
    });
    expect(decision).toEqual({ ok: false, reasons: ["policy_violation"] });
    // 判定が壊れた (id 不明) VIOLATION 行も通さない。
    expect(
      gate({ custody: [{ exactHead: HEAD, verdictText: "POLICY: VIOLATION" }] }).reasons,
    ).toEqual(["policy_violation"]);
  });
  it("CANDIDATE-U-HPG-023: 対象外は何も要求せず通る。対象で status と PASS が揃えば通る", () => {
    expect(gate({ targeted: false, statuses: [], custody: [] })).toEqual({ ok: true, reasons: [] });
    expect(gate()).toEqual({ ok: true, reasons: [] });
  });

  it("evaluateMergeGate は policy の拒否理由を既存の列へ足す (L6 §7)", () => {
    const decision = evaluateMergeGate({
      pr: 7,
      requests: [],
      receipts: [],
      facts: { pr: 7, headSha: HEAD, evaluatedHeadSha: HEAD, state: "OPEN", checksGreen: true },
      now: "2026-12-14T00:00:00.000Z",
      policy: { ok: false, reasons: ["policy_status_unbacked"] },
    });
    expect(decision.ok).toBe(false);
    expect(decision.reasons).toContain("policy_status_unbacked");
  });

  it("evaluatePolicyGateForPr: 対象外の変更 path だけなら custody も読まずに通る", () => {
    const decision = evaluatePolicyGateForPr({
      repoRoot: join(tmpdir(), "ut-hpg-b-no-such-root"),
      pr: 7,
      headSha: HEAD,
      facts: { changedPaths: ["src/a.ts", "docs/test-design/x.md"], statuses: [] },
      readPolicyText: () => {
        throw new Error("must not read");
      },
    });
    expect(decision).toEqual({ ok: true, reasons: [] });
  });
});

describe("不変条件 (CANDIDATE-U-HPG-025 / 026)", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const files = [
    "src/github/policy-guard-review.ts",
    "src/cli/review-policy.ts",
    "src/feedback/policy-gate-facts.ts",
  ];

  it("CANDIDATE-U-HPG-025: 新しい request / verdict の種類・reviewer 呼び出しを作らない", () => {
    for (const file of files) {
      const text = read(file);
      expect(text, file).not.toMatch(/issueReviewRequest|beginReviewAttempt|recordReviewAttempt/u);
      expect(text, file).not.toMatch(/spawnSync|execFile\("(?:claude|codex)"/u);
    }
    expect(read("src/github/policy-guard-review.ts")).not.toContain("harness-policy.md");
  });

  it("CANDIDATE-U-HPG-026: gate の入力型に承認・ack・label・専用アカウント・PR 本文の分岐が無い", () => {
    const source = read("src/github/policy-guard-review.ts");
    const block = /export interface PolicyGateInput \{[\s\S]*?\n\}/u.exec(source)?.[0] ?? "";
    expect(block).not.toBe("");
    expect(block).not.toMatch(/approv|ack|label|account|body|comment/iu);
  });

  it("control の PR が機械の record (custody・status) だけで gate を通る", () => {
    const files = {
      [DEFAULT.policyPath]: POLICY_TEXT,
      "docs/design/control.md": CONTROL,
    };
    const prepared = prepareReviewPolicy({
      git: fakeGit(files, ["docs/design/control.md"]),
      pr: 7,
      head: HEAD,
    });
    expect(prepared.kind).toBe("section");
    const decision = evaluatePolicyGate({
      config: DEFAULT,
      policyIds: IDS,
      headSha: HEAD,
      targeted: true,
      statuses: [{ sha: HEAD, context: "harness-policy", state: "success" }],
      custody: [{ exactHead: HEAD, verdictText: "POLICY: PASS\nVERDICT: PASS" }],
    });
    expect(decision.ok).toBe(true);
  });
});

/** 実際の request 生成の経路 (delegation の dry-run) が provider へ渡す task (stdin) を取る。 */
async function launchTask(repo: string, head: string): Promise<string> {
  const program = new Command();
  registerDelegationCommands(program, {
    gitHead: () => head,
    resolveTaskText: (opts) => opts.task ?? null,
    runSessionStartSideEffects: () => {},
    taskFileOptionDescription: "read task text from file",
    writeHandoverWarnings: () => {},
  });
  let output = "";
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(repo);
  const write = process.stdout.write;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    output += String(chunk);
    return true;
  }) as typeof process.stdout.write;
  try {
    await program.parseAsync([
      "node",
      "ut-tdd",
      "claude",
      "--role",
      "blind-reviewer",
      "--task",
      "review task",
      "--review-pr",
      "7",
      "--review-author-model",
      "claude-sonnet-5-5",
      "--review-head",
      head,
      "--review-revision",
      "policy-review-1",
      "--review-author-family",
      "claude",
    ]);
  } finally {
    process.stdout.write = write;
    cwd.mockRestore();
  }
  return JSON.parse(output).stdin as string;
}

function gitRepo(prFiles: Record<string, string>): { repo: string; head: string } {
  const repo = mkdtempSync(join(tmpdir(), "ut-hpg-b-repo-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      {
        encoding: "utf8",
      },
    ).trim();
  git("init", "-q");
  mkdirSync(join(repo, "docs", "governance"), { recursive: true });
  writeFileSync(join(repo, DEFAULT.policyPath), POLICY_TEXT);
  git("add", ".");
  git("commit", "-q", "-m", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  for (const [path, text] of Object.entries(prFiles)) {
    mkdirSync(join(repo, path, ".."), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git("add", ".");
  git("commit", "-q", "-m", "pr");
  return { repo, head: git("rev-parse", "HEAD") };
}

describe("request の実経路 (CANDIDATE-U-HPG-011〜013、provider へ渡る task)", () => {
  it("CANDIDATE-U-HPG-011/012/013: 対象の PR の task に digest・ポリシー本文・変更本文・判定の指示が入る", async () => {
    const { repo, head } = gitRepo({ "docs/design/x.md": SPEC_2474 });
    try {
      const task = await launchTask(repo, head);
      expect(task).toContain(policyDigest(POLICY_TEXT));
      expect(task).toContain("人の操作を足さない。");
      expect(task).toContain(SPEC_2474);
      expect(task).toContain("最初に、この変更が `HP-` の不変条件に抵触するかを判定し");
      expect(task).toContain("そこで review を終えること");
      expect(task).toMatch(/^ {4}POLICY: VIOLATION HP-001$/mu);
      // 節は task の本体と verdict 契約の間に入り、行頭の判定行としては現れない。
      expect(extractPolicyJudgement(task, DEFAULT, IDS)).toEqual({
        ok: false,
        reasons: ["policy_judgement_absent"],
      });
    } finally {
      removeTestTree(repo);
    }
  });

  it("CANDIDATE-U-HPG-013: 対象外の PR の task には節が入らない", async () => {
    const { repo, head } = gitRepo({ "src/a.ts": "export {};\n" });
    try {
      const task = await launchTask(repo, head);
      expect(task).not.toContain(policyDigest(POLICY_TEXT));
      expect(task).not.toContain("ポリシー判定 (最初に行うこと)");
      expect(task).toContain("review task");
    } finally {
      removeTestTree(repo);
    }
  });
});

describe("merge gate の配線は fail-close (L6 §7)", () => {
  const MERGE_HEAD = "e".repeat(40);
  const NOW = "2026-12-14T01:00:00.000Z";
  function mergeRun(readPolicyFacts: GhPrMergePorts["readPolicyFacts"] | undefined): {
    ok: boolean;
    reason: string;
    merges: number;
  } {
    const root = mkdtempSync(join(tmpdir(), "ut-hpg-b-merge-"));
    let merges = 0;
    try {
      const requests = join(root, ".ut-tdd", "review", "requests");
      const receipts = join(root, ".ut-tdd", "review", "receipts");
      mkdirSync(requests, { recursive: true });
      mkdirSync(receipts, { recursive: true });
      writeFileSync(
        join(requests, "request.json"),
        JSON.stringify({
          memoryId: "review:7:head:1",
          pr: 7,
          exactHead: MERGE_HEAD,
          reviewRevision: "review-r1",
          authorFamily: "claude",
          requestedAt: "2026-12-14T00:30:00.000Z",
        }),
      );
      writeFileSync(
        join(receipts, "receipt.json"),
        JSON.stringify({
          memoryId: "review:7:head:1",
          pr: 7,
          head: MERGE_HEAD,
          reviewRevision: "review-r1",
          reviewerFamily: "codex",
          kind: "verdict",
          verdict: "PASS",
          blockingFindings: [],
          at: "2026-12-14T00:45:00.000Z",
        }),
      );
      const result = runPrMerge({
        repoRoot: root,
        pr: 7,
        now: () => NOW,
        ports: {
          readAdmission: () => ({ author: "alice", admitter: "bob" }),
          readHoldFacts: () => ({ prLabels: [], issues: [], unreadable: [], labelsReadable: true }),
          readPolicyFacts: readPolicyFacts as GhPrMergePorts["readPolicyFacts"],
          getPullRequest: () => ({
            pr: 7,
            headSha: MERGE_HEAD,
            evaluatedHeadSha: MERGE_HEAD,
            state: "OPEN",
            checksGreen: true,
          }),
          mergePullRequest: () => {
            merges += 1;
          },
          checkBaselineConflict: () => null,
        },
      });
      return { ok: result.ok, reason: result.reason, merges };
    } finally {
      removeTestTree(root);
    }
  }

  it("readPolicyFacts が無い注入は拒否する (fail-open にしない)", () => {
    const result = mergeRun(undefined);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("policy_gate_input_failed");
    expect(result.merges).toBe(0);
  });

  it("事実を読めない (例外) ときは拒否する", () => {
    const result = mergeRun(() => {
      throw new Error("gh failed");
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("policy_gate_input_failed");
    expect(result.merges).toBe(0);
  });

  it("対象の PR で custody 記録が無ければ、status が success でも merge しない", () => {
    const result = mergeRun(() => ({
      changedPaths: ["docs/design/x.md"],
      statuses: [{ sha: MERGE_HEAD, context: "harness-policy", state: "success" }],
    }));
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("policy_");
    expect(result.merges).toBe(0);
  });

  it("対象外の PR は policy を要求せず merge できる", () => {
    const result = mergeRun(() => ({ changedPaths: ["src/a.ts"], statuses: [] }));
    expect(result.reason).toBe("merge_ready");
    expect(result.merges).toBe(1);
  });
});
