import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { placedAuthoringSourcePath, resolveDesignRoot } from "../../../src/shared/design-root.ts";
import { dualRootDirs } from "../../../src/shared/dual-root-docs.ts";

/**
 * 実 repo を読む test 用 (#2876)。移動前の path (`product/parts/templates/design/L1-requirements.md` など) を、
 * 既存の目標構造の写し (placedAuthoringSourcePath) で引き、写した先が `repoRoot` に実在すればそれを、
 * 無ければ移動前の path を返す。旧配置への fallback を残すため、移動の前後どちらでも同じ文書を指す。
 */
export function placedRepoPath(repoRoot: string, legacyPath: string): string {
  const placed = placedAuthoringSourcePath(legacyPath);
  return placed !== null && existsSync(join(repoRoot, placed)) ? placed : legacyPath;
}

/**
 * `from` の設計文書を旧配置と移動後 (dualRootDirs) の両 root ごと `to` へ写し、`to` で解決した
 * design root (resolveDesignRoot) の下の L6 文書の絶対 path を返す (#2876)。無い root は飛ばす。
 */
export function copyDesignRootsAndResolveL6(from: string, to: string, l6Doc: string): string {
  for (const dir of dualRootDirs("docs/design")) {
    if (existsSync(join(from, dir))) cpSync(join(from, dir), join(to, dir), { recursive: true });
  }
  return join(to, resolveDesignRoot(to), "L6-function-design", l6Doc);
}
