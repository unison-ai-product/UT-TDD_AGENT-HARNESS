import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createIsolatedDoctorRunner,
  type IsolatedDoctorProcess,
} from "../src/restructure/isolated-doctor-runner.ts";

describe("isolated doctor runner", () => {
  it("installs in the canonical clone and preserves ordinary doctor findings", async () => {
    const parent = mkdtempSync(join(tmpdir(), "doctor-runner-"));
    const root = join(parent, "checkout");
    mkdirSync(join(root, ".git"), { recursive: true });
    const calls: Array<{ command: string; args: readonly string[]; cwd: string }> = [];
    const gitEnvKeys = [
      "GIT_INDEX_FILE",
      "git_index_file",
      "Git_Index_File",
      "GIT_DIR",
      "GIT_WORK_TREE",
    ];
    const inheritedGitEnv = new Map(gitEnvKeys.map((key) => [key, process.env[key]]));
    for (const key of gitEnvKeys) process.env[key] = join(parent, key);
    const run: IsolatedDoctorProcess = (command, args, cwd, env) => {
      calls.push({ command, args, cwd });
      expect(env.NODE_OPTIONS).toBeUndefined();
      expect(env.GIT_DIR).toBeUndefined();
      expect(env.GIT_INDEX_FILE).toBeUndefined();
      expect(env.GIT_WORK_TREE).toBeUndefined();
      expect(env.git_index_file).toBeUndefined();
      expect(env.Git_Index_File).toBeUndefined();
      if (args[0] === "rev-parse") {
        return {
          status: 0,
          stdout: args[1] === "--show-toplevel" ? `${root}\n` : ".git\n",
          stderr: "",
          signal: null,
        };
      }
      if (args.some((arg) => arg.includes("ci"))) {
        return { status: 0, stdout: "", stderr: "", signal: null };
      }
      return {
        status: 1,
        stdout: "doctor: coding-rules — violation 1 (src/example.ts:4:test-rule)\n",
        stderr: "",
        signal: null,
      };
    };
    try {
      const result = await createIsolatedDoctorRunner(run)({ checkoutPath: root });
      expect(result.ok).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.messages).toContain(
        "doctor: coding-rules — violation 1 (src/example.ts:4:test-rule)",
      );
      expect([calls[2]?.command, ...(calls[2]?.args ?? [])].join(" ")).toContain(
        "npm ci --ignore-scripts --no-audit --no-fund --prefer-offline",
      );
      expect(calls[3]).toEqual({
        command: process.execPath,
        args: [join(root, "src", "cli.ts"), "doctor"],
        cwd: root,
      });
    } finally {
      for (const [key, value] of inheritedGitEnv) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      rmSync(parent, { recursive: true, force: true });
    }
  });

  it("distinguishes dependency installation failure from a doctor result", async () => {
    const parent = mkdtempSync(join(tmpdir(), "doctor-runner-"));
    const root = join(parent, "checkout");
    mkdirSync(join(root, ".git"), { recursive: true });
    const run: IsolatedDoctorProcess = (_command, args) => {
      if (args[0] === "rev-parse") {
        return {
          status: 0,
          stdout: args[1] === "--show-toplevel" ? `${root}\n` : ".git\n",
          stderr: "",
          signal: null,
        };
      }
      if (!args.some((arg) => arg.includes("ci"))) {
        return { status: 1, stdout: "", stderr: "", signal: null };
      }
      return { status: 2, stdout: "", stderr: "offline\n", signal: null };
    };
    try {
      await expect(createIsolatedDoctorRunner(run)({ checkoutPath: root })).rejects.toThrow(
        "isolated npm ci failed",
      );
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });

  it("rejects a failed git root check even when it prints a plausible path", async () => {
    const parent = mkdtempSync(join(tmpdir(), "doctor-runner-"));
    const root = join(parent, "checkout");
    mkdirSync(join(root, ".git"), { recursive: true });
    const run: IsolatedDoctorProcess = (_command, args) => ({
      status: args[0] === "rev-parse" ? 1 : 0,
      stdout: `${root}\n`,
      stderr: "",
      signal: null,
    });
    try {
      await expect(createIsolatedDoctorRunner(run)({ checkoutPath: root })).rejects.toThrow(
        "git root check failed",
      );
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });

  it("rejects a shared git common-dir and a Node startup error", async () => {
    const parent = mkdtempSync(join(tmpdir(), "doctor-runner-"));
    const root = join(parent, "checkout");
    const other = join(parent, "other");
    mkdirSync(join(root, ".git"), { recursive: true });
    mkdirSync(join(other, ".git"), { recursive: true });
    const shared: IsolatedDoctorProcess = (_command, args) => ({
      status: 0,
      stdout: args[1] === "--show-toplevel" ? `${root}\n` : `${other}/.git\n`,
      stderr: "",
      signal: null,
    });
    const startupFailure: IsolatedDoctorProcess = (_command, args) => {
      if (args[0] === "rev-parse") {
        return {
          status: 0,
          stdout: args[1] === "--show-toplevel" ? `${root}\n` : ".git\n",
          stderr: "",
          signal: null,
        };
      }
      return args.some((arg) => arg.includes("ci"))
        ? { status: 0, stdout: "", stderr: "", signal: null }
        : {
            status: 1,
            stdout: "unrelated startup noise\n",
            stderr: "node: bad option\n",
            signal: null,
          };
    };
    const emptyFailure: IsolatedDoctorProcess = (_command, args) => {
      if (args[0] === "rev-parse") {
        return {
          status: 0,
          stdout: args[1] === "--show-toplevel" ? `${root}\n` : ".git\n",
          stderr: "",
          signal: null,
        };
      }
      return args.some((arg) => arg.includes("ci"))
        ? { status: 0, stdout: "", stderr: "", signal: null }
        : { status: 1, stdout: "", stderr: "", signal: null };
    };
    const okOnlyFailure: IsolatedDoctorProcess = (_command, args) => {
      if (args[0] === "rev-parse") {
        return {
          status: 0,
          stdout: args[1] === "--show-toplevel" ? `${root}\n` : ".git\n",
          stderr: "",
          signal: null,
        };
      }
      return args.some((arg) => arg.includes("ci"))
        ? { status: 0, stdout: "", stderr: "", signal: null }
        : {
            status: 1,
            stdout: "test-design-naming - OK (checked=2)\n",
            stderr: "",
            signal: null,
          };
    };
    try {
      await expect(createIsolatedDoctorRunner(shared)({ checkoutPath: root })).rejects.toThrow(
        "canonical isolated Git root",
      );
      await expect(
        createIsolatedDoctorRunner(startupFailure)({ checkoutPath: root }),
      ).rejects.toThrow("without doctor diagnostics");
      await expect(
        createIsolatedDoctorRunner(emptyFailure)({ checkoutPath: root }),
      ).rejects.toThrow("without doctor diagnostics");
      await expect(
        createIsolatedDoctorRunner(okOnlyFailure)({ checkoutPath: root }),
      ).rejects.toThrow("without doctor diagnostics");
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
