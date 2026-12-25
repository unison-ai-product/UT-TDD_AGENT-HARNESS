/**
 * Gemini の系列の表と model ID の解析 (Issue #2274)。
 * 契約: dev/docs/design/harness/L6-function-design/review-family-antigravity.md §5
 *
 * rank 3 は、Antigravity の公式文書 (https://antigravity.google/docs/models、2026-12-25 確認) が
 * 計画と審査を担う planner に挙げる系列。表に無い系列は未知で、審査の下限を満たさない。
 */
export const GEMINI_MODEL_SERIES = {
  argon: { rank: 3 },
  carbon: { rank: 3 },
  neon: { rank: 3 },
  helium: { rank: 2 },
  hydrogen: { rank: 2 },
} as const satisfies Readonly<Record<string, { readonly rank: number }>>;

export type GeminiModelSeries = keyof typeof GEMINI_MODEL_SERIES;

export const GEMINI_MODEL_SERIES_NAMES = Object.keys(
  GEMINI_MODEL_SERIES,
) as readonly GeminiModelSeries[];

/** `gemini-4-neon` / `gemini-helium` / `gemini-4-hydrogen-tiered` か系列名。ほかは undefined。 */
export function geminiModelSeriesOf(model: string): GeminiModelSeries | undefined {
  const name = /^gemini-(?:\d+(?:\.\d+)*-)?([a-z]+)(?:-tiered)?$/.exec(model)?.[1] ?? model;
  return Object.hasOwn(GEMINI_MODEL_SERIES, name) ? (name as GeminiModelSeries) : undefined;
}
