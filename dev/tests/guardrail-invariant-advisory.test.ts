import { describe, expect, it } from "vitest";
import { inspectGuardrailInvariants } from "../../src/guardrail/ledger.ts";

describe("IT-GUARDRAIL-ADVISORY-01: invariant inspection and advisory retirement", () => {
  it("inspects review model pairs and human approval evidence", () => {
    const sameModel = inspectGuardrailInvariants({
      plan_id: "P",
      session_id: "",
      guardrail: "review-self-review",
      decision: "allow",
      mode: "review",
      evidence_path: "docs/plans/P.md",
      reviewer_model: "claude-opus-4-8",
      worker_model: "claude-opus-4-8",
    });
    expect(sameModel.violations.map((v) => v.rule)).toContain("same-model-self-review");
    expect(sameModel.normalizedDecision).toBe("block");

    const crossModel = inspectGuardrailInvariants({
      plan_id: "P",
      session_id: "",
      guardrail: "review-self-review",
      decision: "allow",
      mode: "review",
      evidence_path: "docs/plans/P.md",
      reviewer_model: "gpt-5.4",
      worker_model: "claude-opus-4-8",
    });
    expect(crossModel.violations).toHaveLength(0);

    const sameProvider = inspectGuardrailInvariants({
      plan_id: "P",
      session_id: "",
      guardrail: "review-self-review",
      decision: "allow",
      mode: "review",
      evidence_path: "docs/plans/P.md",
      reviewer_model: "claude-sonnet-4-6",
      worker_model: "claude-opus-4-8",
    });
    expect(sameProvider.violations.map((v) => v.rule)).toContain("same-provider-cross-review");
    expect(sameProvider.normalizedDecision).toBe("block");

    // Omitted reviewer and worker models leave model-pair checks inactive.
    const blank = inspectGuardrailInvariants({
      plan_id: "P",
      session_id: "",
      guardrail: "review-self-review",
      decision: "allow",
      mode: "review",
      evidence_path: "docs/plans/P.md",
    });
    expect(blank.violations).toHaveLength(0);

    const humanRequired = inspectGuardrailInvariants({
      plan_id: "P",
      session_id: "",
      guardrail: "pii_scope",
      decision: "human-required",
      mode: "review",
      evidence_path: "",
    });
    expect(humanRequired.violations.map((v) => v.rule)).toContain(
      "human-required-without-evidence",
    );
  });
});
