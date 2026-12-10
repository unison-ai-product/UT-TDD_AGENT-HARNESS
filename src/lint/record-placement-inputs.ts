/**
 * 機械記録の置き場 lint の I/O adapter (issue #2476)。
 * 契約: docs/design/harness/L6-function-design/machine-record-placement.md §4。
 * 読めない対象は空の成功にせず、読めなかった path として返す。
 */
import { type Dirent, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PlacementFile } from "./record-placement.ts";

const SCAN_ROOTS = [
  ".ut-tdd/review/requests",
  ".ut-tdd/review/receipts",
  "docs/design",
  "docs/test-design",
];

function listFiles(repoRoot: string, relative: string, unreadable: string[]): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(join(repoRoot, relative), { withFileTypes: true });
  } catch (error) {
    // 置き場がまだ無いことは正常。それ以外 (権限など) は読めなかったものとして返す。
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") unreadable.push(relative);
    return [];
  }
  return entries.flatMap((entry) => {
    const child = `${relative}/${entry.name}`;
    return entry.isDirectory() ? listFiles(repoRoot, child, unreadable) : [child];
  });
}

export function loadPlacementFiles(repoRoot: string): {
  files: PlacementFile[];
  unreadable: string[];
} {
  const unreadable: string[] = [];
  const files: PlacementFile[] = [];
  for (const root of SCAN_ROOTS) {
    for (const path of listFiles(repoRoot, root, unreadable)) {
      try {
        files.push({ path, text: readFileSync(join(repoRoot, path), "utf8") });
      } catch {
        unreadable.push(path);
      }
    }
  }
  return { files, unreadable: unreadable.sort() };
}
