import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ReviewReceipt, ReviewRequest } from "./review-dispatch.ts";
import { readReviewRecords, reviewInputRoots } from "./review-input-roots.ts";
import {
  isReceiptAcceptedForRequest,
  parseZonedTimestamp,
  receiptMatchesRequestIdentity,
} from "./review-receipt-match.ts";
import {
  ATTEMPT_RESULT_KINDS,
  attemptNumbers,
  hasTerminalReviewReceipt,
  hasWrittenFlag,
  type ReviewCustodyRequest,
  readReviewCustodyAudit,
  reviewIdentityDigest,
  reviewReceiptPath,
} from "./review-verdict-custody.ts";

export type ReviewRequestSplitVerdict = { ok: true } | { ok: false; reason: string };

function restoreCustodyRequest(value: Record<string, unknown>): ReviewCustodyRequest | undefined {
  const { memoryId, pr, exactHead, reviewRevision, authorFamily, authorModel, invocationNonce } =
    value;
  const { fallbackReason } = value;
  if (
    typeof memoryId !== "string" ||
    typeof pr !== "number" ||
    typeof exactHead !== "string" ||
    typeof reviewRevision !== "string" ||
    (authorFamily !== "codex" && authorFamily !== "claude") ||
    (authorModel !== undefined && typeof authorModel !== "string") ||
    (invocationNonce !== undefined && typeof invocationNonce !== "string")
  ) {
    return undefined;
  }
  return {
    memoryId,
    pr,
    exactHead,
    reviewRevision,
    authorFamily,
    // authorModel は v2 identity (#2480) の digest 入力。落とすと終端 receipt を v1 digest で探して見失う。
    ...(authorModel === undefined ? {} : { authorModel }),
    ...(invocationNonce === undefined ? {} : { invocationNonce }),
    ...(typeof fallbackReason === "string" ? { fallbackReason } : {}),
  };
}

/**
 * custody (attempt 完了・receipt digest・supersede/conflict) が揃うときだけ終端とみなす。
 * audit は全 worktree で共有なので、呼び出した root のほかは receipt file を持つ root だけを調べる。
 */
function isTerminalInAnyRoot(
  repoRoot: string,
  roots: readonly string[],
  request: ReviewCustodyRequest,
): boolean {
  const digest = reviewIdentityDigest(request);
  const holders = roots.filter((root) => existsSync(reviewReceiptPath(root, digest)));
  return [repoRoot, ...holders].some((root) => {
    try {
      return hasTerminalReviewReceipt(root, request);
    } catch {
      return false;
    }
  });
}

function collectOtherMemoryRequests(
  roots: readonly string[],
  input: { memoryId: string; pr: number; exactHead: string },
): ReviewCustodyRequest[] {
  return roots
    .flatMap((root) => readReviewRecords(root, "requests"))
    .flatMap((value) => restoreCustodyRequest(value as Record<string, unknown>) ?? [])
    .filter(
      (request) =>
        request.pr === input.pr &&
        request.exactHead === input.exactHead &&
        request.memoryId !== input.memoryId,
    );
}

/**
 * UTV4-AC-010 (#421): 同じ PR / exactHead に、非終端の別 memoryId の
 * review request が既にあれば、新しい request の mint と provider 起動の前に拒否する。
 *
 * - request identity (`memoryId` を含む digest) は弱めない。別 memoryId は別 request のまま。
 * - 同じ memoryId の再入力は拒否しない (既存 request を再利用する経路)。
 * - 探索は同じ Git common dir の全 worktree (`reviewInputRoots`) を対象にする。
 * - 終端は receipt ファイルの存在ではなく custody (`hasTerminalReviewReceipt`) で判定する。
 * - worktree 列挙の失敗は例外にせず fail-close する。読めない request は警告して飛ばす。
 */
export function findSplitReviewRequest(input: {
  repoRoot: string;
  request: { memoryId: string; pr: number; exactHead: string };
}): ReviewRequestSplitVerdict {
  let roots: string[];
  try {
    roots = reviewInputRoots(resolve(input.repoRoot));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `review_request_split_roots_failed:${message}` };
  }
  const others = collectOtherMemoryRequests(roots, input.request);
  const pending = others.find((request) => !isTerminalInAnyRoot(input.repoRoot, roots, request));
  if (!pending) return { ok: true };
  return {
    ok: false,
    reason:
      `review_request_split:non_terminal_other_memory_for_head:memoryId=${pending.memoryId}; ` +
      "同じ PR/HEAD に非終端の別 memoryId の request が有るため、実行前に拒否した。" +
      "既存 request の canonical memoryId を --review-memory-id で指定して再利用すること",
  };
}

/** 最後の attempt の結果が audit に無い (審査の途中、または結果を残さずに止まった)。 */
function hasUnfinishedAttempt(roots: readonly string[], digest: string): boolean {
  const last = Math.max(0, ...roots.flatMap((root) => attemptNumbers(root, digest)));
  if (last === 0) return false;
  const repo = roots.find((root) => existsSync(join(root, ".git")));
  return !(repo ? readReviewCustodyAudit(repo) : []).some(
    ({ requestDigest, attempt, kind }) =>
      requestDigest === digest && attempt === last && ATTEMPT_RESULT_KINDS.includes(kind),
  );
}

/**
 * 同じ PR / HEAD に別 family の PASS があれば、未着手の依頼 (receipt も FLAG の本文も、結果の無い attempt も
 * 無いもの) を merge の判定から外す。同じ memoryId の後の依頼が PASS した前の依頼は、途中の attempt があっても外す。
 * FLAG の付いた依頼は、FLAG を出した family が、FLAG の後に出た依頼で PASS したときだけ外す (誤判定の訂正)。
 */
export function withoutReplacedRequests(
  roots: readonly string[],
  requests: readonly ReviewRequest[],
  receipts: readonly ReviewReceipt[],
): { requests: ReviewRequest[]; receipts: ReviewReceipt[] } {
  const now = Date.now();
  const passes = requests.flatMap((request) =>
    receipts
      .filter(({ verdict }) => verdict === "PASS" || verdict === "PASS-WEAK")
      .filter((receipt) => isReceiptAcceptedForRequest(request, receipt, now))
      .map((receipt) => ({ request, reviewer: receipt.reviewerFamily })),
  );
  const replaced = requests.filter((request) => {
    const others = passes.filter(
      (pass) =>
        pass.request.pr === request.pr &&
        pass.request.exactHead === request.exactHead &&
        (pass.request.memoryId !== request.memoryId ||
          pass.request.reviewRevision !== request.reviewRevision),
    );
    const own = receipts.filter((receipt) => receiptMatchesRequestIdentity(request, receipt));
    if (own.length === 0) {
      const digest = reviewIdentityDigest(request);
      const reissued = others.some(
        (pass) =>
          pass.request.memoryId === request.memoryId &&
          Number(parseZonedTimestamp(pass.request.requestedAt)) >
            Number(parseZonedTimestamp(request.requestedAt)),
      );
      return (
        others.length > 0 &&
        !hasWrittenFlag(roots, digest) &&
        (reissued || !hasUnfinishedAttempt(roots, digest))
      );
    }
    const flags = own.filter(({ verdict }) => verdict === "FLAG");
    return (
      flags.length > 0 &&
      others.some((pass) =>
        flags.every(
          (flag) =>
            flag.reviewerFamily === pass.reviewer &&
            Number(parseZonedTimestamp(pass.request.requestedAt)) >
              Number(parseZonedTimestamp(flag.at)),
        ),
      )
    );
  });
  return {
    requests: requests.filter((request) => !replaced.includes(request)),
    receipts: receipts.filter(
      (receipt) => !replaced.some((request) => receiptMatchesRequestIdentity(request, receipt)),
    ),
  };
}
