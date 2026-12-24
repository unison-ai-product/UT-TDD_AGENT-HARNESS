import { describe, expect, it } from "vitest";
import { evaluateRouteCommand, routeFiling } from "../../src/workflow/routing-contracts.ts";

describe("route の承認を求める範囲", () => {
  it("承認を残すのは停止・暴走系と高影響境界だけで、開発中の退行・設計差し替えは承認なしで進む", () => {
    for (const signal of ["agent_runaway", "runaway"]) {
      expect(evaluateRouteCommand({ signal }).approval.status, signal).toBe("policy_missing");
      expect(routeFiling({ signal }).target.requires_human_approval, signal).toBe(true);
    }
    for (const [signal, mode] of [
      ["regression_dev", "recovery"],
      ["context_exhaustion", "recovery"],
      ["redesign", "redesign"],
      ["design_correction", "redesign"],
    ] as const) {
      const freeRoute = evaluateRouteCommand({ signal });
      expect(freeRoute.mode, signal).toBe(mode);
      expect(freeRoute.exit_code, signal).toBe(0);
      expect(freeRoute.approval.status, signal).toBe("not_required");
      expect(routeFiling({ signal }).target.requires_human_approval, signal).toBe(false);
      // 高影響境界の語があれば、mode によらず承認を求める。
      const boundary = evaluateRouteCommand({ signal: `${signal} payment` });
      expect(boundary.exit_code, signal).toBe(1);
      expect(boundary.approval.required, signal).toBe(true);
    }
  });

  it("finding type への読み替えで、元の signal が求める承認を外さない", () => {
    for (const signal of ["production_incident regression", "forced_stop regression"]) {
      const masked = evaluateRouteCommand({ signal });
      expect(masked.finding_route?.finding_type, signal).toBe("regression");
      expect(masked.exit_code, signal).toBe(1);
      expect(masked.approval.required, signal).toBe(true);
    }
  });
});
