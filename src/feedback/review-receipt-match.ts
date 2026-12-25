/**
 * 受領が review 依頼に対する受領として受け入れられるかの、純粋な対応づけ判定。
 * review-dispatch.ts の `analyzeRequest` と、滞留の検出 (src/handover/stall-detection.ts) が共有する
 * 条件 (識別の一致・別 family・依頼以後・現在以前) と、時刻の読み方。
 * 受領の中身 (kind、verdict、blockingFindings) の検証はここでは行わない。
 * custody の監査イベント (attempt の結果と判定の控え) の検証もここに置く。
 */

import { createHash } from "node:crypto";
import {
  isIndependentReviewer,
  isReviewFamily,
  type ReviewFamily,
} from "../shared/review-family.ts";
import type { ReviewReceipt, ReviewRequest } from "./review-dispatch.ts";
import { type ReviewCustodyRequest, reviewIdentityDigest } from "./review-identity.ts";

const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

const EXPLICIT_ZONE_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

/**
 * timezone 明示の ISO 時刻だけを読む (review-dispatch.ts の parseExplicitZoneTimestamp と同じ検証。
 * 存在しない日付や時刻・offset は Date.parse に正規化させず拒否する)。欠落・不正は undefined。
 */
export function parseZonedTimestamp(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = EXPLICIT_ZONE_TIMESTAMP_PATTERN.exec(value);
  if (match == null) return undefined;
  const [, year, month, day, hour, minute, second, , zone] = match;
  const monthValue = Number(month);
  const daysInMonth = new Date(Date.UTC(Number(year), monthValue, 0)).getUTCDate();
  const valid =
    monthValue >= 1 &&
    monthValue <= 12 &&
    Number(day) >= 1 &&
    Number(day) <= daysInMonth &&
    Number(hour) <= 23 &&
    Number(minute) <= 59 &&
    Number(second) <= 59;
  if (!valid) return undefined;
  if (zone !== "Z") {
    const [offsetHour, offsetMinute] = zone.slice(1).split(":").map(Number);
    if ((offsetHour ?? 0) > 23 || (offsetMinute ?? 0) > 59) return undefined;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** 受領が依頼の識別 (memoryId・pr・head・reviewRevision) に一致するか。 */
export function receiptMatchesRequestIdentity(
  request: ReviewRequest,
  receipt: ReviewReceipt,
): boolean {
  return (
    receipt.memoryId === request.memoryId &&
    receipt.pr === request.pr &&
    receipt.head === request.exactHead &&
    receipt.reviewRevision === request.reviewRevision
  );
}

/** 識別が一致し、依頼と別 family で、受領時刻が (依頼時刻 以上、nowMs 以下) にある。 */
export function isReceiptAcceptedForRequest(
  request: ReviewRequest,
  receipt: ReviewReceipt,
  nowMs: number,
): boolean {
  const requestedAt = parseZonedTimestamp(request.requestedAt);
  const receiptAt = parseZonedTimestamp(receipt.at);
  return (
    receiptMatchesRequestIdentity(request, receipt) &&
    isIndependentReviewer(request, receipt.reviewerFamily) &&
    requestedAt !== undefined &&
    receiptAt !== undefined &&
    receiptAt >= requestedAt &&
    Number.isFinite(nowMs) &&
    receiptAt <= nowMs
  );
}

function timestampContentKey(value: string): string {
  const instant = parseZonedTimestamp(value);
  return instant == null ? `invalid:${value}` : `instant:${instant}`;
}

export function requestContentKey(request: ReviewRequest): string {
  return JSON.stringify([
    request.memoryId,
    request.pr,
    request.exactHead,
    request.reviewRevision,
    request.authorFamily,
    ...(request.coAuthorFamilies ? [request.coAuthorFamilies] : []),
  ]);
}

export function receiptContentKey(receipt: ReviewReceipt): string {
  return JSON.stringify([
    receipt.memoryId,
    receipt.pr,
    receipt.head,
    receipt.reviewRevision,
    receipt.reviewerFamily,
    receipt.kind,
    receipt.verdict ?? null,
    receipt.refactorJudgement ?? null,
    receipt.blockingFindings ?? null,
    timestampContentKey(receipt.at),
  ]);
}

export function dispatchVerdictFields(verdictReceipt: ReviewReceipt | undefined) {
  return {
    verdict: verdictReceipt?.verdict,
    ...(verdictReceipt?.refactorJudgement !== undefined
      ? { refactorJudgement: verdictReceipt.refactorJudgement }
      : {}),
  };
}

export function isReviewDigest(value: string): boolean {
  return DIGEST_PATTERN.test(value);
}

export function isReviewProvider(value: string): value is ReviewFamily {
  return isReviewFamily(value);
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
  readonly provider?: ReviewFamily;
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

/** どの worktree で書かれたかを問わず、当該 attempt の canonical な相対 path で終わるか。 */
export function isAttemptVerdictPath(
  path: string,
  requestDigest: string,
  attempt: number,
): boolean {
  return path
    .replaceAll("\\", "/")
    .endsWith(`/.ut-tdd/review/verdicts/${requestDigest}/attempts/attempt-${attempt}/verdict.txt`);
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
    !isAttemptVerdictPath(event.verdictPath, event.requestDigest, event.attempt) ||
    typeof retained.receipt !== "string" ||
    typeof retained.verdict !== "string" ||
    digestText(retained.receipt) !== event.receiptFileDigest ||
    digestText(retained.verdict) !== event.verdictDigest ||
    reviewIdentityDigest(retained.request) !== event.requestDigest ||
    retained.request.exactHead !== event.exactHead ||
    !isIndependentReviewer(retained.request, event.provider)
  )
    return undefined;
  return retained;
}

// 判定の抽出 (extractVerdict) は値を trim するので、全角空白などの後の FLAG もここで読む。
export const FLAG_LINE = /^VERDICT:[^\S\r\n]*FLAG\b/m;

export type RetainedEvent = ReviewCustodyAuditEvent & { readonly retained: RetainedReview };

/**
 * request ごとに有効な控えを返す。並んで走った attempt の判定が割れたら FLAG を残し、
 * FLAG が無ければ receipt として確定した (競合の記録が無い) 最後の 1 件を採る。
 */
export function effectiveRetainedEvents(
  events: readonly ReviewCustodyAuditEvent[],
): RetainedEvent[] {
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
