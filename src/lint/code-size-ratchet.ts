/**
 * code-size gate の縮小の自動反映 (純粋関数)。
 * 契約: dev/docs/design/harness/L6-function-design/code-size-gate.md §5。
 * baseline の行が実測より大きいまま残っていても、比較元 (merge-base) で既に縮んでいた分は上限に使わない。
 */

import type { CodeRename, CodeSizeBaseline, CodeSizeBaselineRow } from "./code-size.ts";

const NO_ROW: CodeSizeBaselineRow = { lines: null, functionExcess: null };

export interface RatchetInput {
  baseline: CodeSizeBaseline;
  previousBaseline: CodeSizeBaseline | null;
  /** merge-base から変わった path の、merge-base での記録形。載らない path は今の実測と同じとみなす。 */
  changedBaseRecords?: CodeSizeBaseline;
  renames: readonly CodeRename[];
}

export interface RatchetResult {
  /** 判定に使う行。縮んだ分を引いた値。 */
  baseline: CodeSizeBaseline;
  /** 関数超過量の合計 (今と比較元)。比較元が無ければ null。 */
  excess: { current: number; previous: number } | null;
}

const smaller = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : Math.min(a, b);

const tighten = (row: CodeSizeBaselineRow, record: CodeSizeBaselineRow): CodeSizeBaselineRow => ({
  lines: smaller(row.lines, record.lines),
  functionExcess: smaller(row.functionExcess, record.functionExcess),
});

/** `records` は今の実測の記録形。 */
export function ratchetCodeSizeBaseline(
  input: RatchetInput,
  records: ReadonlyMap<string, CodeSizeBaselineRow>,
): RatchetResult {
  const { previousBaseline: previous } = input;
  if (previous === null) return { baseline: input.baseline, excess: null };
  const priorPathOf = (path: string): string | undefined =>
    previous[path]
      ? path
      : input.renames.find((item) => item.to === path && previous[item.from])?.from;
  const tightPrior = (path: string): CodeSizeBaselineRow => {
    const record = input.changedBaseRecords?.[path] ?? records.get(path);
    return tighten(previous[path] ?? NO_ROW, record ?? NO_ROW);
  };
  const baseline: Record<string, CodeSizeBaselineRow> = {};
  let current = 0;
  for (const [path, row] of Object.entries(input.baseline)) {
    const priorPath = priorPathOf(path);
    const prior = priorPath === undefined ? undefined : previous[priorPath];
    const tight = priorPath === undefined ? undefined : tightPrior(priorPath);
    // 比較元より増やした関数超過量は、合計の比較で判定する (移動)。
    const moved = (row.functionExcess ?? 0) > (prior?.functionExcess ?? 0);
    baseline[path] = tight
      ? {
          lines: smaller(row.lines, tight.lines),
          functionExcess: moved
            ? row.functionExcess
            : smaller(row.functionExcess, tight.functionExcess),
        }
      : row;
    current += Math.min(row.functionExcess ?? 0, records.get(path)?.functionExcess ?? 0);
  }
  const previousTotal = Object.keys(previous).reduce(
    (sum, path) => sum + (tightPrior(path).functionExcess ?? 0),
    0,
  );
  return { baseline, excess: { current, previous: previousTotal } };
}
