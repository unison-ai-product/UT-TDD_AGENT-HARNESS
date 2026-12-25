import type { SpawnSyncReturns } from "node:child_process";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateLiveReviewSubject } from "../../src/cli/review-live.ts";
import { nodeGh } from "../../src/setup/index.ts";

interface LaunchOptions {
  timeout?: number;
  env?: NodeJS.ProcessEnv;
}

type LaunchArgs = [command: string, args: readonly string[], options?: LaunchOptions];

const child = vi.hoisted(() => ({
  execFileSync: vi.fn<(...args: LaunchArgs) => string>(),
  spawnSync: vi.fn<(...args: LaunchArgs) => SpawnSyncReturns<string>>(),
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  ...child,
}));

const repository = "example/repo";
const head = "a".repeat(40);
const setupArgs = ["api", `repos/${repository}`];
const setupJson = JSON.stringify({ full_name: repository });
const reviewSubject = { repoRoot: "fixture", pr: 23, head };
const sentinelKey = "UT_TDD_TEST_GH_LAUNCH_SENTINEL";
const sentinelValue = "keep";

function successfulSpawn(stdout: string): SpawnSyncReturns<string> {
  return { pid: 1, output: [null, stdout, ""], stdout, stderr: "", status: 0, signal: null };
}

function timeoutError(stdout: string): NodeJS.ErrnoException & { stdout: string } {
  return Object.assign(new Error("mock command timed out"), { code: "ETIMEDOUT", stdout });
}

function timedOutSpawn(stdout: string): SpawnSyncReturns<string> {
  return {
    ...successfulSpawn(stdout),
    status: null,
    signal: "SIGTERM",
    error: timeoutError(stdout),
  };
}

function capturedOptions(call: LaunchArgs | undefined): LaunchOptions {
  if (!call) throw new Error("Expected the default runner to invoke the subprocess");
  const options = call[2];
  return options?.env ? { ...options, env: { ...options.env } } : { ...options };
}

describe("GitHub CLI default launch options", () => {
  let setup: LaunchOptions;
  let liveGh: LaunchOptions;
  let liveGit: LaunchOptions;

  beforeAll(() => {
    vi.stubEnv(sentinelKey, sentinelValue);
    vi.stubEnv("GH_PROMPT_DISABLED", "0");
    try {
      child.execFileSync.mockReturnValueOnce(setupJson);
      child.spawnSync
        .mockReturnValueOnce(successfulSpawn(""))
        .mockReturnValueOnce(successfulSpawn(`${head}\n`));

      // Check that each fixture really reaches the default runner outside the expected failures.
      expect(nodeGh(setupArgs)).toEqual({ ok: true, stdout: setupJson });
      expect(validateLiveReviewSubject(reviewSubject)).toEqual({ ok: true });
      expect(child.execFileSync.mock.calls.map(([command, args]) => [command, args])).toEqual([
        ["gh", setupArgs],
      ]);
      expect(
        child.spawnSync.mock.calls.map(([command, args]) => [command, ...args.slice(0, 2)]),
      ).toEqual([
        ["git", "cat-file", "-e"],
        ["gh", "pr", "view"],
      ]);

      setup = capturedOptions(child.execFileSync.mock.calls[0]);
      liveGit = capturedOptions(child.spawnSync.mock.calls[0]);
      liveGh = capturedOptions(child.spawnSync.mock.calls[1]);
    } finally {
      vi.unstubAllEnvs();
      child.execFileSync.mockReset();
      child.spawnSync.mockReset();
    }
  });

  it("U-CMDINPUT-018: nodeGh sets a 90-second timeout", () => {
    expect(setup.timeout).toBe(90_000);
  });

  it("U-CMDINPUT-018: live review gh sets a 90-second timeout", () => {
    expect(liveGh.timeout).toBe(90_000);
  });

  it("U-CMDINPUT-019: nodeGh disables prompting and preserves environment", () => {
    expect({
      promptDisabled: setup.env?.GH_PROMPT_DISABLED,
      sentinel: setup.env?.[sentinelKey],
    }).toEqual({ promptDisabled: "1", sentinel: sentinelValue });
  });

  it("U-CMDINPUT-019: live review gh disables prompting and preserves environment", () => {
    expect({
      promptDisabled: liveGh.env?.GH_PROMPT_DISABLED,
      sentinel: liveGh.env?.[sentinelKey],
    }).toEqual({ promptDisabled: "1", sentinel: sentinelValue });
  });

  it("U-CMDINPUT-026: live review leaves local git timeout and environment unset", () => {
    expect(liveGit).not.toHaveProperty("timeout");
    expect(Object.hasOwn(liveGit, "env")).toBe(false);
  });
});

it("U-CMDINPUT-017: ghCommandEnv copies input and forces prompt suppression", async () => {
  const { ghCommandEnv } = (await import("../../src/github/gh-command.ts")) as {
    ghCommandEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
  };
  const fields = { PATH: "fixture-path", GH_TOKEN: "fixture-token" };
  vi.stubEnv("GH_PROMPT_DISABLED", "unchanged");
  try {
    for (const input of [
      { ...fields },
      { ...fields, GH_PROMPT_DISABLED: "" },
      { ...fields, GH_PROMPT_DISABLED: "0" },
    ]) {
      const before = { ...input };
      const result = ghCommandEnv(input);
      expect(result).not.toBe(input);
      expect(result).toEqual({ ...before, GH_PROMPT_DISABLED: "1" });
      expect(input).toEqual(before);
    }
    expect(process.env.GH_PROMPT_DISABLED).toBe("unchanged");
  } finally {
    vi.unstubAllEnvs();
  }
});

describe("GitHub CLI default timeout handling", () => {
  beforeEach(() => {
    child.execFileSync.mockReset();
    child.spawnSync.mockReset();
  });

  it("U-CMDINPUT-021: live review rejects a gh timeout with the expected HEAD", () => {
    child.spawnSync
      .mockReturnValueOnce(successfulSpawn(""))
      .mockReturnValueOnce(timedOutSpawn(`${head}\n`));

    expect(validateLiveReviewSubject(reviewSubject)).toEqual({
      ok: false,
      reason: "pull_request_head_unavailable",
    });
    expect(child.spawnSync.mock.calls.map(([command]) => command)).toEqual(["git", "gh"]);
  });

  it("U-CMDINPUT-022: nodeGh reports failure on a timeout with valid JSON stdout", () => {
    child.execFileSync.mockImplementationOnce(() => {
      throw timeoutError(setupJson);
    });

    expect(nodeGh(setupArgs).ok).toBe(false);
    expect(child.execFileSync).toHaveBeenCalledTimes(1);
  });
});
