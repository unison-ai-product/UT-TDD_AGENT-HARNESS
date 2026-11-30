import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readHookGitInvocations } from "./support/hook-git-entry-closure.ts";
import { createRuntimeGitShim } from "./support/runtime-hook-git-shim.ts";
import { gitFixture } from "./support/runtime-hook-git-fixture.ts";
import { workspaceRead } from "./support/workspace-roots.ts";

const hookProcessTimeoutMs = 60_000;
const suiteTimeoutMs = 8 * hookProcessTimeoutMs;

type HookRun = {
  event: string;
  matcher?: string;
  entry: string;
  status: number | null;
  error?: string;
  calls: ReturnType<ReturnType<typeof createRuntimeGitShim>["read"]>;
};

function inputFor(event: string, matcher: string | undefined, sessionId: string): string {
  const toolName = matcher === "Agent|Task" ? "Agent" : "Edit";
  return JSON.stringify({
    hook_event_name: event,
    session_id: sessionId,
    source: "startup",
    stop_hook_active: false,
    tool_name: toolName,
    tool_input:
      toolName === "Agent"
        ? { subagent_type: "general-purpose", model: "sonnet" }
        : { file_path: "safe.txt" },
    agent_id: "hgit-006-agent",
    agent_type: "general-purpose",
    transcript_path: "transcript.jsonl",
    tool_response: { success: true },
  });
}

describe("HGIT-006 runtime Git environment regression", () => {
  let fixture: ReturnType<typeof gitFixture>;
  let runs: HookRun[] = [];

  beforeAll(() => {
    const root = workspaceRead({
      id: "HGIT-006",
      mode: "isolated_fixture",
      root: process.env.UT_TDD_TEST_EXECUTION_ROOT,
      reason: "Run the actual registered hook entries from the writable test execution snapshot.",
    });
    const invocations = readHookGitInvocations(root);
    fixture = gitFixture();
    const { repo, git } = fixture;
    writeFileSync(join(repo, "safe.txt"), "committed safe target\n", "utf8");
    git(["add", "ut-tdd.project.json", "safe.txt"]);
    git(["commit", "-qm", "hook Git fixture baseline"]);

    const shim = createRuntimeGitShim(join(fixture.root, "git-shim"));
    const env: NodeJS.ProcessEnv = { ...fixture.env, GIT_OPTIONAL_LOCKS: "1" };
    for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
    env.PATH = shim.env.PATH;
    if (process.platform === "win32") env.Path = shim.env.Path;
    const safeRunIndex = invocations.findIndex(
      ({ event, matcher }) => event === "PreToolUse" && matcher === "Edit|Write|MultiEdit",
    );
    expect(safeRunIndex).toBeGreaterThanOrEqual(0);

    runs = invocations.map((invocation, index) => {
      const before = shim.read().length;
      const hookEnv = { ...env };
      if (invocation.args.includes("claude-memory-wake")) delete hookEnv.CLAUDE_CODE_ENTRYPOINT;
      const result = spawnSync(
        process.execPath,
        [join(root, invocation.entry), ...invocation.args],
        {
          cwd: repo,
          env: { ...hookEnv, UT_TDD_CLAUDE_WAKE_MAX_MS: "10", UT_TDD_CLAUDE_WAKE_POLL_MS: "10" },
          input: inputFor(invocation.event, invocation.matcher, `hgit-006-${index}`),
          encoding: "utf8",
          timeout: hookProcessTimeoutMs,
          windowsHide: true,
        },
      );
      return {
        event: invocation.event,
        ...(invocation.matcher !== undefined && { matcher: invocation.matcher }),
        entry: invocation.entry,
        status: result.status,
        ...(result.error && { error: result.error.message }),
        calls: shim.read().slice(before),
      };
    });
  }, suiteTimeoutMs);

  afterAll(() => fixture?.cleanup());

  it("runs every settings entry and observes a safe matched Git read", () => {
    expect(runs).toHaveLength(7);
    expect(runs.every(({ error, status }) => error === undefined && status !== null)).toBe(true);
    expect(runs.flatMap(({ calls }) => calls).length).toBeGreaterThan(0);

    const safeEdit = runs.find(
      ({ event, matcher }) => event === "PreToolUse" && matcher === "Edit|Write|MultiEdit",
    );
    expect(safeEdit?.status).toBe(0);
    expect(
      safeEdit?.calls.some(({ args }) => args.includes("status") && args.includes("--porcelain")),
    ).toBe(true);
  });

  it.fails("CANDIDATE-U-HGIT-006 every hook Git launch receives the runner's optional-lock env", () => {
    const calls = runs.flatMap(({ calls }) => calls);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(({ optionalLocks }) => optionalLocks === "0")).toBe(true);
  });
});
