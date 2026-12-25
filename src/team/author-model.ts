import type { ReviewFamily } from "../shared/review-family.ts";
import { modelTierKey } from "./canonical-model-id.ts";
import { providerModelIds } from "./model-policy.ts";

/**
 * live review の author model (自己申告、#2480) の検査。reason は不在・family 不一致・未知の 3 種。
 * 継承キー ("toString" 等) は model ID の一覧に無いので未知として拒否される。
 */
export function authorModelDenial(
  authorFamily: ReviewFamily,
  authorModel: unknown,
): string | undefined {
  if (typeof authorModel !== "string" || !authorModel.trim()) return "review_author_model_required";
  // Gemini の model 名は一覧で縛らない。
  if (authorFamily === "gemini") return undefined;
  const id = modelTierKey(authorModel);
  if (providerModelIds(authorFamily).includes(id)) return undefined;
  const other = authorFamily === "codex" ? "claude" : "codex";
  return providerModelIds(other).includes(id)
    ? "review_author_model_family_mismatch"
    : "review_author_model_unknown";
}
