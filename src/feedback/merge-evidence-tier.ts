/**
 * merge 結果 receipt の evidence tier (Issue #2473, AC-067 (b))。
 * 設計: dev/docs/design/harness/L6-function-design/merge-receipt-evidence-tier.md
 */

export type EvidenceTier = "cross_agent" | "intra_runtime_subagent";

const KNOWN_FAMILIES: readonly string[] = ["claude", "codex"];

export interface EvidenceTierEntry {
  authorFamily?: string;
  reviewerFamily?: string;
}

/** 族は大文字小文字を区別しない。既知でなければ null (別の族へ寄せない)。 */
function normalizeFamily(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const lowered = value.toLowerCase();
  return KNOWN_FAMILIES.includes(lowered) ? lowered : null;
}

/**
 * author と reviewer の族から tier を導く。族が既知の値でなければ null (fail-closed)。
 * 異族なら cross_agent、同族 (AI blind lane による代替) なら intra_runtime_subagent。
 * human は機械の証跡から導けないため返さない。
 */
export function deriveEvidenceTier(
  entry: EvidenceTierEntry | null | undefined,
): EvidenceTier | null {
  const author = normalizeFamily(entry?.authorFamily);
  const reviewer = normalizeFamily(entry?.reviewerFamily);
  if (author === null || reviewer === null) return null;
  return author === reviewer ? "intra_runtime_subagent" : "cross_agent";
}
