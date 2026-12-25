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
  // 読み取りの subcommand は退役の評価と同じ集合 (log / diff など) に留める (CANDIDATE-U-DPROT-076)。
  const rawDiff = (from: string, to: string) =>
    text([
      "diff",
      "--raw",
      "-z",
      "--no-renames",
      "--no-abbrev",
      "--ignore-submodules=none",
      from,
      to,
    ]);
  try {
    const merged = text([
      "log",
      "--first-parent",
      "-1",
      "--no-show-signature",
      "--format=%H",
      input.mergeBase,
      "--",
      `:(literal)${input.violationPath}`,
    ]);
    if (merged === "") return null;
    const [parent] = text(["log", "-1", "--no-show-signature", "--format=%P", merged]).split(" ");
    if (!parent) return null;
    return rawDiff(merged, parent) === rawDiff(input.mergeBase, input.headCommit) ? merged : null;
  } catch {
    // git が読めないときは逆差分と認めず、元の違反をそのまま残す。
    return null;
  }
}
