import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { ensureDir } from "../shared/fs.ts";
import { reviewerAdmissionDenial } from "./review-admission-check.ts";
import {
  canonicalJson,
  canonicalReviewRevision,
  isStrictReviewRequest,
  REVIEW_REQUEST_SCHEMA_VERSION,
  type ReviewCustodyRequest,
  reviewIdentityDigest,
  reviewIdentityObject,
} from "./review-identity.ts";
import { reviewInputRoots } from "./review-input-roots.ts";

export {
  canonicalJson,
  canonicalReviewRevision,
  isStrictReviewRequest,
  REVIEW_REQUEST_SCHEMA_VERSION,
  type ReviewCustodyRequest,
  reviewIdentityDigest,
  reviewIdentityObject,
};

export const REVIEW_VERDICT_SCHEMA_VERSION = "ut-tdd.review-verdict/v1" as const;

const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const PROVIDERS = ["codex", "claude"] as const;

export interface ReviewVerdictEnvelope {
  readonly schemaVersion: typeof REVIEW_VERDICT_SCHEMA_VERSION;
  readonly requestDigest: string;
  readonly attempt: number;
  readonly pr: number;
  readonly exactHead: string;
  readonly reviewRevision: string;
  readonly reviewerProvider: "codex" | "claude";
  readonly reviewerModel: string;
  readonly invocationNonce: string;
}

export function reviewVerdictPath(repoRoot: string, requestDigest: string, attempt = 1): string {
  if (!DIGEST_PATTERN.test(requestDigest)) throw new Error("invalid_review_request_digest");
  if (!Number.isSafeInteger(attempt) || attempt < 1) throw new Error("invalid_review_attempt");
  return join(
    resolve(repoRoot),
    ".ut-tdd",
    "review",
    "verdicts",
    requestDigest,
    "attempts",
    `attempt-${attempt}`,
    "verdict.txt",
  );
}

function isContained(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${requireSeparator()}`) && !isAbsoluteLike(rel))
  );
}

function requireSeparator(): string {
  return process.platform === "win32" ? "\\" : "/";
}

function isAbsoluteLike(value: string): boolean {
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);
}

function hasUnsafeText(value: string): boolean {
  return value.includes("\0") || value.split(/[\\/]/).includes("..");
}

/** 既存の親を一つずつ確認し、symlink/junctionを含む経路を拒否する。 */
function assertSafeParents(repoRoot: string, candidate: string): void {
  const root = realpathSync(resolve(repoRoot));
  const absolute = resolve(candidate);
  if (!isContained(root, absolute)) throw new Error("verdict_path_outside_repo");
  const rel = relative(root, absolute);
  if (hasUnsafeText(rel)) throw new Error("verdict_path_invalid");
  const parts = rel.split(/[\\/]/).filter(Boolean);
  let cursor = root;
  for (const part of parts.slice(0, -1)) {
    cursor = join(cursor, part);
    if (!existsSync(cursor)) continue;
    const info = lstatSync(cursor);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("verdict_path_escape");
  }
  if (existsSync(absolute)) {
    const info = lstatSync(absolute);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error("verdict_path_escape");
  }
}

export function assertReviewVerdictPath(input: {
  repoRoot: string;
  requestDigest: string;
  attempt: number;
  verdictPath: string;
}): void {
  const expected = reviewVerdictPath(input.repoRoot, input.requestDigest, input.attempt);
  const supplied = resolve(input.verdictPath);
  if (supplied !== expected || hasUnsafeText(relative(resolve(input.repoRoot), supplied))) {
    throw new Error("verdict_path_identity_mismatch");
  }
  assertSafeParents(input.repoRoot, supplied);
}

function commonDir(repoRoot: string): string {
  const result = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  if (!result) throw new Error("review_custody_common_dir_required");
  return result;
}

export function reviewCustodyAuditPath(repoRoot: string): string {
  return join(commonDir(repoRoot), "ut-tdd-runtime", "review-custody", "review-custody.jsonl");
}

export interface ReviewCustodyAuditEvent {
  readonly kind:
    | "attempt_execution_failed"
    | "attempt_verdict_rejected"
    | "attempt_outcome_conflict"
    | "attempt_completed"
    | "superseded_attempt"
    | "cleanup_pending";
  readonly requestDigest: string;
  readonly attempt: number;
  readonly exactHead: string;
  readonly verdictPath: string;
  readonly recordedAt: string;
  readonly reason: string;
  readonly provider?: "codex" | "claude";
  readonly model?: string;
  readonly receiptDigest?: string;
  readonly exitCode?: number;
  readonly verdictDigest?: string;
  /** sha256 of the exact bytes committed to the review receipt path. */
  readonly receiptFileDigest?: string;
  readonly oldAttemptDigest?: string;
  readonly supersededAttempt?: number;
  /**
   * attempt_completed の控え。worktree を畳むと request・receipt・verdict の file は消えるので、
   * git common dir の audit に本文を残し、判定を場所に縛らない。
   */
  readonly retained?: RetainedReview;
}

export interface RetainedReview {
  readonly request: ReviewCustodyRequest;
  /** receipt file と verdict file の本文。sha256 は receiptFileDigest / verdictDigest と一致する。 */
  readonly receipt: string;
  readonly verdict: string;
}

export function appendReviewCustodyAudit(repoRoot: string, event: ReviewCustodyAuditEvent): void {
  const path = reviewCustodyAuditPath(repoRoot);
  ensureDir(dirname(path), { recursive: true });
  // O_APPEND + 単一JSON行で、linked worktree間の監査イベントを混線させない。
  appendFileSync(path, `${canonicalJson(event)}\n`, { encoding: "utf8", mode: 0o600 });
}

/** A successful strict attempt is terminal only after this event and receipt agree. */
export function isAttemptCompletedEvent(value: ReviewCustodyAuditEvent): boolean {
  return (
    value.kind === "attempt_completed" &&
    // PLAN-L7-534 §3.2 (i): the receipt digest lives only in receiptFileDigest; a
    // receiptDigest field (request digest in cleanup_pending) is a schema violation.
    !("receiptDigest" in value) &&
    isReviewDigest(value.requestDigest) &&
    Number.isSafeInteger(value.attempt) &&
    value.attempt > 0 &&
    /^[0-9a-f]{40}$/.test(value.exactHead) &&
    typeof value.verdictPath === "string" &&
    value.verdictPath.length > 0 &&
    typeof value.recordedAt === "string" &&
    value.recordedAt.length > 0 &&
    isReviewProvider(value.provider ?? "") &&
    typeof value.model === "string" &&
    value.model.trim().length > 0 &&
    value.exitCode === 0 &&
    isReviewDigest(value.receiptFileDigest ?? "") &&
    // §3.2 互換節 / -019(b): the request digest is never the receipt file digest.
    value.receiptFileDigest !== value.requestDigest &&
    isReviewDigest(value.verdictDigest ?? "")
  );
}

function digestText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** 完了した attempt の控え。digest と identity が合わないものは無いものとして扱う。 */
export function retainedReview(event: ReviewCustodyAuditEvent): RetainedReview | undefined {
  const { retained } = event;
  if (
    !retained?.request ||
    !isAttemptCompletedEvent(event) ||
    typeof retained.receipt !== "string" ||
    typeof retained.verdict !== "string" ||
    digestText(retained.receipt) !== event.receiptFileDigest ||
    digestText(retained.verdict) !== event.verdictDigest ||
    reviewIdentityDigest(retained.request) !== event.requestDigest ||
    retained.request.exactHead !== event.exactHead ||
    event.provider !== (retained.request.authorFamily === "codex" ? "claude" : "codex")
  )
    return undefined;
  return retained;
}

const FLAG_LINE = /^VERDICT:[ \t]*FLAG\b/m;

type RetainedEvent = ReviewCustodyAuditEvent & { readonly retained: RetainedReview };

/**
 * request ごとに有効な控えを返す。並んで走った attempt の判定が割れたら FLAG を残し、
 * FLAG が無ければ receipt として確定した (競合の記録が無い) 最後の 1 件を採る。
 */
function effectiveRetainedEvents(events: readonly ReviewCustodyAuditEvent[]): RetainedEvent[] {
  const attemptKey = (event: ReviewCustodyAuditEvent) => `${event.requestDigest}#${event.attempt}`;
  const conflicted = new Set(
    events.filter((event) => event.kind === "attempt_outcome_conflict").map(attemptKey),
  );
  const flags: RetainedEvent[] = [];
  const passes = new Map<string, RetainedEvent>();
  for (const event of events) {
    const retained = retainedReview(event);
    if (!retained) continue;
    if (FLAG_LINE.test(retained.verdict)) flags.push({ ...event, retained });
    else if (!conflicted.has(attemptKey(event)))
      passes.set(event.requestDigest, { ...event, retained });
  }
  for (const flag of flags) passes.delete(flag.requestDigest);
  return [...flags, ...passes.values()];
}

function digestFile(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return undefined;
  }
}

function auditEventsFor(repoRoot: string, requestDigest: string): ReviewCustodyAuditEvent[] {
  return readReviewCustodyAudit(repoRoot).filter((event) => event.requestDigest === requestDigest);
}

/**
 * A terminal receipt is authoritative before a new request can be persisted.
 *
 * Re-issuing the same identity after a successful review must be a read-only
 * typed rejection.  In particular, callers must not rewrite `requestedAt`
 * before the duplicate is rejected: merge-gate compares the original request
 * time with the receipt time, so a rejected retry must not invalidate a valid
 * receipt by changing the request file.
 */
export function hasTerminalReviewReceipt(repoRoot: string, request: ReviewCustodyRequest): boolean {
  return terminalReviewReceipt(repoRoot, request) !== undefined;
}

export function reviewReceiptPath(repoRoot: string, requestDigest: string): string {
  return join(resolve(repoRoot), ".ut-tdd", "review", "receipts", `${requestDigest}.json`);
}

/**
 * 終端の receipt の本文。この worktree に receipt file が無ければ audit の控えを読む。
 * この worktree で PASS まで進んで receipt file だけが無いのは、書き込みの途中で止まった形なので
 * 終端とせず、従来どおりやり直せる (FLAG の控えは常に終端)。
 */
export function terminalReviewReceipt(
  repoRoot: string,
  request: ReviewCustodyRequest,
): string | undefined {
  const requestDigest = reviewIdentityDigest(request);
  const receiptPath = reviewReceiptPath(repoRoot, requestDigest);
  const receiptFileDigest = digestFile(receiptPath);
  // Git でない root (fixture) に audit は無い。
  if (receiptFileDigest === undefined && !existsSync(join(repoRoot, ".git"))) return undefined;
  const events = auditEventsFor(repoRoot, requestDigest);
  const effective = effectiveRetainedEvents(events)[0];
  if (receiptFileDigest === undefined) {
    if (!effective) return undefined;
    const { attempt, verdictPath, retained } = effective;
    const writtenHere = verdictPath === reviewVerdictPath(repoRoot, requestDigest, attempt);
    return writtenHere && !FLAG_LINE.test(retained.verdict) ? undefined : retained.receipt;
  }
  if (effective?.receiptFileDigest === receiptFileDigest) return effective.retained.receipt;
  const terminal = events.some(
    (event) =>
      isAttemptCompletedEvent(event) &&
      event.exactHead === request.exactHead &&
      event.provider === (request.authorFamily === "codex" ? "claude" : "codex") &&
      event.verdictPath === reviewVerdictPath(repoRoot, requestDigest, event.attempt) &&
      event.receiptFileDigest === receiptFileDigest &&
      !events.some(
        (other) =>
          (other.kind === "superseded_attempt" && other.supersededAttempt === event.attempt) ||
          (other.kind === "attempt_outcome_conflict" && other.attempt === event.attempt),
      ),
  );
  return terminal ? readFileSync(receiptPath, "utf8") : undefined;
}

function sameAttemptOutcome(
  left: ReviewCustodyAuditEvent,
  right: ReviewCustodyAuditEvent,
): boolean {
  const withoutTime = (
    event: ReviewCustodyAuditEvent,
  ): Omit<ReviewCustodyAuditEvent, "recordedAt"> => {
    const { recordedAt: _recordedAt, ...identity } = event;
    return identity;
  };
  return canonicalJson(withoutTime(left)) === canonicalJson(withoutTime(right));
}

function isAttemptFailureEvent(input: {
  repoRoot: string;
  event: ReviewCustodyAuditEvent;
  request: ReviewCustodyRequest;
  attempt: number;
}): boolean {
  const { repoRoot, event, request, attempt } = input;
  const expectedProvider = request.authorFamily === "codex" ? "claude" : "codex";
  return (
    (event.kind === "attempt_execution_failed" || event.kind === "attempt_verdict_rejected") &&
    event.requestDigest === reviewIdentityDigest(request) &&
    event.attempt === attempt &&
    event.exactHead === request.exactHead &&
    isAttemptVerdictPath(event.verdictPath, event.requestDigest, attempt) &&
    event.provider !== undefined &&
    isReviewProvider(event.provider) &&
    typeof event.model === "string" &&
    event.model.trim().length > 0 &&
    Number.isSafeInteger(event.exitCode) &&
    ((event.kind === "attempt_execution_failed" &&
      event.provider === expectedProvider &&
      (event.exitCode as number) !== 0) ||
      (event.kind === "attempt_verdict_rejected" && (event.exitCode as number) === 0)) &&
    typeof event.reason === "string" &&
    event.reason.trim().length > 0 &&
    (event.verdictDigest === undefined || DIGEST_PATTERN.test(event.verdictDigest)) &&
    (digestFile(event.verdictPath) === event.verdictDigest ||
      // 別の worktree で失敗し、その worktree がもう無い。改変ではないので再試行を止めない。
      (event.verdictPath !== reviewVerdictPath(repoRoot, event.requestDigest, attempt) &&
        !existsSync(event.verdictPath)))
  );
}

/** どの worktree で書かれたかを問わず、当該 attempt の canonical な相対 path で終わるか。 */
function isAttemptVerdictPath(path: string, requestDigest: string, attempt: number): boolean {
  return path
    .replaceAll("\\", "/")
    .endsWith(`/.ut-tdd/review/verdicts/${requestDigest}/attempts/attempt-${attempt}/verdict.txt`);
}

function isRetryableAttemptEvent(input: {
  repoRoot: string;
  event: ReviewCustodyAuditEvent;
  request: ReviewCustodyRequest;
  attempt: number;
}): boolean {
  if (isAttemptFailureEvent(input)) return true;
  const { repoRoot, event, request, attempt } = input;
  if (!isAttemptCompletedEvent(event)) return false;
  if (
    event.requestDigest !== reviewIdentityDigest(request) ||
    event.attempt !== attempt ||
    event.exactHead !== request.exactHead ||
    event.provider !== (request.authorFamily === "codex" ? "claude" : "codex") ||
    event.verdictPath !== reviewVerdictPath(repoRoot, event.requestDigest, attempt)
  )
    return false;
  // Completion before hardlink is a recoverable crash window. Once the final
  // receipt exists, the same event is terminal and beginReviewAttempt rejects.
  return !existsSync(reviewReceiptPath(repoRoot, event.requestDigest));
}

export type ReviewAttemptOutcomeResult =
  | { readonly ok: true; readonly event: ReviewCustodyAuditEvent }
  | { readonly ok: false; readonly reason: string };

/**
 * Record a failed provider execution without promoting it to canonical receipt.
 * The event is content-addressed by request/attempt and replaying the same event
 * is idempotent; a mutation of an existing event fails closed.
 */
export function recordReviewAttemptFailure(input: {
  repoRoot: string;
  request: ReviewCustodyRequest;
  attempt: number;
  provider: "codex" | "claude";
  model: string;
  exitCode: number;
  verdictPath: string;
  reason?: string;
  now?: string;
}): ReviewAttemptOutcomeResult {
  return recordAttemptOutcome({ ...input, kind: "attempt_execution_failed" });
}

/**
 * Record a terminal verdict rejection after a provider exited successfully.
 *
 * A reviewer can exit 0 while producing a missing, malformed, or identity-
 * invalid verdict.  That is a terminal outcome for this attempt, not a
 * successful review and not an execution failure.  Keeping it as its own
 * append-only event lets the next attempt recover without allowing the
 * rejected verdict to become a canonical receipt.
 */
export function recordReviewAttemptVerdictRejection(input: {
  repoRoot: string;
  request: ReviewCustodyRequest;
  attempt: number;
  provider: "codex" | "claude";
  model: string;
  verdictPath: string;
  reason: string;
  now?: string;
}): ReviewAttemptOutcomeResult {
  return recordAttemptOutcome({ ...input, exitCode: 0, kind: "attempt_verdict_rejected" });
}

function recordAttemptOutcome(input: {
  repoRoot: string;
  request: ReviewCustodyRequest;
  attempt: number;
  provider: "codex" | "claude";
  model: string;
  exitCode: number;
  verdictPath: string;
  reason?: string;
  now?: string;
  kind: "attempt_execution_failed" | "attempt_verdict_rejected";
}): ReviewAttemptOutcomeResult {
  if (!isStrictReviewRequest(input.request))
    return { ok: false, reason: "invalid_review_revision" };
  if (
    !Number.isSafeInteger(input.attempt) ||
    input.attempt < 1 ||
    (input.kind === "attempt_execution_failed" && input.exitCode === 0) ||
    (input.kind === "attempt_verdict_rejected" && input.exitCode !== 0)
  )
    return { ok: false, reason: "invalid_attempt_outcome" };
  if (!isReviewProvider(input.provider) || typeof input.model !== "string" || !input.model.trim())
    return { ok: false, reason: "invalid_attempt_outcome" };
  if (typeof input.reason === "string" && !input.reason.trim())
    return { ok: false, reason: "invalid_attempt_outcome" };
  const expectedProvider = input.request.authorFamily === "codex" ? "claude" : "codex";
  if (input.kind === "attempt_execution_failed" && input.provider !== expectedProvider)
    return { ok: false, reason: "same_family_reviewer_denied" };
  const digest = reviewIdentityDigest(input.request);
  try {
    assertReviewVerdictPath({
      repoRoot: input.repoRoot,
      requestDigest: digest,
      attempt: input.attempt,
      verdictPath: input.verdictPath,
    });
  } catch {
    return { ok: false, reason: "verdict_path_identity_mismatch" };
  }
  const verdictDigest = digestFile(input.verdictPath);
  const event: ReviewCustodyAuditEvent = {
    kind: input.kind,
    requestDigest: digest,
    attempt: input.attempt,
    exactHead: input.request.exactHead,
    verdictPath: reviewVerdictPath(input.repoRoot, digest, input.attempt),
    recordedAt: input.now ?? new Date().toISOString(),
    reason:
      input.reason ??
      (input.kind === "attempt_execution_failed" ? "reviewer_exit_nonzero" : "verdict_rejected"),
    provider: input.provider,
    model: input.model,
    exitCode: input.exitCode,
    ...(verdictDigest ? { verdictDigest } : {}),
  };
  let requestEvents: ReviewCustodyAuditEvent[];
  try {
    requestEvents = auditEventsFor(input.repoRoot, digest);
  } catch {
    return { ok: false, reason: "attempt_outcome_indeterminate" };
  }
  const existing = requestEvents.filter(
    (candidate) =>
      (candidate.kind === "attempt_execution_failed" ||
        candidate.kind === "attempt_verdict_rejected") &&
      candidate.attempt === input.attempt,
  );
  if (existing.length > 1) return { ok: false, reason: "attempt_outcome_indeterminate" };
  if (existing.length === 1) {
    if (sameAttemptOutcome(existing[0], event)) return { ok: true, event: existing[0] };
    const conflictEvent: ReviewCustodyAuditEvent = {
      ...event,
      kind: "attempt_outcome_conflict",
      reason: "attempt_outcome_conflict",
      oldAttemptDigest: existing[0].verdictDigest ?? "verdict_absent",
    };
    const conflicts = requestEvents.filter(
      (candidate) =>
        candidate.kind === "attempt_outcome_conflict" && candidate.attempt === input.attempt,
    );
    if (conflicts.length > 1) return { ok: false, reason: "attempt_outcome_indeterminate" };
    if (conflicts.length === 1) {
      return sameAttemptOutcome(conflicts[0], conflictEvent)
        ? { ok: false, reason: "attempt_outcome_conflict" }
        : { ok: false, reason: "attempt_outcome_indeterminate" };
    }
    try {
      appendReviewCustodyAudit(input.repoRoot, conflictEvent);
    } catch {
      return { ok: false, reason: "attempt_outcome_indeterminate" };
    }
    return { ok: false, reason: "attempt_outcome_conflict" };
  }
  try {
    appendReviewCustodyAudit(input.repoRoot, event);
    return { ok: true, event };
  } catch {
    return { ok: false, reason: "attempt_outcome_indeterminate" };
  }
}

export const recordReviewAttemptOutcome = recordReviewAttemptFailure;

function attemptNumbers(repoRoot: string, requestDigest: string): number[] {
  const directory = join(
    resolve(repoRoot),
    ".ut-tdd",
    "review",
    "verdicts",
    requestDigest,
    "attempts",
  );
  if (!existsSync(directory)) return [];
  const values: number[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const match = /^attempt-([1-9][0-9]*)$/.exec(entry.name);
    if (match && entry.isDirectory() && Number.isSafeInteger(Number(match[1])))
      values.push(Number(match[1]));
  }
  return values.sort((left, right) => left - right);
}

function attemptsIn(
  roots: readonly string[],
  requestDigest: string,
): { attempt: number; verdictPath: string }[] {
  return roots.flatMap((root) =>
    attemptNumbers(root, requestDigest).map((attempt) => ({
      attempt,
      verdictPath: reviewVerdictPath(root, requestDigest, attempt),
    })),
  );
}

function saysFlag(verdictPath: string): boolean {
  return existsSync(verdictPath) && FLAG_LINE.test(readFileSync(verdictPath, "utf8"));
}

/** いずれかの attempt の verdict file に FLAG が書かれているか (記録の有無を問わない)。 */
export function hasWrittenFlag(roots: readonly string[], requestDigest: string): boolean {
  return attemptsIn(roots, requestDigest).some(({ verdictPath }) => saysFlag(verdictPath));
}

/**
 * `ownAttempt` のほかに、FLAG を書いたのに結果が audit に無い attempt があるか。
 * 判定の無い attempt (やり直してよい) と区別し、後の PASS で FLAG が消えるのを防ぐ。
 */
export function hasOtherUnrecordedFlag(
  repoRoot: string,
  requestDigest: string,
  ownAttempt: number,
): boolean {
  return unrecordedFlag(
    attemptsIn(reviewInputRoots(resolve(repoRoot)), requestDigest).filter(
      ({ attempt }) => attempt !== ownAttempt,
    ),
    auditEventsFor(repoRoot, requestDigest),
  );
}

function unrecordedFlag(
  attempts: ReturnType<typeof attemptsIn>,
  requestEvents: readonly ReviewCustodyAuditEvent[],
): boolean {
  const recorded = new Set(
    requestEvents
      .filter((event) => ATTEMPT_RESULT_KINDS.includes(event.kind))
      .map((event) => event.attempt),
  );
  return attempts.some(
    ({ attempt, verdictPath }) => !recorded.has(attempt) && saysFlag(verdictPath),
  );
}

const ATTEMPT_RESULT_KINDS: readonly ReviewCustodyAuditEvent["kind"][] = [
  "attempt_execution_failed",
  "attempt_verdict_rejected",
  "attempt_completed",
];

export type ReviewAttemptResult =
  | { readonly ok: true; readonly attempt: number; readonly path: string }
  | { readonly ok: false; readonly reason: string };

export function beginReviewAttempt(input: {
  repoRoot: string;
  request: ReviewCustodyRequest;
  provider: "codex" | "claude";
  model: string;
  authorModel?: string;
  now?: string;
}): ReviewAttemptResult {
  if (!isStrictReviewRequest(input.request))
    return { ok: false, reason: "invalid_review_revision" };
  const denial = reviewerAdmissionDenial({ ...input, authorFamily: input.request.authorFamily });
  if (denial) return { ok: false, reason: denial };
  const digest = reviewIdentityDigest(input.request);
  const receiptPath = reviewReceiptPath(input.repoRoot, digest);
  const receiptDigestNow = existsSync(receiptPath) ? digestFile(receiptPath) : undefined;
  let requestEvents: ReviewCustodyAuditEvent[];
  try {
    requestEvents = auditEventsFor(input.repoRoot, digest);
  } catch {
    return { ok: false, reason: "attempt_outcome_indeterminate" };
  }
  // PLAN-L7-534 §3.2: a receipt is terminal only with one fully valid
  // attempt_completed — (i) schema, (ii) identity, (iii) receiptFileDigest ==
  // sha256(receipt bytes), (iv) no superseded_attempt / attempt_outcome_conflict
  // for that attempt. Anything less is an orphan and a bounded retry may start.
  if (hasTerminalReviewReceipt(input.repoRoot, input.request))
    return { ok: false, reason: "review_receipt_already_exists" };
  // A crash-window temp file is never a receipt: ignore and remove it at the
  // start of every attempt, whether or not a (orphan) receipt exists (§3.2, -018).
  try {
    const directory = dirname(receiptPath);
    if (existsSync(directory)) {
      for (const entry of readdirSync(directory)) {
        if (entry.startsWith(`.${digest}.json.tmp-`))
          rmSync(join(directory, entry), { force: true });
      }
    }
  } catch {
    return { ok: false, reason: "review_custody_audit_unavailable" };
  }
  // attempt の番号は worktree を跨いで一意にする。畳んだ worktree の attempt は audit にだけ残る。
  let previousAttempt: number;
  try {
    const attempts = attemptsIn(reviewInputRoots(resolve(input.repoRoot)), digest);
    if (unrecordedFlag(attempts, requestEvents))
      return { ok: false, reason: "attempt_outcome_indeterminate" };
    previousAttempt = Math.max(
      0,
      ...attempts.map((entry) => entry.attempt),
      ...requestEvents
        .filter(
          ({ kind, attempt, verdictPath }) =>
            kind === "superseded_attempt" || isAttemptVerdictPath(verdictPath, digest, attempt),
        )
        .map((event) => event.attempt),
    );
  } catch {
    return { ok: false, reason: "review_custody_audit_unavailable" };
  }
  const attempt = previousAttempt + 1;
  if (previousAttempt > 0) {
    const outcomes = requestEvents.filter(
      (event) =>
        (event.kind === "attempt_execution_failed" || event.kind === "attempt_verdict_rejected") &&
        event.attempt === previousAttempt,
    );
    if (
      requestEvents.some(
        (event) => event.kind === "attempt_outcome_conflict" && event.attempt === previousAttempt,
      )
    ) {
      return { ok: false, reason: "attempt_outcome_indeterminate" };
    }
    const previousOutcome = outcomes[0];
    // Exactly one failure outcome is the PLAN-L7-520 retry path. With zero
    // outcomes, a nonterminal receipt file is retryable as an orphan even if a
    // completed event exists but fails identity validation. Without a receipt,
    // an attempt that recorded nothing was interrupted and carries no verdict
    // (an unrecorded FLAG was refused above), and one valid attempt_completed is
    // a retryable crash window. Two or more outcomes stay indeterminate
    // (U-RVATT-040 case D).
    const completedForPrevious = requestEvents.filter(
      (event) => event.kind === "attempt_completed" && event.attempt === previousAttempt,
    );
    const retryable =
      outcomes.length === 1
        ? isRetryableAttemptEvent({
            repoRoot: input.repoRoot,
            event: previousOutcome,
            request: input.request,
            attempt: previousAttempt,
          })
        : outcomes.length === 0 &&
          (receiptDigestNow !== undefined ||
            completedForPrevious.length === 0 ||
            (completedForPrevious.length === 1 &&
              isRetryableAttemptEvent({
                repoRoot: input.repoRoot,
                event: completedForPrevious[0],
                request: input.request,
                attempt: previousAttempt,
              })));
    if (!retryable) return { ok: false, reason: "attempt_outcome_indeterminate" };
    if (
      previousOutcome &&
      requestEvents
        .slice(0, requestEvents.indexOf(previousOutcome))
        .some(
          (event) =>
            event.kind === "superseded_attempt" &&
            (event.supersededAttempt === undefined || event.supersededAttempt >= previousAttempt),
        )
    ) {
      return { ok: false, reason: "attempt_outcome_indeterminate" };
    }
    try {
      appendReviewCustodyAudit(input.repoRoot, {
        kind: "superseded_attempt",
        requestDigest: digest,
        attempt,
        exactHead: input.request.exactHead,
        verdictPath: reviewVerdictPath(input.repoRoot, digest, previousAttempt),
        recordedAt: input.now ?? new Date().toISOString(),
        reason: "retry",
        provider: input.provider,
        model: input.model,
        supersededAttempt: previousAttempt,
        oldAttemptDigest: previousOutcome?.verdictDigest ?? "verdict_absent",
        ...(previousOutcome?.verdictDigest ? { verdictDigest: previousOutcome.verdictDigest } : {}),
      });
    } catch {
      return { ok: false, reason: "review_custody_audit_unavailable" };
    }
  }
  const path = reviewVerdictPath(input.repoRoot, digest, attempt);
  try {
    assertReviewVerdictPath({
      repoRoot: input.repoRoot,
      requestDigest: digest,
      attempt,
      verdictPath: path,
    });
    mkdirSync(dirname(path), { recursive: true });
    assertReviewVerdictPath({
      repoRoot: input.repoRoot,
      requestDigest: digest,
      attempt,
      verdictPath: path,
    });
  } catch {
    return { ok: false, reason: "verdict_path_unavailable" };
  }
  return { ok: true, attempt, path };
}

export function cleanupReviewAttempt(input: {
  repoRoot: string;
  requestDigest: string;
  attempt: number;
  verdictPath: string;
  receiptDigest: string;
  exactHead: string;
  now?: string;
}): void {
  try {
    assertReviewVerdictPath(input);
  } catch (error) {
    appendReviewCustodyAudit(input.repoRoot, {
      kind: "cleanup_pending",
      requestDigest: input.requestDigest,
      attempt: input.attempt,
      exactHead: input.exactHead,
      verdictPath: input.verdictPath,
      recordedAt: input.now ?? new Date().toISOString(),
      reason: error instanceof Error ? error.message : String(error),
      receiptDigest: input.receiptDigest,
    });
  }
}

export function readReviewCustodyAudit(repoRoot: string): ReviewCustodyAuditEvent[] {
  const path = reviewCustodyAuditPath(repoRoot);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ReviewCustodyAuditEvent);
}

/**
 * merge gate が読む控え。Git でない root (fixture) には無い。読めない行は飛ばす: 控えは
 * worktree の file を補うだけで、1 行の破損で全 PR の merge を止めない。
 */
export function readRetainedReviews(repoRoot: string): RetainedReview[] {
  if (!existsSync(join(repoRoot, ".git"))) return [];
  const path = reviewCustodyAuditPath(repoRoot);
  if (!existsSync(path)) return [];
  const events = readFileSync(path, "utf8")
    .split(/\r?\n/)
    .flatMap((line) => {
      try {
        const event = JSON.parse(line) as ReviewCustodyAuditEvent | null;
        return event ? [event] : [];
      } catch {
        return [];
      }
    });
  return effectiveRetainedEvents(events).map((event) => event.retained);
}

export function isReviewDigest(value: string): boolean {
  return DIGEST_PATTERN.test(value);
}

export function isReviewProvider(value: string): value is "codex" | "claude" {
  return PROVIDERS.includes(value as (typeof PROVIDERS)[number]);
}
