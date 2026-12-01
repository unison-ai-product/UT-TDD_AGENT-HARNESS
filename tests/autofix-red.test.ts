/**
 * issue #2074 (UTV4-FR-084 / UTV4-AC-100) Red tests。
 * 契約: docs/design/harness/L6-function-design/autofix-before-fail.md
 * test-design: docs/test-design/harness/L7-autofix-before-fail-test-design.md (§4 の Red 割り当て)
 *
 * `ut-tdd autofix` は未実装なので、全件 `it.fails` (期待 Red)。Green の PR で `it.fails` を `it`
 * に戻す。各 test は temp の git repo に対する黒箱の呼び出しで、最初の assert は
 * 「契約の JSON (`autofix-result.v1`) が返ること」である。未実装を「何も変えなかった」ことで通さない。
 *
 * 範囲: AC-100 (a) = 001〜003、(b) = 004・005、他 runtime を壊さない = 007・015、
 * 終了コード = 017 (黒箱で組める組合せのみ)、退避 = 028。
 * 017 の `skippedChanged` を含む組合せと fixed + wouldFix の組合せは、競合と check-only の混在を
 * 黒箱では作れないため、Green の純関数 `exitCodeOf` の test で判定する (L7 §4)。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commit, git, makeRepo, read, runAutofix, write } from "./support/autofix-red-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const UNFORMATTED = "export const a   =  'x'\n";
const FORMATTED = 'export const a = "x";\n';
const FFFD = `// ${String.fromCharCode(0xfffd)}\nexport const b = 1;\n`;

function withRepo(body: (ctx: { dir: string; base: string }) => void): void {
  const ctx = makeRepo();
  try {
    body(ctx);
  } finally {
    removeTestTree(ctx.dir);
  }
}

describe("issue #2074 Red: autofix before fail (FR-084 / AC-100)", () => {
  it.fails("CANDIDATE-U-AUTOFIX-001 (AC-100 a): format-only file is fixed, check passes, file is shown", () => {
    withRepo(({ dir, base }) => {
      const head = commit(dir, { "src/a.ts": UNFORMATTED });
      const { status, result } = runAutofix(dir, ["--base", base]);
      expect(status).toBe(10);
      expect(result.fixed).toEqual([{ path: "src/a.ts", classes: ["B"] }]);
      expect(result.unfixable).toEqual([]);
      expect(result.ok).toBe(true);
      expect(read(dir, "src/a.ts")).toBe(FORMATTED);
      expect(git(dir, ["rev-parse", "HEAD"]).trim()).toBe(head);
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-002 (AC-100 a): a missing final newline is fixed (class A)", () => {
    withRepo(({ dir, base }) => {
      commit(dir, { "notes/a.txt": "hello" });
      const { status, result } = runAutofix(dir, ["--base", base]);
      expect(status).toBe(10);
      expect(result.fixed).toEqual([{ path: "notes/a.txt", classes: ["A"] }]);
      expect(read(dir, "notes/a.txt")).toBe("hello\n");
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-003 (AC-100 a): rerun is pending before commit and clean after commit", () => {
    withRepo(({ dir, base }) => {
      commit(dir, { "src/a.ts": UNFORMATTED });
      expect(runAutofix(dir, ["--base", base]).status).toBe(10);
      const before = read(dir, "src/a.ts");
      const again = runAutofix(dir, ["--base", base]);
      expect(again.status).toBe(10);
      expect(again.result.pending).toEqual([{ path: "src/a.ts", classes: ["B"] }]);
      expect(again.result.fixed).toEqual([]);
      expect(read(dir, "src/a.ts")).toBe(before);
      git(dir, ["add", "src/a.ts"]);
      git(dir, ["commit", "-q", "-m", "apply autofix"]);
      const clean = runAutofix(dir, ["--base", base]);
      expect(clean.status).toBe(0);
      expect(clean.result.fixed).toEqual([]);
      expect(clean.result.pending).toEqual([]);
      expect(clean.result.unfixable).toEqual([]);
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-004 (AC-100 b): an unfixable violation alone fails, file untouched", () => {
    withRepo(({ dir, base }) => {
      commit(dir, { "src/b.ts": FFFD });
      const { status, result } = runAutofix(dir, ["--base", base]);
      expect(status).toBe(1);
      expect(result.unfixable).toEqual([{ path: "src/b.ts", rule: "readability" }]);
      expect(result.ok).toBe(false);
      expect(result.fixed).toEqual([]);
      expect(read(dir, "src/b.ts")).toBe(FFFD);
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-005 (AC-100 b): only the unfixable file is reported as a failure", () => {
    withRepo(({ dir, base }) => {
      commit(dir, { "src/a.ts": UNFORMATTED, "src/b.ts": FFFD });
      const { status, result } = runAutofix(dir, ["--base", base]);
      expect(status).toBe(1);
      expect(result.fixed).toEqual([{ path: "src/a.ts", classes: ["B"] }]);
      expect(result.unfixable).toEqual([{ path: "src/b.ts", rule: "readability" }]);
      expect(read(dir, "src/a.ts")).toBe(FORMATTED);
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-007: a dirty file is not written and the push is still stopped", () => {
    withRepo(({ dir, base }) => {
      commit(dir, { "src/a.ts": UNFORMATTED });
      const dirty = `${UNFORMATTED}// another runtime's uncommitted edit\n`;
      write(dir, "src/a.ts", dirty);
      const { status, result } = runAutofix(dir, ["--base", base]);
      expect(result.skippedDirty).toEqual(["src/a.ts"]);
      expect(result.fixed).toEqual([]);
      expect(status).toBe(11);
      expect(readFileSync(join(dir, "src/a.ts"), "utf8")).toBe(dirty);
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-015: never stages, commits, or touches unrelated files", () => {
    withRepo(({ dir, base }) => {
      const head = commit(dir, { "src/a.ts": UNFORMATTED, "keep.txt": "tracked\n" });
      write(dir, "keep.txt", "tracked, edited by someone else\n");
      write(dir, "untracked.txt", "untracked\n");
      const porcelainBefore = git(dir, ["status", "--porcelain"]);
      const { result } = runAutofix(dir, ["--base", base]);
      expect(result.fixed).toEqual([{ path: "src/a.ts", classes: ["B"] }]);
      expect(git(dir, ["rev-parse", "HEAD"]).trim()).toBe(head);
      expect(git(dir, ["diff", "--cached", "--name-only"]).trim()).toBe("");
      expect(git(dir, ["stash", "list"]).trim()).toBe("");
      expect(read(dir, "keep.txt")).toBe("tracked, edited by someone else\n");
      expect(read(dir, "untracked.txt")).toBe("untracked\n");
      expect(git(dir, ["status", "--porcelain"])).toBe(`${porcelainBefore} M src/a.ts\n`);
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-017: exit codes 0 / 11 follow the priority order (black-box combinations)", () => {
    withRepo(({ dir, base }) => {
      const clean = runAutofix(dir, ["--base", base]);
      expect(clean.status).toBe(0);
      commit(dir, { "src/a.ts": UNFORMATTED });
      const check = runAutofix(dir, ["--check", "--base", base]);
      expect(check.status).toBe(11);
      expect(check.result.wouldFix).toEqual(["src/a.ts"]);
      expect(check.result.fixed).toEqual([]);
      expect(read(dir, "src/a.ts")).toBe(UNFORMATTED);
    });
    withRepo(({ dir, base }) => {
      commit(dir, { "src/a.ts": UNFORMATTED, "src/c.ts": "export const c   =  1\n" });
      write(dir, "src/c.ts", "export const c   =  1\n// dirty\n");
      const mixed = runAutofix(dir, ["--base", base]);
      expect(mixed.result.fixed).toEqual([{ path: "src/a.ts", classes: ["B"] }]);
      expect(mixed.result.skippedDirty).toEqual(["src/c.ts"]);
      expect(mixed.status).toBe(11);
    });
  });

  it.fails("CANDIDATE-U-AUTOFIX-028: --check keeps a leftover backup, reports it, and does not change the exit code", () => {
    withRepo(({ dir, base }) => {
      commit(dir, { "src/a.ts": UNFORMATTED });
      const without = runAutofix(dir, ["--check", "--base", base]);
      const backup = "src/a.ts.autofix-orig.0123456789ab.xyz";
      write(dir, backup, "left by an earlier write run\n");
      const withBackup = runAutofix(dir, ["--check", "--base", base]);
      expect(withBackup.status).toBe(without.status);
      expect(withBackup.status).toBe(11);
      expect(withBackup.result).toEqual(without.result);
      expect(existsSync(join(dir, backup))).toBe(true);
      expect(read(dir, backup)).toBe("left by an earlier write run\n");
      expect(read(dir, "src/a.ts")).toBe(UNFORMATTED);
      expect(withBackup.stderr).toContain(backup);
      expect(withBackup.stderr).toMatch(/write/);
    });
  });
});
