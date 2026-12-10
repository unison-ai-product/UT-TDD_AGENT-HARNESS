import type { PlacementClassification } from "../placement/placement-registry-port.ts";

/**
 * 正本の外に残る変更文書の検出 (FR-086「変更ごとの文書を正本の外に残さない」)。
 * 名前や tag では識別せず、変更の単位の diff (追加・変更した追跡 file) を既存の置き場 registry
 * (`classifyPlacementPath`) で分類する。L6: change-unit-impact.md §3 (e)。
 * 許可 (allowlist): code・test・script の subtree と、root 直下の設定 file。
 */
const ALLOWED_PREFIXES: readonly string[] = ["src/", "tests/", "scripts/"];

export function findResidualChangeDocs(
  changedFiles: readonly string[] | undefined,
  classify: (path: string) => PlacementClassification,
): string[] | undefined {
  if (changedFiles === undefined) return undefined;
  const residual: string[] = [];
  for (const raw of changedFiles) {
    const path = raw.replaceAll("\\", "/");
    if (!path.includes("/")) continue;
    if (ALLOWED_PREFIXES.some((p) => path.startsWith(p))) continue;
    if (classify(path).status === "unplaced") residual.push(path);
  }
  return residual;
}
