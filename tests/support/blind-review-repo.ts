import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** blind-review の委譲が diff と oracle を読める一時 repo (`origin/main` の ref を持つ)。 */
export const BLIND_ORACLE_PATH = "docs/design/blind-oracle.md";
export const BLIND_TASK = JSON.stringify({ oraclePaths: [BLIND_ORACLE_PATH] });

export function git(repo: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
    { encoding: "utf8", windowsHide: true },
  ).trim();
}

export function commitFiles(
  repo: string,
  files: Record<string, string>,
  message = "change",
): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text, "utf8");
  }
  git(repo, "add", "--", ...Object.keys(files));
  git(repo, "commit", "-q", "-m", message);
  return git(repo, "rev-parse", "HEAD");
}

/** base commit を `origin/main` にし、その上に head の変更を 1 commit 積む。 */
export function initBlindReviewRepo(
  repo: string,
  files: { base?: Record<string, string>; head?: Record<string, string> } = {},
): string {
  git(repo, "init", "-q");
  git(repo, "config", "core.autocrlf", "false");
  commitFiles(repo, { [BLIND_ORACLE_PATH]: "# oracle\nbase oracle line\n", ...files.base }, "base");
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  return commitFiles(repo, files.head ?? { "src/a.ts": "export const a = 1;\n" }, "head");
}
