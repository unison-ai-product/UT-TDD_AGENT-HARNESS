import { classifyPlacementPath } from "../schema/file-placement.ts";
import type { PlacementRegistryPort } from "./placement-registry-port.ts";

/**
 * 置き場 registry の解決口 (L6 placement-guard §1)。registry の実体は
 * `src/schema/file-placement.ts` の段階 1 path ルール (repository-placement.md §4.2)。
 * ignore 対象の判定 (`isIgnored`) は、hook の Git 読み取りを共通 runner に限る規則 (HGIT-004) のため
 * 既定では行わない (.gitignore は governed root の下に実在の dir を持たない)。必要な呼び出し側が注入する。
 */
export function resolvePlacementRegistry(
  isIgnored: (path: string) => boolean = () => false,
): PlacementRegistryPort | undefined {
  return { classify: (path) => classifyPlacementPath(path, isIgnored) };
}
