/**
 * merge 結果 receipt の evidence tier (Issue #2473, AC-067 (b))。
 * 設計: docs/design/harness/L6-function-design/merge-receipt-evidence-tier.md
 */

export type EvidenceTier = "cross_agent" | "intra_runtime_subagent";

const KNOWN_FAMILIES: readonly string[] = ["claude", "codex"];

export interface EvidenceTierEntry {
  authorFamily?: string;
  reviewerFamily?: string;
}

function isKnownFamily(value: unknown): value is string {
  return typeof value === "string" && KNOWN_FAMILIES.includes(value);
}

/**
 * author と reviewer の族から tier を導く。族が既知の値でなければ null (fail-closed)。
 * 異族なら cross_agent、同族 (AI blind lane による代替) なら intra_runtime_subagent。
 * human は機械の証跡から導けないため返さない。
 */
export function deriveEvidenceTier(
  entry: EvidenceTierEntry | null | undefined,
): EvidenceTier | null {
  const author = entry?.authorFamily;
  const reviewer = entry?.reviewerFamily;
  if (!isKnownFamily(author) || !isKnownFamily(reviewer)) return null;
  return author === reviewer ? "intra_runtime_subagent" : "cross_agent";
}

/**
 * tier と自己 admission の印の組み合わせを検査する。deny 理由、または通過なら null。
 * tier を導けなければ deny する。同族 (intra_runtime_subagent) の merge は印を boolean で残す。
 */
export function checkEvidenceMark(
  tier: EvidenceTier | null,
  mark: { selfAdmission: boolean | "unknown" },
): string | null {
  if (tier === null) return "evidence_tier_unresolved";
  if (tier === "intra_runtime_subagent" && typeof mark.selfAdmission !== "boolean") {
    return "self_admission_mark_missing";
  }
  return null;
}
