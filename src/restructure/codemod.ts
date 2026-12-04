import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { MoveEntry } from "../schema/restructure-move-table.ts";
import { git, gitText } from "./git-tree.ts";
import { type MoveTableIssue, validateMoveTable } from "./move-table.ts";
import { blockingHits, type ReferenceHit, scanReferences } from "./reference-scan.ts";

/**
 * 再編の codemod と期待 tree の照合 (#2196、canary.15 の再編リハーサル)。
 * base_commit から使い捨ての worktree を作り、git mv と参照の書き換えを行う。
 * 未知の参照 (unresolved) や曖昧な書き換え (ambiguous) が 1 件でもあれば何も作らずに失敗する。
 */
export interface CodemodOptions {
  worktree: string;
  /** 使い捨て branch 名。省略時は detached HEAD の worktree。 */
  branch?: string;
}

export type CodemodResult =
  | { ok: true; base_commit: string; worktree: string; commit: string; tree: string }
  | { ok: false; issues: MoveTableIssue[]; blocking: ReferenceHit[]; error?: string };

const COMMIT_IDENTITY = [
  "-c",
  "user.name=ut-tdd-restructure",
  "-c",
  "user.email=restructure@ut-tdd.invalid",
];

function applyMoves(worktree: string, ordered: readonly MoveEntry[]): void {
  for (const move of ordered) {
    mkdirSync(dirname(join(worktree, move.to)), { recursive: true });
    git(worktree, ["mv", "--", move.from, move.to]);
  }
}

export function runCodemod(
  repo: string,
  rawTable: unknown,
  options: CodemodOptions,
): CodemodResult {
  const validation = validateMoveTable(repo, rawTable);
  if (!validation.ok) return { ok: false, issues: validation.issues, blocking: [] };
  const { table, ordered } = validation;
  const scan = scanReferences(repo, table.base_commit, table.moves);
  const blocking = blockingHits(scan);
  if (blocking.length > 0) return { ok: false, issues: [], blocking };
  const worktree = resolve(options.worktree);
  if (existsSync(worktree)) {
    return {
      ok: false,
      issues: [],
      blocking: [],
      error: `worktree path already exists: ${worktree}`,
    };
  }
  const branchArgs = options.branch ? ["-b", options.branch] : ["--detach"];
  git(repo, ["worktree", "add", ...branchArgs, worktree, table.base_commit]);
  try {
    applyMoves(worktree, ordered);
    for (const file of scan.files) {
      if (file.content) writeFileSync(join(worktree, file.to), file.content);
    }
    git(worktree, ["add", "-A", "--", "."]);
    git(worktree, [
      ...COMMIT_IDENTITY,
      "commit",
      "--no-verify",
      "--allow-empty",
      "-m",
      `chore(restructure): rehearsal codemod from ${table.base_commit}`,
    ]);
  } catch (error) {
    // 途中で失敗した使い捨て worktree は残さない (branch は git worktree の外なので消さない)。
    git(repo, ["worktree", "remove", "--force", worktree]);
    return { ok: false, issues: [], blocking: [], error: String(error) };
  }
  return {
    ok: true,
    base_commit: table.base_commit,
    worktree,
    commit: gitText(worktree, ["rev-parse", "HEAD"]),
    tree: gitText(worktree, ["rev-parse", "HEAD^{tree}"]),
  };
}

export interface TreeDiffEntry {
  status: string;
  path: string;
}

export type VerifyResult =
  | { ok: boolean; expected_tree: string; head: string; head_tree: string; diffs: TreeDiffEntry[] }
  | { ok: false; issues: MoveTableIssue[]; blocking: ReferenceHit[]; error?: string };

/** 期待 tree と exact head の tree の差分 path (期待 → head の向き)。 */
export function diffTrees(repo: string, expectedTree: string, headTree: string): TreeDiffEntry[] {
  const out = git(repo, [
    "diff-tree",
    "-r",
    "-z",
    "--no-renames",
    "--name-status",
    expectedTree,
    headTree,
  ]).toString("utf8");
  const parts = out.split("\0").filter((part) => part.length > 0);
  const diffs: TreeDiffEntry[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2)
    diffs.push({ status: parts[i], path: parts[i + 1] });
  return diffs.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** codemod を使い捨て worktree で走らせ、期待 tree の hash を exact head の tree hash と照合する。 */
export function verifyRestructure(
  repo: string,
  rawTable: unknown,
  head: string,
  worktree: string,
): VerifyResult {
  if (!/^[0-9a-f]{40}$/.test(head)) {
    return { ok: false, issues: [], blocking: [], error: "head must be a 40-hex exact commit id" };
  }
  const headTree = gitText(repo, ["rev-parse", "--verify", `${head}^{tree}`]);
  const result = runCodemod(repo, rawTable, { worktree });
  if (!result.ok) return result;
  try {
    const diffs = result.tree === headTree ? [] : diffTrees(repo, result.tree, headTree);
    return { ok: diffs.length === 0, expected_tree: result.tree, head, head_tree: headTree, diffs };
  } finally {
    git(repo, ["worktree", "remove", "--force", result.worktree]);
  }
}
