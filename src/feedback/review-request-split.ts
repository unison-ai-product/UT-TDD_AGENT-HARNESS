import type { ReviewCustodyRequest } from "./review-verdict-custody.ts";

export type ReviewRequestSplitVerdict = { ok: true } | { ok: false; reason: string };

/** Red 段階のスタブ (常に受理)。Green で実装する (UTV4-AC-010, #421)。 */
export function findSplitReviewRequest(input: {
  repoRoot: string;
  request: Pick<ReviewCustodyRequest, "memoryId" | "pr" | "exactHead">;
}): ReviewRequestSplitVerdict {
  void input;
  return { ok: true };
}
