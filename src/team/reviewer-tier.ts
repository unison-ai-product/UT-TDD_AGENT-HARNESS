import { MODEL_CAPABILITY_RANK } from "./model-policy.ts";

/** reviewer の tier が author 以上か (AC-063 e)。rank 表に無い model は通さない。 */
export function reviewerTierAtLeastAuthor(authorModel: string, reviewerModel: string): boolean {
  const author = MODEL_CAPABILITY_RANK[authorModel];
  const reviewer = MODEL_CAPABILITY_RANK[reviewerModel];
  if (author === undefined || reviewer === undefined) return false;
  return reviewer >= author;
}
