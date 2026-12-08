import { describe, expect, it } from "vitest";
import { checkFilePlacementForRepo } from "../src/doctor/file-placement.ts";

/* U-PLACEGUARD-016 (ii): doctor 登録の check は ok:true。段階 1 の実 registry では registry-unavailable を出さない。 */
describe("doctor file-placement check (b)", () => {
  it("U-PLACEGUARD-016: 実 registry で判定し ok:true、registry-unavailable を出さない", () => {
    const r = checkFilePlacementForRepo(process.cwd());
    expect(r.ok).toBe(true);
    expect(r.messages.some((m) => m.includes("registry-unavailable"))).toBe(false);
    expect(r.messages.some((m) => m.includes("misplaced="))).toBe(true);
  });
});
