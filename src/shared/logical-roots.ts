/**
 * 本体 (harness の source repo) と導入先で同じ code が `tests`・`scripts`・`skills` を引く境界
 * (docs/design/harness/L6-function-design/logical-path-roots.md)。
 *
 * code には論理名 (導入先の配置の名前) だけを書き、file に触れるときにここで実際の配置へ解決する。
 * どの関数も読み取りだけを行う。
 */
import { statSync } from "node:fs";
import { join } from "node:path";
import { isHarnessSourceCheckout } from "../git/harness-source-checkout.ts";
import { placedRootDir } from "./design-root.ts";
import { listRootFiles } from "./dual-root-docs.ts";

export type LogicalRoot = "tests" | "scripts" | "skills";

/** 移動先の dir。配置表の行が 1 つに決まらないときは、旧配置だけを黙って読まずに止める。 */
function movedRootDir(root: LogicalRoot): string {
  const moved = placedRootDir(root);
  if (moved === null) throw new Error(`logical_root_unresolved: ${root}`);
  return moved;
}

/**
 * 導入先では `[root]`。本体では旧・新のうち実在する root を旧から順に返し、
 * どちらも無ければ `logical_root_missing`。
 */
export function logicalRootDirs(repoRoot: string, root: LogicalRoot): string[] {
  if (!isHarnessSourceCheckout(repoRoot)) return [root];
  // throwIfNoEntry: false は「無い」だけを undefined にし、EACCES などは伝搬する。
  const existing = [root, movedRootDir(root)].filter(
    (dir) => statSync(join(repoRoot, dir), { throwIfNoEntry: false }) !== undefined,
  );
  if (existing.length === 0) throw new Error(`logical_root_missing: ${root}`);
  return existing;
}

/**
 * `logicalRootDirs` の各 root にある file の実際の path を昇順で返す。
 * 本体で 0 件なら `logical_root_empty`、論理名が重複すれば `logical_root_duplicate`。
 */
export function listLogicalRootFiles(repoRoot: string, root: LogicalRoot, ext: RegExp): string[] {
  const files = logicalRootDirs(repoRoot, root)
    .flatMap((dir) => listRootFiles(repoRoot, dir, ext))
    .sort();
  if (!isHarnessSourceCheckout(repoRoot)) return files;
  if (files.length === 0) throw new Error(`logical_root_empty: ${root} (${ext.source})`);
  const byLogical = new Map<string, string>();
  for (const file of files) {
    const logicalPath = toLogicalPath(file, true);
    const first = byLogical.get(logicalPath);
    if (first !== undefined) {
      throw new Error(`logical_root_duplicate: ${logicalPath} (${first}, ${file})`);
    }
    byLogical.set(logicalPath, file);
  }
  return files;
}

/** 書き込み・設定先。本体で旧・新の両方があれば `logical_root_ambiguous`。 */
export function singleLogicalRoot(repoRoot: string, root: LogicalRoot): string {
  const dirs = logicalRootDirs(repoRoot, root);
  if (dirs.length > 1) throw new Error(`logical_root_ambiguous: ${root} (${dirs.join(", ")})`);
  return dirs[0] as string;
}

/** `harness` が真なら、移動先の root の下の path を論理名に戻す。それ以外はそのまま返す。 */
export function toLogicalPath(path: string, harness: boolean): string {
  if (!harness) return path;
  for (const root of ["tests", "scripts", "skills"] as const) {
    const moved = movedRootDir(root);
    if (path === moved || path.startsWith(`${moved}/`)) return `${root}${path.slice(moved.length)}`;
  }
  return path;
}
