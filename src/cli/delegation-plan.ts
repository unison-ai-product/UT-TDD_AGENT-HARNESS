/** 委譲 command の子 process へ渡す plan の組み立て。 */
import {
  REVIEW_VERDICT_FILE_ENV,
  type ReviewAttestationRequest,
} from "../feedback/review-attestation.ts";
import { reviewOutputContract } from "../feedback/review-verdict-contract.ts";
import { reviewIdentityDigest } from "../feedback/review-verdict-custody.ts";
import { type AdapterPlan, type AdapterProvider, buildAdapterPlan } from "../runtime/adapter.ts";
import type { detectMode } from "../runtime/detect.ts";
import { claudeReviewVerdictEditRule } from "./delegation-support.ts";

export interface DelegationPlanInput {
  readonly provider: AdapterProvider;
  readonly role: string;
  readonly task: string;
  readonly routing: { model: string; effort: string; review_lane?: string | null };
  readonly execute: boolean;
  /** codex の実起動で解決した model。dry-run と claude では無い (#2939)。 */
  readonly resolvedModel: string | undefined;
  readonly mode: ReturnType<typeof detectMode>["mode"];
  readonly repoRoot: string;
  /** task の後、出力契約の前に足す CLI 生成の節 (review policy、再検対象)。 */
  readonly sections: readonly (string | undefined)[];
  readonly auditLines: readonly string[];
}

export function buildDelegationPlan(
  input: DelegationPlanInput,
  review: {
    request: ReviewAttestationRequest | undefined;
    verdictFile: string | undefined;
    attempt: number;
  },
): AdapterPlan {
  const { provider, routing, repoRoot } = input;
  const { request, verdictFile, attempt } = review;
  const metadata =
    request && verdictFile
      ? {
          schemaVersion: "ut-tdd.review-verdict/v1",
          requestDigest: reviewIdentityDigest(request),
          attempt,
          pr: request.pr,
          exactHead: request.exactHead,
          reviewRevision: request.reviewRevision,
          reviewerProvider: provider,
          reviewerModel: routing.model,
          invocationNonce: request.invocationNonce ?? "",
        }
      : undefined;
  const sections = input.sections.map((section) => (section ? `\n\n${section}` : "")).join("");
  const taskForAdapter = routing.review_lane
    ? `${input.task}${sections}\n\n${reviewOutputContract(verdictFile, metadata, input.role)}`
    : input.task;
  const plan = buildAdapterPlan(
    {
      provider,
      role: input.role,
      task: taskForAdapter,
      model: routing.model,
      effort: routing.effort,
      execute: input.execute,
      resolvedModel: input.resolvedModel,
    },
    input.mode,
  );
  if (provider === "claude" && verdictFile) {
    const editRule = claudeReviewVerdictEditRule(repoRoot, verdictFile);
    if (!editRule) {
      return {
        ...plan,
        available: false,
        messages: [...plan.messages, "review_verdict_permission_path_invalid"],
      };
    }
    plan.args.push("--allowedTools", editRule);
  }
  plan.messages.push(...input.auditLines);
  if (verdictFile) {
    plan.env = { ...(plan.env ?? {}), [REVIEW_VERDICT_FILE_ENV]: verdictFile };
  }
  return plan;
}
