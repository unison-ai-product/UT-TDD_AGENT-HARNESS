import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitTextTrimmed as git } from "./support/git.ts";
import { heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";
import {
  createCleanPack,
  createReadOnlyCleanPack,
  fixtureRoots,
  materializeCleanPack,
  removeFixtureTree,
} from "./support/pack-consumer-runtime.ts";
import { needsSharedFixturePrebuild } from "./support/shared-fixture-selection.ts";

// #2583 A: 共有 clean Pack は旧 per-file 作成と等価で、private clone は互いに隔離される。
describe("shared clean Pack fixture (#2583 A)", () => {
  let fresh: string;
  let cloneA: string;
  let cloneB: string;
  let shared: string;

  heavyBeforeAll(["pack", 420_000], () => {
    fresh = materializeCleanPack(mkdtempSync(join(tmpdir(), "ut-tdd-fresh-pack-")));
    fixtureRoots.push(fresh);
    shared = createReadOnlyCleanPack();
    cloneA = createCleanPack();
    cloneB = createCleanPack();
  });

  heavyAfterAll(["teardown", 180_000], () => {
    for (const root of fixtureRoots.splice(0)) removeFixtureTree(root);
  });

  it("CANDIDATE-SHARED-CLEAN-PACK-001: shared and private packs have the same file set and HEAD tree as a freshly materialized pack", () => {
    const files = (root: string) => git(root, ["ls-files"]).split("\n").sort();
    const tree = (root: string) => git(root, ["rev-parse", "HEAD^{tree}"]);
    expect(files(fresh).length).toBeGreaterThan(100);
    for (const root of [shared, cloneA, cloneB]) {
      expect(files(root)).toEqual(files(fresh));
      expect(tree(root)).toBe(tree(fresh));
      expect(git(root, ["status", "--porcelain"])).toBe("");
      expect(git(root, ["remote", "get-url", "origin"])).toBe(
        "git@github.com:unison-ai-product/UT-TDD_AGENT-HARNESS-Pack.git",
      );
    }
    expect(existsSync(join(shared, "node_modules"))).toBe(true);
    expect(existsSync(join(cloneA, "node_modules"))).toBe(true);
  });

  it("CANDIDATE-SHARED-CLEAN-PACK-002: a mutating test cannot affect the shared template or another clone", () => {
    const before = git(shared, ["rev-parse", "HEAD"]);
    const readmeBefore = readFileSync(join(cloneB, "package.json"), "utf8");
    writeFileSync(join(cloneA, "package.json"), '{"mutated":true}\n');
    writeFileSync(join(cloneA, "intruder.txt"), "x\n");
    git(cloneA, ["add", "."]);
    git(cloneA, ["commit", "-qm", "test: mutate private pack"]);
    expect(git(cloneA, ["rev-parse", "HEAD"])).not.toBe(before);
    expect(git(shared, ["rev-parse", "HEAD"])).toBe(before);
    expect(git(cloneB, ["rev-parse", "HEAD"])).toBe(before);
    expect(readFileSync(join(cloneB, "package.json"), "utf8")).toBe(readmeBefore);
    expect(existsSync(join(cloneB, "intruder.txt"))).toBe(false);
    expect(existsSync(join(shared, "intruder.txt"))).toBe(false);
    expect(git(shared, ["status", "--porcelain"])).toBe("");
  });

  it("CANDIDATE-SHARED-CLEAN-PACK-003: createReadOnlyCleanPack returns the same template on every call", () => {
    expect(createReadOnlyCleanPack()).toBe(shared);
    expect(cloneA).not.toBe(cloneB);
    expect(cloneA).not.toBe(shared);
  });
});

// #2583 A (lazy 化): 先行 build は Pack consumer test を含む run だけが払う。
describe("shared fixture prebuild selection (#2583 A)", () => {
  it("CANDIDATE-SHARED-CLEAN-PACK-004: prebuild is requested only when a selected file uses the Pack fixture", () => {
    expect(needsSharedFixturePrebuild(["tests/consumer-worktree-setup-red.test.ts"])).toBe(true);
    expect(needsSharedFixturePrebuild(["tests/shared-clean-pack.test.ts"])).toBe(true);
    expect(needsSharedFixturePrebuild(["tests/ac-pr-merge-entry-evidence.test.ts"])).toBe(false);
    expect(needsSharedFixturePrebuild(["tests/does-not-exist.test.ts"])).toBe(false);
    expect(needsSharedFixturePrebuild([])).toBe(false);
  });
});
