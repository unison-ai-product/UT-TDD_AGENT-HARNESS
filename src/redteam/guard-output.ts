// `ut-tdd github guard` の出力へ、レッドチームの gate (AC-092 / AC-094、Issue #2482) を合算する。
import { renderGithubOpsGuard } from "../github/ops-guard.ts";
import { createGitRepoGatePort, resolveBaseRef } from "./git-port.ts";
import { evaluateRedTeamRepoGate, renderRedTeamFindings } from "./repo-gate.ts";

/** guard の結果とレッドチームの gate を出力し、終了コード (どちらかが失敗なら 1) を返す。 */
export function emitGuardWithRedTeam(input: {
  result: Parameters<typeof renderGithubOpsGuard>[0];
  baseRef: string;
  json?: boolean;
  cwd?: string;
}): number {
  const { result, baseRef, json } = input;
  const cwd = input.cwd ?? process.cwd();
  const redteam = evaluateRedTeamRepoGate({
    git: createGitRepoGatePort(cwd),
    baseRef: resolveBaseRef(baseRef, cwd),
  });
  if (json) process.stdout.write(`${JSON.stringify({ ...result, redteam }, null, 2)}\n`);
  else process.stdout.write(renderGithubOpsGuard(result) + renderRedTeamFindings(redteam));
  return result.ok && redteam.ok ? 0 : 1;
}
