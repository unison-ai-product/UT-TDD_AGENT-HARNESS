import path from "node:path";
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
  sourceFile?: string;
  sourcePaths?: ReadonlySet<string>;
  source: Buffer;
  moves: readonly MoveEntry[];
  rows: readonly ResolutionRow[];
  noOps: readonly ReportOccurrence[];
  urls: UrlPolicy;
}): Edit[] {
  const { source, moves, rows, noOps, urls, sourceFile, sourcePaths } = input;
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
    if (
      sourceFile &&
      sourcePaths &&
      !relativeTargetExists(source, hit.offset, hit.end, sourceFile, sourcePaths)
    )
      continue;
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

const PATH_BYTE = /^[A-Za-z0-9._/-]$/;

/** Relative import/link paths count as automatic edits only when the source tree proves their target. */
function relativeTargetExists(
  source: Buffer,
  offset: number,
  end: number,
  sourceFile: string,
  sourcePaths: ReadonlySet<string>,
): boolean {
  let start = offset;
  while (start > 0 && PATH_BYTE.test(String.fromCharCode(source[start - 1] ?? 0))) start -= 1;
  const raw = source.subarray(start, end).toString("utf8");
  if (!raw.startsWith("./") && !raw.startsWith("../")) return true;
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(sourceFile), raw));
  const candidates = [
    target,
    ...[".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].map((suffix) => `${target}${suffix}`),
    ...["index.ts", "index.tsx", "index.js", "index.jsx"].map((name) => `${target}/${name}`),
  ];
  return candidates.some((candidate) => sourcePaths.has(candidate));
}

/**
 * source と HEAD の同じ file を並行に歩き、移動表と解決表が許す置換だけを適用して
 * no-op の source offset ごとの期待 HEAD offset を導く。証明できなければ null (fail-close)。
 */
export function expectedHeadOffsets(input: {
  sourceFile?: string;
  sourcePaths?: ReadonlySet<string>;
  source: Buffer;
  head: Buffer;
  moves: readonly MoveEntry[];
  rows: readonly ResolutionRow[];
  noOps: readonly ReportOccurrence[];
  /** no-op report offsets plus any independently verified keep anchors to map through the same edits. */
  anchors?: readonly number[];
  urls: UrlPolicy;
}): Map<number, number> | null {
  const { source, head } = input;
  const found = new Map<number, number>();
  const anchorOffsets = new Set([...input.noOps.map((o) => o.offset), ...(input.anchors ?? [])]);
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
      if (anchorOffsets.has(i)) found.set(i, j);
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
