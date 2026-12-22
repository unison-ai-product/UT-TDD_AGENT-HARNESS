/**
 * 決定台帳の配置 (L6 poc-merge-admission.md §3) の test が使う一時の git repo。
 * 作業木を使わず plumbing で commit を作り、`origin/main` を差し替える。
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dualRootPlacements } from "../../src/shared/dual-root-docs.ts";
import type { GitRead } from "../../src/shared/path-at-commit.ts";
import { LEDGER_PATH } from "./poc-admission-fixture.ts";

export const [OLD_LEDGER = "", NEW_LEDGER = ""] = [...dualRootPlacements(LEDGER_PATH)].sort(
  (a, b) => Number(a.startsWith("dev/")) - Number(b.startsWith("dev/")),
);

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_NAME: "fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.invalid",
};

export function ledgerRepo() {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-placed-"));
  const git = (args: readonly string[], input?: string): string =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      env: ENV,
      windowsHide: true,
      ...(input === undefined ? {} : { input }),
    });
  git(["init", "-q"]);
  const commit = (files: Record<string, string>, parent?: string): string => {
    git(["read-tree", "--empty"]);
    for (const [path, text] of Object.entries(files)) {
      const oid = git(["hash-object", "-w", "--no-filters", "--stdin"], text).trim();
      git(["update-index", "--add", "--cacheinfo", `100644,${oid},${path}`]);
    }
    const tree = git(["write-tree"]).trim();
    const parents = parent === undefined ? [] : ["-p", parent];
    return git(["commit-tree", tree, ...parents, "-m", "fixture"]).trim();
  };
  const setMain = (sha: string): void => {
    git(["update-ref", "refs/remotes/origin/main", sha]);
  };
  return {
    root,
    commit,
    setMain,
    /** `origin/main` を files だけを持つ commit にする。 */
    main(files: Record<string, string>): string {
      const sha = commit(files);
      setMain(sha);
      return sha;
    },
    read: ((args) => git(args)) as GitRead,
    oid: (text: string): string => git(["hash-object", "--no-filters", "--stdin"], text).trim(),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export type LedgerRepo = ReturnType<typeof ledgerRepo>;
