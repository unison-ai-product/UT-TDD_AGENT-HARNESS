/**
 * 走査の root を文字列の定数で持つ検査が、本体と導入先で同じ対象を読むための境界
 * (docs/design/harness/L6-function-design/logical-path-roots.md §3・§4)。
 *
 * 定数は再編の変換で移動先の名前に書き換わりうる。使う前に `logicalName` で論理名へ戻すので、
 * 書き換わっても書き換わらなくても、導入先は論理名だけを読み、本体の checkout は旧・新の両方を読む。
 */
import { placedRootDir } from "./design-root.ts";
import { listRootFiles } from "./dual-root-docs.ts";
import { listLogicalRootFiles, toLogicalPath } from "./logical-roots.ts";

/** code に書かれた root・path の定数を論理名にする。走査して得た path には使わない。 */
export const logicalName = (path: string): string => toLogicalPath(path, true);

/** command の文字列にある path を論理名の表記にする。区切りは `/` にそろえる。 */
export function logicalCommand(command: string): string {
  return (["tests", "scripts"] as const).reduce(
    (text, root) => text.replaceAll(`${placedRootDir(root) ?? root}/`, `${root}/`),
    command.replaceAll("\\", "/"),
  );
}

/** scope の下の file を実際の path で返す。scope が `tests`・`scripts` なら §4 の走査の規則に従う。 */
export function listScopeFiles(repoRoot: string, scope: string, ext: RegExp): string[] {
  const name = logicalName(scope);
  const root = (["tests", "scripts"] as const).find((candidate) => candidate === name);
  return root ? listLogicalRootFiles(repoRoot, root, ext) : listRootFiles(repoRoot, name, ext);
}
