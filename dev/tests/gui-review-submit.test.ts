import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerLiveReviewCommands } from "../../src/cli/review-live.ts";
import {
  issueReviewRequest,
  type ReviewAttestationRequest,
} from "../../src/feedback/review-attestation.ts";
import { evaluateMergeGate, loadReviewInputs } from "../../src/feedback/review-merge-gate.ts";
import { readReviewCustodyAudit } from "../../src/feedback/review-verdict-custody.ts";
import { resolveReviewerSession } from "../../src/runtime/reviewer-session.ts";
import { prepareReviewFixtureRoot, withReviewHome } from "./support/delegation-record-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: dev/docs/design/harness/L6-function-design/gui-review-submit.md (Issue #907)
// oracle: dev/docs/test-design/harness/L7-unit/L7-gui-review-submit-test-design.md (CANDIDATE-U-GUIRV-001〜012)

type Family = "codex" | "claude";

const HEAD = "a".repeat(40);
const PR = 907;
const CLAUDE_ID = "11111111-2222-4333-8444-555555555555";
const CODEX_ID = "01a2a5e2-0eef-7290-9b68-a382146c8a85";
const PASS = "ATTACK: replayed an old head -> denied\nVERDICT: PASS\nREFACTOR: not-applicable\n";
const FLAG =
  "VERDICT: FLAG\nFINDING[correctness]: the guard fails open\nREFACTOR: not-applicable\n";
const SESSION_KEYS = ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID"] as const;
const roots: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) removeTestTree(root);
});

function home(): string {
  return process.env.USERPROFILE ?? "";
}

/** 実物と同じ形の session 記録を一時 home に置く。 */
function writeSession(family: Family, models: readonly string[]): void {
  if (family === "claude") {
    const directory = join(home(), ".claude", "projects", "opened-in-gui");
    mkdirSync(directory, { recursive: true });
    const line = (model: string, isSidechain = false) =>
      JSON.stringify({ type: "assistant", isSidechain, message: { model } });
    writeFileSync(
      join(directory, `${CLAUDE_ID}.jsonl`),
      [
        JSON.stringify({ type: "queue-operation" }),
        ...models.map((model) => line(model)),
        line("claude-haiku-4-5", true),
        line("<synthetic>"),
      ].join("\n"),
    );
    return;
  }
  const directory = join(home(), ".codex", "sessions", "2026", "12", "24");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, `rollout-2026-12-24T10-00-00-${CODEX_ID}.jsonl`),
    [
      JSON.stringify({
        type: "session_meta",
        payload: { id: CODEX_ID, originator: "codex_vscode" },
      }),
      ...models.map((model) => JSON.stringify({ type: "turn_context", payload: { model } })),
    ].join("\n"),
  );
}

function openSession(...families: Family[]): void {
  for (const key of SESSION_KEYS) vi.stubEnv(key, undefined);
  if (families.includes("claude")) {
    vi.stubEnv("CLAUDECODE", "1");
    vi.stubEnv("CLAUDE_CODE_SESSION_ID", CLAUDE_ID);
  }
  if (families.includes("codex")) vi.stubEnv("CODEX_THREAD_ID", CODEX_ID);
}

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "ut-gui-review-"));
  roots.push(prepareReviewFixtureRoot(root, "fixture/gui-review"));
  withReviewHome(root);
  writeSession("claude", ["claude-opus-5-6"]);
  writeSession("codex", ["gpt-6-luna", "gpt-6.1-sol"]);
  return root;
}

function issue(root: string, authorFamily: Family, over: Partial<ReviewAttestationRequest> = {}) {
  const issued = issueReviewRequest({
    repoRoot: root,
    strict: true,
    request: {
      memoryId: "memory:gui-review",
      pr: PR,
      exactHead: HEAD,
      reviewRevision: "gui-review-1",
      authorFamily,
      requestedAt: "2026-12-24T00:00:00.000Z",
      ...over,
    },
  });
  if (!issued.ok) throw new Error(issued.reason);
  return issued;
}

const runReview = vi.fn(() => {
  throw new Error("a second reviewer process must not start");
});

async function cli(root: string, args: readonly string[], currentHead = HEAD) {
  let stdout = "";
  let stderr = "";
  const publishReceipt = vi.fn();
  const program = new Command().exitOverride();
  registerLiveReviewCommands(program.command("review"), {
    repoRoot: () => root,
    providerAvailable: () => true,
    validateReviewSubject: (_root, _pr, head) =>
      head === currentHead ? { ok: true } : { ok: false, reason: "pull_request_head_mismatch" },
    runReview,
    publishReceipt,
  });
  const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const err = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  const saved = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync(["node", "ut-tdd", "review", ...args]);
    return { code: process.exitCode ?? 0, stdout, stderr, publishReceipt };
  } finally {
    process.exitCode = saved;
    out.mockRestore();
    err.mockRestore();
  }
}

function submit(root: string, body?: string, currentHead = HEAD) {
  const args = ["submit", "--pr", String(PR), "--head", HEAD];
  if (body !== undefined) {
    const file = join(home(), "verdict-draft.txt");
    writeFileSync(file, body);
    args.push("--verdict-file", file);
  }
  return cli(root, args, currentHead);
}

function files(root: string, category: "requests" | "receipts" | "verdicts"): string[] {
  const directory = join(root, ".ut-tdd", "review", category);
  return existsSync(directory) ? readdirSync(directory) : [];
}

function gate(root: string) {
  return evaluateMergeGate({
    pr: PR,
    ...loadReviewInputs(root),
    facts: {
      pr: PR,
      headSha: HEAD,
      evaluatedHeadSha: HEAD,
      state: "OPEN",
      checksGreen: true,
      isDraft: false,
      mergeable: "MERGEABLE",
    },
    now: new Date(Date.now() + 1_000).toISOString(),
  });
}

function expectUntouched(root: string): void {
  expect(files(root, "receipts")).toEqual([]);
  expect(files(root, "verdicts")).toEqual([]);
  expect(readReviewCustodyAudit(root)).toEqual([]);
}

describe("GUI review submit (Issue #907)", () => {
  it("CANDIDATE-U-GUIRV-001: Codex 著の PR を Claude のセッションが 1 回の審査で合流可能にする", async () => {
    const root = fixture();
    issue(root, "codex");
    expect(gate(root).ok).toBe(false);
    openSession("claude");
    const result = await submit(root, PASS);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
    expect(loadReviewInputs(root).receipts).toMatchObject([
      { pr: PR, head: HEAD, reviewerFamily: "claude", verdict: "PASS" },
    ]);
    expect(gate(root)).toMatchObject({ ok: true, reasons: [] });
    expect(readReviewCustodyAudit(root)).toMatchObject([
      { kind: "attempt_completed", provider: "claude", model: "claude-opus-5-6" },
    ]);
    expect(result.publishReceipt).toHaveBeenCalledTimes(1);
    expect(runReview).not.toHaveBeenCalled();
  });

  it("CANDIDATE-U-GUIRV-002: Claude 著の PR を dispatch から Codex のセッションの提出まで通す", async () => {
    const root = fixture();
    const memory = join(root, ".ut-tdd", "memory", "feedback-gui.md");
    mkdirSync(join(root, ".ut-tdd", "memory"), { recursive: true });
    writeFileSync(
      memory,
      '---\nmemory_id: memory:gui\nkind: feedback\ntitle: "gui"\ntags: []\nupdated_at: 2026-12-24T00:00:00.000Z\n---\nreview task\n',
    );
    const args = [
      "live-dispatch",
      "--memory-id=memory:gui",
      "--memory-path=.ut-tdd/memory/feedback-gui.md",
      `--pr=${PR}`,
      `--head=${HEAD}`,
      "--revision=gui-1",
      "--author-family=claude",
    ];
    const dispatched = await cli(root, args);
    expect(dispatched.code, dispatched.stderr).toBe(0);
    expect(dispatched.stdout).not.toContain("published");
    expect(dispatched.stdout).toContain(`review submit --pr ${PR} --head ${HEAD}`);
    const json = JSON.parse((await cli(root, [...args, "--json"])).stdout);
    expect(json).toMatchObject({ ok: false, reason: "codex_review_wake_unavailable" });
    expect(files(root, "requests")).toHaveLength(1);

    openSession("codex");
    const result = await submit(root, PASS);
    expect(result.code, result.stderr).toBe(0);
    expect(loadReviewInputs(root).receipts).toMatchObject([
      { reviewerFamily: "codex", verdict: "PASS" },
    ]);
    expect(gate(root)).toMatchObject({ ok: true, reasons: [] });
    expect(runReview).not.toHaveBeenCalled();
  });

  it.each([
    "claude",
    "codex",
  ] as const)("CANDIDATE-U-GUIRV-003: %s 著の PR を同じ family のセッションは提出できない", async (family) => {
    const root = fixture();
    issue(root, family);
    openSession(family);
    const result = await submit(root, PASS);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("same_family_reviewer_denied");
    expectUntouched(root);
  });

  it("CANDIDATE-U-GUIRV-004: PR の head が進んだ後の古い head の判定は通らない", async () => {
    const root = fixture();
    issue(root, "codex");
    openSession("claude");
    const result = await submit(root, PASS, "b".repeat(40));
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("pull_request_head_mismatch");
    expectUntouched(root);
  });

  it("CANDIDATE-U-GUIRV-005: 依頼の無い判定は通らず、request も作らない", async () => {
    const root = fixture();
    openSession("claude");
    const result = await submit(root, PASS);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("review_request_not_found");
    expect(files(root, "requests")).toEqual([]);
    expectUntouched(root);
  });

  it("CANDIDATE-U-GUIRV-006: 同じ依頼への再送は receipt も request も変えない", async () => {
    const root = fixture();
    const issued = issue(root, "codex");
    openSession("claude");
    expect((await submit(root, PASS)).code).toBe(0);
    const receipt = join(root, ".ut-tdd", "review", "receipts", `${issued.digest}.json`);
    const before = [readFileSync(receipt, "utf8"), readFileSync(issued.path, "utf8")];
    for (const body of [PASS, FLAG]) {
      const again = await submit(root, body);
      expect(again.code).toBe(1);
      expect(again.stderr).toContain("review_receipt_already_exists");
    }
    expect([readFileSync(receipt, "utf8"), readFileSync(issued.path, "utf8")]).toEqual(before);
    expect(readReviewCustodyAudit(root)).toHaveLength(1);
  });

  it("CANDIDATE-U-GUIRV-007: 書式の誤りは attempt を消費せず、直して提出できる", async () => {
    const root = fixture();
    issue(root, "codex");
    openSession("claude");
    const copied = `PR #${PR} exact HEAD ${HEAD} のcanonical review receipt。\nverdict=PASS blocking=0\n`;
    expect((await submit(root, copied)).stderr).toContain("verdict_absent");
    expect((await submit(root, "VERDICT: FLAG\n")).stderr).toContain("flag_without_findings");
    expectUntouched(root);
    expect((await submit(root, PASS)).code).toBe(0);
    expect(readReviewCustodyAudit(root)).toMatchObject([{ attempt: 1 }]);
  });

  it("CANDIDATE-U-GUIRV-008: 審査者は環境変数と session 記録の両方から導く", () => {
    fixture();
    const resolveWith = (env: Record<string, string>) =>
      resolveReviewerSession({ env, homeDir: home() });
    const claude = { CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: CLAUDE_ID };
    const codex = { CODEX_THREAD_ID: CODEX_ID };
    expect(resolveWith(claude)).toEqual({
      ok: true,
      provider: "claude",
      sessionId: CLAUDE_ID,
      model: "claude-opus-5-6",
    });
    expect(resolveWith(codex)).toEqual({
      ok: true,
      provider: "codex",
      sessionId: CODEX_ID,
      model: "gpt-6.1-sol",
    });
    const denied = (reason: string) => ({ ok: false, reason });
    expect(resolveWith({ ...claude, ...codex })).toEqual(denied("reviewer_session_ambiguous"));
    expect(resolveWith({})).toEqual(denied("reviewer_session_unresolved"));
    for (const id of ["00000000-0000-4000-8000-000000000000", `../opened-in-gui/${CLAUDE_ID}`])
      expect(resolveWith({ ...claude, CLAUDE_CODE_SESSION_ID: id })).toEqual(
        denied("reviewer_session_record_missing"),
      );
    writeSession("codex", []);
    expect(resolveWith(codex)).toEqual(denied("reviewer_session_model_missing"));
  });

  it("CANDIDATE-U-GUIRV-009: model の下限は保ち、著者との順位は比較しない", async () => {
    const root = fixture();
    issue(root, "codex", { authorModel: "gpt-6.1-sol" });
    openSession("claude");
    writeSession("claude", ["claude-opus-5-6", "claude-haiku-4-5"]);
    const low = await submit(root, PASS);
    expect(low.stderr).toContain("reviewer_model_below_floor");
    expectUntouched(root);
    writeSession("claude", ["claude-opus-5-6"]);
    expect((await submit(root, PASS)).code).toBe(0);
  });

  it("CANDIDATE-U-GUIRV-010: 判定 file が無ければ契約と提出の command を示し、何も書かない", async () => {
    const root = fixture();
    issue(root, "codex");
    openSession("claude");
    const result = await submit(root);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain("FINDING[correctness]:");
    expect(result.stdout).toContain(`review submit --pr ${PR} --head ${HEAD} --verdict-file`);
    expectUntouched(root);
  });

  it("CANDIDATE-U-GUIRV-011: FLAG は記録され、合流を止める", async () => {
    const root = fixture();
    issue(root, "codex");
    openSession("claude");
    expect((await submit(root, FLAG)).code).toBe(0);
    expect(loadReviewInputs(root).receipts).toMatchObject([
      { verdict: "FLAG", blockingFindings: ["the guard fails open"] },
    ]);
    expect(gate(root).ok).toBe(false);
  });

  it("CANDIDATE-U-GUIRV-012: 別 worktree の request を見つけ、曖昧・読めない request は選ばない", async () => {
    const root = fixture();
    const linkedParent = mkdtempSync(join(tmpdir(), "ut-gui-review-linked-"));
    const linked = join(linkedParent, "wt");
    execFileSync("git", ["worktree", "add", "-q", "--detach", linked], { cwd: root });
    roots.unshift(linkedParent);
    issue(linked, "codex");
    openSession("claude");
    const result = await submit(root, PASS);
    expect(result.code, result.stderr).toBe(0);
    expect(files(linked, "receipts")).toHaveLength(1);
    expect(files(root, "receipts")).toEqual([]);
    expect(gate(root)).toMatchObject({ ok: true });

    issue(root, "codex", { memoryId: "memory:other-1" });
    issue(root, "codex", { memoryId: "memory:other-2" });
    expect((await submit(root, PASS)).stderr).toContain("review_request_ambiguous");
    writeFileSync(join(root, ".ut-tdd", "review", "requests", "broken.json"), "{");
    expect((await submit(root, PASS)).stderr).toContain("review_request_unreadable");
    expect(files(root, "receipts")).toEqual([]);
  });
});
