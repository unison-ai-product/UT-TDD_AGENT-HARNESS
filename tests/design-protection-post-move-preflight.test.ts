import { describe, expect, it } from "vitest";
import {
  postMoveReadinessRequired,
  samePlacementMoveSources,
} from "../src/placement/post-move-protection-preflight.ts";
import { evaluateMoveFixture } from "./support/design-protection-restructure-fixture.ts";
import { makeMoveFixture } from "./support/design-protection-restructure-move-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

describe("Issue #2339 post-move protection preflight through production gate", () => {
  it("CANDIDATE-U-PLACEGUARD-049(a): readable missing production rows identify a partial move", () => {
    expect(
      postMoveReadinessRequired({
        moves: [{ from: "docs/design/harness/x.md", to: "design/harness/x.md", kind: "file" }],
        trustedBaseFiles: ["docs/design/harness/x.md"],
        trustedBaseTrees: ["docs/design/harness"],
      }),
    ).toBe(false);
  });

  it("CANDIDATE-U-PLACEGUARD-048: move source identity ignores destination changes", () => {
    const changedTarget = [
      { from: "docs/test-design/a.md", to: "dev/docs/governance/a.md", kind: "file" },
    ];
    expect(
      samePlacementMoveSources(changedTarget, [{ from: "docs/test-design/a.md", kind: "file" }]),
    ).toBe(true);
    expect(
      samePlacementMoveSources(
        [{ from: "docs/test-design/a.md", kind: "file" }],
        [{ from: "docs/test-design/a.md", kind: "dir" }],
      ),
    ).toBe(false);
  });

  it("CANDIDATE-U-PLACEGUARD-049(b): redundant source rows preserve production identity", () => {
    const source = { from: "docs/test-design/a.md", kind: "file" } as const;
    expect(samePlacementMoveSources([source, source], [source])).toBe(true);
  });

  it("CANDIDATE-U-PLACEGUARD-050(a): a test-design file leaving its root requires readiness", () => {
    expect(
      postMoveReadinessRequired({
        moves: [
          {
            from: "docs/test-design/harness/L7-a.md",
            to: "dev/docs/test-design/harness/L7-a.md",
            kind: "file",
          },
        ],
        trustedBaseFiles: [],
        trustedBaseTrees: [],
      }),
    ).toBe(true);
  });

  it("CANDIDATE-U-PLACEGUARD-050(b): a test-design subtree leaving its root requires readiness", () => {
    expect(
      postMoveReadinessRequired({
        moves: [
          {
            from: "docs/test-design/harness",
            to: "dev/docs/test-design/harness",
            kind: "dir",
          },
        ],
        trustedBaseFiles: [],
        trustedBaseTrees: [],
      }),
    ).toBe(true);
  });

  it("CANDIDATE-U-PLACEGUARD-050(c): an internal test-design rename keeps the legacy gate", async () => {
    const fixture = makeMoveFixture({ postMoveTestDesign: "internal-rename" });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result).toMatchObject({ ok: true, classification: "restructure-move" });
      expect(result.restructure?.reasons).toEqual([]);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.each([
    ["protected design file split", { protectedMove: true }],
    ["implementation file split", { implementationMoveOut: true }],
  ] as const)("CANDIDATE-U-PLACEGUARD-047: legacy partial restructure succeeds for %s", async (_label, options) => {
    const fixture = makeMoveFixture(options);
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result).toMatchObject({ ok: true, classification: "restructure-move" });
      expect(result.restructure?.reasons).toEqual([]);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.each([
    ["no old scripts residual", false, true],
    ["an old scripts residual", true, false],
  ] as const)("CANDIDATE-U-PLACEGUARD-050(d): %s after the scripts root move", async (_label, scriptResidual, expectedOk) => {
    const fixture = makeMoveFixture({
      moveScriptsDirectory: true,
      postMoveTestDesign: "valid",
      scriptResidual,
    });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result.ok).toBe(expectedOk);
      if (!expectedOk)
        expect(result.restructure?.reasons.map((entry) => entry.code)).toContain(
          "restructure-readiness-old_prefix_populated",
        );
      else expect(result.restructure?.reasons).toEqual([]);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it("CANDIDATE-U-PLACEGUARD-044: valid trusted expected tree is ready before restructure acceptance", async () => {
    const fixture = makeMoveFixture({ postMoveTestDesign: "valid" });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result).toMatchObject({ ok: true, classification: "restructure-move" });
      expect(result.restructure?.reasons).toEqual([]);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.each([
    ["wrong-root", "restructure-readiness-failed"],
    ["extra-target", "restructure-readiness-protected_file_membership_mismatch"],
    ["old-extra", "restructure-readiness-old_prefix_populated"],
    ["missing-trn", "restructure-readiness-old_prefix_transitional_mismatch"],
  ] as const)("CANDIDATE-U-PLACEGUARD-045: fail-closes readiness mutation %s", async (mutation, reason) => {
    const fixture = makeMoveFixture({ postMoveTestDesign: mutation });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons.map((entry) => entry.code)).toContain(reason);
    } finally {
      removeTestTree(fixture.root);
    }
  });
});
