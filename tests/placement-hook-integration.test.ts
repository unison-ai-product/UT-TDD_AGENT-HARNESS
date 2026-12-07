import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { removeTestTree } from "./support/temp-tree.ts";

/* U-PLACEGUARD-006 / 007 の hook 統合 (L7 §2): fixture repo で work-guard を起動する。 */
const workGuardHook = join(process.cwd(), ".claude", "hooks", "work-guard.ts");

const REGISTRY_MODULE = `export default {
  classify(path) {
    if (path.startsWith("misc/")) return { status: "unplaced", suggestedPaths: ["dev/" + path.slice(5)] };
    return { status: "placed", suggestedPaths: [] };
  },
};
`;
const THROWING_MODULE = `export default { classify() { throw new Error("broken"); } };\n`;

function run(cwd: string, registryModule: string | null, file: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_PROJECT_DIR: cwd };
  if (registryModule) env.UT_TDD_PLACEMENT_REGISTRY_MODULE = registryModule;
  else delete env.UT_TDD_PLACEMENT_REGISTRY_MODULE;
  return spawnSync("node", [workGuardHook], {
    cwd,
    encoding: "utf8",
    env,
    input: JSON.stringify({ session_id: "s-place", tool_input: { file_path: file } }),
    windowsHide: true,
  });
}

function fixture(): { cwd: string; ok: string; broken: string } {
  const cwd = mkdtempSync(join(tmpdir(), "ut-tdd-placement-hook-"));
  execFileSync("git", ["init"], { cwd, stdio: "ignore" });
  mkdirSync(join(cwd, ".ut-tdd", "state"), { recursive: true });
  const ok = join(cwd, "registry-ok.mjs");
  const broken = join(cwd, "registry-broken.mjs");
  writeFileSync(ok, REGISTRY_MODULE);
  writeFileSync(broken, THROWING_MODULE);
  return { cwd, ok, broken };
}

describe("placement guard hook integration (a)", () => {
  it("U-PLACEGUARD-006: deny exits 2; override consumes the marker once and audits", () => {
    const { cwd, ok } = fixture();
    try {
      const marker = join(cwd, ".ut-tdd", "state", "placement-override");
      const audit = join(cwd, ".ut-tdd", "logs", "placement-overrides.jsonl");

      const denied = run(cwd, ok, "misc/loose.txt");
      expect(denied.status).toBe(2);
      expect(denied.stderr).toContain("misc/loose.txt");
      expect(denied.stderr).toContain("dev/loose.txt");

      for (const blank of ["", " \n\t "]) {
        writeFileSync(marker, blank);
        expect(run(cwd, ok, "misc/loose.txt").status).toBe(2);
        expect(existsSync(marker)).toBe(true);
        expect(existsSync(audit)).toBe(false);
      }

      writeFileSync(marker, "hotfix の一時置き");
      expect(run(cwd, ok, "misc/loose.txt").status).toBe(0);
      expect(existsSync(marker)).toBe(false);
      const line = readFileSync(audit, "utf8");
      expect(line).toContain("misc/loose.txt");
      expect(line).toContain("hotfix の一時置き");

      expect(run(cwd, ok, "misc/loose.txt").status).toBe(2);
    } finally {
      removeTestTree(cwd);
    }
  }, 60_000);

  it("U-PLACEGUARD-007: registry failure and absence exit 0; placed and existing files pass", () => {
    const { cwd, ok, broken } = fixture();
    try {
      expect(run(cwd, broken, "misc/loose.txt").status).toBe(0);
      expect(run(cwd, null, "misc/loose.txt").status).toBe(0);
      expect(run(cwd, ok, "docs/new.md").status).toBe(0);
      mkdirSync(join(cwd, "misc"), { recursive: true });
      writeFileSync(join(cwd, "misc", "old.txt"), "x");
      // 既存 file は置き場の guard の対象外 (foreign-edit は別の guard で、ここでは uncommitted を触ったと扱われうる)。
      const existing = run(cwd, ok, "misc/old.txt");
      expect(existing.stderr).not.toContain("置き場の registry");
    } finally {
      removeTestTree(cwd);
    }
  }, 60_000);
});
