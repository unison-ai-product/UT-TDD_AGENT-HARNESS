import type { TreeEntry } from "./git-tree.ts";
import { destinationOf } from "./independent-check-inputs.ts";
import type { AdmittedReport, ResolutionRow } from "./independent-check-types.ts";
import { scanOldPaths } from "./independent-raw-scan.ts";

export interface KeepTrees {
  /** T0′ (有効 tree があればそれ、無ければ T0)。 */
  source: Map<string, TreeEntry>;
  head: Map<string, TreeEntry>;
  blobs: Map<string, Buffer>;
}

export interface KeepLineage {
  file: string;
  head_file: string;
  source_blob: string;
  source_offset: number;
  source_end: number;
  text: string;
  delta: number;
  head_blob: string;
  head_offset: number;
  head_end: number;
}

const len = (text: string): number => Buffer.byteLength(text);

function equalsAt(bytes: Buffer | undefined, offset: number, text: string): boolean {
  const want = Buffer.from(text, "utf8");
  return !!bytes && bytes.subarray(offset, offset + want.length).equals(want);
}

/** keep の source span より前に適用された置換の累積 byte delta。出所を証明できる置換だけを数える。 */
function deltaBefore(row: ResolutionRow, source: Buffer, admitted: AdmittedReport): number {
  const same = admitted.resolution.rows.filter((r) => r.file === row.file);
  let delta = 0;
  for (const r of same) {
    if (r.action === "replace" && r.offset < row.offset)
      delta += len(r.replacement ?? "") - len(r.text);
  }
  const covered = (offset: number): boolean =>
    same.some((r) => offset >= r.offset && offset < r.offset + len(r.text)) ||
    admitted.noOps.some((o) => o.file === row.file && o.offset === offset);
  for (const hit of scanOldPaths(source, admitted.moves, admitted.urls)) {
    if (hit.absolutePrefix !== undefined || hit.offset >= row.offset || covered(hit.offset))
      continue;
    const move = admitted.moves[hit.move];
    if (move) delta += len(move.to) - len(move.from);
  }
  return delta;
}

/** keep の source tuple (T0′ 上) と exact head の対応 span を検証する。証明できなければ null。 */
export function proveKeep(
  row: ResolutionRow,
  trees: KeepTrees,
  admitted: AdmittedReport,
): KeepLineage | null {
  const entry = trees.source.get(row.file);
  const source = trees.blobs.get(row.blob);
  if (!entry || entry.oid !== row.blob || !source || !equalsAt(source, row.offset, row.text)) {
    return null;
  }
  const headFile = destinationOf(row.file, admitted.moves);
  const headEntry = trees.head.get(headFile);
  const delta = deltaBefore(row, source, admitted);
  const headOffset = row.offset + delta;
  if (!headEntry || !equalsAt(trees.blobs.get(headEntry.oid), headOffset, row.text)) return null;
  return {
    file: row.file,
    head_file: headFile,
    source_blob: row.blob,
    source_offset: row.offset,
    source_end: row.offset + len(row.text),
    text: row.text,
    delta,
    head_blob: headEntry.oid,
    head_offset: headOffset,
    head_end: headOffset + len(row.text),
  };
}
