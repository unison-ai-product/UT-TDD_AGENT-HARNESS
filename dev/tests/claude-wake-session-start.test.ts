import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveLiveClaudeTarget } from "../../src/runtime/claude-memory-wake.ts";
import { ensureTrackedProjectIdentity } from "./support/project-identity-fixture.ts";

const repoRoot = process.cwd();
const cliPath = join(repoRoot, "src", "cli.ts");

function runCli(cwd: string, args: string[], input: unknown, env: NodeJS.ProcessEnv) {
  return spawnSync("node", [cliPath, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
    input: JSON.stringify(input),
    windowsHide: true,
  });
}

describe("Claude SessionStart wake generation registration", () => {
  it("CANDIDATE-MEMWAKE-LIVENESS-011: Claude SessionStart registers and replaces the wake generation", () => {
    const cwd = mkdtempSync(join(tmpdir(), "ut-tdd-session-start-wake-registration-"));
    try {
      ensureTrackedProjectIdentity(cwd, "fixture/session-start-wake-registration");
      const nonClaude = runCli(
        cwd,
        ["session", "start"],
        { hook_event_name: "SessionStart", session_id: "codex-session" },
        { CLAUDE_CODE_ENTRYPOINT: "" },
      );
      expect(nonClaude.status).toBe(0);
      expect(resolveLiveClaudeTarget(cwd)).toMatchObject({
        ok: false,
        reason: "no_live_claude_workspace",
      });

      const first = runCli(
        cwd,
        ["session", "start"],
        { hook_event_name: "SessionStart", session_id: "claude-before-clear" },
        { CLAUDE_CODE_ENTRYPOINT: "claude-vscode", UT_TDD_DISABLE_CLAUDE_MEMORY_WAKE: "0" },
      );
      expect(first.status).toBe(0);
      expect(resolveLiveClaudeTarget(cwd)).toMatchObject({
        ok: true,
        sessionId: "claude-before-clear",
      });

      const afterClear = runCli(
        cwd,
        ["session", "start"],
        { hook_event_name: "SessionStart", session_id: "claude-after-clear" },
        { CLAUDE_CODE_ENTRYPOINT: "claude-vscode", UT_TDD_DISABLE_CLAUDE_MEMORY_WAKE: "0" },
      );
      expect(afterClear.status).toBe(0);
      expect(resolveLiveClaudeTarget(cwd)).toMatchObject({
        ok: true,
        sessionId: "claude-after-clear",
      });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
