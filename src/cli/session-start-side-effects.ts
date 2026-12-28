import { nodeAgentSlotsDeps, sweepStaleGuardSlots } from "../runtime/agent-slots.ts";
import { statusSessionStartBlock } from "../runtime/claude-status-notice.ts";
import { scanDanglingStops } from "../runtime/forced-stop.ts";
import { requireProjectMemoryRoot } from "../runtime/project-memory-root.ts";
import type { nodeDeps, SessionHookInput } from "../runtime/session-log.ts";
import { materializeSkillAssets } from "../shared/embedded-skills.ts";
import { surfacePoDirectives } from "./po-directives.ts";
import { attemptEscalationBlock } from "./session-start-escalation.ts";

type SessionStartDigestSurface = (
  repoRoot: string,
  project: ReturnType<typeof requireProjectMemoryRoot>,
  options: { escalationBlock?: string },
) => void;

export type SessionStartSideEffectInput = {
  repoRoot: string;
  input: SessionHookInput;
  deps: ReturnType<typeof nodeDeps>;
  json?: boolean;
  resolvedProject?: ReturnType<typeof requireProjectMemoryRoot>;
  surfaceDigest: SessionStartDigestSurface;
};

/** SessionStart の副作用。順序と失敗時の扱い (fail-open の範囲) は cli.ts の従来のままにする。 */
export function runSessionStartSideEffects({
  repoRoot,
  input,
  deps,
  json = false,
  resolvedProject,
  surfaceDigest,
}: SessionStartSideEffectInput): void {
  materializeSkillAssets(repoRoot);
  try {
    scanDanglingStops(deps, input.session_id);
    sweepStaleGuardSlots(nodeAgentSlotsDeps(repoRoot));
  } catch {
    // fail-open: lifecycle maintenance must not block the runtime.
  }
  // JSON は機械可読な実行結果だけを stdout に返す契約。人間向け digest は
  // 並列 provider ごとに DB / memory を再読する必要がなく、lifecycle dispatch
  // (SessionStart/Stop) は呼び出し側で継続するため、JSON 経路では省略する。
  if (json) return;
  const project = resolvedProject ?? requireProjectMemoryRoot(repoRoot);
  surfacePoDirectives(project);
  const escalationBlock = attemptEscalationBlock(repoRoot, input.session_id);
  surfaceDigest(repoRoot, project, { escalationBlock });
  process.stdout.write(statusSessionStartBlock({ repoRoot, sessionId: input.session_id, project }));
}
