/**
 * doc-split gate の縮小の自動反映 (純粋関数)。
 * 契約: dev/docs/design/harness/L6-function-design/doc-split-gate.md §5。
 * baseline の行が実測より大きいまま残っていても、比較元 (merge-base) で既に縮んでいた分は上限に使わない。
 */

import type { VModelRoots } from "../shared/design-root.ts";
import {
  classifyDoc,
  DOC_SPLIT_LIMITS,
  type DocSplitBaseline,
  type DocSplitInput,
  exceeds,
  type Measured,
} from "./doc-split.ts";

/** 縮んだ値を反映した行。上限の内側に収まっていれば行は無いものとする。 */
function tightened(
  row: Measured,
  measured: Measured | undefined,
  limit: Measured,
): Measured | undefined {
  if (measured === undefined || !exceeds(measured, limit)) return undefined;
  return {
    lines: Math.min(row.lines, measured.lines),
    responsibilities:
      row.responsibilities === null || measured.responsibilities === null
        ? row.responsibilities
        : Math.min(row.responsibilities, measured.responsibilities),
  };
}

/** 判定に使う baseline。`current` は今の実測。比較元が無ければ書かれた値のまま。 */
export function ratchetDocSplitBaseline(
  input: DocSplitInput,
  current: ReadonlyMap<string, Measured>,
): DocSplitBaseline {
  const previous = input.previousBaseline;
  if (previous === null) return input.baseline;
  const previousRoots: VModelRoots = input.previousRoots ?? input.roots;
  const result: Record<string, Measured> = {};
  for (const [path, row] of Object.entries(input.baseline)) {
    const priorPath = Object.hasOwn(previous, path)
      ? path
      : input.renames.find((item) => item.to === path && Object.hasOwn(previous, item.from))?.from;
    const docClass = priorPath === undefined ? null : classifyDoc(priorPath, previousRoots);
    if (priorPath === undefined || docClass === null) {
      result[path] = row;
      continue;
    }
    // 変わった文書は merge-base の実測、変わっていない文書は今の実測で下げる。
    const changed = input.changedBaseMeasures;
    const measured =
      changed && Object.hasOwn(changed, priorPath)
        ? (changed[priorPath] ?? undefined)
        : current.get(priorPath);
    const tight = tightened(row, measured, DOC_SPLIT_LIMITS[docClass]);
    if (tight !== undefined) result[path] = tight;
  }
  return result;
}
