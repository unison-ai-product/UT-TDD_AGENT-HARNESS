/**
 * merge gate が読む導入先の設定: 既定ブランチ名と、任意の必須 check の一覧。
 * 契約: merge-gate-consumer.md §3・§5。PR が自分で緩められないよう、既定ブランチの remote の先端だけを読む。
 */

import type { execFileSync } from "node:child_process";
import { GH_COMMAND_TIMEOUT_MS, ghCommandEnv } from "../github/gh-command.ts";
import { GIT_TIMEOUT_MS } from "./pr-merge-progress.ts";

export const MERGE_GATE_CONFIG_PATH = "ut-tdd.merge-gate.json";

export interface MergeGateConfig {
  defaultBranch: string;
  /** 設定ファイルが無ければ null (全 check を判定する)。 */
  requiredChecks: string[] | null;
}

function parseRequiredChecks(text: string): string[] {
  const value = JSON.parse(text) as { requiredChecks?: unknown } | null;
  const checks = value?.requiredChecks;
  if (
    value === null ||
    Object.keys(value).join() !== "requiredChecks" ||
    !Array.isArray(checks) ||
    checks.length === 0 ||
    !checks.every((name) => typeof name === "string" && name.trim() !== "")
  ) {
    throw new Error(`${MERGE_GATE_CONFIG_PATH} is invalid`);
  }
  return checks as string[];
}

/** 取得の失敗・不正な設定は throw する (「設定なし」にしない)。 */
export function readMergeGateConfig(repoRoot: string, run: typeof execFileSync): MergeGateConfig {
  const git = (args: string[], timeout: number = GIT_TIMEOUT_MS.local): string =>
    String(
      run("git", ["-C", repoRoot, ...args], {
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        timeout,
      }),
    );
  const view = JSON.parse(
    String(
      run("gh", ["repo", "view", "--json", "defaultBranchRef"], {
        cwd: repoRoot,
        encoding: "utf8",
        timeout: GH_COMMAND_TIMEOUT_MS,
        env: ghCommandEnv(process.env),
      }),
    ),
  ) as { defaultBranchRef?: { name?: unknown } | null } | null;
  const defaultBranch = view?.defaultBranchRef?.name;
  if (typeof defaultBranch !== "string" || defaultBranch === "") {
    throw new Error("default branch is unavailable");
  }
  git(["check-ref-format", "--branch", defaultBranch]);
  const ref = `origin/${defaultBranch}`;
  git(
    ["fetch", "-q", "origin", `+refs/heads/${defaultBranch}:refs/remotes/${ref}`],
    GIT_TIMEOUT_MS.fetch,
  );
  const listed = git(["ls-tree", "--name-only", ref, "--", MERGE_GATE_CONFIG_PATH]).trim();
  if (listed === "") return { defaultBranch, requiredChecks: null };
  return {
    defaultBranch,
    requiredChecks: parseRequiredChecks(git(["show", `${ref}:${MERGE_GATE_CONFIG_PATH}`])),
  };
}
