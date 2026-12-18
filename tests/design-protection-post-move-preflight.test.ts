import { describe, expect, it } from "vitest";
import { evaluateMoveFixture } from "./support/design-protection-restructure-fixture.ts";
import { makeMoveFixture } from "./support/design-protection-restructure-move-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

describe("Issue #2339 post-move protection preflight through production gate", () => {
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
