import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const CLI = resolve(process.cwd(), "src/cli.ts");

function runVmodelLint(args: string[], cwd: string) {
  return spawnSync(process.execPath, [CLI, "vmodel", "lint", ...args], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  });
}

describe("vmodel lint positional path rejection (#3087)", () => {
  it("rejects an excess path argument without running lint", () => {
    const dir = mkdtempSync(join(tmpdir(), "ut-3087-"));
    try {
      const result = runVmodelLint(["nonexistent/path"], dir);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/too many arguments|usage/i);
      expect(result.stdout).not.toContain("vmodel —");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps no-arg output and exit code unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "ut-3087-ok-"));
    try {
      const result = runVmodelLint([], dir);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("vmodel — 未作成 (文書 0 件)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
