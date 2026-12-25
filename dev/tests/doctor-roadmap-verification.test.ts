import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkVerificationGroupsResult as checkFromIndex } from "../../src/doctor/index.ts";
import { checkVerificationGroupsResult } from "../../src/doctor/roadmap-verification.ts";

describe("doctor roadmap verification checks", () => {
  it("fails closed when verification inputs cannot read the repo root", () => {
    const missingRoot = join(tmpdir(), `ut-tdd-doctor-roadmap-verification-${Date.now()}-missing`);

    const result = checkVerificationGroupsResult(missingRoot);

    expect(result.ok).toBe(false);
    expect(result.messages.join("\n")).toMatch(/violation/i);
  });

  it("keeps the doctor index re-export path available", () => {
    const missingRoot = join(
      tmpdir(),
      `ut-tdd-doctor-roadmap-verification-index-${Date.now()}-missing`,
    );

    const result = checkFromIndex(missingRoot);

    expect(result.ok).toBe(false);
    expect(result.messages.join("\n")).toContain("verification - violation");
  });
});
