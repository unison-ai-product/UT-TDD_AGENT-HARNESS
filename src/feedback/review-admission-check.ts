import {
  isIndependentReviewer,
  type ReviewAuthorship,
  type ReviewFamily,
} from "../shared/review-family.ts";
import { authorModelDenial } from "../team/author-model.ts";
import { isReviewFloorModel } from "../team/model-policy.ts";

// 入口の検査 (族分離・model の下限・author model の検査) の共有述語 (#1600, #2480)。request を書く前の
// 受理検査と beginReviewAttempt が同じ判定を使い、判定を分岐させない。
// `authorModel` は任意。author の model の順位は判定に使わない (L6 blind-review-packet.md §4.3)。
export function reviewerAdmissionDenial(
  input: ReviewAuthorship & {
    readonly provider: ReviewFamily;
    readonly model: string;
    readonly authorModel?: string;
  },
): string | undefined {
  if (!isIndependentReviewer(input, input.provider)) return "same_family_reviewer_denied";
  if (typeof input.model !== "string" || !input.model.trim()) return "invalid_attempt_outcome";
  if (!isReviewFloorModel(input.provider, input.model)) return "reviewer_model_below_floor";
  return authorModelDenial(input.authorFamily, input.authorModel);
}
