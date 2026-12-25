import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished, vi } from "vitest";
import { removeTestTree } from "./temp-tree.ts";

/** blind-review の委譲が diff と oracle を読める一時 repo (`origin/main` の ref を持つ)。 */
export const BLIND_ORACLE_PATH = "docs/design/blind-oracle.md";
export const BLIND_TASK = JSON.stringify({ oraclePaths: [BLIND_ORACLE_PATH] });
/** 本体の文書は移動後 `dev/docs/` の下にある (#2868)。旧・新の置き場の oracle を 1 つずつ指す。 */
const MOVED_ORACLE_PATH = "dev/docs/governance/moved-oracle.md";
export const BOTH_ROOTS_TASK = JSON.stringify({
  oraclePaths: [BLIND_ORACLE_PATH, MOVED_ORACLE_PATH],
});
/** provider judgment の合成が HEAD から読む project identity。 */
export const PROJECT_IDENTITY_FILES = {
  "ut-tdd.project.json":
    '{"schema_version":"ut-tdd.project/v1","repository_identity":"acme/widget"}\n',
};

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
  const oracles = {
    [BLIND_ORACLE_PATH]: "# oracle\nbase oracle line\n",
    [MOVED_ORACLE_PATH]: "moved oracle line\n",
  };
  commitFiles(repo, { ...oracles, ...files.base }, "base");
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  return commitFiles(repo, files.head ?? { "src/a.ts": "export const a = 1;\n" }, "head");
}

/** consumer の baseline commit に置く file。blind review は oracle を merge-base の版から読む (#2480)。 */
export function seedCanaryBaseline(consumerRoot: string): string[] {
  const files = {
    "README.md": "# Isolated consumer fixture\n",
    "docs/governance/canary-review-oracle.md": "# Canary review oracle\n",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(consumerRoot, path, ".."), { recursive: true });
    writeFileSync(join(consumerRoot, path), text, "utf8");
  }
  return Object.keys(files);
}

/**
 * blind の dry-run は diff と oracle を読める repo を要する。一時 repo を cwd にし、
 * 自由文の "review slice" と、1 文字の繰り返しで書いた仮の head を差し替えて実行する。
 */
export async function runInBlindRepo<T>(
  run: (args: string[]) => Promise<T>,
  args: string[],
): Promise<T> {
  const repo = mkdtempSync(join(tmpdir(), "ut-blind-dry-run-"));
  const head = initBlindReviewRepo(repo);
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(repo);
  onTestFinished(() => removeTestTree(repo));
  try {
    return await run(
      args.map((arg) =>
        /^([0-9a-f])\1{39}$/.test(arg) ? head : arg === "review slice" ? BLIND_TASK : arg,
      ),
    );
  } finally {
    cwd.mockRestore();
  }
}
