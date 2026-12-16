import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { buildTrustedRestructureExpectedTree } from "../src/github/design-protection-restructure-expected-tree.ts";
import { SystemGitCommandPort } from "../src/github/git-diff.ts";
import { runVerification } from "../src/restructure/tree-hash.ts";
import {
  fixturePinFrom,
  makeMoveFixture,
} from "./support/design-protection-restructure-move-fixture.ts";
import { gitTextRaw as git } from "./support/git.ts";
import { type RedContext, redWithPreparationPair } from "./support/red-pair.ts";
import { removeTestTree } from "./support/temp-tree.ts";

type Fixture = ReturnType<typeof makeMoveFixture>;
type GateResult = ReturnType<typeof buildTrustedRestructureExpectedTree>;

function exactHeadWithoutBookkeeping(fixture: Fixture): string {
  git(fixture.root, "checkout", "--detach", fixture.base);
  execFileSync("git", ["-C", fixture.root, "cherry-pick", "--no-commit", fixture.pr], {
    encoding: "utf8",
    windowsHide: true,
  });
  git(fixture.root, "rm", "--", fixture.moveTablePath, fixture.handEditsPath);
  const tree = git(fixture.root, "write-tree").trim();
  const head = git(
    fixture.root,
    "commit-tree",
    tree,
    "-p",
    fixture.base,
    "-m",
    "fixture exact head without bookkeeping tables",
  ).trim();
  git(fixture.root, "checkout", "--detach", head);
  return head;
}

function addOriginMainDescendant(fixture: Fixture): void {
  const tree = git(fixture.root, "rev-parse", `${fixture.base}^{tree}`).trim();
  const tip = git(
    fixture.root,
    "commit-tree",
    tree,
    "-p",
    fixture.base,
    "-m",
    "newer origin main",
  ).trim();
  git(fixture.root, "update-ref", "refs/remotes/origin/main", tip);
}

function trustedInput(
  fixture: Fixture,
  exactHead: string,
  results: GateResult[],
  verifierRepos: string[] = [],
) {
  return {
    repoDir: fixture.root,
    baseCommit: fixture.original,
    codemodCommit: fixture.base,
    exactHead,
    moveTable: { path: fixture.moveTablePath, sha256: fixture.moveTableSha256 },
    trustedBase: fixture.base,
    trustedExpectedTree: ({ repoDir, trustedBase }: { repoDir: string; trustedBase: string }) => {
      verifierRepos.push(repoDir);
      const gitPort = new SystemGitCommandPort(repoDir);
      const result = buildTrustedRestructureExpectedTree({
        git: gitPort,
        trustedBase,
        pin: fixturePinFrom(fixture),
      });
      results.push(result);
      return result;
    },
  };
}

function assertCleanExactHead(t: RedContext, fixture: Fixture, exactHead: string): void {
  const paths = git(fixture.root, "ls-tree", "-r", "--name-only", exactHead).trim().split("\n");
  t.expect(paths).not.toContain(fixture.moveTablePath);
  t.expect(paths).not.toContain(fixture.handEditsPath);
  t.expect(paths).not.toContain(fixture.resolutionPath);
  t.expect(git(fixture.root, "rev-parse", `${exactHead}^`).trim()).toBe(fixture.base);
}

redWithPreparationPair(
  "CANDIDATE-U-RTREEHASH-050: actual trusted gate TE matches an exact head without bookkeeping sidecars",
  (t) => {
    const fixture = makeMoveFixture({
      protectedMove: true,
      overlayMovedPathReference: true,
      includeProductionCodemod: true,
      omitManualEdit: true,
    });
    try {
      const exactHead = exactHeadWithoutBookkeeping(fixture);
      assertCleanExactHead(t, fixture, exactHead);
      addOriginMainDescendant(fixture);
      const beforeObjects = git(
        fixture.root,
        "cat-file",
        "--batch-all-objects",
        "--batch-check=%(objectname)",
      );
      const beforeRefs = git(fixture.root, "for-each-ref", "--format=%(refname) %(objectname)");
      const beforeStatus = git(fixture.root, "status", "--porcelain", "--untracked-files=all");
      const direct = buildTrustedRestructureExpectedTree({
        git: new SystemGitCommandPort(fixture.root),
        trustedBase: fixture.base,
        pin: fixturePinFrom(fixture),
      });
      const gateRuns: GateResult[] = [];
      const verifierRepos: string[] = [];
      const verified = runVerification(trustedInput(fixture, exactHead, gateRuns, verifierRepos));
      const result = verified.result as
        | {
            match: boolean;
            expected_tree: string;
            actual_tree: string;
            inputs: Record<string, unknown>;
          }
        | undefined;

      t.expect(direct.ok).toBe(true);
      t.expect(gateRuns).toHaveLength(2);
      t.expect(verifierRepos).toHaveLength(2);
      t.expect(verified.ok).toBe(true);
      t.expect(result?.match).toBe(true);
      if (direct.ok && result) {
        t.expect(result.expected_tree).toBe(direct.treeOid);
        t.expect(result.actual_tree).toBe(direct.treeOid);
        t.expect(result.inputs.effective_tree).toBe(direct.effectiveTreeOid);
        t.expect(result.inputs.overlaid_paths).toEqual(direct.overlaidPaths);
        for (const repoDir of verifierRepos) {
          t.expect(repoDir).not.toBe(fixture.root);
          t.expect(git(repoDir, "cat-file", "-t", direct.treeOid).trim()).toBe("tree");
          t.expect(git(repoDir, "cat-file", "-t", direct.effectiveTreeOid).trim()).toBe("tree");
          t.expect(git(repoDir, "status", "--porcelain", "--untracked-files=all")).toBe("");
        }
      }
      t.expect(
        git(fixture.root, "cat-file", "--batch-all-objects", "--batch-check=%(objectname)"),
      ).toBe(beforeObjects);
      t.expect(git(fixture.root, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(
        beforeRefs,
      );
      t.expect(git(fixture.root, "status", "--porcelain", "--untracked-files=all")).toBe(
        beforeStatus,
      );
    } finally {
      removeTestTree(fixture.root);
    }
  },
);

it("CANDIDATE-U-RTREEHASH-050: retained bookkeeping sidecars are rejected as outside scope", () => {
  const fixture = makeMoveFixture({
    protectedMove: true,
    overlayMovedPathReference: true,
    includeProductionCodemod: true,
    omitManualEdit: true,
  });
  try {
    addOriginMainDescendant(fixture);
    const gateRuns: GateResult[] = [];
    const verified = runVerification(trustedInput(fixture, fixture.head, gateRuns));
    const result = verified.result as {
      match: boolean;
      mismatch: { entries: { path: string; classification: string }[] };
    };
    expect(verified.ok).toBe(false);
    expect(result.match).toBe(false);
    for (const path of [fixture.moveTablePath, fixture.handEditsPath]) {
      expect(result.mismatch.entries).toContainEqual(
        expect.objectContaining({ path, classification: "outside_codemod_scope" }),
      );
    }
  } finally {
    removeTestTree(fixture.root);
  }
});
