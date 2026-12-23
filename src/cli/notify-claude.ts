/**
 * `memory add --notify-claude` の発行処理 (Pack#46、issue #1062)。
 * 契約: dev/docs/design/harness/L6-function-design/notification-kind.md §2。
 * noticeKind の検査は writeMemory より前に呼ぶ (memory 本体だけが書かれて通知が失敗する状態を作らない)。
 */
import type { MemoryEntry } from "../memory/index.ts";
import {
  buildClaudeProviderInboxEntry,
  claudeWorkspaceId,
  resolveLiveClaudeTarget,
} from "../runtime/claude-memory-wake.ts";
import type { NoticeKind } from "../runtime/claude-notice-kind.ts";
import { publishClaudeNotice } from "../runtime/claude-status-notice.ts";
import { detectMode } from "../runtime/detect.ts";
import { resolveRuntimeSessionId } from "../skill-engine/recommend.ts";

/** 省略は action。action / status 以外は notice_kind_invalid (何も書かない)。 */
export function parseNoticeKindOption(raw: string | undefined): NoticeKind {
  if (raw === undefined || raw === "action") return "action";
  if (raw === "status") return "status";
  throw new Error("notice_kind_invalid");
}

export function notifyClaudeFromMemory(input: {
  repoRoot: string;
  projectId: string;
  memory: MemoryEntry;
  operationId: string;
  noticeKind: NoticeKind;
}): string {
  const originRuntime = detectMode().currentRuntime === "claude" ? "system" : "codex";
  // status は session の生存に依存させない (§4.3)。Claude 不在・generation 期限切れでも蓄積し、次の SessionStart が届ける。
  const target =
    input.noticeKind === "status"
      ? { ok: true as const, workspaceId: claudeWorkspaceId(input.repoRoot), sessionId: "" }
      : resolveLiveClaudeTarget(input.repoRoot);
  if (!target.ok) throw new Error(target.reason);
  const entry = buildClaudeProviderInboxEntry({
    memory: input.memory,
    projectId: input.projectId,
    operationId: input.operationId,
    workspaceId: target.workspaceId,
    producer: {
      provider: originRuntime === "codex" ? "codex" : "claude",
      sessionId: resolveRuntimeSessionId(),
    },
    // status は session に固定せず Claude lane 宛てにする (§4.3)。
    target:
      input.noticeKind === "status"
        ? { scope: "lane", provider: "claude" }
        : { scope: "session", provider: "claude", sessionId: target.sessionId },
    noticeKind: input.noticeKind,
  });
  return publishClaudeNotice(input.repoRoot, entry);
}
