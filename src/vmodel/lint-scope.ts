/**
 * `vmodel lint [path]` の検査範囲 (vmodel-pair-freeze.md §3)。
 * path は repo root 相対または絶対の file / directory。照合の材料は repo 全体のまま、対象だけを絞る。
 */
import { existsSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { canonicalizeVModelPath } from "../shared/design-root.ts";

interface ScopedDoc {
  readonly path: string;
  readonly pairArtifact: string | null;
}

export interface VModelLintScope<T extends ScopedDoc> {
  /** 範囲内の文書数 (path 省略時は全件)。 */
  readonly documentCount: number;
  /** pair を検査する文書。範囲内の文書と、範囲内の文書を pair に指す文書。 */
  readonly targets: readonly T[];
  /** 出力の先頭行。 */
  readonly header: string;
}

/** 存在しない path は Error にする (edge-case.md §1.4)。 */
export function resolveVModelLintScope<T extends ScopedDoc>(
  docs: readonly T[],
  path: string | undefined,
  repoRoot: string,
): VModelLintScope<T> {
  if (path === undefined) return scopeOf(docs, docs, "vmodel — ");
  const absolute = resolve(repoRoot, path);
  if (!existsSync(absolute)) {
    throw new Error(`vmodel lint: 指定した path が存在しません: ${path}`);
  }
  const root = relative(repoRoot, absolute).split(sep).join("/");
  const inside = (file: string): boolean =>
    root === "" || file === root || file.startsWith(`${root}/`);
  const scoped = docs.filter((doc) => inside(doc.path));
  const pairPaths = new Set(scoped.map((doc) => canonicalizeVModelPath(doc.path)));
  const targets = docs.filter(
    (doc) =>
      inside(doc.path) ||
      (doc.pairArtifact !== null && pairPaths.has(canonicalizeVModelPath(doc.pairArtifact))),
  );
  return scopeOf(scoped, targets, `vmodel — 対象 ${path}: `);
}

function scopeOf<T extends ScopedDoc>(
  scoped: readonly T[],
  targets: readonly T[],
  prefix: string,
): VModelLintScope<T> {
  const documentCount = scoped.length;
  const state = documentCount === 0 ? "未作成 (文書 0 件)" : `文書 ${documentCount} 件`;
  return { documentCount, targets, header: `${prefix}${state}` };
}
