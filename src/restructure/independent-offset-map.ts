import type { MoveEntry, ReportOccurrence, ResolutionRow } from "./independent-check-types.ts";
import { scanOldPaths, type UrlPolicy } from "./independent-raw-scan.ts";

interface Edit {
  offset: number;
  length: number;
  /** HEAD に現れるべき bytes。null は「そのまま残す」(copy)。 */
  expect: Buffer | null;
  order: number;
  /** 移動の置換。HEAD が置換済みでなければ旧 path のまま残った出現として扱う (検査 6 が数える)。 */
  optional?: boolean;
}

const len = (text: string): number => Buffer.byteLength(text);

function collectEdits(input: {
  source: Buffer;
  moves: readonly MoveEntry[];
  rows: readonly ResolutionRow[];
  noOps: readonly ReportOccurrence[];
  urls: UrlPolicy;
}): Edit[] {
  const { source, moves, rows, noOps, urls } = input;
  const edits: Edit[] = noOps.map((o) => ({
    offset: o.offset,
    length: len(o.text),
    expect: null,
    order: 0,
  }));
  for (const r of rows) {
    const expect = r.action === "replace" ? Buffer.from(r.replacement ?? "", "utf8") : null;
    edits.push({ offset: r.offset, length: len(r.text), expect, order: 0 });
  }
  for (const hit of scanOldPaths(source, moves, urls)) {
    const move = moves[hit.move];
    if (!move || hit.absolutePrefix !== undefined) continue;
    edits.push({
      offset: hit.offset,
      length: len(move.from),
      expect: Buffer.from(move.to, "utf8"),
      order: 1,
      optional: true,
    });
  }
  return edits.sort((a, b) => a.offset - b.offset || a.order - b.order);
}

/**
 * source と HEAD の同じ file を並行に歩き、移動表と解決表が許す置換だけを適用して
 * no-op の source offset ごとの期待 HEAD offset を導く。証明できなければ null (fail-close)。
 */
export function expectedHeadOffsets(input: {
  source: Buffer;
  head: Buffer;
  moves: readonly MoveEntry[];
  rows: readonly ResolutionRow[];
  noOps: readonly ReportOccurrence[];
  urls: UrlPolicy;
}): Map<number, number> | null {
  const { source, head } = input;
  const found = new Map<number, number>();
  const noOpOffsets = new Set(input.noOps.map((o) => o.offset));
  let i = 0;
  let j = 0;
  for (const edit of collectEdits(input)) {
    if (edit.offset < i) continue;
    const gap = edit.offset - i;
    if (!source.subarray(i, i + gap).equals(head.subarray(j, j + gap))) return null;
    i += gap;
    j += gap;
    if (edit.expect === null) {
      if (!source.subarray(i, i + edit.length).equals(head.subarray(j, j + edit.length)))
        return null;
      if (noOpOffsets.has(i)) found.set(i, j);
      j += edit.length;
    } else if (head.subarray(j, j + edit.expect.length).equals(edit.expect)) {
      j += edit.expect.length;
    } else if (
      edit.optional &&
      source.subarray(i, i + edit.length).equals(head.subarray(j, j + edit.length))
    ) {
      j += edit.length;
    } else {
      return null;
    }
    i += edit.length;
  }
  const tail = source.subarray(i);
  return tail.equals(head.subarray(j)) ? found : null;
}
