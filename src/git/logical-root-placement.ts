import { statSync } from "node:fs";
import { join } from "node:path";
import { TARGET_PLACEMENT_ROWS } from "../schema/file-placement-table.ts";
import { isHarnessSourceCheckout } from "./harness-source-checkout.ts";

export const LEGACY_SCRIPT_ROOT = "scripts" as const;
export type LogicalRoot = "tests" | typeof LEGACY_SCRIPT_ROOT | "skills";

/** Placement lookup kept below shared and git callers; the table remains the single source. */
export function movedLogicalRoot(root: LogicalRoot): string {
  const source = `${root}/`;
  const targets = TARGET_PLACEMENT_ROWS.filter(
    (row) => row.form !== "layer-files" && row.source === source,
  ).map((row) => row.target.replace(/\/+$/, ""));
  if (targets.length !== 1) throw new Error(`logical_root_unresolved: ${root}`);
  return targets[0] as string;
}

/**
 * 導入先では `[root]`。本体では旧・新のうち実在する root を旧から順に返し、
 * どちらも無ければ `logical_root_missing`。
 */
export function logicalRootDirs(repoRoot: string, root: LogicalRoot): string[] {
  if (!isHarnessSourceCheckout(repoRoot)) return [root];
  const moved = movedLogicalRoot(root);
  const existing = [root, moved].filter(
    (dir) => statSync(join(repoRoot, dir), { throwIfNoEntry: false }) !== undefined,
  );
  if (existing.length === 0) throw new Error(`logical_root_missing: ${root}`);
  return existing;
}

/** 書き込み・設定先。本体で旧・新の両方があれば `logical_root_ambiguous`。 */
export function singleLogicalRoot(repoRoot: string, root: LogicalRoot): string {
  const dirs = logicalRootDirs(repoRoot, root);
  if (dirs.length > 1) throw new Error(`logical_root_ambiguous: ${root} (${dirs.join(", ")})`);
  return dirs[0] as string;
}
