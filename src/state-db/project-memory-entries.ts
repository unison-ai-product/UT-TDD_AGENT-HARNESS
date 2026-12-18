/**
 * memory_entries の projection (#2483)。memory の入力は canonical root だけから読む
 * (P-MEMCUT-006)。linked worktree の rebuild でも DB と他の入力は worktree 側にある。
 */
import { loadMemoryEntries } from "../memory/index.ts";
import { normalizePath } from "../shared/source-text.ts";
import type { HarnessDb } from "./index.ts";

type RecordEvent = (
  db: HarnessDb,
  event: { table: string; id: string; row: Record<string, unknown> },
) => void;

export function projectMemoryEntries(
  memoryRepoRoot: string,
  db: HarnessDb,
  recordProjectionEvent: RecordEvent,
): void {
  for (const entry of loadMemoryEntries(memoryRepoRoot)) {
    recordProjectionEvent(db, {
      table: "memory_entries",
      id: entry.memory_id,
      row: {
        memory_id: entry.memory_id,
        kind: entry.kind,
        title: entry.title,
        body: entry.body,
        tags: entry.tags.join(","),
        source_path: normalizePath(entry.source_path),
        updated_at: entry.updated_at,
        content_hash: entry.content_hash,
      },
    });
  }
}
