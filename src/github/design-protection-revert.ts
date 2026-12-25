import { decodeUtf8, type GitCommandPort } from "./git-diff.ts";

/**
 * main に入った 1 つの commit の完全な逆差分なら、その commit の sha を返す (#3088 C-21)。
 * 候補は、違反した path を main の first parent 上で最後に変えた commit だけである。変更した全 path の mode と
 * blob が両側で一致することを求めるので、ほかの変更を 1 つでも混ぜた revert は通らない。
 */
export function findExactRevert(input: {
  git: GitCommandPort;
  mergeBase: string;
  headCommit: string;
  violationPath: string;
}): string | null {
  const text = (args: readonly string[]) => decodeUtf8(input.git.run(args)).trim();
  const rawDiff = (from: string, to: string) =>
    decodeUtf8(input.git.run(["diff-tree", "-r", "-z", "--no-renames", "--full-index", from, to]));
  try {
    const merged = text([
      "rev-list",
      "--first-parent",
      "-1",
      input.mergeBase,
      "--",
      `:(literal)${input.violationPath}`,
    ]);
    if (merged === "") return null;
    const [, parent] = text(["rev-list", "--parents", "-n", "1", merged]).split(" ");
    if (parent === undefined) return null;
    return rawDiff(merged, parent) === rawDiff(input.mergeBase, input.headCommit) ? merged : null;
  } catch {
    // git が読めないときは逆差分と認めず、元の違反をそのまま残す。
    return null;
  }
}
