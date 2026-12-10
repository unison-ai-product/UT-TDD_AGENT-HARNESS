import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { reviewInputRoots } from "./review-input-roots.ts";

export type ReviewRequestSplitVerdict = { ok: true } | { ok: false; reason: string };

interface RequestHeadEntry {
  readonly digest: string;
  readonly memoryId: string;
}

/**
 * UTV4-AC-010 (#421): 同じ PR / exactHead に、非終端 (receipt 未作成) の別 memoryId の
 * review request が既にあれば、新しい request の mint と provider 起動の前に拒否する。
 *
 * - request identity (`memoryId` を含む digest) は弱めない。別 memoryId は別 request のまま。
 * - 同じ memoryId の再入力は拒否しない (既存 request を再利用する経路)。
 * - 探索は同じ Git common dir の全 worktree (`reviewInputRoots`) を対象にする。
 * - 判定不能 (読めない request ファイル) は fail-close する。
 */
export function findSplitReviewRequest(input: {
  repoRoot: string;
  request: { memoryId: string; pr: number; exactHead: string };
}): ReviewRequestSplitVerdict {
  const roots = reviewInputRoots(resolve(input.repoRoot));
  const entries: RequestHeadEntry[] = [];
  for (const root of roots) {
    const directory = join(root, ".ut-tdd", "review", "requests");
    if (!existsSync(directory)) continue;
    for (const name of readdirSync(directory)
      .filter((entry) => entry.endsWith(".json"))
      .sort()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(join(directory, name), "utf8"));
      } catch {
        return { ok: false, reason: `review_request_split_unreadable:${name}` };
      }
      if (typeof parsed !== "object" || parsed === null) {
        return { ok: false, reason: `review_request_split_unreadable:${name}` };
      }
      const value = parsed as { memoryId?: unknown; pr?: unknown; exactHead?: unknown };
      if (value.pr !== input.request.pr || value.exactHead !== input.request.exactHead) continue;
      if (typeof value.memoryId !== "string") {
        return { ok: false, reason: `review_request_split_unreadable:${name}` };
      }
      if (value.memoryId === input.request.memoryId) continue;
      entries.push({ digest: name.slice(0, -".json".length), memoryId: value.memoryId });
    }
  }
  const pending = entries.find(
    (entry) =>
      !roots.some((root) =>
        existsSync(join(root, ".ut-tdd", "review", "receipts", `${entry.digest}.json`)),
      ),
  );
  if (!pending) return { ok: true };
  return {
    ok: false,
    reason:
      `review_request_split:non_terminal_other_memory_for_head:memoryId=${pending.memoryId}; ` +
      "同じ PR/HEAD に非終端の別 memoryId の request が有るため、実行前に拒否した。" +
      "既存 request の canonical memoryId を --review-memory-id で指定して再利用すること",
  };
}
