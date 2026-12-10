// RepoGatePort の実体 (git と作業 tree)。純粋な判定は repo-gate.ts にある。
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RepoGatePort } from "./repo-gate.ts";

export function createGitRepoGatePort(cwd: string): RepoGatePort {
  const git = (args: string[]): string =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  const ok = (args: string[]): boolean => {
    try {
      git(args);
      return true;
    } catch {
      return false;
    }
  };
  return {
    diffNames(from, to) {
      const base = git(["merge-base", from, to]).trim();
      return git(["diff", "--name-only", `${base}..${to}`])
        .split(/\r?\n/)
        .filter((l) => l.length > 0);
    },
    commitExists: (ref) => ok(["cat-file", "-e", `${ref}^{commit}`]),
    showAtRef(ref, path) {
      git(["rev-parse", "--verify", `${ref}^{commit}`]);
      if (!ok(["cat-file", "-e", `${ref}:${path}`])) return undefined;
      return git(["show", `${ref}:${path}`]);
    },
    listAtRef(ref, path) {
      git(["rev-parse", "--verify", `${ref}^{commit}`]);
      if (!ok(["cat-file", "-e", `${ref}:${path}`])) return undefined;
      return git(["ls-tree", "--name-only", `${ref}:${path}`])
        .split(/\r?\n/)
        .filter((l) => l.length > 0);
    },
    readWorking: (path) =>
      existsSync(join(cwd, path)) ? readFileSync(join(cwd, path), "utf8") : undefined,
    listDir: (path) => (existsSync(join(cwd, path)) ? readdirSync(join(cwd, path)) : []),
  };
}

/** `origin/<base>` を優先して base の ref を解決する。解決できなければ元の名前を返す (後段が fail-close)。 */
export function resolveBaseRef(baseRef: string, cwd: string): string {
  const candidates = baseRef.startsWith("origin/") ? [baseRef] : [`origin/${baseRef}`, baseRef];
  for (const ref of candidates) {
    try {
      execFileSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
        cwd,
        stdio: "ignore",
        windowsHide: true,
      });
      return ref;
    } catch {
      // 次の候補を試す。
    }
  }
  return baseRef;
}
