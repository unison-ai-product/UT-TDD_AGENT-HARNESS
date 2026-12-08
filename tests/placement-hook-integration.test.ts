import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPlacementGuard } from "../src/placement/placement-hook.ts";
import type { PlacementRegistryPort } from "../src/placement/placement-registry-port.ts";
import { removeTestTree } from "./support/temp-tree.ts";

/* CANDIDATE-U-PLACEGUARD-006 / 007 の hook 統合 (L7 §2)。判定 I/O は runPlacementGuard を registry 注入つきで呼ぶ。 */
// 実行 fixture の hook を使う (test file の位置から辿る。live root は読まない)。
const workGuardHook = () =>
  join(dirname(expect.getState().testPath ?? ""), "..", ".claude", "hooks", "work-guard.ts");

const registry: PlacementRegistryPort = {
  classify(path) {
    if (path.startsWith("misc/"))
      return { status: "unplaced", suggestedPaths: [`dev/${path.slice(5)}`] };
    return { status: "placed", suggestedPaths: [] };
  },
};
const broken: PlacementRegistryPort = {
  classify() {
    throw new Error("broken");
  },
};

function tempRepo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "ut-tdd-placement-hook-"));
  mkdirSync(join(cwd, ".ut-tdd", "state"), { recursive: true });
  return cwd;
}

const call = (repoRoot: string, reg: PlacementRegistryPort | undefined, target: string) =>
  runPlacementGuard({ repoRoot, targets: [target], sessionId: "s-place", registry: reg });

describe("placement guard hook integration (a)", () => {
  it("CANDIDATE-U-PLACEGUARD-006: deny exits 2; override consumes the marker once and audits", () => {
    const cwd = tempRepo();
    try {
      const marker = join(cwd, ".ut-tdd", "state", "placement-override");
      const audit = join(cwd, ".ut-tdd", "logs", "placement-overrides.jsonl");

      const denied = call(cwd, registry, "misc/loose.txt");
      expect(denied.exitCode).toBe(2);
      expect(denied.message).toContain("misc/loose.txt");
      expect(denied.message).toContain("dev/loose.txt");

      for (const blank of ["", " \n\t "]) {
        writeFileSync(marker, blank);
        expect(call(cwd, registry, "misc/loose.txt").exitCode).toBe(2);
        expect(existsSync(marker)).toBe(true);
        expect(existsSync(audit)).toBe(false);
      }

      writeFileSync(marker, "hotfix の一時置き");
      expect(call(cwd, registry, "misc/loose.txt").exitCode).toBe(0);
      expect(existsSync(marker)).toBe(false);
      const line = readFileSync(audit, "utf8");
      expect(line).toContain("misc/loose.txt");
      expect(line).toContain("hotfix の一時置き");

      expect(call(cwd, registry, "misc/loose.txt").exitCode).toBe(2);
    } finally {
      removeTestTree(cwd);
    }
  });

  it("CANDIDATE-U-PLACEGUARD-007: registry failure/absence, placed and existing files exit 0", () => {
    const cwd = tempRepo();
    try {
      expect(call(cwd, broken, "misc/loose.txt").exitCode).toBe(0);
      expect(call(cwd, undefined, "misc/loose.txt").exitCode).toBe(0);
      expect(call(cwd, registry, "docs/new.md").exitCode).toBe(0);
      mkdirSync(join(cwd, "misc"), { recursive: true });
      writeFileSync(join(cwd, "misc", "old.txt"), "x");
      expect(call(cwd, registry, "misc/old.txt").exitCode).toBe(0);
    } finally {
      removeTestTree(cwd);
    }
  });

  it("CANDIDATE-U-PLACEGUARD-007: the real hook denies an unplaced governed path (exit 2) and passes others", () => {
    const cwd = tempRepo();
    try {
      execFileSync("git", ["init"], { cwd, stdio: "ignore" });
      const run = (file: string) =>
        spawnSync("node", [workGuardHook()], {
          cwd,
          encoding: "utf8",
          env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
          input: JSON.stringify({ session_id: "s", tool_input: { file_path: file } }),
          windowsHide: true,
        });
      const denied = run("docs/scratch-notes/x.md");
      expect({ status: denied.status, stderr: denied.stderr }).toMatchObject({ status: 2 });
      expect(denied.stderr).toContain("docs/reference/x.md");
      expect(run("misc/loose.txt").status).toBe(0);
      expect(run("src/cli.ts").status).toBe(0);
    } finally {
      removeTestTree(cwd);
    }
  }, 60_000);
});
