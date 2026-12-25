import { REVIEW_FAMILIES, type ReviewFamily } from "../shared/review-family.ts";
import { modelTierKey } from "./canonical-model-id.ts";
import { providerModelIds } from "./model-policy.ts";

/**
 * review の author model (任意の自己申告、#2480) の検査。申告が無ければ検査しない。
 * reason は空白・family 不一致・未知の 3 種。
 * 継承キー ("toString" 等) は model ID の一覧に無いので未知として拒否される。
 */
export function authorModelDenial(
  authorFamily: ReviewFamily,
  authorModel: unknown,
): string | undefined {
  if (authorModel === undefined) return undefined;
  if (typeof authorModel !== "string" || !authorModel.trim()) return "review_author_model_required";
  const id = modelTierKey(authorModel);
  if (providerModelIds(authorFamily).includes(id)) return undefined;
  return REVIEW_FAMILIES.some((family) => providerModelIds(family).includes(id))
    ? "review_author_model_family_mismatch"
    : "review_author_model_unknown";
}
