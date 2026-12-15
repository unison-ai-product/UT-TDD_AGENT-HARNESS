import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { gitTextTrimmed as git } from "./support/git.ts";
import { heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";
import {
  createCleanPack,
  createReadOnlyCleanPack,
  fixtureRoots,
  materializeCleanPack,
} from "./support/pack-consumer-runtime.ts";
import { needsSharedFixturePrebuild } from "./support/shared-fixture-selection.ts";

function removePrivatePackFixtures(
  roots: readonly string[],
  expectedRoots: readonly string[],
  sharedRoot: string | undefined,
): void {
  const tempRoot = realpathSync.native(tmpdir());
  const samePath = (left: string, right: string) =>
    process.platform === "win32"
      ? left.toLocaleLowerCase("en-US") === right.toLocaleLowerCase("en-US")
      : left === right;
  const failures: unknown[] = [];
  if (
    roots.length !== expectedRoots.length ||
    expectedRoots.some((root) => !roots.includes(root))
  ) {
    failures.push(new Error("fixture registry differs from the three owned private roots"));
  }

  for (const root of roots) {
    if (!expectedRoots.some((expected) => samePath(root, expected))) {
      failures.push(new Error(`fixture root is not one of the owned private roots: ${root}`));
    }
    if (sharedRoot && samePath(root, sharedRoot))
      failures.push(new Error("shared Pack template is not disposable"));
  }

  for (const root of expectedRoots) {
    try {
      if (!roots.some((registered) => samePath(root, registered)))
        failures.push(new Error(`private Pack fixture was not registered for cleanup: ${root}`));
      if (!existsSync(root)) continue;

      const absolute = resolve(root);
      const canonical = realpathSync.native(root);
      const name = basename(canonical);
      const allowedName =
        name.startsWith("ut-tdd-fresh-pack-") || name.startsWith("ut-tdd-pack-parity-pack-");
      if (
        !allowedName ||
        !samePath(absolute, canonical) ||
        !samePath(dirname(canonical), tempRoot) ||
        lstatSync(root).isSymbolicLink()
      ) {
        throw new Error(`refusing to remove non-private Pack fixture root: ${root}`);
      }

      rmSync(canonical, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      if (existsSync(canonical))
        throw new Error(`private Pack fixture remains after removal: ${root}`);
    } catch (error) {
      failures.push(error);
    }
  }

  if (failures.length > 0)
    throw new AggregateError(failures, "failed to remove all private Pack fixture roots");
}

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
    const roots = fixtureRoots.splice(0);
    const expectedRoots = [fresh, cloneA, cloneB].filter((root) => typeof root === "string");
    removePrivatePackFixtures(roots, expectedRoots, shared);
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
