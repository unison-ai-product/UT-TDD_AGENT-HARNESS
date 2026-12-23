import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  register: { schema_version: "ut-tdd.l8-discrepancy-register/v1", discrepancies: [] as unknown[] },
  finalStage: true,
  slotPassed: true,
}));

vi.mock("../../src/vmodel-contract/adapters/yaml-contract-loader.ts", () => ({
  VMODEL_CONTRACT_PATH: "docs/process/vmodel-contract.yaml",
  loadCompiledRightArmRegistry: () => ({
    contractRevision: "ut-tdd.vmodel-contract/v2",
    obligations: ["G8", "G9", "G10", "G11"].map((gate) => ({ gate, approvalRole: "TL/reviewer" })),
    pairExceptions: [{ layer: state.finalStage ? "L12" : "L11" }],
  }),
}));
vi.mock("../../src/vmodel-contract/adapters/discrepancy-register-loader.ts", () => ({
  loadDiscrepancyRegister: () => state.register,
}));
vi.mock("../../src/lint/g8-integration-workflow.ts", () => ({
  canLoadG8IntegrationWorkflowInput: () => true,
  loadG8IntegrationWorkflowInput: () => ({ repoRoot: process.cwd() }),
  analyzeG8IntegrationWorkflow: () => ({ ok: true }),
  g8IntegrationWorkflowMessages: () => ["integration-workflow"],
}));
vi.mock("../../src/lint/g9-system-workflow.ts", () => ({
  loadG9SystemWorkflowInput: () => ({ repoRoot: process.cwd() }),
  analyzeG9SystemWorkflow: () => ({ ok: true }),
  g9SystemWorkflowMessages: () => ["system-workflow"],
}));
vi.mock("../../src/lint/g10-ux-workflow.ts", () => ({
  loadG10UxWorkflowInput: () => ({ repoRoot: process.cwd() }),
  analyzeG10UxWorkflow: () => ({ ok: true }),
  g10UxWorkflowMessages: () => ["ux-workflow"],
}));
vi.mock("../../src/gate/right-arm-static.ts", () => ({
  evaluateRightArmStaticGate: () => ({ passed: state.slotPassed, messages: ["right-arm-slot"] }),
}));

import { evaluateStaticGate } from "../../src/gate/static.ts";
import { dsrOk } from "./support/discrepancy-register-fixture.ts";

describe("layer-gate-transition final v2 static dispatch", () => {
  beforeEach(() => {
    state.register = dsrOk();
    state.finalStage = true;
    state.slotPassed = true;
  });

  it("CANDIDATE-U-LGTRANS-007: path-only v2 keeps old G8 integration dispatch", () => {
    state.finalStage = false;
    const result = evaluateStaticGate({ gate: "G8", repoRoot: process.cwd() });
    expect(result.passed).toBe(true);
    expect(result.messages).toContain("integration-workflow");
  });

  it("CANDIDATE-U-LGTRANS-015: new G8 evaluates only the discrepancy register", () => {
    const green = evaluateStaticGate({ gate: "G8", repoRoot: process.cwd() });
    expect(green.passed).toBe(true);
    expect(green.messages.join("\n")).toContain("l8-discrepancy-gate - ok");

    state.register = { ...dsrOk(), schema_version: "invalid" };
    const invalid = evaluateStaticGate({ gate: "G8", repoRoot: process.cwd() });
    expect(invalid.passed).toBe(false);
    expect(invalid.messages.join("\n")).toContain("dr.schema_invalid");
  });

  it.each([
    ["G9", "integration-workflow"],
    ["G10", "system-workflow"],
    ["G11", "ux-workflow"],
  ])("CANDIDATE-U-LGTRANS-017/018/019: %s uses its final v2 role consumer", (gate, expected) => {
    const result = evaluateStaticGate({ gate, repoRoot: process.cwd() });
    expect(result.passed).toBe(true);
    expect(result.messages).toContain(expected);
    expect(result.messages).toContain("right-arm-slot");
  });

  it("CANDIDATE-U-LGTRANS-017/018/019: workflow green cannot hide a missing right-arm slot", () => {
    state.slotPassed = false;
    for (const gate of ["G9", "G10", "G11"]) {
      const result = evaluateStaticGate({ gate, repoRoot: process.cwd() });
      expect(result.passed, gate).toBe(false);
      expect(result.messages).toContain("right-arm-slot");
    }
  });
});
