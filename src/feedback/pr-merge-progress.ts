/**
 * `ut-tdd pr merge` の git 呼び出しの時間上限と、段階ごとの進捗出力 (Issue #2191)。
 * 超過は `git_timeout:<step>` に正規化し、呼び出し側が fail-close の reason へ載せる。
 */

/** git の外部通信・重い処理ごとの待機時間 (ミリ秒)。 */
export const GIT_TIMEOUT_MS = {
  fetch: 120_000,
  worktreeAdd: 300_000,
  mergeTree: 60_000,
  commitTree: 60_000,
  /** rev-parse / merge-base / diff / worktree remove / prune など、手元だけで終わる呼び出し。 */
  local: 60_000,
} as const;

export type MergeProgressStage =
  | "facts"
  | "review-inputs"
  | "fetch"
  | "baseline"
  | "preview-checkout"
  | "gate-check"
  | "merge"
  | "post-merge";

/** execFileSync が timeout で子を打ち切ったときの error か。 */
export function isGitTimeout(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, killed, signal } = error as { code?: unknown; killed?: unknown; signal?: unknown };
  return code === "ETIMEDOUT" || (killed === true && typeof signal === "string");
}

/** timeout なら `git_timeout:<step>` の Error に置き換えて投げ、それ以外は元の error を投げ直す。 */
export function rethrowGitTimeout(error: unknown, step: string): never {
  if (isGitTimeout(error)) throw new Error(`git_timeout:${step}`);
  throw error;
}

/** 段階の開始を stderr へ 1 行出す。診断の失敗は判定を変えない。 */
export function emitMergeProgress(stage: MergeProgressStage, detail?: string): void {
  try {
    process.stderr.write(`pr merge: [${stage}]${detail ? ` ${detail}` : ""}\n`);
  } catch {
    // Diagnostics must not change the gate decision.
  }
}
