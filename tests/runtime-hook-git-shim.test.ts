import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canonicalProjectIdentityBytes } from "../src/kernel/project-identity.ts";
import { ensureHarnessSchema } from "../src/state-db/maintenance.ts";
import { readHookGitInvocations } from "./support/hook-git-entry-closure.ts";
import { compareHookGitExemptions } from "./support/hook-git-file-exemptions.ts";
import { gitFixture } from "./support/runtime-hook-git-fixture.ts";
import { createRuntimeGitShim } from "./support/runtime-hook-git-shim.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { workspaceRead } from "./support/workspace-roots.ts";

// The isolated Windows shim starts a managed process for each observed Git launch.
const hookProcessTimeoutMs = 180_000;
const suiteTimeoutMs = 8 * hookProcessTimeoutMs;

type HookRun = {
  event: string;
  matcher?: string;
  entry: string;
  status: number | null;
  stderr: string;
  error?: string;
  calls: ReturnType<ReturnType<typeof createRuntimeGitShim>["read"]>;
};

function inputFor(event: string, matcher: string | undefined, sessionId: string): string {
  let toolName = "Edit";
  let toolInput: Record<string, string> = { file_path: "safe.txt" };
  if (event === "PostToolUse") {
    toolName = "Bash";
    toolInput = { command: "git commit -m fixture" };
  } else if (matcher === "Agent|Task") {
    toolName = "Agent";
    toolInput = { subagent_type: "general-purpose", model: "sonnet" };
  }
  return JSON.stringify({
    hook_event_name: event,
    session_id: sessionId,
    source: "startup",
    stop_hook_active: false,
    tool_name: toolName,
    tool_input: toolInput,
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
    git(["remote", "add", "origin", "https://github.com/hgit/fixture.git"]);
    writeFileSync(join(repo, "ut-tdd.project.json"), canonicalProjectIdentityBytes("hgit/fixture"));
    writeFileSync(join(repo, "safe.txt"), "committed safe target\n", "utf8");
    git(["add", "ut-tdd.project.json", "safe.txt"]);
    git(["commit", "-qm", "hook Git fixture baseline"]);
    ensureHarnessSchema(repo);

    const shim = createRuntimeGitShim(join(fixture.root, "git-shim"), root);
    const env: NodeJS.ProcessEnv = { ...fixture.env, GIT_OPTIONAL_LOCKS: "1" };
    for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
    Object.assign(env, shim.env);

    runs = invocations.map((invocation, index) => {
      const before = shim.read().length;
      const hookEnv = { ...env };
      if (invocation.args.includes("claude-memory-wake")) {
        hookEnv.CLAUDE_CODE_ENTRYPOINT = "claude-vscode";
      }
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
        stderr: result.stderr ?? "",
        ...(result.error && { error: result.error.message }),
        calls: shim.read().slice(before),
      };
    });
  }, suiteTimeoutMs);

  afterAll(() => {
    if (fixture) removeTestTree(fixture.root);
  });

  it("runs every settings entry and observes a safe matched Git read", () => {
    for (const run of runs) {
      expect(run.error, run.event).toBeUndefined();
      expect(run.status, `${run.event} ${run.entry}: ${run.stderr}`).toBe(0);
      if (run.event === "SessionStart") {
        expect(run.stderr).not.toContain("session-start digest DEGRADED");
      }
    }
    expect(runs.flatMap(({ calls }) => calls).length).toBeGreaterThan(0);

    const safeEdit = runs.find(
      ({ event, matcher }) => event === "PreToolUse" && matcher === "Edit|Write|MultiEdit",
    );
    expect(safeEdit?.status).toBe(0);
    expect(
      safeEdit?.calls.some(
        ({ args, site }) =>
          args.includes("status") &&
          args.includes("--porcelain") &&
          site?.path === "src/runtime/hook-read-only-git.ts" &&
          Number.isSafeInteger(site.line) &&
          site.line > 0,
      ),
    ).toBe(true);
  });

  it("rejects runtime Git calls from sites exempted as outside the hook path", () => {
    expect(compareHookGitExemptions(runs.flatMap(({ calls }) => calls))).toEqual([]);
  });

  it("CANDIDATE-U-HGIT-006 every hook Git launch receives the runner's optional-lock env", () => {
    const calls = runs.flatMap(({ calls }) => calls);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(({ optionalLocks }) => optionalLocks === "0")).toBe(true);
    expect(calls.every(({ site }) => site?.path === "src/runtime/hook-read-only-git.ts")).toBe(
      true,
    );
  });
});
