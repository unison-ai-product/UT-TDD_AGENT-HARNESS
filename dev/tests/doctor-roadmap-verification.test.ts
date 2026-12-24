import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FULL_DOCTOR_OUTPUT_IDS } from "../../src/doctor/profiles.ts";
import { checkVerificationGroupsResult } from "../../src/doctor/roadmap-verification.ts";

describe("doctor roadmap verification checks", () => {
  it("fails closed when verification inputs cannot read the repo root", () => {
    const missingRoot = join(tmpdir(), `ut-tdd-doctor-roadmap-verification-${Date.now()}-missing`);

    const result = checkVerificationGroupsResult(missingRoot);
    expect(result.ok).toBe(false);
    expect(result.messages.join("\n")).toMatch(/violation/i);
  });

  it("does not require the retired plan_id schedule table", () => {
    expect(FULL_DOCTOR_OUTPUT_IDS).not.toContain("roadmap");
  });
});
