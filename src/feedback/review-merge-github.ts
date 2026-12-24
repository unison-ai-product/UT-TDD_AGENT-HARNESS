import { execFileSync } from "node:child_process";
import { GH_COMMAND_TIMEOUT_MS, ghCommandEnv } from "../github/gh-command.ts";
import type { GitChange } from "../github/git-diff.ts";
import { type PocAdmissionFacts, readPocAdmissionFacts } from "../github/poc-merge-admission.ts";
import { type CiState, evaluateCiState } from "./merge-gate-ci.ts";
import {
  type MergeGateConfig,
  type MergeMethod,
  readMergeGateConfig,
} from "./merge-gate-config.ts";
import type { HoldFacts } from "./merge-hold.ts";
import { readGhHoldFacts } from "./merge-hold-github.ts";
import { type PolicyPrFacts, readGhPolicyFacts } from "./policy-gate-facts.ts";
import { GIT_TIMEOUT_MS, rethrowGitTimeout } from "./pr-merge-progress.ts";
import { readPullRequestChanges } from "./refactor-judgement-gate.ts";
import type { PrObservation } from "./review-dispatch.ts";

export interface MergeGateFacts extends PrObservation {
  /** 評価対象として取得した HEAD。adapter 内の二重観測がずれたら fail-close する。 */
  evaluatedHeadSha: string;
  /** L6 merge-gate-consumer §4: draft と競合は review の判定と独立に deny する。 */
  isDraft: boolean;
  mergeable: Mergeability;
  /** checksGreen の内訳。判定は checksGreen が持ち、これは拒否の理由だけに使う (L6 merge-gate-consumer §2)。 */
  ciState?: CiState;
}

const MERGEABILITIES = ["MERGEABLE", "CONFLICTING", "UNKNOWN"] as const;
type Mergeability = (typeof MERGEABILITIES)[number];

function isMergeability(value: unknown): value is Mergeability {
  return (MERGEABILITIES as readonly unknown[]).includes(value);
}

/** 読めない値は通さない。`UNKNOWN` は GitHub の計算待ちで、再実行すれば通りうる。 */
export function draftConflictDenyReasons(facts: MergeGateFacts): string[] {
  if (typeof facts.isDraft !== "boolean" || !isMergeability(facts.mergeable)) {
    return ["gh PR facts invalid"];
  }
  return [
    ...(facts.isDraft ? ["draft"] : []),
    ...(facts.mergeable === "CONFLICTING" ? ["conflicting"] : []),
    ...(facts.mergeable === "UNKNOWN" ? ["mergeable_unknown"] : []),
  ];
}

/** green でない CI 状態を、拒否の理由にする。 */
export function ciDenyReasons({ ciState }: MergeGateFacts): string[] {
  return ciState === undefined || ciState === "green" ? [] : [`ci_${ciState}`];
}

export interface GhPrMergePorts {
  getPullRequest: (pr: number, requiredChecks?: readonly string[] | null) => MergeGateFacts;
  getPullRequestChanges: (pr: number) => GitChange[];
  /** 既定ブランチと必須 check。省略時は全 check を判定し、main と比べる (緩む方向の既定は無い)。 */
  readGateConfig?: (repoRoot: string) => MergeGateConfig;
  /** 方式を省略したときは merge。 */
  mergePullRequest: (pr: number, headSha: string, method?: MergeMethod) => void;
  reconcileMerge?: (pr: number, approvedHead: string, method?: MergeMethod) => MergeReconciliation;
  checkBaselineConflict?: (repoRoot: string, headSha: string) => string | null;
  readMergeCommitTree?: (pr: number) => string | null;
  /** PR の author と、この merge を実行する admitter の GitHub login。取得できない値は null。 */
  readAdmission: (pr: number) => AdmissionIdentity;
  /** hold ラベルの事実 (#2477)。必須。省略は型で許さない。 */
  readHoldFacts: (pr: number) => HoldFacts;
  /** Harness Policy Guard 段 B (#2556) の事実: PR の変更 path と、merge する head の status。 */
  readPolicyFacts: (pr: number, headSha: string) => PolicyPrFacts;
  /** PoC admission (#2470、AC-027 (a)(b)) の事実。必須。省略は型で許さず、実行時も deny する。 */
  readPocAdmissionFacts: (pr: number) => PocAdmissionFacts;
}

export interface AdmissionIdentity {
  author: string | null;
  admitter: string | null;
}

type MergeReconciliation = { ok: true } | { ok: false; reason: string };

interface GhPrView {
  headRefOid?: unknown;
  state?: unknown;
  statusCheckRollup?: unknown;
  isDraft?: unknown;
  mergeable?: unknown;
}

type ExecFileSync = typeof execFileSync;

function readGhView(
  pr: number,
  runGh: ExecFileSync,
  requiredChecks: readonly string[] | null,
): Omit<MergeGateFacts, "evaluatedHeadSha"> {
  const raw = runGh(
    "gh",
    ["pr", "view", String(pr), "--json", "headRefOid,state,statusCheckRollup,isDraft,mergeable"],
    { encoding: "utf8", timeout: GH_COMMAND_TIMEOUT_MS, env: ghCommandEnv(process.env) },
  );
  const parsed = JSON.parse(raw) as GhPrView;
  if (
    typeof parsed.headRefOid !== "string" ||
    !["OPEN", "MERGED", "CLOSED"].includes(parsed.state as string) ||
    !Array.isArray(parsed.statusCheckRollup) ||
    typeof parsed.isDraft !== "boolean" ||
    !isMergeability(parsed.mergeable)
  ) {
    throw new Error("gh PR facts invalid");
  }
  const ciState = evaluateCiState(parsed.statusCheckRollup, requiredChecks);
  return {
    pr,
    headSha: parsed.headRefOid,
    state: parsed.state as MergeGateFacts["state"],
    checksGreen: ciState === "green",
    ciState,
    isDraft: parsed.isDraft,
    mergeable: parsed.mergeable,
  };
}

function readGhFacts(
  pr: number,
  runGh: ExecFileSync,
  requiredChecks: readonly string[] | null = null,
): MergeGateFacts {
  const observed = readGhView(pr, runGh, requiredChecks);
  const evaluated = readGhView(pr, runGh, requiredChecks);
  return {
    ...observed,
    state: evaluated.state,
    checksGreen: evaluated.checksGreen,
    ciState: evaluated.ciState,
    isDraft: evaluated.isDraft,
    mergeable: evaluated.mergeable,
    evaluatedHeadSha: evaluated.headSha,
  };
}

function isFullOid(value: unknown): value is string {
  return typeof value === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value);
}

const sameOid = (value: unknown, expected: string): boolean =>
  isFullOid(value) && value.toLowerCase() === expected.toLowerCase();

function reconcileGhMerge(
  pr: number,
  approved: { head: string; method: MergeMethod },
  runGh: ExecFileSync,
): MergeReconciliation {
  // squash / rebase では承認済み head が合流 commit の親にならないので、PR の head で確かめる。
  const byParent = approved.method === "merge";
  const options = {
    encoding: "utf8" as const,
    timeout: GH_COMMAND_TIMEOUT_MS,
    env: ghCommandEnv(process.env),
  };
  const view = JSON.parse(
    runGh(
      "gh",
      ["pr", "view", String(pr), "--json", `state,mergeCommit${byParent ? "" : ",headRefOid"}`],
      options,
    ),
  ) as {
    state?: unknown;
    mergeCommit?: { oid?: unknown } | null;
    headRefOid?: unknown;
  } | null;

  if (view?.state === "OPEN" || view?.state === "CLOSED") {
    return { ok: false, reason: `pr_state_${view.state}` };
  }
  if (view?.state !== "MERGED") return { ok: false, reason: "pr_state_invalid" };

  const oid = view.mergeCommit?.oid;
  if (!isFullOid(oid)) return { ok: false, reason: "merge_commit_oid_invalid" };

  // gh expands owner and repo in the same repository context as the PR command.
  const commit = JSON.parse(
    runGh("gh", ["api", `repos/{owner}/{repo}/git/commits/${oid}`], options),
  ) as { sha?: unknown; parents?: unknown } | null;
  if (!sameOid(commit?.sha, oid)) return { ok: false, reason: "merge_commit_oid_mismatch" };
  if (!byParent) {
    return sameOid(view.headRefOid, approved.head)
      ? { ok: true }
      : { ok: false, reason: "approved_head_not_merged" };
  }
  if (!Array.isArray(commit?.parents)) return { ok: false, reason: "merge_commit_parents_invalid" };

  const parents = commit.parents.map((parent: { sha?: unknown } | null) => parent?.sha);
  if (!parents.every(isFullOid)) return { ok: false, reason: "merge_commit_parents_invalid" };
  if (!parents.some((parent) => sameOid(parent, approved.head))) {
    return { ok: false, reason: "approved_head_not_direct_parent" };
  }
  return { ok: true };
}

function readGhMergeCommitTree(pr: number, runGh: ExecFileSync): string {
  const raw = runGh("gh", ["pr", "view", String(pr), "--json", "mergeCommit"], {
    encoding: "utf8",
    timeout: GH_COMMAND_TIMEOUT_MS,
    env: ghCommandEnv(process.env),
  });
  const parsed = JSON.parse(raw) as { mergeCommit?: { oid?: unknown } | null };
  const mergeCommitSha = parsed.mergeCommit?.oid;
  if (typeof mergeCommitSha !== "string" || !/^[0-9a-f]{40,64}$/i.test(mergeCommitSha)) {
    throw new Error("merge_commit_sha_unavailable");
  }
  // merge は完了済みなので、ここの git が遅くても結果は MERGED のまま残す。timeout は例外で返し、
  // 呼び出し側 (buildMergedPreview) が postMergeTreeError に記録する (Issue #2191)。
  let treeSha: string;
  try {
    runGh("git", ["fetch", "origin", mergeCommitSha], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: GIT_TIMEOUT_MS.fetch,
    });
    treeSha = String(
      runGh("git", ["rev-parse", `${mergeCommitSha}^{tree}`], {
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: GIT_TIMEOUT_MS.local,
      }),
    ).trim();
  } catch (error) {
    return rethrowGitTimeout(error, "post_merge_fetch");
  }
  if (!/^[0-9a-f]{40,64}$/i.test(treeSha)) throw new Error("merge_commit_tree_sha_invalid");
  return treeSha;
}

function readGhAdmission(pr: number, runGh: ExecFileSync): AdmissionIdentity {
  const login = (raw: unknown): string | null => {
    const value = String(raw).trim();
    return value === "" ? null : value;
  };
  let author: string | null = null;
  let admitter: string | null = null;
  try {
    const view = JSON.parse(
      String(
        runGh("gh", ["pr", "view", String(pr), "--json", "author"], {
          encoding: "utf8",
          timeout: GH_COMMAND_TIMEOUT_MS,
          env: ghCommandEnv(process.env),
        }),
      ),
    ) as { author?: { login?: unknown } | null };
    author = typeof view.author?.login === "string" ? login(view.author.login) : null;
  } catch {
    author = null;
  }
  try {
    admitter = login(
      runGh("gh", ["api", "user", "--jq", ".login"], {
        encoding: "utf8",
        timeout: GH_COMMAND_TIMEOUT_MS,
        env: ghCommandEnv(process.env),
      }),
    );
  } catch {
    admitter = null;
  }
  return { author, admitter };
}

export function createGhPrMergePorts(
  dependencies: { execFileSync?: ExecFileSync } = {},
): GhPrMergePorts {
  const runGh = dependencies.execFileSync ?? execFileSync;
  return {
    getPullRequest: (pr, requiredChecks) => readGhFacts(pr, runGh, requiredChecks),
    getPullRequestChanges: (pr) => readPullRequestChanges(pr, runGh),
    readGateConfig: (repoRoot) => readMergeGateConfig(repoRoot, runGh),
    mergePullRequest: (pr, headSha, method = "merge") => {
      runGh("gh", ["pr", "merge", String(pr), `--${method}`, "--match-head-commit", headSha], {
        stdio: "inherit",
        timeout: GH_COMMAND_TIMEOUT_MS,
        env: ghCommandEnv(process.env),
      });
    },
    reconcileMerge: (pr, head, method = "merge") => reconcileGhMerge(pr, { head, method }, runGh),
    readMergeCommitTree: (pr) => readGhMergeCommitTree(pr, runGh),
    readAdmission: (pr) => readGhAdmission(pr, runGh),
    readHoldFacts: (pr) => readGhHoldFacts(pr, runGh),
    readPolicyFacts: (pr, headSha) => readGhPolicyFacts(pr, headSha, runGh),
    readPocAdmissionFacts: (pr) => readPocAdmissionFacts(pr, runGh),
  };
}
