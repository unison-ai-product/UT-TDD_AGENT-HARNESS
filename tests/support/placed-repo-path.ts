import { existsSync } from "node:fs";
import { join } from "node:path";
import { placedAuthoringSourcePath } from "../../src/shared/design-root.ts";

/**
 * 実 repo を読む test 用 (#2876)。移動前の path (`docs/templates/vmodel/L1-requirements.md` など) を、
 * 既存の目標構造の写し (placedAuthoringSourcePath) で引き、写した先が `repoRoot` に実在すればそれを、
 * 無ければ移動前の path を返す。旧配置への fallback を残すため、移動の前後どちらでも同じ文書を指す。
 */
export function placedRepoPath(repoRoot: string, legacyPath: string): string {
  const placed = placedAuthoringSourcePath(legacyPath);
  return placed !== null && existsSync(join(repoRoot, placed)) ? placed : legacyPath;
}
