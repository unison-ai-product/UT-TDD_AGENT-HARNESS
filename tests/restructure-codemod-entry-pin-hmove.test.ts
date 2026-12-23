import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createSystemCodemodPort,
  createTreeHashVerifierCodemodPort,
} from "../src/github/design-protection-restructure-codemod.ts";
import { BOOKKEEPING_PATHS } from "../src/github/design-protection-restructure-inputs.ts";
import { SystemGitCommandPort } from "../src/github/git-diff.ts";
import { loadGate } from "./support/design-protection-restructure-fixture.ts";
import {
  fixturePinFrom,
  makeMoveFixture,
} from "./support/design-protection-restructure-move-fixture.ts";
import { gitTextRaw as fixtureGit } from "./support/git.ts";
import { removeTestTree } from "./support/temp-tree.ts";

function git(root: string, args: readonly string[]): Buffer {
  return execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
}

function replaceUnique(text: string, from: string, to: string): string {
  expect(text.split(from)).toHaveLength(2);
  return text.replace(from, to);
}

describe("H_move production codemod pin preservation", () => {
  it("null T0 plus B pin preserves the pin and rewrites ordinary H_move references", async () => {
    const fixture = makeMoveFixture({
      protectedMove: true,
      moveScriptsDirectory: true,
      includeProductionCodemod: true,
      includeResolutionTable: true,
      resolutionFile: "docs/governance/repository-structure.md",
      resolutionAction: "keep",
    });
    try {
      const pinPath = "src/github/design-protection.ts";
      expect(fixtureGit(fixture.root, "show", `${fixture.original}:${pinPath}`)).toContain(
        "RESTRUCTURE_MOVE_PIN: RestructureMovePin | null = null",
      );
      expect(fixtureGit(fixture.root, "show", `${fixture.base}:${pinPath}`)).toContain(
        fixture.codemodEntryPath,
      );
      const gate = await loadGate();
      const gitPort = new SystemGitCommandPort(fixture.root);
      const treeHashPort = createTreeHashVerifierCodemodPort(gitPort);
      let preparedTree: ReturnType<typeof treeHashPort.buildExpectedTree> | undefined;
      await gate.checkDesignProtection({
        baseRef: fixture.base,
        headRef: fixture.head,
        git: gitPort,
        pin: fixturePinFrom(fixture),
        codemod: {
          buildExpectedTree(request) {
            preparedTree = treeHashPort.buildExpectedTree(request);
            return preparedTree;
          },
        },
      });
      if (!preparedTree?.ok || !preparedTree.treeEntries)
        throw new Error("production codemod did not prepare H_move tree entries");
      const expectedPaths = git(fixture.root, [
        "ls-tree",
        "-r",
        "--name-only",
        "-z",
        preparedTree.treeOid,
      ])
        .toString("utf8")
        .split("\0")
        .filter(Boolean);
      git(fixture.root, ["checkout", preparedTree.treeOid, "--", ...expectedPaths]);
      writeFileSync(join(fixture.root, "tests/t.test.ts"), 'test("manual", () => {});\n');
      git(fixture.root, ["add", "--", "tests/t.test.ts"]);
      git(fixture.root, ["commit", "--quiet", "-m", "fixture transformed H_move with manual edit"]);
      fixture.head = fixtureGit(fixture.root, "rev-parse", "HEAD").trim();

      const systemPort = createSystemCodemodPort(gitPort);
      const requests: unknown[] = [];
      let built: ReturnType<typeof systemPort.buildExpectedTree> | undefined;
      const result = await gate.checkDesignProtection({
        baseRef: fixture.base,
        headRef: fixture.head,
        git: gitPort,
        pin: fixturePinFrom(fixture),
        codemod: {
          buildExpectedTree(request) {
            requests.push(request);
            built = systemPort.buildExpectedTree(request);
            return built;
          },
        },
      });
      expect(result).toMatchObject({
        ok: true,
        classification: "restructure-move",
        restructure: { reasons: [] },
      });
      expect(requests).toHaveLength(1);
      const request = requests[0] as { effectiveTree?: { path: string }[] };
      expect(request.effectiveTree?.map((entry) => entry.path)).toEqual(BOOKKEEPING_PATHS);
      if (!built?.ok) throw new Error("production codemod did not produce expected tree");
      const expectedTree = result.restructure?.expectedTree;
      expect(expectedTree).toBe(built.treeOid);
      if (!expectedTree) throw new Error("gate omitted its expected tree");

      const l4Path = BOOKKEEPING_PATHS[0];
      const l6Path = BOOKKEEPING_PATHS[1];
      const repositoryStructurePath = "docs/governance/repository-structure.md";
      const baseL6 = fixtureGit(fixture.root, "show", `${fixture.base}:${l6Path}`);
      expect(fixtureGit(fixture.root, "show", `${expectedTree}:${l4Path}`)).toBe(
        fixtureGit(fixture.root, "show", `${fixture.base}:${l4Path}`),
      );
      expect(fixtureGit(fixture.root, "show", `${expectedTree}:${l6Path}`)).toBe(
        baseL6.replace(
          "scripts/codemod-restructure-internal.mjs",
          "dev/scripts/codemod-restructure-internal.mjs",
        ),
      );
      expect(fixtureGit(fixture.root, "show", `${expectedTree}:${pinPath}`)).toBe(
        fixtureGit(fixture.root, "show", `${fixture.base}:${pinPath}`),
      );
      const baseStructure = fixtureGit(
        fixture.root,
        "show",
        `${fixture.base}:${repositoryStructurePath}`,
      );
      const expectedStructure = [
        [
          "├── scripts/                      # ★ 薄い wrapper のみ",
          "├── dev/scripts/                   # ★ 薄い wrapper のみ",
        ],
        [
          "| OS entrypoint | `scripts/` | **薄い wrapper のみ**。",
          "| OS entrypoint | `dev/scripts/` | **薄い wrapper のみ**。",
        ],
        ["| `scripts/` | §2 の OS entrypoint |", "| `dev/scripts/` | §2 の OS entrypoint |"],
        [
          "`docs/` (archive 含む) `scripts/` `package.json`",
          "`docs/` (archive 含む) `dev/scripts/` `package.json`",
        ],
        ["OS 差は `scripts/` の薄い wrapper", "OS 差は `dev/scripts/` の薄い wrapper"],
      ].reduce((text, [from, to]) => replaceUnique(text, from, to), baseStructure);
      expect(fixtureGit(fixture.root, "show", `${expectedTree}:${repositoryStructurePath}`)).toBe(
        expectedStructure,
      );
      const baseCodemod = fixtureGit(
        fixture.root,
        "show",
        `${fixture.base}:scripts/codemod-restructure.mjs`,
      );
      expect(
        fixtureGit(fixture.root, "show", `${expectedTree}:dev/scripts/codemod-restructure.mjs`),
      ).toBe(baseCodemod.replaceAll('"../src/', '"../../src/'));
      expect(
        fixtureGit(
          fixture.root,
          "ls-tree",
          expectedTree,
          "dev/scripts/codemod-restructure-internal.mjs",
        ),
      ).not.toBe("");
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);
});
