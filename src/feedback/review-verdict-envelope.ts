/** verdict file 先頭の custody envelope の読み取り。 */
import { isReviewFamily } from "../shared/review-family.ts";
import type {
  REVIEW_VERDICT_SCHEMA_VERSION,
  ReviewVerdictEnvelope,
} from "./review-verdict-custody.ts";

export function parseReviewVerdictEnvelope(
  text: string,
): { ok: true; value: ReviewVerdictEnvelope } | { ok: false; reason: string } {
  const values = new Map<string, string>();
  const fields = [
    "schema_version",
    "request_digest",
    "attempt",
    "pr",
    "exact_head",
    "review_revision",
    "reviewer_provider",
    "reviewer_model",
    "invocation_nonce",
  ];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "" || /^VERDICT:/.test(line)) break;
    const match = /^([a-z_]+):[ \t]*(.*)$/.exec(line);
    if (!match) continue;
    if (!fields.includes(match[1])) return { ok: false, reason: "verdict_identity_mismatch" };
    if (values.has(match[1])) return { ok: false, reason: "verdict_identity_mismatch" };
    values.set(match[1], match[2].trim());
  }
  if (fields.some((field) => !values.has(field)))
    return { ok: false, reason: "verdict_identity_mismatch" };
  const attempt = Number(values.get("attempt"));
  const pr = Number(values.get("pr"));
  if (!Number.isSafeInteger(attempt) || attempt < 1 || !Number.isSafeInteger(pr) || pr < 1) {
    return { ok: false, reason: "verdict_identity_mismatch" };
  }
  const provider = values.get("reviewer_provider");
  if (!isReviewFamily(provider)) return { ok: false, reason: "verdict_identity_mismatch" };
  return {
    ok: true,
    value: {
      schemaVersion: values.get("schema_version") as typeof REVIEW_VERDICT_SCHEMA_VERSION,
      requestDigest: values.get("request_digest") as string,
      attempt,
      pr,
      exactHead: values.get("exact_head") as string,
      reviewRevision: values.get("review_revision") as string,
      reviewerProvider: provider,
      reviewerModel: values.get("reviewer_model") as string,
      invocationNonce: values.get("invocation_nonce") as string,
    },
  };
}
