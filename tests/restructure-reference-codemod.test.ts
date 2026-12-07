import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildRestructureCommit } from "../src/restructure/reference-codemod.ts";

function git(root: string, args: readonly string[], input?: Buffer): Buffer {
  return execFileSync("git", ["-C", root, ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

describe("restructure codemod orchestration", () => {
  it("applies one scan plan into a parented exact head without changing checkout state", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-build-"));
    try {
      git(root, ["init", "--quiet"]);
      git(root, ["config", "user.name", "Fixture"]);
      git(root, ["config", "user.email", "fixture@example.invalid"]);
      mkdirSync(join(root, "docs", "templates", "prompts"), { recursive: true });
      writeFileSync(
        join(root, "docs", "templates", "prompts", "README.md"),
        "template\r\n",
        "utf8",
      );
      writeFileSync(join(root, "consumer.ts"), "docs/templates/prompts\r\n", "utf8");
      git(root, ["add", "README.md", "consumer.ts"]);
      git(root, ["commit", "--quiet", "-m", "base"]);

      const baseCommit = git(root, ["rev-parse", "HEAD"]).toString("ascii").trim();
      const templateOid = git(root, ["rev-parse", "HEAD:docs/templates/prompts/README.md"])
        .toString("ascii")
        .trim();
      const consumerOid = git(root, ["rev-parse", "HEAD:consumer.ts"]).toString("ascii").trim();
      const templateBytes = git(root, ["cat-file", "blob", templateOid]);
      const consumerBytes = git(root, ["cat-file", "blob", consumerOid]);
      const indexBefore = readFileSync(join(root, ".git", "index"));
      const refsBefore = git(root, ["show-ref", "--head"]);
      const oldPath = "docs/templates/prompts";

      const result = buildRestructureCommit({
        repo: root,
        baseCommit,
        codemodCommit: baseCommit,
        moveTablePath: "docs/governance/candidates/v4-roadmap/migration/issue2237-moves.json",
        moveTableSha256: "a".repeat(64),
        moves: [{ from: "docs/templates/prompts", to: "product/parts/prompts", kind: "dir" }],
        baseEntries: [
          { mode: "100644", oid: templateOid, path: "docs/templates/prompts/README.md" },
          { mode: "100644", oid: consumerOid, path: "consumer.ts" },
        ],
        baseBlobs: new Map([
          [templateOid, templateBytes],
          [consumerOid, consumerBytes],
        ]),
        hits: [
          {
            file: "consumer.ts",
            blob: consumerOid,
            offset: 0,
            end: Buffer.byteLength(oldPath),
            kind: "path",
            from: oldPath,
            text: oldPath,
          },
        ],
        counts: { path: 1 },
        resolutionTables: [],
        normalizePath: (path) => path.toLowerCase(),
        commitMessage: "codemod exact head",
      });

      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(JSON.stringify(result.report));
      expect(
        git(root, ["rev-parse", `${result.commitOid}^`])
          .toString("ascii")
          .trim(),
      ).toBe(baseCommit);
      expect(
        git(root, ["rev-parse", `${result.commitOid}^{tree}`])
          .toString("ascii")
          .trim(),
      ).toBe(result.treeOid);
      expect(git(root, ["show", `${result.commitOid}:consumer.ts`])).toEqual(
        Buffer.from("product/parts/prompts\r\n", "utf8"),
      );
      expect(git(root, ["show", `${result.commitOid}:product/parts/prompts/README.md`])).toEqual(
        templateBytes,
      );
      expect(result.report).toMatchObject({
        tree_oid: result.treeOid,
        moved_file_count: 1,
        rewritten_file_count: 1,
        stopped: [],
      });
      expect(readFileSync(join(root, ".git", "index"))).toEqual(indexBefore);
      expect(git(root, ["show-ref", "--head"])).toEqual(refsBefore);
      expect(readFileSync(join(root, "docs", "templates", "prompts", "README.md"))).toEqual(
        Buffer.from("template\r\n", "utf8"),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
