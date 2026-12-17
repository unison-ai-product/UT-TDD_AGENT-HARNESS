import { posix } from "node:path";

/** 機械読みの md の固定の一覧 (M1、分類書 §1。足すときは分類書を改訂する)。 */
const MACHINE_READ_MD_M1 = [
  "CLAUDE.md",
  "AGENTS.md",
  ".claude/CLAUDE.md",
  "docs/governance/README.md",
] as const;
/** M2 の導出元 (この下の file が引用符の中で名指しする md を M に入れる)。 */
export const MACHINE_READ_SOURCE_ROOTS = ["src/", "tests/", "scripts/", ".claude/hooks/"] as const;

/** M2 の導出に blob の bytes が要る path か。 */
export function isMachineReadSourcePath(path: string): boolean {
  return MACHINE_READ_SOURCE_ROOTS.some((root) => path.startsWith(root));
}

/** T0 の tree (path -> bytes) から機械読みの md の集合 M (M1 ∪ M2) を求める。 */
export function machineReadMarkdownPaths(files: ReadonlyMap<string, Buffer>): Set<string> {
  const result = new Set<string>(MACHINE_READ_MD_M1);
  for (const [sourcePath, bytes] of files) {
    if (!isMachineReadSourcePath(sourcePath)) continue;
    let source: string;
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      continue;
    }
    const literal = /["']([^"'\\\r\n]+\.md)["']/g;
    for (let match = literal.exec(source); match; match = literal.exec(source)) {
      const target = match[1];
      if (
        !target ||
        target.includes("\\") ||
        target.startsWith("/") ||
        posix.normalize(target) !== target
      )
        continue;
      if (files.has(target)) result.add(target);
    }
  }
  return result;
}
