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
    const run: IsolatedDoctorProcess = (command, args, cwd, env) => {
      calls.push({ command, args, cwd });
      expect(env.NODE_OPTIONS).toBeUndefined();
      expect(env.GIT_DIR).toBeUndefined();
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
      return { status: 1, stdout: "", stderr: "doctor: naming violation\n", signal: null };
    };
    try {
      const result = await createIsolatedDoctorRunner(run)({ checkoutPath: root });
      expect(result.ok).toBe(false);
      expect(result.exitCode).toBe(1);
      expect(result.messages).toContain("doctor: naming violation");
      expect([calls[2]?.command, ...(calls[2]?.args ?? [])].join(" ")).toContain(
        "npm ci --ignore-scripts --no-audit --no-fund --prefer-offline",
      );
      expect(calls[3]?.args.slice(1)).toEqual([join(root, "src", "cli.ts"), "doctor"]);
    } finally {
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
});
