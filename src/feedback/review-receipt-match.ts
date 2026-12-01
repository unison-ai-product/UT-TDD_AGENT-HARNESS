/**
 * 受領が review 依頼に対する受領として受け入れられるかの、純粋な対応づけ判定。
 * review-dispatch.ts の `analyzeRequest` と同じ条件 (識別の一致・別 family・依頼以後・現在以前) を、
 * 滞留の検出 (src/handover/stall-detection.ts) が参照できる形にしたもの。
 * 受領の中身 (kind、verdict、blockingFindings) の検証はここでは行わない。
 */
import type { ReviewReceipt, ReviewRequest } from "./review-dispatch.ts";

const EXPLICIT_ZONE_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/** timezone 明示の ISO 時刻だけを読む。欠落・不正は undefined。 */
export function parseZonedTimestamp(value: unknown): number | undefined {
  if (typeof value !== "string" || !EXPLICIT_ZONE_TIMESTAMP_PATTERN.test(value)) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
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
    receipt.reviewerFamily !== request.authorFamily &&
    requestedAt !== undefined &&
    receiptAt !== undefined &&
    receiptAt >= requestedAt &&
    Number.isFinite(nowMs) &&
    receiptAt <= nowMs
  );
}
