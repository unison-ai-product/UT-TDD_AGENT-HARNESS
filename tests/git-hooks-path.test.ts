import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkGitHooksPath } from "../src/doctor/runtime-surface.ts";
import {
  ensureTrackedHooksPath,
  pointsAtTrackedHooks,
  readCoreHooksPath,
  TRACKED_HOOKS_PATH,
} from "../src/git/hooks-path.ts";

function withTempRepo(run: (root: string) => void, withHooksDir = true): void {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-hooks-path-"));
  try {
    spawnSync("git", ["init", "-q"], { cwd: root });
    if (withHooksDir) mkdirSync(join(root, "scripts", "git-hooks"), { recursive: true });
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("U-AUTOFIX-029 pointsAtTrackedHooks / checkGitHooksPath (FR-084 の hooksPath 検査)", () => {
  it("scripts/git-hooks を指す設定 (相対・./ 付き・区切り違い・同じ場所の絶対 path) を受理する", () => {
    withTempRepo((root) => {
      for (const value of [
        "scripts/git-hooks",
        "./scripts/git-hooks/",
        "scripts\\git-hooks",
        join(root, "scripts", "git-hooks"),
      ]) {
        expect(pointsAtTrackedHooks(value, root), value).toBe(true);
        expect(checkGitHooksPath(root, () => value).messages[0]).toContain("git-hooks-path - OK");
      }
    });
  });

  it("未設定・別 path・似た名前の path は advisory にする (ok は true のまま、CI を落とさない)", () => {
    withTempRepo((root) => {
      for (const value of [
        null,
        ".git/hooks",
        "scripts/git-hooks-old",
        "other/scripts/git-hooks",
      ]) {
        expect(pointsAtTrackedHooks(value, root), String(value)).toBe(false);
        const result = checkGitHooksPath(root, () => value);
        expect(result.ok).toBe(true);
        expect(result.messages[0]).toContain("git-hooks-path - advisory");
      }
    });
  });

  it("scripts/git-hooks が無い repo (consumer) は対象外で advisory を出さない", () => {
    withTempRepo((root) => {
      const result = checkGitHooksPath(root, () => null);
      expect(result.ok).toBe(true);
      expect(result.messages[0]).toContain("対象外");
    }, false);
  });
});

describe("U-AUTOFIX-030 ensureTrackedHooksPath (setup が core.hooksPath を設定する)", () => {
  it("未設定なら local config に scripts/git-hooks を書き、2 回目は already", () => {
    withTempRepo((root) => {
      expect(readCoreHooksPath(root)).toBeNull();
      expect(ensureTrackedHooksPath(root).status).toBe("set");
      expect(readCoreHooksPath(root)).toBe(TRACKED_HOOKS_PATH);
      expect(ensureTrackedHooksPath(root).status).toBe("already");
    });
  });

  it("別の値が入っていれば tracked hook へ向け直す", () => {
    withTempRepo((root) => {
      spawnSync("git", ["config", "--local", "core.hooksPath", ".git/hooks"], { cwd: root });
      expect(ensureTrackedHooksPath(root).status).toBe("set");
      expect(readCoreHooksPath(root)).toBe(TRACKED_HOOKS_PATH);
    });
  });

  it("scripts/git-hooks が無い repo では何も書かない", () => {
    withTempRepo((root) => {
      expect(ensureTrackedHooksPath(root).status).toBe("skipped");
      expect(readCoreHooksPath(root)).toBeNull();
    }, false);
  });
});
