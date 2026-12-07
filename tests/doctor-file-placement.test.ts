import { describe, expect, it } from "vitest";
import { checkFilePlacementForRepo } from "../src/doctor/file-placement.ts";

/* U-PLACEGUARD-016 (ii): doctor 登録の check は registry 不在でも ok:true で、OK(misplaced=0) を出さない。 */
describe("doctor file-placement check (b)", () => {
  it("U-PLACEGUARD-016: registry 未実装の間は warning を出し ok:true", () => {
    const r = checkFilePlacementForRepo(process.cwd());
    expect(r.ok).toBe(true);
    expect(r.messages).toContain("file-placement - warning: registry-unavailable");
    expect(r.messages.some((m) => m.includes("OK (misplaced=0)"))).toBe(false);
  });
});
