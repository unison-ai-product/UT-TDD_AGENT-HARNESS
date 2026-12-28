import { replayCanary7ClaudeGuardMigration } from "./consumer-claude-guard-migration.ts";
import type { ConsumerRuntimeReleaseInstallResult } from "./consumer-runtime-contracts.ts";

type InstalledResult = Extract<
  ConsumerRuntimeReleaseInstallResult,
  { status: "already-installed" }
>;

export function replayInstalledConsumerRuntime(input: {
  readonly consumerRoot: string;
  readonly runtimeOnly: boolean;
  readonly expectedPin?: unknown;
  readonly isLinkedWorktree?: boolean;
  readonly ensureReplay: () => void;
  readonly ensureLauncher: () => void;
  readonly refreshFiles: () => string[];
  readonly existingRuntime: InstalledResult;
}): InstalledResult {
  input.ensureReplay();
  if (input.runtimeOnly) input.ensureLauncher();
  let written: readonly string[] = [];
  if (!input.expectedPin && !input.isLinkedWorktree) {
    const migrated = replayCanary7ClaudeGuardMigration(input.consumerRoot);
    written = [...new Set([...migrated, ...input.refreshFiles()])];
  }
  return written.length > 0 ? { ...input.existingRuntime, written } : input.existingRuntime;
}
