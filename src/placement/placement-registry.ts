import { spawnSync } from "node:child_process";
import { classifyPlacementPath } from "../schema/file-placement.ts";
import type { PlacementRegistryPort } from "./placement-registry-port.ts";

/** ignore 対象の判定 (`git check-ignore` 相当)。git が使えないときは ignore 扱いにしない。 */
function gitCheckIgnore(path: string): boolean {
  const result = spawnSync("git", ["check-ignore", "-q", "--", path], { stdio: "ignore" });
  return result.status === 0;
}

/**
 * 置き場 registry の解決口 (L6 placement-guard §1)。registry の実体は
 * `src/schema/file-placement.ts` の段階 1 path ルール (repository-placement.md §4.2)。
 */
export function resolvePlacementRegistry(
  isIgnored: (path: string) => boolean = gitCheckIgnore,
): PlacementRegistryPort | undefined {
  return { classify: (path) => classifyPlacementPath(path, isIgnored) };
}
