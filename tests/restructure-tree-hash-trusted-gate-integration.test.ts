import { expect, it } from "vitest";
import { createTreeHashVerifierCodemodPort } from "../src/github/design-protection-restructure-codemod.ts";
import { buildTrustedRestructureExpectedTree } from "../src/github/design-protection-restructure-expected-tree.ts";
import { SystemGitCommandPort } from "../src/github/git-diff.ts";
import { computeExpectedTree, runVerification } from "../src/restructure/tree-hash.ts";
import {
  fixturePinFrom,
  makeMoveFixture,
} from "./support/design-protection-restructure-move-fixture.ts";
import { gitTextRaw as git } from "./support/git.ts";
import { removeTestTree } from "./support/temp-tree.ts";

function objectIds(repo: string): string[] {
  return git(repo, "cat-file", "--batch-all-objects", "--batch-check=%(objectname)")
    .trim()
    .split("\n")
    .filter(Boolean)
    .sort();
}

function refs(repo: string): string {
  return git(repo, "for-each-ref", "--format=%(refname) %(objectname)");
}

it("CANDIDATE-U-RTREEHASH-050: verifier TE equals gate TE and differs from the no-B tree", () => {
  const fixture = makeMoveFixture({
    protectedMove: true,
    overlayMovedPathReference: true,
    includeProductionCodemod: true,
  });
  try {
    const mainTipTree = git(fixture.root, "rev-parse", `${fixture.base}^{tree}`).trim();
    const mainTip = git(
      fixture.root,
      "commit-tree",
      mainTipTree,
      "-p",
      fixture.base,
      "-m",
      "newer origin main",
    ).trim();
    git(fixture.root, "update-ref", "refs/remotes/origin/main", mainTip);
    const beforeObjects = objectIds(fixture.root);
    const beforeRefs = refs(fixture.root);
    const beforeStatus = git(fixture.root, "status", "--porcelain", "--untracked-files=all");
    const gateResults: ReturnType<typeof buildTrustedRestructureExpectedTree>[] = [];
    const input = {
      repoDir: fixture.root,
      baseCommit: fixture.original,
      codemodCommit: fixture.base,
      exactHead: fixture.head,
      moveTable: { path: fixture.moveTablePath, sha256: fixture.moveTableSha256 },
      trustedBase: fixture.base,
      trustedExpectedTree: ({ repoDir, trustedBase }: { repoDir: string; trustedBase: string }) => {
        const gitPort = new SystemGitCommandPort(repoDir);
        const result = buildTrustedRestructureExpectedTree({
          git: gitPort,
          trustedBase,
          pin: fixturePinFrom(fixture),
          codemod: createTreeHashVerifierCodemodPort(gitPort),
        });
        gateResults.push(result);
        if (result.ok) {
          expect(git(repoDir, "cat-file", "-t", result.treeOid).trim()).toBe("tree");
          expect(git(repoDir, "cat-file", "-t", result.effectiveTreeOid).trim()).toBe("tree");
          expect(git(repoDir, "status", "--porcelain", "--untracked-files=all")).toBe("");
        }
        return result;
      },
    };

    const verified = runVerification(input);
    const result = verified.result as {
      match: boolean;
      expected_tree: string;
      inputs: Record<string, unknown>;
    };
    expect(verified.ok).toBe(true);
    expect(result.match).toBe(true);
    expect(result.expected_tree).toBe(fixture.expectedTree);
    expect(result.inputs).toMatchObject({
      base_commit: fixture.original,
      trusted_base: fixture.base,
      exact_head: fixture.head,
      effective_tree: expect.any(String),
      overlaid_paths: expect.arrayContaining([
        "docs/design/harness/L4-basic-design/repository-placement.md",
        "docs/design/harness/L6-function-design/design-protection-restructure-move.md",
        "src/github/design-protection.ts",
      ]),
    });
    expect(result.inputs).not.toHaveProperty("comparison_commit");
    expect(result.inputs).not.toHaveProperty("comparison_commit_sha");
    expect(fixture.original).not.toBe(fixture.base);
    expect(fixture.head).not.toBe(fixture.base);
    expect(git(fixture.root, "rev-parse", `${fixture.head}^`).trim()).toBe(fixture.base);
    expect(gateResults).toHaveLength(2);
    for (const gateResult of gateResults) {
      expect(gateResult.ok).toBe(true);
      if (gateResult.ok) {
        expect(gateResult.t0Commit).toBe(fixture.original);
        expect(gateResult.trustedBase).toBe(fixture.base);
        expect(gateResult.treeOid).toBe(result.expected_tree);
        expect(gateResult.report.comparison_commit.parent).toBe(fixture.original);
      }
    }

    const noBaseline = computeExpectedTree({
      repoDir: fixture.root,
      baseCommit: fixture.original,
      codemodCommit: fixture.base,
      exactHead: fixture.head,
      moveTable: { path: fixture.moveTablePath, sha256: fixture.moveTableSha256 },
    });
    const legacyExpected = noBaseline.expected_tree as string;
    expect(noBaseline.ok).toBe(true);
    expect(legacyExpected).not.toBe(result.expected_tree);
    expect(objectIds(fixture.root)).toEqual(beforeObjects);
    expect(refs(fixture.root)).toBe(beforeRefs);
    expect(git(fixture.root, "status", "--porcelain", "--untracked-files=all")).toBe(beforeStatus);
  } finally {
    removeTestTree(fixture.root);
  }
}, 120_000);
