/**
 * 正本の外に残る変更文書の検出 (FR-086「変更ごとの文書を正本の外に残さない」)。
 * 名前や tag では識別せず、変更の単位の diff の全 file を対象にし、明示的に許可した path
 * 以外は全て残存とする (fail-closed)。置き場 registry の `outside-governed` や root 直下は
 * 安全とみなさない。L6: change-unit-impact.md §3 (e)。
 */
export const CANONICAL_DOC_ROOTS: readonly string[] = [
  "docs/design/",
  "docs/test-design/",
  "docs/governance/",
];
export const CODE_ROOTS: readonly string[] = ["src/", "tests/", "scripts/", ".github/"];
export const ROOT_CONFIG_FILES: ReadonlySet<string> = new Set([
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "biome.json",
  "biome.jsonc",
  ".gitignore",
  ".gitattributes",
  ".editorconfig",
  ".nvmrc",
  "vitest.config.ts",
]);
const DOC_EXT = /\.(md|mdx|txt|rst)$/i;

function isAllowed(path: string): boolean {
  if (CANONICAL_DOC_ROOTS.some((r) => path.startsWith(r))) return true;
  if (CODE_ROOTS.some((r) => path.startsWith(r))) return !DOC_EXT.test(path);
  return ROOT_CONFIG_FILES.has(path);
}

export function findResidualChangeDocs(
  changedFiles: readonly string[] | undefined,
): string[] | undefined {
  if (changedFiles === undefined) return undefined;
  return changedFiles
    .map((raw) => raw.replaceAll("\\", "/"))
    .filter((path) => path !== "" && !isAllowed(path));
}
