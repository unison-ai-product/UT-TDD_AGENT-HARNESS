export type Layer = Record<string, unknown>;
export type Contract = {
  schema_version: string;
  layers: Layer[];
  forward_workflow: {
    pair_reciprocity_exceptions: string[];
    pair_reciprocity_exception_contracts: Layer[];
  };
};

// production-r2 表で test-design 5件が移る先 (L6 §2 step 3 の測定値)。G11/G13 evidence 2件は据置。
export const R2_MOVES: Record<string, string> = {
  L8: "dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md",
  L9: "dev/docs/test-design/harness/L10-system/L10-system-test-design.md",
  L10: "dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md",
  L12: "dev/docs/test-design/harness/L12-acceptance/L12-acceptance-test-design.md",
  L14: "dev/docs/test-design/harness/L14-operational/L14-vmodel-engine-swap-operational-test-design.md",
};

export function v1(): Contract {
  const layers: Layer[] = Array.from({ length: 15 }, (_, index) => {
    const id = `L${index}`;
    const layer: Layer = { layer: id, gate: index === 0 ? "G0.5" : `G${index}` };
    if (index >= 8) {
      Object.assign(layer, {
        role: [
          "integration_verification",
          "system_verification",
          "ux_validation",
          "trace_and_uat_review",
          "deploy_and_acceptance",
          "production_observation",
          "operational_and_value_verification",
        ][index - 8],
        pair_layers:
          index === 11 ? ["L1", "L3", "L4", "L5", "L6", "L7"] : index === 13 ? ["L12"] : ["L1"],
        required_artifacts: ["fixture_artifact"],
        evidence_families: ["FIXTURE"],
        exit_criteria: "fixture_exit",
        defect_routing: "fixture_routing",
        approval_role: "TL",
        verification_issue: `https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/${2800 + index}`,
        governance_artifact: `docs/process/fixture-L${index}.md`,
        case_id_prefix: "FX-",
        evidence_manifest: `.ut-tdd/evidence/fixture-L${index}/engine-swap.json`,
      });
    }
    return layer;
  });
  Object.assign(layers[8], {
    required_artifacts: ["integration_manifest", "integration_results"],
    evidence_families: ["IT"],
    exit_criteria: "mandatory_integration_cases_green_and_defects_routed",
    defect_routing: "reverse_to_L5_or_L6",
    approval_role: "QA/TL",
    verification_issue: "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1579",
    governance_artifact: "docs/process/evidence/g8-integration-review-design.md",
    case_id_prefix: "IT-",
    evidence_manifest: ".ut-tdd/evidence/g8-integration/engine-swap.json",
  });
  Object.assign(layers[11], {
    required_artifacts: ["end_to_end_trace_review", "po_uat_decision"],
    evidence_families: ["TRACE", "UAT"],
    approval_role: "PO/TL",
    defect_routing: "reverse_to_owning_layer",
    verification_issue: "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1582",
    governance_artifact: "docs/process/evidence/g11-uat-review-design.md",
    case_id_prefix: "UAT-",
    evidence_manifest: ".ut-tdd/evidence/g11-uat/engine-swap.json",
  });
  Object.assign(layers[13], {
    governance_artifact: "docs/process/evidence/g13-post-deploy-verification-design.md",
  });
  Object.assign(layers[12], {
    pair_layers: ["L3"],
    required_artifacts: ["deploy_receipt", "acceptance_results", "rollback_readiness"],
    evidence_families: ["AT", "DEPLOY"],
    exit_criteria: "deployment_verified_and_all_mandatory_acceptance_cases_green",
    defect_routing: "rollback_or_reverse_to_L3_L7",
    approval_role: "PO/TL",
    verification_issue: "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1583",
    governance_artifact: "docs/process/evidence/g12-acceptance-review-design.md",
    case_id_prefix: "AT-",
    evidence_manifest: ".ut-tdd/evidence/g12-acceptance/engine-swap.json",
  });
  const l3 = layers[3];
  if (!l3) throw new Error("fixture layer L3 missing");
  l3.pair_layers = ["L12"];
  const exceptions = [
    {
      layer: "L11",
      reason: "legacy G11 cross-layer evidence",
      allowed_pair_layers: ["L1", "L3", "L4", "L5", "L6", "L7"],
    },
    { layer: "L13", reason: "production observation exception", allowed_pair_layers: ["L12"] },
  ];
  return {
    schema_version: "ut-tdd.vmodel-contract/v1",
    layers,
    forward_workflow: {
      pair_reciprocity_exceptions: ["L11", "L13"],
      pair_reciprocity_exception_contracts: exceptions,
    },
  };
}

export function layer(contract: Contract, id: string): Layer {
  const found = contract.layers.find((entry) => entry.layer === id);
  if (!found) throw new Error(`fixture layer ${id} missing`);
  return found;
}

/** H_move の契約を表の r2 行だけで path 変換し、marker だけ v2 にした一時 copy。 */
export function pathOnlyV2(): Contract {
  const contract = v1();
  contract.schema_version = VMODEL_CONTRACT_SCHEMA_V2;
  for (const [id, to] of Object.entries(R2_MOVES)) layer(contract, id).governance_artifact = to;
  return contract;
}

export const RIGHT_ARM_FIELDS = [
  "role",
  "pair_layers",
  "required_artifacts",
  "evidence_families",
  "exit_criteria",
  "defect_routing",
  "approval_role",
  "verification_issue",
  "governance_artifact",
  "case_id_prefix",
  "evidence_manifest",
] as const;

export function moveFields(from: Layer, to: Layer): void {
  for (const key of RIGHT_ARM_FIELDS) to[key] = from[key];
}

/** FR-066 の mapping 後の最終 v2 topology (L6 §3)。 */
export function finalV2(): Contract {
  const old = pathOnlyV2();
  const contract = pathOnlyV2();
  moveFields(layer(old, "L8"), layer(contract, "L9"));
  moveFields(layer(old, "L9"), layer(contract, "L10"));
  moveFields(layer(old, "L10"), layer(contract, "L11"));
  Object.assign(layer(contract, "L8"), {
    role: "l8_discrepancy_gate",
    pair_layers: ["L4", "L5", "L6"],
    required_artifacts: ["discrepancy_register"],
    evidence_families: ["DISCREPANCY"],
    exit_criteria: "l8_discrepancy_register_ok",
    defect_routing: "fix_implementation_or_backfill_design_or_escalate_design_decision",
    approval_role: "TL/reviewer",
    verification_issue: "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2481",
    governance_artifact:
      "dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md",
    case_id_prefix: "DSR-",
    evidence_manifest: ".ut-tdd/evidence/l8-discrepancy/engine-swap.json",
  });
  const g11 = layer(old, "L11");
  layer(contract, "L12").legacy_obligations = [
    {
      source_gate: "G11",
      source_layer: "L11",
      verification_issue: g11.verification_issue,
      governance_artifact: g11.governance_artifact,
      evidence_manifest: g11.evidence_manifest,
      case_id_prefix: g11.case_id_prefix,
      required_artifacts: g11.required_artifacts,
      evidence_families: g11.evidence_families,
      approval_role: g11.approval_role,
      defect_routing: g11.defect_routing,
    },
  ];
  const [l11Exception, l13Exception] = old.forward_workflow.pair_reciprocity_exception_contracts;
  contract.forward_workflow.pair_reciprocity_exceptions = ["L12", "L13"];
  contract.forward_workflow.pair_reciprocity_exception_contracts = [
    { ...l11Exception, layer: "L12" },
    l13Exception as Layer,
  ];
  return contract;
}

export function g11Of(contract: Contract): Layer {
  return (layer(contract, "L12").legacy_obligations as Layer[])[0] as Layer;
}

import { VMODEL_CONTRACT_SCHEMA_V2 } from "../../../src/vmodel-contract/application/contract-compiler.ts";
