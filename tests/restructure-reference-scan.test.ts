import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listTreeFiles, readBlobs } from "../src/restructure/git-tree.ts";
import { scanReferences } from "../src/restructure/reference-scan.ts";

const roots: string[] = [];

function git(repo: string, ...args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "UT-TDD fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "UT-TDD fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" },
    windowsHide: true,
  }).trim();
}

function createFixtureRepo(): { repo: string; commit: string; moves: { from: string; to: string; kind: "dir" }[] } {
  const repo = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-scan-"));
  roots.push(repo);
  git(repo, "init", "-q");
  git(repo, "config", "core.autocrlf", "false");
  const fixture = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/restructure-path-impact.json"), "utf8")) as {
    moves: { from: string; to: string; kind: "dir" }[];
    files: Record<string, string>;
  };
  for (const [path, value] of Object.entries(fixture.files)) {
    const target = join(repo, ...path.split("/"));
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, value.startsWith("hex:") ? Buffer.from(value.slice(4), "hex") : value);
  }
  mkdirSync(join(repo, "docs", "é"), { recursive: true });
  writeFileSync(join(repo, "docs", "é", "index.md"), "UTF-8 path ordering fixture\n");
  git(repo, "add", "--", ...Object.keys(fixture.files), "docs/é/index.md");
  git(repo, "commit", "-qm", "fixture");
  return { repo, commit: git(repo, "rev-parse", "HEAD"), moves: fixture.moves };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("read-only Git tree path scanner", () => {
  it("classifies path, relative, split, exclusion, URL, and binary references with byte offsets", () => {
    const { repo, commit, moves } = createFixtureRepo();
    const scan = scanReferences(repo, commit, moves);

    expect(scan.base_commit).toBe(commit);
    expect(scan.summary.path).toBe(1);
    expect(scan.summary.relative).toBe(2);
    expect(scan.summary.segment_split).toBe(1);
    expect(scan.summary.excluded).toBe(1);
    expect(scan.summary.excluded_pinned).toBe(1);
    expect(scan.summary.excluded_foreign_repo).toBe(1);
    expect(scan.summary.blocked_binary).toBe(1);

    for (const hit of scan.hits) {
      expect(hit.end).toBeGreaterThan(hit.offset);
      if (hit.line > 0) {
        const entry = listTreeFiles(repo, commit).find((candidate) => candidate.path === hit.file);
        expect(entry).toBeDefined();
        const content = readBlobs(repo, [entry as NonNullable<typeof entry>]).get(entry?.oid ?? "");
        expect(content?.subarray(hit.offset, hit.end).toString("utf8")).toBe(hit.text);
      }
    }
  });

  it("uses the selected commit, sorts by raw UTF-8 path bytes, and returns Git blob bytes", () => {
    const { repo, commit, moves } = createFixtureRepo();
    const entries = listTreeFiles(repo, commit);
    expect(entries.map((entry) => entry.pathBytes).every((value, index, all) => index === 0 || Buffer.compare(all[index - 1]!, value) <= 0)).toBe(true);
    const data = readBlobs(repo, entries);
    const binaryEntry = entries.find((entry) => entry.path === "src/binary.bin");
    expect(binaryEntry).toBeDefined();
    expect(data.get(binaryEntry!.oid)?.toString("hex")).toBe("0070726566697820646f63732f74656d706c617465732f70726f6d7074732073756666697800");

    const beforeWorktreeEdit = scanReferences(repo, commit, moves);
    writeFileSync(join(repo, "src", "consumer.ts"), "uncommitted docs/templates/prompts/nope.md\n");
    const afterWorktreeEdit = scanReferences(repo, commit, moves);
    expect(afterWorktreeEdit).toEqual(beforeWorktreeEdit);
    expect(afterWorktreeEdit.hits.some((hit) => hit.text.includes("nope"))).toBe(false);
  });

  it("rejects non-full commit ids before invoking Git", () => {
    const { repo } = createFixtureRepo();
    expect(() => listTreeFiles(repo, "HEAD")).toThrow("full 40-character lowercase SHA");
  });
});
