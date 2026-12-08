import { describe, expect, it } from "vitest";
import {
  evaluateMoveFixture,
  makeMoveFixture,
} from "./support/design-protection-restructure-fixture.ts";
import { gitTextRaw as git } from "./support/git.ts";
import { removeTestTree } from "./support/temp-tree.ts";

describe("issue #2344 protected move and tree comparison Red candidates", () => {
  it("036 fixture variants have distinct byte, mode, added path, escape, and low-similarity evidence", () => {
    const fixtures: ReturnType<typeof makeMoveFixture>[] = [];
    try {
      const byte = makeMoveFixture({ protectedMove: true, protectedMutation: "byte" });
      fixtures.push(byte);
      const mode = makeMoveFixture({ protectedMove: true, protectedMutation: "mode" });
      fixtures.push(mode);
      const added = makeMoveFixture({ protectedMove: true, protectedMutation: "added" });
      fixtures.push(added);
      const escaped = makeMoveFixture({
        protectedMove: true,
        protectedMoveToArchive: true,
        archiveTargetHandEdit: true,
      });
      fixtures.push(escaped);
      const lowSimilarity = makeMoveFixture({ protectedMove: true, largeProtectedMove: true });
      fixtures.push(lowSimilarity);

      expect(git(byte.root, "show", `${byte.head}:design/harness/x.md`)).toBe("Original\n");
      expect(git(byte.root, "show", `${byte.expectedTree}:design/harness/x.md`)).toBe("original\n");
      expect(git(mode.root, "ls-tree", mode.head, "design/harness/x.md")).toMatch(/^100755 /);
      expect(git(mode.root, "ls-tree", mode.expectedTree, "design/harness/x.md")).toMatch(
        /^100644 /,
      );
      expect(git(added.root, "cat-file", "-e", `${added.head}:docs/design/harness/new.md`)).toBe(
        "",
      );
      expect(git(escaped.root, "show", `${escaped.head}:docs/archive/x.md`)).toBe(
        "manual outside-prefix edit\n",
      );
      const lowSimilarityDiff = git(
        lowSimilarity.root,
        "diff",
        "--find-renames",
        "--name-status",
        lowSimilarity.original,
        lowSimilarity.expectedTree,
      ).split("\n");
      expect(
        lowSimilarityDiff.filter((row) => /^R\d+\t/.test(row) && row.includes("bulk/")),
      ).toEqual([]);
      expect(
        lowSimilarityDiff.filter(
          (row) =>
            row.startsWith("A\tdesign/harness/bulk/") ||
            row.startsWith("D\tdocs/design/harness/bulk/"),
        ),
      ).toHaveLength(120);
    } finally {
      for (const fixture of fixtures) removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-036(a): 移動先の保護文書で 1 byte が変わる", async () => {
    const fixture = makeMoveFixture({ protectedMove: true, protectedMutation: "byte" });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result.error).toBeUndefined();
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "restructure-protected-mismatch",
            path: "design/harness/x.md",
          }),
        ]),
      );
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-036(b): 移動先の保護文書の mode が変わる", async () => {
    const fixture = makeMoveFixture({ protectedMove: true, protectedMutation: "mode" });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result.error).toBeUndefined();
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "restructure-protected-mismatch",
            path: "design/harness/x.md",
          }),
        ]),
      );
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-036(c): 移動先の保護範囲に新しい文書が加わる", async () => {
    const fixture = makeMoveFixture({ protectedMove: true, protectedMutation: "added" });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result.error).toBeUndefined();
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "restructure-protected-mismatch",
            path: "docs/design/harness/new.md",
          }),
        ]),
      );
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-036(d): 一覧に載せた保護外への rename は無効", async () => {
    const fixture = makeMoveFixture({
      protectedMove: true,
      protectedMoveToArchive: true,
      archiveTargetHandEdit: true,
    });
    const requests: unknown[] = [];
    try {
      const result = await evaluateMoveFixture(fixture, fixture.head, requests);
      expect(result.error).toBeUndefined();
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: "restructure-hand-edits-invalid",
            path: "docs/archive/x.md",
          }),
        ]),
      );
      expect(requests).toEqual([]);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-036(e): 低類似度の 60 file 移動を tree 内容で受け入れる", async () => {
    const fixture = makeMoveFixture({ protectedMove: true, largeProtectedMove: true });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result.error).toBeUndefined();
      expect(result).toMatchObject({
        ok: true,
        classification: "restructure-move",
        violations: [],
        restructure: { evaluated: true, reasons: [] },
      });
    } finally {
      removeTestTree(fixture.root);
    }
  });
});
