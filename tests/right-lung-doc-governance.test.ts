import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  analyzeRightLungDocGovernance,
  loadRightLungDocGovernanceInput,
} from "../src/lint/right-lung-doc-governance.ts";
import { hMoveContractSourceText } from "../src/restructure/hmove-contract-input.ts";
import { loadCompiledRightArmRegistry } from "../src/vmodel-contract/adapters/yaml-contract-loader.ts";
import { VMODEL_CONTRACT_SCHEMA_V1 } from "../src/vmodel-contract/application/contract-compiler.ts";
import { VMODEL_CONTRACT_SCHEMA_V2 } from "../src/vmodel-contract/application/contract-compiler-v2.ts";

const completeDoc = `
## §6 G12-WORKFLOW

test_strategy: risk-based acceptance verification.
test_plan: select AT coverage.
test_conditions: each AT row has acceptance evidence.
coverage_items: AT-* coverage is mapped to FR/AC/NFR.
test_procedures: run mapped checks.
execution_evidence: acceptance evidence manifest records results.
exit_criteria: mandatory acceptance rows pass.
defect_routing: failed AT rows route to L12 correction or Reverse.
verification_design: environment, data reality, measurement, evaluation, and procedure are explicit.

| AT-ID | Condition |
|---|---|
| AT-FR-01-01 | Example |
`;

describe("right-lung doc governance lint", () => {
  it("keeps ordinary contract loading on v1 and creates only an in-memory v2 copy for H_move", () => {
    const bytes = readFileSync("docs/process/vmodel-contract.yaml");
    const moveTableBytes = new TextEncoder().encode(JSON.stringify({ moves: [] }));
    const moveTableDigest = `sha256:${createHash("sha256").update(moveTableBytes).digest("hex")}`;
    const ordinary = hMoveContractSourceText();
    const transitional = hMoveContractSourceText({
      repoRoot: process.cwd(),
      t0Commit: "a".repeat(40),
      moveTableDigest,
      moveTablePath: "fixture.json",
      moveTableBytes,
      hMoveTreeDigest: "c".repeat(40),
      contractPath: "dev/docs/process/vmodel-contract.yaml",
      sourceBytes: bytes,
    });
    expect(ordinary).toBeUndefined();
    expect(YAML.parse(transitional as string)).toMatchObject({
      schema_version: VMODEL_CONTRACT_SCHEMA_V2,
    });
    expect(
      loadCompiledRightArmRegistry(process.cwd(), transitional).obligations.length,
    ).toBeGreaterThan(0);
    expect(new TextDecoder().decode(bytes)).toContain(
      `schema_version: ${VMODEL_CONTRACT_SCHEMA_V1}`,
    );
    expect(() =>
      hMoveContractSourceText({
        repoRoot: process.cwd(),
        t0Commit: "a".repeat(40),
        moveTableDigest,
        moveTablePath: "fixture.json",
        moveTableBytes,
        hMoveTreeDigest: "c".repeat(40),
        contractPath: "dev/docs/process/vmodel-contract.yaml",
        sourceBytes: new TextEncoder().encode("schema_version: 1\nobligations: []\n"),
      }),
    ).toThrow("h_move_contract_schema_not_v1");
    expect(() =>
      hMoveContractSourceText({
        repoRoot: process.cwd(),
        t0Commit: "a".repeat(40),
        moveTableDigest,
        moveTablePath: "fixture.json",
        moveTableBytes,
        hMoveTreeDigest: "c".repeat(40),
        contractPath: "dev/docs/process/vmodel-contract.yaml",
        sourceBytes: new TextEncoder().encode("schema_version: ut-tdd.vmodel-contract/v2\n"),
      }),
    ).toThrow("h_move_contract_schema_not_v1");
  });

  it("U-RLG-001: accepts all right-lung workflow markers and test-case ID family", () => {
    const result = analyzeRightLungDocGovernance({
      docs: [{ layer: "L12", gate: "G12", idPrefix: "AT-", path: "x.md", content: completeDoc }],
    });

    expect(result.ok).toBe(true);
  });

  it("U-RLG-002: fails closed when a right-lung doc lacks the workflow marker set", () => {
    const result = analyzeRightLungDocGovernance({
      docs: [
        { layer: "L12", gate: "G12", idPrefix: "AT-", path: "x.md", content: "test_strategy only" },
      ],
    });

    expect(result.ok).toBe(false);
    expect(result.violations[0]?.missing).toContain("G12-WORKFLOW");
    expect(result.violations[0]?.missing).toContain("defect_routing");
  });

  it("U-RLG-002: fails closed when a right-lung doc lacks its layer test-case id family", () => {
    const result = analyzeRightLungDocGovernance({
      docs: [
        {
          layer: "L12",
          gate: "G12",
          idPrefix: "AT-",
          path: "x.md",
          content: completeDoc.replaceAll("AT-", "BT-"),
        },
      ],
    });

    expect(result.ok).toBe(false);
    expect(result.violations[0]?.missing).toContain("test_case_id_family:AT-");
  });

  it("U-RLG-003: keeps the live repository right-lung docs green", () => {
    const input = loadRightLungDocGovernanceInput(process.cwd());
    const result = analyzeRightLungDocGovernance(input);

    expect(result.ok).toBe(true);
    expect(result.checked).toBe(7);
    expect(input.docs.map((doc) => doc.layer)).toEqual([
      "L8",
      "L9",
      "L10",
      "L11",
      "L12",
      "L13",
      "L14",
    ]);
  });

  it("U-RLG-004: rejects marker words that appear only in prose or a code sample", () => {
    const proseOnly = `G11-WORKFLOW test_strategy test_plan test_conditions coverage_items
test_procedures execution_evidence exit_criteria defect_routing verification_design UAT-X`;
    const result = analyzeRightLungDocGovernance({
      docs: [{ layer: "L11", gate: "G11", idPrefix: "UAT-", path: "x.md", content: proseOnly }],
    });

    expect(result.ok).toBe(false);
    expect(result.violations[0]?.missing).toContain("G11-WORKFLOW");
    expect(result.violations[0]?.missing).toContain("test_strategy");
    expect(result.violations[0]?.missing).toContain("test_case_id_family:UAT-");
  });
});
