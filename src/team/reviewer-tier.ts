import { MODEL_CAPABILITY_RANK } from "./model-policy.ts";

/** reviewer の tier が author 以上か (AC-063 e)。rank 表に無い model は通さない。 */
export function reviewerTierAtLeastAuthor(authorModel: string, reviewerModel: string): boolean {
  // 継承キー ("toString" / "__proto__") を rank として扱わない: own property かつ数値だけを通す。
  const rankOf = (model: string): number | undefined => {
    if (!Object.hasOwn(MODEL_CAPABILITY_RANK, model)) return undefined;
    const rank = MODEL_CAPABILITY_RANK[model];
    return typeof rank === "number" ? rank : undefined;
  };
  const author = rankOf(authorModel);
  const reviewer = rankOf(reviewerModel);
  if (author === undefined || reviewer === undefined) return false;
  return reviewer >= author;
}
