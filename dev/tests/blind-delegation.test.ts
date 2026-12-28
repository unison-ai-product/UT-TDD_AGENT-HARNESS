import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerDelegationCommands } from "../../src/cli/delegation.ts";
import { deriveRereviewTarget } from "../../src/feedback/blind-rereview.ts";
import { consumeLiveReview } from "../../src/feedback/live-review-projection.ts";
import { composeProviderJudgment } from "../../src/feedback/provider-judgment-composition.ts";
import { resolveRepositoryRoot } from "../../src/feedback/repository-root.ts";
import { issueReviewRequest } from "../../src/feedback/review-attestation.ts";
import {
  appendReviewCustodyAudit,
  type ReviewCustodyAuditEvent,
  reviewCustodyAuditPath,
} from "../../src/feedback/review-verdict-custody.ts";
import { SystemGitCommandPort } from "../../src/github/git-diff.ts";
import type { ClaudeReviewInboxEntry } from "../../src/runtime/claude-memory-wake.ts";
import { claudeProjectSlug } from "../../src/state-db/token-tracker.ts";
import { MODEL_IDS } from "../../src/team/model-policy.ts";
import {
  BLIND_ORACLE_PATH,
  BLIND_TASK,
  BOTH_ROOTS_TASK,
  commitFiles,
  git,
  initBlindReviewRepo,
  PROJECT_IDENTITY_FILES,
} from "./support/blind-review-repo.ts";
import { useFakeProviderBins } from "./support/review-home-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: dev/docs/design/harness/L6-function-design/self-review-denial.md §4.1.1 / §4.1.2 (Issue #2480)
// oracle: dev/docs/test-design/harness/L7-unit/L7-self-review-denial-test-design.md

vi.mock("../../src/runtime/detect.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/runtime/detect.ts")>();
  return {
    ...actual,
    detectMode: () => ({
      mode: "hybrid" as const,
      claude: true,
      codex: true,
      currentRuntime: "codex" as const,
      availableRuntimes: ["claude", "codex"],
      missingRuntimes: [],
    }),
  };
});

const CLAIM = "AUTHOR-CLAIM-テストは全部通りました";
const roots: string[] = [];
const savedEnv = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
let home = "";

function tempDir(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

beforeEach(() => {
  useFakeProviderBins();
  home = tempDir("ut-blind-home-");
  mkdirSync(join(home, ".codex", "memories"), { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) removeTestTree(root);
  for (const key of ["HOME", "USERPROFILE"] as const) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function repository(files?: Parameters<typeof initBlindReviewRepo>[1]) {
  const root = resolveRepositoryRoot(
    (() => {
      const dir = tempDir("ut-blind-repo-");
      git(dir, "init", "-q");
      return dir;
    })(),
  );
  const head = initBlindReviewRepo(root, files);
  return { root, head };
}

interface Run {
  stdout: string;
  stderr: string;
  exitCode: number | undefined;
  inputs: string[];
}

/** 本番の委譲 command を引数列で呼ぶ。provider の子 process だけを差し替える。 */
function run(root: string, args: string[], verdict = "ATTACK: x\nVERDICT: PASS"): Run {
  mkdirSync(join(home, ".claude", "projects", claudeProjectSlug(root), "memory"), {
    recursive: true,
  });
  const inputs: string[] = [];
  const program = new Command();
  program.exitOverride();
  registerDelegationCommands(program, {
    gitHead: () => "a".repeat(40),
    resolveTaskText: (opts) =>
      opts.taskFile ? readFileSync(opts.taskFile, "utf8") : (opts.task ?? null),
    runSessionStartSideEffects: () => {},
    taskFileOptionDescription: "read task text from file",
    writeHandoverWarnings: () => {},
    now: () => "2026-12-22T00:00:00.000Z",
    policyPorts: { postStatus: () => {}, commentPr: () => {} },
    spawnSync: (_command, _args, options) => {
      const input = String(options.input ?? "");
      inputs.push(input);
      const path = options.env?.UT_TDD_REVIEW_VERDICT_FILE;
      if (path) {
        const envelope = input
          .split("\n")
          .filter((line) =>
            /^(schema_version|request_digest|attempt|pr|exact_head|review_revision|reviewer_provider|reviewer_model|invocation_nonce): /.test(
              line,
            ),
          );
        writeFileSync(path, [...envelope, verdict].join("\n"), "utf8");
      }
      return { status: 0, signal: null };
    },
  });
  let stdout = "";
  let stderr = "";
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
  const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const err = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  const previous = process.exitCode;
  process.exitCode = undefined;
  let exitCode: number | undefined;
  try {
    program.parse(["node", "ut-tdd", ...args]);
  } finally {
    exitCode = process.exitCode as number | undefined;
    process.exitCode = previous;
    cwd.mockRestore();
    out.mockRestore();
    err.mockRestore();
  }
  return { stdout, stderr, exitCode, inputs };
}

function identity(provider: "codex" | "claude", head: string, pr = 2480): string[] {
  const author = provider === "codex" ? "claude" : "codex";
  const authorModel = provider === "codex" ? MODEL_IDS.claude.sonnet : MODEL_IDS.codex.luna;
  return [
    "--review-pr",
    String(pr),
    "--review-head",
    head,
    "--review-revision",
    `r-${head.slice(0, 8)}`,
    "--review-author-family",
    author,
    "--review-author-model",
    authorModel,
  ];
}

function blindArgs(head: string, task: string, provider: "codex" | "claude" = "codex"): string[] {
  return [
    provider,
    "--role",
    "blind-reviewer",
    "--task",
    task,
    ...identity(provider, head),
    "--execute",
    "--json",
  ];
}

const reviewOf = (result: Run) =>
  JSON.parse(result.stdout.slice(result.stdout.indexOf("{"))).review as {
    ok: boolean;
    reason?: string;
    receipt?: { verdict: string; blockingFindings: string[] };
  };

function expectRefused(root: string, result: Run, reason: string): void {
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(reason);
  expect(result.inputs).toHaveLength(0);
  expect(existsSync(join(root, ".ut-tdd", "review"))).toBe(false);
}

describe("(b) 本番の委譲入口は packet を CLI が組む", () => {
  it.each([
    "codex",
    "claude",
  ] as const)("CANDIDATE-U-SRDEN-016: %s は自由文の --task と --task-file を起動前に拒否する", (provider) => {
    const { root, head } = repository();
    const taskFile = join(tempDir("ut-blind-task-"), "task.md");
    writeFileSync(taskFile, CLAIM, "utf8");
    for (const taskArgs of [
      ["--task", CLAIM],
      ["--task-file", taskFile],
    ]) {
      const result = run(root, [
        provider,
        "--role",
        "blind-reviewer",
        ...taskArgs,
        ...identity(provider, head),
        "--execute",
      ]);
      expectRefused(root, result, "blind_packet_free_field");
      expect(result.stdout + result.stderr).not.toContain("AUTHOR-CLAIM");
    }
  });

  it("CANDIDATE-U-SRDEN-017: oraclePaths 以外の鍵は鍵の名前だけを出して拒否する", () => {
    const { root, head } = repository();
    const task = JSON.stringify({ oraclePaths: [BLIND_ORACLE_PATH], summary: CLAIM });
    const result = run(root, blindArgs(head, task));
    expectRefused(root, result, "blind_packet_free_field unexpected_key:summary");
    expect(result.stdout + result.stderr).not.toContain("AUTHOR-CLAIM");
  });

  it("CANDIDATE-U-SRDEN-018: 子 process の本文は merge-base の oracle と diff から組んだ packet", () => {
    const { root, head } = repository({
      head: { [BLIND_ORACLE_PATH]: "# oracle\nbase oracle line\nself assessment line\n" },
    });
    writeFileSync(join(root, BLIND_ORACLE_PATH), "# worktree only\n", "utf8");
    const result = run(root, blindArgs(head, BOTH_ROOTS_TASK));
    expect(result.inputs).toHaveLength(1);
    const [input] = result.inputs;
    const oracle = input.slice(input.indexOf("## oracle"), input.indexOf("## diff"));
    expect(oracle).toMatch(/base oracle line[\s\S]*moved oracle line/);
    expect(oracle).not.toContain("self assessment line");
    expect(oracle).not.toContain("worktree only");
    expect(input.slice(input.indexOf("## diff"))).toContain("+self assessment line");
    expect(input).toContain(head);
    expect(input).not.toMatch(/oraclePaths|## 再検対象/);
    expect(reviewOf(result).ok, result.stdout).toBe(true);
  });

  it("CANDIDATE-U-SRDEN-019: oracle と diff が取れなければ起動せず拒否する", () => {
    const { root, head } = repository({ head: { "docs/design/added.md": "new\n" } });
    for (const paths of [
      [],
      ["src/a.md"],
      ["docs/design/../design/blind-oracle.md"],
      ["docs/design/added.md"],
      [BLIND_ORACLE_PATH, "docs/design/added.md"],
    ]) {
      const result = run(root, blindArgs(head, JSON.stringify({ oraclePaths: paths })));
      expectRefused(root, result, "blind_oracle_unavailable");
    }
    expectRefused(root, run(root, blindArgs("f".repeat(40), BLIND_TASK)), "blind_diff_unavailable");
  });

  it("CANDIDATE-U-SRDEN-020: 識別の無い blind は拒否し、reviewer lane の自由文は渡る", () => {
    const { root } = repository();
    const blind = run(root, ["codex", "--role", "blind-reviewer", "--task", CLAIM, "--execute"]);
    expectRefused(root, blind, "blind_review_identity_required");
    const dryRun = run(root, ["codex", "--role", "blind-reviewer", "--task", CLAIM]);
    expect(dryRun.stderr).toContain("blind_review_identity_required");
    expect(dryRun.stdout).not.toContain("AUTHOR-CLAIM");
    const reviewer = run(root, ["codex", "--role", "reviewer", "--task", CLAIM, "--execute"]);
    expect(reviewer.inputs).toHaveLength(1);
    expect(reviewer.inputs[0]).toContain(CLAIM);
  });

  it("CANDIDATE-U-SRDEN-021: live 経路は依頼本文の blind-oracle の path だけを渡す", () => {
    const { root, head } = repository();
    const consume = (body: string) => {
      const memoryPath = join(root, ".ut-tdd", "memory", "feedback-blind.md");
      mkdirSync(join(root, ".ut-tdd", "memory"), { recursive: true });
      writeFileSync(memoryPath, body, "utf8");
      const request = {
        memoryId: "memory:blind-live",
        pr: 2480,
        exactHead: head,
        reviewRevision: "r-live",
        authorFamily: "codex" as const,
        authorModel: MODEL_IDS.codex.luna,
        requestedAt: "2026-12-22T00:00:00.000Z",
      };
      const issued = issueReviewRequest({ repoRoot: root, request });
      if (!issued.ok) throw new Error(issued.reason);
      const envelope: ClaudeReviewInboxEntry = {
        schemaVersion: "ut-tdd.claude-inbox/v3",
        purpose: "review",
        id: "memory:blind-live:review",
        memoryId: request.memoryId,
        body: "prose",
        originRuntime: "codex",
        operationId: "review-blind",
        targetWorkspaceId: "a".repeat(64),
        createdAt: "2026-12-22T00:00:00.000Z",
        requestDigest: issued.digest,
        requestPath: relative(root, issued.path),
        memoryPath: relative(root, memoryPath),
        pr: request.pr,
        exactHead: request.exactHead,
        reviewRevision: request.reviewRevision,
        authorFamily: request.authorFamily,
      };
      const runReview = vi.fn((_input: { provider: string; args: readonly string[] }) => ({
        ok: false as const,
        reason: "stop",
      }));
      const result = consumeLiveReview({
        repoRoot: root,
        envelope,
        ports: {
          providerAvailable: () => true,
          resolveTaskFile: () => memoryPath,
          runReview,
          publishReceipt: vi.fn(),
        },
      });
      return { result, runReview };
    };
    const sent = consume(
      `---\nkind: project\n---\n\n${CLAIM}\r\nblind-oracle: ${BLIND_ORACLE_PATH}\r\nblind-oracle: docs/governance/b.md\n  blind-oracle: docs/design/indented.md\n`,
    );
    const args = sent.runReview.mock.calls[0]?.[0].args ?? [];
    expect(args).not.toContain("--task-file");
    expect(args[args.indexOf("--task") + 1]).toBe(
      JSON.stringify({ oraclePaths: [BLIND_ORACLE_PATH, "docs/governance/b.md"] }),
    );
    expect(args.join(" ")).not.toContain("AUTHOR-CLAIM");
    const missing = consume(`${CLAIM}\n`);
    expect(missing.result).toEqual({ ok: false, reason: "blind_oracle_missing" });
    expect(missing.runReview).not.toHaveBeenCalled();
  });
});

const FLAG_A = "ATTACK: H1-ATTACK-TEXT\nH1-PROSE-TEXT\nVERDICT: FLAG\nFINDING[correctness]: 指摘A";

/** H1 の FLAG を記録してから H2 を積んだ repo。 */
function rereviewRepo(first = FLAG_A) {
  const { root, head: h1 } = repository();
  const reviewed = run(root, blindArgs(h1, BLIND_TASK), first);
  if (!reviewOf(reviewed).ok) throw new Error(reviewed.stdout);
  const h2 = commitFiles(root, { "src/a.ts": "export const a = 2;\n" }, "fix");
  return { root, h1, h2 };
}

describe("(b) 再検対象は custody から導く", () => {
  it("CANDIDATE-U-SRDEN-022: 消した worktree の前回指摘と差分だけを、別の worktree の再検へ渡す", () => {
    const { root, head: h1 } = repository();
    const first = join(tempDir("ut-blind-wt-"), "first");
    git(root, "worktree", "add", "-q", "--detach", first, h1);
    run(resolveRepositoryRoot(first), blindArgs(h1, BLIND_TASK), FLAG_A);
    git(root, "worktree", "remove", "--force", first);
    const h2 = commitFiles(root, { "src/a.ts": "export const a = 2;\n" }, "fix");
    const second = join(tempDir("ut-blind-wt-"), "second");
    git(root, "worktree", "add", "-q", "--detach", second, h2);
    const result = run(resolveRepositoryRoot(second), blindArgs(h2, BLIND_TASK));
    const [input] = result.inputs;
    const section = input.slice(input.indexOf("## 再検対象"));
    expect(section).toContain("prev-1: 指摘A");
    expect(section).toContain(h1);
    expect(section).toContain("+export const a = 2;");
    expect(section).toContain("-export const a = 1;");
    expect(input).not.toContain("H1-ATTACK-TEXT");
    expect(input).not.toContain("H1-PROSE-TEXT");
    expect(input.indexOf("# blind review packet")).toBe(0);
  });

  it("CANDIDATE-U-SRDEN-022: 前回は同じ PR の別 head で追記順が最後の completed。同じ head、superseded、conflict は除く", () => {
    const { root, head: h1 } = repository();
    const h2 = commitFiles(root, { "src/a.ts": "export const a = 2;\n" });
    const h3 = commitFiles(root, { "src/a.ts": "export const a = 3;\n" });
    const event = (
      digest: string,
      exactHead: string,
      finding: string,
      extra: Partial<ReviewCustodyAuditEvent> = {},
    ): ReviewCustodyAuditEvent => ({
      kind: "attempt_completed",
      requestDigest: digest.repeat(64),
      attempt: 1,
      exactHead,
      verdictPath: "verdict.txt",
      recordedAt: "2026-12-22T00:00:00.000Z",
      reason: "review_completed",
      provider: "claude",
      model: MODEL_IDS.claude.opus,
      exitCode: 0,
      receiptFileDigest: "e".repeat(64),
      verdictDigest: "f".repeat(64),
      pr: 2480,
      blockingFindings: [finding],
      ...extra,
    });
    const derive = () =>
      deriveRereviewTarget({
        repoRoot: root,
        git: new SystemGitCommandPort(root),
        pr: 2480,
        exactHead: h3,
      });
    for (const entry of [
      event("1", h1, "old"),
      // 辞書順と追記順が逆でも、追記順の最後を取る。
      event("0", h2, "latest", { recordedAt: "2026-12-01T00:00:00.000Z" }),
      event("2", h3, "same head"),
      event("3", h1, "superseded"),
      event("3", h1, "superseded", {
        kind: "superseded_attempt",
        attempt: 2,
        supersededAttempt: 1,
      }),
      event("4", h1, "conflict"),
      event("4", h1, "conflict", { kind: "attempt_outcome_conflict" }),
      event("5", h1, "other pr", { pr: 1 }),
    ])
      appendReviewCustodyAudit(root, entry);
    expect(derive()).toEqual({ kind: "rereview", previousHead: h2, findings: ["latest"] });
    appendReviewCustodyAudit(root, event("6", h1, "unused", { blockingFindings: [] }));
    expect(derive()).toEqual({ kind: "initial" });
  });

  it("CANDIDATE-U-SRDEN-022: 再検用の欄を持つ completed を provider judgment も読み、欄の型と PR の不一致は拒否する", async () => {
    const { root, head } = repository({ base: PROJECT_IDENTITY_FILES });
    git(root, "remote", "add", "origin", "https://github.com/acme/widget.git");
    run(root, blindArgs(head, BLIND_TASK), FLAG_A);
    const path = reviewCustodyAuditPath(root);
    const audit = readFileSync(path, "utf8");
    const completed = audit.split("\n").find((line) => line.includes('"attempt_completed"'));
    const { requestDigest, pr, blockingFindings } = JSON.parse(completed ?? "{}");
    expect({ pr, blockingFindings }).toEqual({ pr: 2480, blockingFindings: ["指摘A"] });
    const compose = () => composeProviderJudgment({ repoRoot: root, requestDigest, attempt: 1 });
    await expect(compose()).resolves.toMatchObject({ ok: true });
    writeFileSync(path, audit.replace('"pr":2480', '"pr":9999'), "utf8");
    await expect(compose()).resolves.toEqual({ ok: false, reason: "identity_mismatch" });
    writeFileSync(path, audit.replace('["指摘A"]', "[1]"), "utf8");
    await expect(compose()).resolves.toEqual({
      ok: false,
      reason: "invocation_fact_schema_invalid",
    });
  });

  it("CANDIDATE-U-SRDEN-023: 無関係な B は preference なら通り、接頭辞の無い correctness は receipt なし", () => {
    const passed = rereviewRepo();
    const ok = reviewOf(
      run(
        passed.root,
        blindArgs(passed.h2, BLIND_TASK),
        "ATTACK: x\nVERDICT: PASS\nFINDING[preference]: 既存欠陥B",
      ),
    );
    expect(ok.ok).toBe(true);
    expect(ok.receipt?.blockingFindings).toEqual([]);
    const flagged = rereviewRepo();
    const denied = run(
      flagged.root,
      blindArgs(flagged.h2, BLIND_TASK),
      "VERDICT: FLAG\nFINDING[correctness]: 既存欠陥B",
    );
    expect(reviewOf(denied)).toEqual({ ok: false, reason: "rereview_finding_unscoped" });
    expect(denied.exitCode).not.toBe(0);
  });

  it.each([
    ["prev-1: 未是正", undefined],
    ["regression: 是正で壊れた", undefined],
    ["prev-9: 存在しない番号", "rereview_finding_unscoped"],
    ["prev-1: ok\nFINDING[correctness]: 無関係", "rereview_finding_unscoped"],
  ])("CANDIDATE-U-SRDEN-024: 再検の FLAG %s", (finding, reason) => {
    const { root, h2 } = rereviewRepo();
    const review = reviewOf(
      run(root, blindArgs(h2, BLIND_TASK), `VERDICT: FLAG\nFINDING[correctness]: ${finding}`),
    );
    expect(review.reason).toBe(reason);
    expect(review.receipt?.verdict).toBe(reason ? undefined : "FLAG");
  });

  it("CANDIDATE-U-SRDEN-024: policy の早期終了は接頭辞の検査をしない", () => {
    const { root, h2 } = rereviewRepo();
    const review = reviewOf(
      run(
        root,
        blindArgs(h2, BLIND_TASK),
        "POLICY: VIOLATION HP-001\nVERDICT: FLAG\nFINDING[correctness]: policy 違反",
      ),
    );
    expect(review.receipt?.verdict).toBe("FLAG");
  });

  it("CANDIDATE-U-SRDEN-025: 読めない audit と前回 head の欠落は拒否し、他の PR の指摘は混ぜない", () => {
    const broken = rereviewRepo();
    appendFileSync(reviewCustodyAuditPath(broken.root), "{broken\n", "utf8");
    const corrupt = run(broken.root, blindArgs(broken.h2, BLIND_TASK));
    expect(corrupt.stderr).toContain("blind_rereview_unavailable");
    expect(corrupt.inputs).toHaveLength(0);

    const gone = rereviewRepo();
    const path = reviewCustodyAuditPath(gone.root);
    writeFileSync(path, readFileSync(path, "utf8").replaceAll(gone.h1, "d".repeat(40)), "utf8");
    const missing = run(gone.root, blindArgs(gone.h2, BLIND_TASK));
    expect(missing.stderr).toContain("blind_rereview_unavailable");
    expect(missing.inputs).toHaveLength(0);

    const other = rereviewRepo();
    const args = blindArgs(other.h2, BLIND_TASK);
    args[args.indexOf("--review-pr") + 1] = "9999";
    const unrelated = run(other.root, args, "VERDICT: FLAG\nFINDING[correctness]: 新規");
    expect(unrelated.inputs[0]).not.toContain("## 再検対象");
    expect(unrelated.inputs[0]).not.toContain("指摘A");
    expect(reviewOf(unrelated).receipt?.verdict).toBe("FLAG");
  });
});
