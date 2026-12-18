// 検査 8 用: 機械読取 md の集合 M を、報告ではなく T0' の Git object から独立に導く
// (L6 restructure-codemod-classification.md §1 の M1 + M2)。分類器 (reference-*.ts) は import しない。

import { posix } from "node:path";
import type { TreeEntry } from "./git-tree.ts";
import { blobsByOid } from "./independent-check-inputs.ts";

export const MACHINE_READ_M1: readonly string[] = [
  ".claude/CLAUDE.md",
  "AGENTS.md",
  "CLAUDE.md",
  "docs/governance/README.md",
];
const SOURCE_ROOTS = ["src/", "tests/", "scripts/", ".claude/hooks/"];
const LITERAL = /["']([^"'\\\r\n]+\.md)["']/g;

/** M1 と、SOURCE_ROOTS の file に引用符で全体が現れる T0' 上の md path (M2) の和集合を返す。 */
export function deriveMachineReadMarkdown(
  dir: string,
  tree: ReadonlyMap<string, TreeEntry>,
): Set<string> {
  const result = new Set(MACHINE_READ_M1);
  const sources = [...tree].filter(
    ([path, e]) =>
      e.type === "blob" && e.mode !== "120000" && SOURCE_ROOTS.some((r) => path.startsWith(r)),
  );
  const blobs = blobsByOid(
    dir,
    sources.map(([, e]) => e.oid),
  );
  for (const [, entry] of sources) {
    const bytes = blobs.get(entry.oid);
    if (!bytes) continue;
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      continue;
    }
    for (let m = LITERAL.exec(text); m; m = LITERAL.exec(text)) {
      const target = m[1];
      if (!target || target.includes("\\") || target.startsWith("/")) continue;
      if (posix.normalize(target) !== target) continue;
      const hit = tree.get(target);
      if (hit && hit.type === "blob" && hit.mode !== "120000") result.add(target);
    }
  }
  return result;
}
