/**
 * commit の tree で、作業木の path と同じ文書がある path を引く (Refs #2876)。
 *
 * 再編 (docs/ → dev/docs/) の PR では、merge-base の同じ文書が旧配置の path にある。path をそのまま引くと
 * 「無い」になり、基準を初めて入れる PR と区別できない。同じ文書かどうかは、既存の文書 ID (placedDocId) で決める。
 */
import { dualRootDirs, placedDocId } from "./dual-root-docs.ts";

/** 読み取り専用の git。stdout を返し、失敗は throw する。 */
export type GitRead = (args: readonly string[]) => string;

const DOC_ID_PREFIX = "dev/docs/";

/**
 * commit にある path をそのまま返す。無ければ文書 ID が同じ path を返し、それも無ければ null を返す。
 * 同じ文書 ID の path が 2 つ以上あるときは、どちらも選ばず throw する (fail-close)。
 */
export function pathAtCommit(git: GitRead, commit: string, path: string): string | null {
  const list = (...specs: string[]): string[] =>
    git(["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit, "--", ...specs])
      .split("\0")
      .filter((entry) => entry !== "");
  if (list(path).includes(path)) return path;
  const id = placedDocId(path);
  if (!id.startsWith(DOC_ID_PREFIX)) return null;
  const same = list(...dualRootDirs("docs")).filter((entry) => placedDocId(entry) === id);
  if (same.length > 1) throw new Error(`path_at_commit_ambiguous: ${same.join(", ")}`);
  return same[0] ?? null;
}
