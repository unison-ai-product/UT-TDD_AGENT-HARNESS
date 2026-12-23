import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

export function runGit(dir: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
    { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

export function initGitRepo(dir: string, branch: string): void {
  mkdirSync(dir, { recursive: true });
  runGit(dir, "init", "-q", "-b", branch);
}

export function commitAll(dir: string, message: string): void {
  runGit(dir, "add", "-A");
  runGit(dir, "commit", "-q", "-m", message);
}
