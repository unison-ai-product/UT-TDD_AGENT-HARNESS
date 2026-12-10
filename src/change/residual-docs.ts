/**
 * 正本の外に残る、変更の単位ごとの文書 (FR-086「変更ごとの文書を正本の外に残さない」)。
 * 対象は追跡 file のうち、path が `change-unit-<N>` を含むもの、または先頭の frontmatter に
 * `change_unit: <N>` を持つ markdown。L6: change-unit-impact.md §3 (d)。
 */
export function findResidualChangeDocs(
  issue: string,
  trackedFiles: readonly string[],
  readHead: (path: string) => string,
): string[] {
  const n = issue.replace(/^#/, "");
  const pathRe = new RegExp(`(^|/)[^/]*change-unit-${n}(?![0-9])[^/]*$`);
  const fmRe = new RegExp(`^change_unit:\\s*"?#?${n}"?\\s*$`, "m");
  const found: string[] = [];
  for (const path of trackedFiles) {
    if (pathRe.test(path)) {
      found.push(path);
      continue;
    }
    if (!path.endsWith(".md")) continue;
    const head = readHead(path);
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(head)?.[1] ?? "";
    if (fmRe.test(fm)) found.push(path);
  }
  return found;
}
