import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runCodemod, verifyRestructure } from "../src/restructure/codemod.ts";
import { validateMoveTable } from "../src/restructure/move-table.ts";
import { blockingHits, renderImpact, scanReferences } from "../src/restructure/reference-scan.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// #2196 spike: 再編リハーサルの道具 (影響範囲・codemod・tree hash 照合) を一時 directory の fixture repo で確かめる。
let root = "";
let repo = "";
let base = "";
let seq = 0;

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync("git", ["-c", "core.autocrlf=false", ...args], {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
  return run.stdout.trim();
}

function write(dir: string, path: string, content: string | Buffer): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
}

function commitAll(dir: string, message: string): string {
  git(dir, "add", "-A");
  git(
    dir,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.invalid",
    "commit",
    "--no-verify",
    "-q",
    "-m",
    message,
  );
  return git(dir, "rev-parse", "HEAD");
}

const FILES: Record<string, string> = {
  "docs/design/L7-unit/a.md": "See [b](./b.md) and [rules](../../governance/rules.md).\n",
  "docs/design/L7-unit/b.md": "plain\n",
  "docs/governance/rules.md":
    "Design lives in docs/design/L7-unit/a.md.\nOther: docs/design/L7-unit-old/x.md\n",
  "src/load.ts":
    'const dir = "docs/design/L7-unit";\nimport a from "../docs/design/L7-unit/a.md";\n',
  ".github/workflows/ci.yml": "paths: [docs/design/L7-unit/**]\n",
  "src/util.ts": "export const u = 1;\n",
  "src/b.ts": 'import { u } from "./util";\n',
};

const table = (moves: unknown, baseCommit = base) => ({
  schema_version: 1,
  base_commit: baseCommit,
  moves,
});
const layerMove = [{ from: "docs/design/L7-unit", to: "layers/L7-unit-test", kind: "dir" }];
const nextWorktree = () => join(root, `wt-${++seq}`);

// worktree 作成と git mv を伴うので、Windows の git spawn 速度に合わせて上限を広げる。
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ut-restructure-"));
  repo = join(root, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  for (const [path, content] of Object.entries(FILES)) write(repo, path, content);
  write(repo, "assets/logo.bin", Buffer.from([0, 1, 2, 0]));
  base = commitAll(repo, "base");
});

afterAll(() => {
  if (root) removeTestTree(root);
});

describe("restructure impact scan", () => {
  it("lists path and relative references per from, deterministically", () => {
    const first = renderImpact(scanReferences(repo, base, layerMove as never), layerMove as never);
    const second = renderImpact(scanReferences(repo, base, layerMove as never), layerMove as never);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.blocking).toBe(0);
    expect(first.hits.map((hit) => `${hit.file}:${hit.line}:${hit.kind}`)).toEqual([
      ".github/workflows/ci.yml:1:path",
      "docs/design/L7-unit/a.md:1:relative",
      "docs/governance/rules.md:1:path",
      "src/load.ts:1:path",
      "src/load.ts:2:relative",
    ]);
    expect(first.summary[0]).toMatchObject({
      from: "docs/design/L7-unit",
      files: 4,
      path: 3,
      relative: 2,
    });
  });
});

describe("restructure codemod", () => {
  it("moves and rewrites references on a throwaway branch, and verify matches that exact head", () => {
    const worktree = nextWorktree();
    const result = runCodemod(repo, table(layerMove), { worktree, branch: "rehearsal/ok" });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) return;
    const read = (path: string) => readFileSync(join(worktree, path), "utf8");
    expect(existsSync(join(worktree, "docs/design/L7-unit"))).toBe(false);
    expect(read("layers/L7-unit-test/a.md")).toBe(
      "See [b](./b.md) and [rules](../../docs/governance/rules.md).\n",
    );
    expect(read("docs/governance/rules.md")).toBe(
      "Design lives in layers/L7-unit-test/a.md.\nOther: docs/design/L7-unit-old/x.md\n",
    );
    expect(read("src/load.ts")).toBe(
      'const dir = "layers/L7-unit-test";\nimport a from "../layers/L7-unit-test/a.md";\n',
    );
    expect(read(".github/workflows/ci.yml")).toBe("paths: [layers/L7-unit-test/**]\n");
    expect(readFileSync(join(worktree, "assets/logo.bin"))).toEqual(Buffer.from([0, 1, 2, 0]));

    const verified = verifyRestructure(repo, table(layerMove), result.commit, nextWorktree());
    expect(verified).toMatchObject({
      ok: true,
      expected_tree: result.tree,
      head_tree: result.tree,
      diffs: [],
    });
  });

  it("orders a chain of moves so a freed `to` is moved first", () => {
    const moves = [
      { from: "docs/design/L7-unit/a.md", to: "docs/design/L7-unit/b.md", kind: "file" },
      { from: "docs/design/L7-unit/b.md", to: "docs/b.md", kind: "file" },
    ];
    const validation = validateMoveTable(repo, table(moves));
    expect(validation.ok).toBe(true);
    if (validation.ok)
      expect(validation.ordered.map((move) => move.from)).toEqual([moves[1].from, moves[0].from]);
  });

  it("rewrites an extension-less import through the base file it resolves to", () => {
    const moves = [{ from: "src/util.ts", to: "lib/util.ts", kind: "file" }];
    const scan = scanReferences(repo, base, moves as never);
    expect(scan.hits.map((hit) => [hit.file, hit.kind, hit.replacement])).toEqual([
      ["src/b.ts", "relative", "../lib/util"],
    ]);
  });
});

describe("restructure move table validation (fail-close)", () => {
  const codes = (raw: unknown) => {
    const validation = validateMoveTable(repo, raw);
    return validation.ok ? [] : validation.issues.map((issue) => issue.code);
  };

  it("rejects schema violations", () => {
    expect(codes(table(layerMove, "abc"))).toContain("schema");
    expect(codes({ ...table(layerMove), extra: true })).toContain("schema");
    expect(codes(table([{ from: "../x", to: "y", kind: "dir" }]))).toContain("schema");
    expect(codes(table([{ from: "src/load.ts", to: "y", kind: "link" }]))).toContain("schema");
    expect(codes(table([]))).toContain("schema");
    expect(codes(table([{ from: "src", to: "C:/outside/x", kind: "dir" }]))).toContain("schema");
    expect(codes(table([{ from: "src", to: ".git/x", kind: "dir" }]))).toContain("schema");
    expect(codes(table([{ from: "src", to: "a\nb", kind: "dir" }]))).toContain("schema");
  });

  it("rejects a missing from, a kind mismatch, collisions, overlaps, and cycles", () => {
    expect(codes(table([{ from: "nope", to: "x", kind: "dir" }]))).toEqual(["from_missing"]);
    expect(codes(table([{ from: "src/load.ts", to: "x.ts", kind: "dir" }]))).toEqual([
      "kind_mismatch",
    ]);
    expect(codes(table([{ from: "src", to: "docs/governance", kind: "dir" }]))).toEqual([
      "to_collision",
    ]);
    expect(codes(table([{ from: "src", to: "src/load.ts/x", kind: "dir" }]))).toContain(
      "to_inside_from",
    );
    expect(
      codes(
        table([
          { from: "src", to: "a", kind: "dir" },
          { from: "docs/governance", to: "a/b", kind: "dir" },
        ]),
      ),
    ).toEqual(["to_collision"]);
    expect(
      codes(
        table([
          { from: "docs/design", to: "d", kind: "dir" },
          { from: "docs/design/L7-unit", to: "e", kind: "dir" },
        ]),
      ),
    ).toEqual(["from_overlap"]);
    expect(
      codes(
        table([
          { from: "docs/design/L7-unit/a.md", to: "docs/design/L7-unit/b.md", kind: "file" },
          { from: "docs/design/L7-unit/b.md", to: "docs/design/L7-unit/a.md", kind: "file" },
        ]),
      ),
    ).toEqual(["cycle"]);
    const missingBase = codes(table(layerMove, "0".repeat(40)));
    expect(missingBase).toEqual(["base_commit_missing"]);
  });

  it("does not create a worktree when the table is invalid", () => {
    const worktree = nextWorktree();
    const result = runCodemod(repo, table([{ from: "nope", to: "x", kind: "dir" }]), { worktree });
    expect(result.ok).toBe(false);
    expect(existsSync(worktree)).toBe(false);
  });
});

describe("restructure rewrite leaks (fail-close)", () => {
  it("fails on unknown layer-name references and ambiguous absolute paths without touching the repo", () => {
    const work = join(root, "leak");
    git(root, "clone", "-q", repo, work);
    write(work, "docs/notes.md", "L7-unit の文書を見る\nC:/dev/x/docs/design/L7-unit/a.md\n");
    write(work, "docs/design/L7-unit/c.md", "[gone](./missing.md) [out](../../../../x.md)\n");
    const leakBase = commitAll(work, "leak");
    const scan = scanReferences(work, leakBase, layerMove as never);
    expect(blockingHits(scan).map((hit) => `${hit.file}:${hit.line}:${hit.kind}`)).toEqual([
      "docs/design/L7-unit/c.md:1:ambiguous",
      "docs/design/L7-unit/c.md:1:ambiguous",
      "docs/notes.md:1:unresolved",
      "docs/notes.md:2:ambiguous",
    ]);
    const worktree = nextWorktree();
    const result = runCodemod(work, table(layerMove, leakBase), { worktree });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blocking).toHaveLength(4);
    expect(existsSync(worktree)).toBe(false);
  });
});

describe("restructure tree verify", () => {
  it("reports differing paths when the exact head only renamed without rewriting references", () => {
    const work = join(root, "head");
    git(root, "clone", "-q", repo, work);
    mkdirSync(join(work, "layers"), { recursive: true });
    git(work, "mv", "docs/design/L7-unit", "layers/L7-unit-test");
    write(work, "src/extra.ts", "export const handWritten = 1;\n");
    const head = commitAll(work, "rename only");
    git(repo, "fetch", "-q", work, head);
    const result = verifyRestructure(repo, table(layerMove), head, nextWorktree());
    expect("diffs" in result && result.ok).toBe(false);
    if (!("diffs" in result)) throw new Error(JSON.stringify(result));
    expect(result.expected_tree).not.toBe(result.head_tree);
    expect(result.diffs).toEqual([
      { status: "M", path: ".github/workflows/ci.yml" },
      { status: "M", path: "docs/governance/rules.md" },
      { status: "M", path: "layers/L7-unit-test/a.md" },
      { status: "A", path: "src/extra.ts" },
      { status: "M", path: "src/load.ts" },
    ]);
    expect(git(repo, "worktree", "list").split("\n")).toHaveLength(2);
  });

  it("rejects a non-exact head", () => {
    const result = verifyRestructure(repo, table(layerMove), "main", nextWorktree());
    expect(result).toMatchObject({ ok: false, error: "head must be a 40-hex exact commit id" });
  });
});
