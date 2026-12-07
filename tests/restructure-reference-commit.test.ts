import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeGitTreeCommit } from "../src/restructure/reference-commit.ts";

function git(root: string, args: readonly string[], input?: Buffer): Buffer {
  return execFileSync("git", ["-C", root, ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

describe("exact tree commit writer", () => {
  it("writes a parented commit from a temporary index and leaves worktree and real index unchanged", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-"));
    try {
      git(root, ["init", "--quiet"]);
      git(root, ["config", "user.name", "Fixture"]);
      git(root, ["config", "user.email", "fixture@example.invalid"]);
      writeFileSync(join(root, "before.md"), "before\r\n", "utf8");
      git(root, ["add", "before.md"]);
      git(root, ["commit", "--quiet", "-m", "base"]);

      const baseCommit = git(root, ["rev-parse", "HEAD"]).toString("utf8").trim();
      const originalOid = git(root, ["rev-parse", "HEAD:before.md"]).toString("utf8").trim();
      const replacementBytes = Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from("after\r\n", "utf8")]);
      const replacementOid = git(root, ["hash-object", "-w", "--stdin"], replacementBytes)
        .toString("utf8")
        .trim();
      const indexBefore = readFileSync(join(root, ".git", "index"));
      const workingTreeBefore = readFileSync(join(root, "before.md"));

      const result = writeGitTreeCommit({
        repo: root,
        baseCommit,
        baseEntries: [{ mode: "100644", oid: originalOid, path: "before.md" }],
        targetEntries: [{ mode: "100644", oid: replacementOid, path: "after.md" }],
        message: "codemod fixture",
      });

      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("expected exact Git commit");
      expect(
        git(root, ["rev-parse", `${result.commitOid}^`])
          .toString("utf8")
          .trim(),
      ).toBe(baseCommit);
      expect(
        git(root, ["rev-parse", `${result.commitOid}^{tree}`])
          .toString("utf8")
          .trim(),
      ).toBe(result.treeOid);
      expect(git(root, ["show", `${result.commitOid}:after.md`])).toEqual(replacementBytes);
      expect(
        git(root, ["ls-tree", "-r", "--name-only", result.commitOid]).toString("utf8").trim(),
      ).toBe("after.md");
      expect(readFileSync(join(root, ".git", "index"))).toEqual(indexBefore);
      expect(readFileSync(join(root, "before.md"))).toEqual(workingTreeBefore);
      expect(() => readFileSync(join(root, "after.md"))).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
