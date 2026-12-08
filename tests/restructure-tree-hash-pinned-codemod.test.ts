import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { VerificationResult } from "../src/restructure/tree-hash-types.ts";
import {
  canonicalJson,
  type Files,
  GitRepo,
  sha256,
} from "./support/restructure-tree-hash-fixture.ts";

function sourceFiles(repoRoot: string): Files {
  const files: Files = {};
  const addTree = (path: string): void => {
    for (const name of readdirSync(join(repoRoot, path), { withFileTypes: true })) {
      const relativePath = join(path, name.name).replaceAll("\\", "/");
      if (name.isDirectory()) addTree(relativePath);
      else if (name.isFile())
        files[relativePath] = { content: readFileSync(join(repoRoot, relativePath)) };
    }
  };
  addTree("src/restructure");
  files["src/runtime/windows-hide.ts"] = {
    content: readFileSync(join(repoRoot, "src/runtime/windows-hide.ts")),
  };
  files["scripts/codemod-restructure.mjs"] = {
    content: readFileSync(join(repoRoot, "scripts/codemod-restructure.mjs")),
  };
  files["scripts/verify-restructure-tree.mjs"] = {
    content: readFileSync(join(repoRoot, "scripts/verify-restructure-tree.mjs")),
  };
  return files;
}

describe("restructure tree hash uses the pinned codemod commit", () => {
  it("runs the committed codemod in clean clones and leaves the source index unchanged", () => {
    const repo = GitRepo.init();
    try {
      const files: Files = {
        ...sourceFiles(process.cwd()),
        "README.md": { content: "synthetic rehearsal\n" },
        "src/a.ts": { content: "export const a = 1;\n" },
      };
      const baseCommit = repo.commit(repo.tree(files), []);
      repo.git(["update-ref", "refs/remotes/origin/main", baseCommit]);
      const moveTablePath =
        "docs/governance/candidates/v4-roadmap/migration/move-table-rehearsal-canary16.json";
      const moveTableText = `${JSON.stringify(
        {
          schema_version: 1,
          base_commit: baseCommit,
          moves: [{ from: "src/a.ts", to: "lib/a.ts", kind: "file" }],
        },
        null,
        2,
      )}\n`;
      const moveTableSha = sha256(moveTableText);
      const resolutionPath =
        "docs/governance/candidates/v4-roadmap/migration/issue2238-move-resolutions-canary16.json";
      const resolutionText = `${JSON.stringify(
        {
          schema_version: 1,
          move_table_sha256: moveTableSha,
          supersedes: null,
          resolutions: [],
        },
        null,
        2,
      )}\n`;
      const codemodFiles: Files = {
        ...files,
        [moveTablePath]: { content: moveTableText },
        [resolutionPath]: { content: resolutionText },
      };
      const codemodCommit = repo.commit(repo.tree(codemodFiles), [baseCommit], "pinned codemod");
      const exactFiles: Files = { ...files, "lib/a.ts": files["src/a.ts"] as Files[string] };
      delete exactFiles["src/a.ts"];
      const exactHead = repo.commit(repo.tree(exactFiles), [codemodCommit], "expected exact head");
      repo.git(["read-tree", baseCommit]);
      const indexPath = join(repo.dir, ".git", "index");
      const indexBefore = readFileSync(indexPath);
      const recordPath = join(repo.dir, "tree-hash-result.json");
      const command = spawnSync(
        process.execPath,
        [
          join(repo.dir, "scripts/verify-restructure-tree.mjs"),
          "--base-commit",
          baseCommit,
          "--move-table",
          moveTablePath,
          "--move-table-sha256",
          moveTableSha,
          "--codemod-commit",
          codemodCommit,
          "--exact-head",
          exactHead,
          "--record-file",
          recordPath,
        ],
        { cwd: repo.dir, env: process.env, encoding: "utf8", windowsHide: true },
      );
      expect(command.status).toBe(0);
      const recordBytes = readFileSync(recordPath, "utf8");
      const output = JSON.parse(recordBytes) as Record<string, unknown>;
      const verified = output.result as VerificationResult;
      expect(verified.match).toBe(true);
      expect(verified.expected_tree).toBe(repo.git(["rev-parse", `${exactHead}^{tree}`]));
      expect(verified.rerun_diff).toBe(0);
      expect(output.result_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(recordBytes).toBe(canonicalJson(output));
      expect(output.result_sha256).toBe(sha256(canonicalJson(verified)));
      expect(readFileSync(indexPath).equals(indexBefore)).toBe(true);
      expect(recordPath).toContain(repo.dir);
    } finally {
      repo.cleanup();
    }
  });
});
