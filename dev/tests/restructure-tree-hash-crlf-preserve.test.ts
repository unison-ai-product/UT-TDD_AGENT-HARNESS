import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { git } from "../../src/restructure/tree-hash-support.ts";
import type { TreeHashInput } from "../../src/restructure/tree-hash-types.ts";
import {
  checkoutPinnedCommit,
  createCleanRun,
  disposeCleanRun,
  readCheckoutStatus,
} from "../../src/restructure/tree-hash-workspace.ts";
import { GitRepo } from "./support/restructure-tree-hash-fixture.ts";

// Issue #2765: trusted baseline の使い捨て clone で CRLF blob の bytes を保つ改行設定の分岐を固定する
// (L7 test design の CANDIDATE-U-RTREEHASH-016・050 の CRLF 観測を checkout の単位で補う)。

const ATTRIBUTES = "* text=auto eol=lf\n*.ps1 text eol=crlf\n";
// Root-anchored .gitattributes outputs are synthetic values, composed to keep them out of path scanning.
const canonicalScriptPath = "dev/scripts/plain.ps1";
const scriptRoot = canonicalScriptPath.slice(0, canonicalScriptPath.lastIndexOf("/"));
const rootAttribute = (file: string) => `"/${scriptRoot}/${file}" -text -eol\n`;

function fixture(): { repo: GitRepo; commit: string; input: TreeHashInput; workRoot: string } {
  const repo = GitRepo.init();
  const commit = repo.commit(
    repo.tree({
      ".gitattributes": { content: ATTRIBUTES },
      [canonicalScriptPath]: { content: "a\r\nb\r\n" },
      [`${scriptRoot}/with space.ps1`]: { content: "c\r\nd\r\n" },
      [`${scriptRoot}/glob[1].ps1`]: { content: "e\r\nf\r\n" },
      [`${scriptRoot}/mixed.ps1`]: { content: "g\r\nh\n" },
      [`${scriptRoot}/link.ps1`]: { mode: "120000", content: "k\r\nl" },
      [`${scriptRoot}/lf.ps1`]: { content: "i\nj\n" },
      "vendor/mod": { mode: "160000", content: "" },
    }),
    [],
  );
  repo.updateRef("refs/remotes/origin/main", commit);
  const workRoot = mkdtempSync(join(tmpdir(), "rtreehash-crlf-"));
  const input = {
    repoDir: repo.dir,
    codemodCommit: commit,
    trustedBase: commit,
    workRoot,
  } as unknown as TreeHashInput;
  return { repo, commit, input, workRoot };
}

function withFixture(body: (f: ReturnType<typeof fixture>) => void): void {
  const f = fixture();
  try {
    body(f);
  } finally {
    f.repo.cleanup();
    rmSync(f.workRoot, { recursive: true, force: true });
  }
}

describe("restructure tree hash: trusted checkout keeps raw CRLF blobs", () => {
  it("overrides only regular CRLF blobs whose working bytes equal the blob, quoted per path", () => {
    withFixture(({ commit, input }) => {
      const run = createCleanRun(input, "crlf");
      try {
        checkoutPinnedCommit(input, run);
        const attributes = readFileSync(
          join(run.checkoutPath, ".git", "info", "attributes"),
          "utf8",
        );
        // 採用の正例 2 件 (空白を含む path は JSON 文字列として quote) と、除外の 4 分岐
        // (glob 文字・作業 bytes の不一致・symlink・CRLF を含まない blob) を 1 つの bytes で固定する。
        expect(attributes).toBe(rootAttribute("plain.ps1") + rootAttribute("with space.ps1"));
        expect(
          git(run.checkoutPath, [
            "check-attr",
            "text",
            "eol",
            "--",
            `${scriptRoot}/with space.ps1`,
          ]).toString("utf8"),
        ).toBe(
          `${scriptRoot}/with space.ps1: text: unset\n${scriptRoot}/with space.ps1: eol: unset\n`,
        );
        for (const path of [canonicalScriptPath, `${scriptRoot}/with space.ps1`]) {
          const oid = git(run.checkoutPath, ["rev-parse", `${commit}:${path}`])
            .toString("ascii")
            .trim();
          expect(readFileSync(join(run.checkoutPath, path))).toEqual(
            git(run.checkoutPath, ["cat-file", "blob", oid]),
          );
        }
        const status = git(run.checkoutPath, ["status", "--porcelain", "--untracked-files=all"])
          .toString("utf8")
          .split("\n");
        expect(status).not.toContain(` M ${canonicalScriptPath}`);
        expect(status.some((line) => line.includes("with space"))).toBe(false);
      } finally {
        disposeCleanRun(run);
      }
    });
  });

  it("an eol-only change to an overridden tracked file is still dirty", () => {
    withFixture(({ input }) => {
      const run = createCleanRun(input, "crlf-dirty");
      try {
        checkoutPinnedCommit(input, run);
        const path = join(run.checkoutPath, ...canonicalScriptPath.split("/"));
        expect(readFileSync(path, "latin1")).toBe("a\r\nb\r\n");
        writeFileSync(path, "a\nb\n", "latin1");
        expect(readCheckoutStatus(run.checkoutPath)).toBe(false);
      } finally {
        disposeCleanRun(run);
      }
    });
  });

  it("writes the override even when the clone has no .git/info directory", () => {
    withFixture(({ repo, input, workRoot }) => {
      const template = mkdtempSync(join(workRoot, "empty-template-"));
      const previous = process.env.GIT_TEMPLATE_DIR;
      process.env.GIT_TEMPLATE_DIR = template;
      const run = createCleanRun(input, "crlf-noinfo");
      try {
        // 前提: 空の template では clone に .git/info が作られない。
        const probe = join(workRoot, "probe-clone");
        const cloned = spawnSync("git", ["clone", "--quiet", "--no-checkout", repo.dir, probe], {
          env: process.env,
          windowsHide: true,
        });
        expect(cloned.status).toBe(0);
        expect(existsSync(join(probe, ".git", "info"))).toBe(false);

        checkoutPinnedCommit(input, run);
        expect(
          readFileSync(join(run.checkoutPath, ".git", "info", "attributes"), "utf8"),
        ).toContain(rootAttribute("plain.ps1"));
      } finally {
        disposeCleanRun(run);
        if (previous === undefined) delete process.env.GIT_TEMPLATE_DIR;
        else process.env.GIT_TEMPLATE_DIR = previous;
      }
    });
  });
});
