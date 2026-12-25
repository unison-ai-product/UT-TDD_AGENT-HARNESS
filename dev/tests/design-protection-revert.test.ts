import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkDesignProtection } from "../../src/github/design-protection.ts";
import { SystemGitCommandPort } from "../../src/github/git-diff.ts";
import { gitTextRaw as git } from "./support/git.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const OLD = "docs/design/harness/x.md";
const NEW = "dev/docs/design/harness/x.md";

function put(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function commit(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", message);
  return git(root, "rev-parse", "HEAD").trim();
}

/** 移動 PR を merge commit として main に入れ、main に別の commit を 1 つ積んだ repo。 */
function movedRepo(): { root: string; move: string } {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-dprot-revert-"));
  git(root, "init", "--quiet", "-b", "main");
  git(root, "config", "user.email", "test@example.invalid");
  git(root, "config", "user.name", "UT-TDD test");
  put(root, OLD, "# x\ncontract\n");
  put(root, "src/a.ts", `export const at = "${OLD}";\n`);
  commit(root, "seed");
  git(root, "checkout", "--quiet", "-b", "move");
  mkdirSync(dirname(join(root, NEW)), { recursive: true });
  git(root, "mv", OLD, NEW);
  put(root, "src/a.ts", `export const at = "${NEW}";\n`);
  commit(root, "refactor: move");
  git(root, "checkout", "--quiet", "main");
  git(root, "merge", "--quiet", "--no-ff", "-m", "Merge move", "move");
  const move = git(root, "rev-parse", "HEAD").trim();
  put(root, "src/b.ts", "export const b = 1;\n");
  commit(root, "feat: b");
  return { root, move };
}

describe("移動 PR の revert (#3088 C-21)", { timeout: 180_000 }, () => {
  it("U-DPROT-086: 完全な逆差分だけを通し、余分な変更や移動後の変更があれば BLOCK する", () => {
    const { root, move } = movedRepo();
    const check = (baseRef: string) =>
      checkDesignProtection({
        baseRef,
        headRef: "HEAD",
        git: new SystemGitCommandPort(root),
        pin: null,
      });
    try {
      const main = git(root, "rev-parse", "main").trim();
      git(root, "checkout", "--quiet", "-b", "revert");
      git(root, "revert", "--no-edit", "-m", "1", move);
      expect(check(main)).toMatchObject({ ok: true, violations: [], revertOf: move });

      put(root, OLD, "# x\nchanged contract\n");
      commit(root, "docs: extra");
      expect(check(main).ok).toBe(false);

      git(root, "checkout", "--quiet", "main");
      put(root, "src/a.ts", "export const at = null;\n");
      const advanced = commit(root, "fix: a");
      git(root, "mv", NEW, "docs/design/harness/y.md");
      put(root, "src/a.ts", `export const at = "${OLD}";\n`);
      git(root, "mv", "docs/design/harness/y.md", OLD);
      commit(root, "revert by hand after main advanced");
      expect(check(advanced).ok).toBe(false);
    } finally {
      removeTestTree(root);
    }
  });
});
