// 同じ head で審査をやり直せること、判定が worktree の場所に縛られないこと、FLAG が消えないこと。
// oracle: dev/docs/test-design/harness/L7-unit/L7-review-verdict-rejection-recovery-test-design.md (CANDIDATE-U-RVREJ-011〜028)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPolicyCustody } from "../../src/feedback/policy-gate-facts.ts";
import {
  canonicalizeReviewRequest,
  issueReviewRequest,
  projectReviewVerdict,
  type ReviewAttestationRequest,
} from "../../src/feedback/review-attestation.ts";
import { evaluateMergeGate, loadReviewInputs } from "../../src/feedback/review-merge-gate.ts";
import {
  beginReviewAttempt,
  readReviewCustodyAudit,
  recordReviewAttemptFailure,
  reviewCustodyAuditPath,
  reviewIdentityDigest,
} from "../../src/feedback/review-verdict-custody.ts";
import { okAttestation } from "./support/review-attestation-namespaces.ts";

// 実 git を何度も起動するので、混んだ PC では既定の 5 秒に収まらない。
vi.setConfig({ testTimeout: 60_000 });

const HEAD = "a".repeat(40);
const PR = 77;
const roots: string[] = [];
type Family = "codex" | "claude";
type Verdict = "PASS" | "FLAG";
const opposite = (family: Family): Family => (family === "codex" ? "claude" : "codex");
/** 代替の理由がある依頼だけ、著者と同じ family が審査する。 */
const reviewerOf = (value: ReviewAttestationRequest): Family =>
  value.fallbackReason ? value.authorFamily : opposite(value.authorFamily);
const MODEL = { claude: "claude-opus-5-5", codex: "gpt-6.1-sol" } as const;

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function repo(): string {
  const root = mkdtempSync(join(tmpdir(), "ut-rv-retry-"));
  roots.push(root);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "--quiet");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "--allow-empty", "-qm", "x");
  return root;
}

function addWorktree(root: string, name: string): string {
  const path = `${root}-${name}`;
  roots.push(path);
  execFileSync("git", ["worktree", "add", "--quiet", "--detach", path], {
    cwd: root,
    stdio: "ignore",
  });
  return path;
}

function foldWorktree(root: string, path: string): void {
  execFileSync("git", ["worktree", "remove", "--force", path], { cwd: root, stdio: "ignore" });
  expect(existsSync(path)).toBe(false);
}

function request(
  authorFamily: Family = "codex",
  requestedAt = "2026-12-24T00:00:00.000Z",
  memoryId = "memory:retry",
): ReviewAttestationRequest {
  return canonicalizeReviewRequest({
    memoryId,
    pr: PR,
    exactHead: HEAD,
    reviewRevision: "r1",
    authorFamily,
    requestedAt,
  });
}

function begin(root: string, value: ReviewAttestationRequest) {
  const provider = reviewerOf(value);
  return beginReviewAttempt({ repoRoot: root, request: value, provider, model: MODEL[provider] });
}

/** 依頼を保存して attempt を始める (委譲 CLI と同じ順)。 */
function start(root: string, value: ReviewAttestationRequest): { attempt: number; path: string } {
  const issued = issueReviewRequest({ repoRoot: root, request: value, strict: true });
  if (!issued.ok) throw new Error(issued.reason);
  const attempt = begin(root, value);
  if (!attempt.ok) throw new Error(attempt.reason);
  return attempt;
}

function verdictText(value: ReviewAttestationRequest, attempt: number, verdict: Verdict): string {
  const provider = reviewerOf(value);
  return [
    "schema_version: ut-tdd.review-verdict/v1",
    `request_digest: ${reviewIdentityDigest(value)}`,
    `attempt: ${attempt}`,
    `pr: ${value.pr}`,
    `exact_head: ${value.exactHead}`,
    `review_revision: ${value.reviewRevision}`,
    `reviewer_provider: ${provider}`,
    `reviewer_model: ${MODEL[provider]}`,
    `invocation_nonce: ${value.invocationNonce}`,
    "",
    `VERDICT: ${verdict}`,
    ...(verdict === "FLAG" ? ["FINDING[correctness]: broken"] : []),
  ].join("\n");
}

function finish(input: {
  root: string;
  value: ReviewAttestationRequest;
  started: { attempt: number; path: string };
  verdict: Verdict;
  at?: string;
  exitCode?: number;
}) {
  const { root, value, started, verdict } = input;
  const provider = reviewerOf(value);
  writeFileSync(started.path, verdictText(value, started.attempt, verdict), "utf8");
  return projectReviewVerdict({
    repoRoot: root,
    request: value,
    attestation: {
      provider,
      model: MODEL[provider],
      pr: value.pr,
      head: value.exactHead,
      reviewRevision: value.reviewRevision,
      startedAt: value.requestedAt,
      completedAt: input.at ?? "2026-12-24T01:00:00.000Z",
      ...okAttestation(input.exitCode ?? 0, "reviewer"),
      attempt: started.attempt,
      invocationNonce: value.invocationNonce,
    },
    verdictFile: started.path,
  });
}

function gate(root: string) {
  return evaluateMergeGate({
    ...loadReviewInputs(root),
    pr: PR,
    now: "2026-12-24T09:00:00.000Z",
    facts: {
      pr: PR,
      headSha: HEAD,
      evaluatedHeadSha: HEAD,
      state: "OPEN",
      checksGreen: true,
      isDraft: false,
      mergeable: "MERGEABLE",
      mergeStateStatus: "CLEAN",
    } as never,
  });
}

describe("A01: 途中で止まった審査を同じ head でやり直す", () => {
  it("CANDIDATE-U-RVREJ-011: 判定の無い attempt の後に次の attempt を始められ、PASS で merge できる", () => {
    const root = repo();
    const value = request();
    expect(start(root, value).attempt).toBe(1);
    expect(gate(root).reasons).toContain("pending_request_for_head");

    const second = start(root, value);
    expect(second.attempt).toBe(2);
    expect(gate(root).reasons).toContain("pending_request_for_head");
    expect(finish({ root, value, started: second, verdict: "PASS" })).toMatchObject({ ok: true });
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
  });

  it("CANDIDATE-U-RVREJ-012: FLAG を書いて記録の前に止まった attempt は、やり直しで消せない", () => {
    const root = repo();
    const value = request();
    const first = start(root, value);
    writeFileSync(first.path, verdictText(value, 1, "FLAG"), "utf8");
    expect(begin(root, value)).toEqual({ ok: false, reason: "attempt_outcome_indeterminate" });
    const other = addWorktree(root, "b");
    expect(begin(other, value)).toEqual({ ok: false, reason: "attempt_outcome_indeterminate" });
    expect(gate(root).ok).toBe(false);
  });

  it("CANDIDATE-U-RVREJ-013: 次の attempt の開始の直後に止まっても、その次を始められる", () => {
    const root = repo();
    const value = request();
    start(root, value);
    const second = start(root, value);
    rmSync(join(second.path, ".."), { recursive: true });
    expect(begin(root, value)).toMatchObject({ ok: true, attempt: 3 });
  });

  it.each([
    ["PASS", "FLAG"],
    ["FLAG", "PASS"],
  ] as const)("CANDIDATE-U-RVREJ-014: 並んで走った 2 つの attempt が %s と %s なら merge を拒否する", (first, second) => {
    const root = repo();
    const value = request();
    const one = start(root, value);
    const two = start(root, value);
    finish({ root, value, started: one, verdict: first });
    finish({ root, value, started: two, verdict: second, at: "2026-12-24T01:05:00.000Z" });
    const decision = gate(root);
    expect(decision.ok).toBe(false);
    expect(decision.reasons).toContain("flagged");
  });

  it("CANDIDATE-U-RVREJ-014: 並んで走った 2 つの attempt がどちらも PASS なら merge できる", () => {
    const root = repo();
    const value = request();
    const one = start(root, value);
    const two = start(root, value);
    finish({ root, value, started: two, verdict: "PASS" });
    finish({ root, value, started: one, verdict: "PASS", at: "2026-12-24T01:05:00.000Z" });
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
  });

  it("CANDIDATE-U-RVREJ-015: 前の attempt の FLAG が未記録で残る間、後の attempt の PASS は receipt にならない", () => {
    const root = repo();
    const value = request();
    const one = start(root, value);
    const two = start(root, value);
    writeFileSync(one.path, verdictText(value, 1, "FLAG"), "utf8");
    expect(finish({ root, value, started: two, verdict: "PASS" })).toEqual({
      ok: false,
      reason: "attempt_outcome_indeterminate",
    });
    expect(gate(root).ok).toBe(false);
  });

  it("CANDIDATE-U-RVREJ-015: VERDICT: の後が全角空白の未記録の FLAG も、後の PASS を止める", () => {
    const root = repo();
    const value = request();
    const one = start(root, value);
    const two = start(root, value);
    const flag = verdictText(value, 1, "FLAG").replace("VERDICT: ", "VERDICT:\u3000");
    writeFileSync(one.path, flag, "utf8");
    expect(finish({ root, value, started: two, verdict: "PASS" })).toEqual({
      ok: false,
      reason: "attempt_outcome_indeterminate",
    });
  });
});

describe("A03: 判定は審査した worktree の場所に縛られない", () => {
  it("CANDIDATE-U-RVREJ-016: PASS の後に worktree を畳んでも merge でき、やり直しは終端として拒否される", () => {
    const root = repo();
    const tree = addWorktree(root, "review");
    const value = request();
    expect(
      finish({ root: tree, value, started: start(tree, value), verdict: "PASS" }),
    ).toMatchObject({ ok: true });
    foldWorktree(root, tree);

    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
    expect(issueReviewRequest({ repoRoot: root, request: value, strict: true })).toEqual({
      ok: false,
      reason: "review_receipt_already_exists",
    });
    const policy = readPolicyCustody(root, PR, HEAD);
    expect(policy).toHaveLength(1);
    expect(policy[0]?.verdictText).toContain("VERDICT: PASS");
  });

  it("CANDIDATE-U-RVREJ-017: FLAG の後に worktree を畳んでも FLAG は残り、別の依頼の PASS で消えない", () => {
    const root = repo();
    const tree = addWorktree(root, "review");
    const value = request();
    finish({ root: tree, value, started: start(tree, value), verdict: "FLAG" });
    foldWorktree(root, tree);
    expect(begin(root, value)).toEqual({ ok: false, reason: "review_receipt_already_exists" });

    const later = request("claude", "2026-12-24T02:00:00.000Z");
    finish({
      root,
      value: later,
      started: start(root, later),
      verdict: "PASS",
      at: "2026-12-24T03:00:00.000Z",
    });
    const decision = gate(root);
    expect(decision.ok).toBe(false);
    expect(decision.reasons).toContain("flagged");
  });

  it("CANDIDATE-U-RVREJ-018: 失敗した attempt の worktree を畳んだ後、別の場所で次の attempt を始められる", () => {
    const root = repo();
    const tree = addWorktree(root, "review");
    const value = request();
    const first = start(tree, value);
    expect(finish({ root: tree, value, started: first, verdict: "PASS", exitCode: 7 }).ok).toBe(
      false,
    );
    foldWorktree(root, tree);
    const second = start(root, value);
    expect(second.attempt).toBe(2);
    expect(finish({ root, value, started: second, verdict: "PASS" })).toMatchObject({ ok: true });
    expect(gate(root).ok).toBe(true);
  });

  it("CANDIDATE-U-RVREJ-019: 控えの本文が digest と合わなければ判定として使わない", () => {
    const root = repo();
    const tree = addWorktree(root, "review");
    const value = request();
    finish({ root: tree, value, started: start(tree, value), verdict: "FLAG" });
    foldWorktree(root, tree);
    const path = reviewCustodyAuditPath(root);
    const text = readFileSync(path, "utf8");
    const forged = text.replaceAll('\\"verdict\\": \\"FLAG\\"', '\\"verdict\\": \\"PASS\\"');
    expect(forged).not.toBe(text);
    writeFileSync(path, forged, "utf8");
    expect(gate(root)).toMatchObject({ ok: false, verdict: null });
  });
});

describe("A15: 壊れた記録", () => {
  it("CANDIDATE-U-RVREJ-022: 壊れた依頼 file・receipt・監査の行があっても、審査と merge を止めない", () => {
    const root = repo();
    for (const category of ["requests", "receipts"]) {
      mkdirSync(join(root, ".ut-tdd", "review", category), { recursive: true });
      writeFileSync(join(root, ".ut-tdd", "review", category, "broken.json"), '{"pr": 9', "utf8");
    }
    const path = reviewCustodyAuditPath(root);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, '{"kind":"attempt_comp\n', "utf8");
    const value = request();
    finish({ root, value, started: start(root, value), verdict: "PASS" });
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
    // 依頼は一時 file から置き換えるので、書きかけの file は残らない。
    expect(readdirSync(join(root, ".ut-tdd", "review", "requests"))).toHaveLength(2);
  });
});

describe("A02: 著者 family を誤った依頼", () => {
  const wrong = () => request("claude", "2026-12-24T00:00:00.000Z");
  const right = () => request("codex", "2026-12-24T00:30:00.000Z");

  it("CANDIDATE-U-RVREJ-020: 同じ memoryId の後の依頼が PASS すれば、判定の無い前の依頼は merge を止めない", () => {
    const root = repo();
    start(root, wrong());
    const value = right();
    const started = start(root, value);
    expect(gate(root).reasons).toContain("pending_request_for_head");
    finish({ root, value, started, verdict: "PASS" });
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
    expect(readReviewCustodyAudit(root).length).toBeGreaterThan(0);
  });

  it("CANDIDATE-U-RVREJ-021: 前の依頼に FLAG があれば、記録済みでも未記録でも置き換わらない", () => {
    for (const recorded of [true, false]) {
      const root = repo();
      const old = wrong();
      const first = start(root, old);
      if (recorded) finish({ root, value: old, started: first, verdict: "FLAG" });
      else writeFileSync(first.path, verdictText(old, 1, "FLAG"), "utf8");
      const value = right();
      finish({ root, value, started: start(root, value), verdict: "PASS" });
      expect(gate(root).ok, `recorded=${recorded}`).toBe(false);
    }
  });

  it("CANDIDATE-U-RVREJ-023: 同じ head に PASS があれば、未着手の余分な依頼は出た順や memoryId によらず止めない", () => {
    for (const pending of [
      request("claude", "2026-12-24T02:00:00.000Z"),
      request("claude", "2026-12-24T00:00:00.000Z", "memory:other"),
    ]) {
      const root = repo();
      const value = right();
      expect(issueReviewRequest({ repoRoot: root, request: pending, strict: true }).ok).toBe(true);
      expect(gate(root).reasons).toContain("pending_request_for_head");
      finish({ root, value, started: start(root, value), verdict: "PASS" });
      expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
    }
  });

  it("CANDIDATE-U-RVREJ-029: 審査の途中の余分な依頼は止め、結果が記録されたら外す", () => {
    const root = repo();
    const value = right();
    const extra = request("claude", "2026-12-24T00:00:00.000Z", "memory:other");
    const running = start(root, extra);
    finish({ root, value, started: start(root, value), verdict: "PASS" });
    expect(gate(root).reasons).toContain("pending_request_for_head");
    const provider = reviewerOf(extra);
    const recorded = recordReviewAttemptFailure({
      repoRoot: root,
      request: extra,
      attempt: running.attempt,
      provider,
      model: MODEL[provider],
      exitCode: 1,
      verdictPath: running.path,
    });
    expect(recorded.ok).toBe(true);
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
  });
});

describe("A16: 誤判定の FLAG の訂正", () => {
  const flagged = (root: string) => {
    const value = request();
    finish({ root, value, started: start(root, value), verdict: "FLAG" });
  };
  const pass = (root: string, value: ReviewAttestationRequest) =>
    finish({
      root,
      value,
      started: start(root, value),
      verdict: "PASS",
      at: "2026-12-24T03:00:00.000Z",
    });

  it("CANDIDATE-U-RVREJ-024: FLAG を出した family が、FLAG の後の依頼で PASS すれば同じ head で merge できる", () => {
    const root = repo();
    flagged(root);
    expect(gate(root).reasons).toContain("flagged");
    pass(root, request("codex", "2026-12-24T02:00:00.000Z", "memory:correction"));
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS", reasons: [] });
  });

  it("CANDIDATE-U-RVREJ-025: FLAG より前に出た依頼の PASS と、別の family の PASS は FLAG を消さない", () => {
    for (const other of [
      request("codex", "2026-12-24T00:30:00.000Z", "memory:parallel"),
      request("claude", "2026-12-24T02:00:00.000Z", "memory:other-family"),
    ]) {
      const root = repo();
      flagged(root);
      pass(root, other);
      expect(gate(root).reasons).toContain("flagged");
    }
  });
});

describe("A08: 別 family が使えないときの代替の審査", () => {
  const fallback = (value: ReviewAttestationRequest) => ({
    ...value,
    fallbackReason: "gpt-6.1-sol: usage limit 2026-12-24T00:00Z",
  });

  it("CANDIDATE-U-RVREJ-026: 理由を記録した同じ family の審査で merge できる", () => {
    const root = repo();
    const value = fallback(request());
    finish({ root, value, started: start(root, value), verdict: "PASS" });
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS", reasons: [] });
    expect(readPolicyCustody(root, PR, HEAD)).toMatchObject([{ independent: false }]);
  });

  it("CANDIDATE-U-RVREJ-027: 理由の無い同じ family の審査は始められず、代替の FLAG も merge を止める", () => {
    const root = repo();
    const value = request();
    expect(
      beginReviewAttempt({ repoRoot: root, request: value, provider: "codex", model: MODEL.codex }),
    ).toEqual({ ok: false, reason: "same_family_reviewer_denied" });
    const substitute = fallback(value);
    finish({ root, value: substitute, started: start(root, substitute), verdict: "FLAG" });
    expect(gate(root).reasons).toContain("flagged");
  });

  it("CANDIDATE-U-RVREJ-028: 別 family の審査が利用上限で失敗した依頼を、同じ依頼のまま代替に切り替えられる", () => {
    const root = repo();
    const value = request();
    finish({ root, value, started: start(root, value), verdict: "PASS", exitCode: 1 });
    expect(gate(root).ok).toBe(false);
    const substitute = fallback(value);
    const second = start(root, substitute);
    expect(second.attempt).toBe(2);
    finish({ root, value: substitute, started: second, verdict: "PASS" });
    expect(gate(root)).toMatchObject({ ok: true, verdict: "PASS" });
  });
});
