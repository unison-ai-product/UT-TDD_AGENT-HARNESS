import { join } from "node:path";
import type { ReviewFamily } from "../shared/review-family.ts";

// Antigravity (AG) の GUI の会話の記録を読む境界 (Issue #2274)。AG の記録の形に依存する知識はここだけに置く。
// 契約: dev/docs/design/harness/L6-function-design/review-family-antigravity.md §4
//
// 実測 (2026-12-25): `~/.gemini/antigravity/brain/<会話 ID>/.system_generated/logs/transcript.jsonl` の
// `PLANNER_RESPONSE` の行が `model` を持つ (250 会話、20,232 行で欠落 0)。
// 未実測の仮定: AG の GUI は、会話の中で動かす shell に下の環境変数で会話 ID を渡す。

/** 名前は agy 1.6.4 の実行 file に含まれる。shell へ渡ることは未実測で、渡らなければ提出は拒否になる。 */
export const ANTIGRAVITY_SESSION_ENV = "ANTIGRAVITY_CONVERSATION_ID";

export function antigravityTranscriptPath(homeDir: string, conversationId: string): string {
  return join(
    homeDir,
    ".gemini",
    "antigravity",
    "brain",
    conversationId,
    ".system_generated",
    "logs",
    "transcript.jsonl",
  );
}

/** model の提供元。AG は Google 以外の model も動かすので、runtime の名前からは決めない。 */
function familyOfModel(model: string): ReviewFamily | undefined {
  if (/^gemini-/.test(model)) return "gemini";
  if (/^claude-/.test(model)) return "claude";
  if (/^gpt-/.test(model)) return "codex";
  return undefined;
}

export type AntigravityReviewerModel =
  | { readonly ok: true; readonly provider: ReviewFamily; readonly model: string }
  | {
      readonly ok: false;
      readonly reason:
        | "reviewer_session_model_missing"
        | "reviewer_session_family_unknown"
        | "reviewer_session_family_mixed";
    };

interface TranscriptLine {
  readonly type?: unknown;
  readonly model?: unknown;
}

function parseLine(line: string): TranscriptLine | null {
  try {
    return JSON.parse(line) as TranscriptLine | null;
  } catch {
    // 書き込み途中の末尾行は根拠にしない。
    return null;
  }
}

/**
 * 会話で動いた model を導く。どの応答がどの判断をしたかは記録から分からないので、model の無い応答が
 * 1 つでもあれば確かめられないとし、提供元が混ざった会話は審査に数えない (新しい会話でやり直す)。
 */
export function antigravityReviewerModel(transcript: string): AntigravityReviewerModel {
  const models = transcript
    .split("\n")
    .map(parseLine)
    .filter((entry) => entry?.type === "PLANNER_RESPONSE")
    .map((entry) => entry?.model);
  const last = models.at(-1);
  if (typeof last !== "string" || models.some((model) => typeof model !== "string" || !model))
    return { ok: false, reason: "reviewer_session_model_missing" };
  const families = new Set((models as string[]).map(familyOfModel));
  const provider = familyOfModel(last);
  if (provider === undefined || families.has(undefined))
    return { ok: false, reason: "reviewer_session_family_unknown" };
  if (families.size > 1) return { ok: false, reason: "reviewer_session_family_mixed" };
  // AG は推論の強さを ID の末尾に付ける (`claude-opus-5-5-high`)。model の同定には使わない。
  return { ok: true, provider, model: last.replace(/-(?:none|low|medium|high|xhigh|max)$/, "") };
}
