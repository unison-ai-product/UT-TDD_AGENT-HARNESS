/**
 * issue #2470 Red tests (reader / 文書抽出 (AC-078 a,c))。
 * 契約: docs/design/harness/L6-function-design/acceptance-test-carry.md (§関数契約)
 * test-design: docs/test-design/harness/L7-acceptance-test-carry-test-design.md。
 * 実装 (Green) の PR で `it.fails` を `it` に戻す。共通 fixture は support/acceptance-test-carry-fixtures.ts。
 */
import { describe, expect, it } from "vitest";
import {
  call,
  declaration,
  headBaseline,
  L12_CONSUMER,
  L12_MAIN,
  L12_PACK,
  loadModule,
  MODULE_PATH,
  type Obj,
} from "./support/acceptance-test-carry-fixtures.ts";
import { moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";

describe("Issue #2470 Red: reader / 文書抽出 (AC-078 a,c)", () => {
  it("precondition: 実装の module は、在るなら読み込める", async () => {
    expect(["absent", "loaded"]).toContain(await moduleLoadState(MODULE_PATH, loadModule));
  });

  it.fails("CANDIDATE-U-ATCARRY-001 (AC-078 a): 必須項目の欠落・未知の実行種別・未解決の要件IDを行ごとに全件返す", async () => {
    const required = [
      "requirements",
      "dependency_paths",
      "execution_kind",
      "environment",
      "input_contract",
      "mandatory_when",
      "acceptance_conditions",
    ];
    const rows = required.map((field) => {
      const row = declaration("AT-R2");
      delete row[field];
      return row;
    });
    rows.push(declaration("AT-R3", { execution_kind: "unknown-kind" }));
    rows.push(declaration("AT-R4", { requirements: ["UTV4-FR-999"] }));
    const first = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-R2"], rows },
      headBaseline,
      {
        expected_ats: ["AT-R2", "AT-R3", "AT-R4"],
        executed_ats: [],
      },
    );
    const again = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-R2"], rows },
      headBaseline,
      {
        expected_ats: ["AT-R2", "AT-R3", "AT-R4"],
        executed_ats: [],
      },
    );
    expect(first.findings).toEqual(again.findings);
    const findings = first.findings as Obj[];
    for (const field of required) {
      expect(findings).toContainEqual(
        expect.objectContaining({ atId: "AT-R2", code: "missing_field", field }),
      );
    }
    expect(findings).toContainEqual(
      expect.objectContaining({ atId: "AT-R3", code: "unknown_execution_kind" }),
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ atId: "AT-R4", code: "unresolved_requirement" }),
    );
  });

  it.fails("CANDIDATE-U-ATCARRY-002 (AC-078 a,c): legacy 行を個別に legacy_unclassified として deny し、新宣言は 1 回だけ現れる", async () => {
    const docs = [L12_MAIN, L12_CONSUMER, L12_PACK].map((path) => ({
      path,
      text: "| **AT-L1** |\n",
    }));
    const inventory = await call(
      "classifyAcceptanceSource",
      docs.map((d) => ({ ...d, graphIds: [] })),
    );
    const result = await call("readAcceptanceSource", inventory, headBaseline, {
      expected_ats: ["AT-L1", "AT-NEW-1"],
      executed_ats: ["AT-NEW-1"],
    });
    const legacy = (result.findings as Obj[]).filter((f) => f.code === "legacy_unclassified");
    expect(legacy.map((f) => f.atId)).toEqual(["AT-L1"]);
    expect(legacy[0]).toHaveProperty("reason");
    expect((result.declaredAtIds as string[]).filter((id) => id === "AT-NEW-1")).toHaveLength(1);
    expect(result.acceptedAtIds).not.toContain("AT-L1");
  });

  it.fails("CANDIDATE-U-ATCARRY-003 (AC-078 a): 基準 tree の行 digest に一致する歴史行は legacy として可視、digest が変わった同 ID 行は無効", async () => {
    const historic = {
      path: L12_MAIN,
      id: "AT-R1",
      digest: "sha256:r1-baseline",
      text: "| **AT-R1** | old |",
    };
    const changed = {
      path: L12_MAIN,
      id: "AT-R1",
      digest: "sha256:r1-edited",
      text: "| **AT-R1** | incomplete |",
    };
    const visible = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-R1"], rows: [historic] },
      headBaseline,
      {
        expected_ats: ["AT-R1"],
        executed_ats: [],
      },
    );
    expect(visible.findings).toContainEqual(
      expect.objectContaining({ atId: "AT-R1", code: "legacy_unclassified" }),
    );
    const edited = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-R1"], rows: [changed] },
      headBaseline,
      {
        expected_ats: ["AT-R1"],
        executed_ats: [],
      },
    );
    expect(edited.findings).toContainEqual(
      expect.objectContaining({ atId: "AT-R1", code: "invalid_declaration_row" }),
    );
    expect(edited.acceptedAtIds).not.toContain("AT-R1");
  });

  it.fails("CANDIDATE-U-ATCARRY-004 (AC-078 c): 3 つの L12 正本のうち 1 文書が無いと source_document_missing を宣言 ID 別に出し、complete にしない", async () => {
    const docs = [L12_MAIN, L12_PACK].map((path) => ({
      path,
      text: "| **AT-M1** |\n",
      graphIds: [],
    }));
    const inventory = await call("classifyAcceptanceSource", docs);
    const result = await call("readAcceptanceSource", inventory, headBaseline, {
      expected_ats: ["AT-M1"],
      executed_ats: ["AT-M1"],
    });
    expect(result.complete).toBe(false);
    expect(result.findings).toContainEqual(
      expect.objectContaining({ code: "source_document_missing", documentPath: L12_CONSUMER }),
    );
    const empty = await call("classifyAcceptanceSource", [
      { path: L12_MAIN, text: "本文のみ", graphIds: [] },
    ]);
    expect((empty.declaredAtIds as unknown[]).length).toBeGreaterThan(0);
  });

  it.fails("CANDIDATE-U-ATCARRY-014 (AC-078 c): 基準 tree の宣言行が消えたら baseline_declaration_missing を ID と文書 path つきで返し、release を incomplete にする", async () => {
    const out = await call("readAcceptanceSource", { declaredAtIds: [], rows: [] }, headBaseline, {
      expected_ats: [],
      executed_ats: [],
    });
    expect(out.findings).toContainEqual(
      expect.objectContaining({
        code: "baseline_declaration_missing",
        atId: "AT-R1",
        documentPath: L12_MAIN,
      }),
    );
    expect(out.findings).not.toContainEqual(
      expect.objectContaining({ atId: "AT-R1", code: "legacy_unclassified" }),
    );
    expect(out.complete).toBe(false);
  });

  it.fails("CANDIDATE-U-ATCARRY-015 (AC-078 c): 有効宣言 ID の重複と必須セルの破損を別の finding にし、どちらも ID を残す", async () => {
    const dup = [declaration("AT-U1"), declaration("AT-U1")];
    const broken = [declaration("AT-U2", { execution_kind: "" })];
    const d = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-U1", "AT-U1"], rows: dup },
      headBaseline,
      {
        expected_ats: ["AT-U1"],
        executed_ats: [],
      },
    );
    expect(d.findings).toContainEqual(
      expect.objectContaining({ atId: "AT-U1", code: "duplicate_declaration_id" }),
    );
    const b = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-U2"], rows: broken },
      headBaseline,
      {
        expected_ats: ["AT-U2"],
        executed_ats: [],
      },
    );
    expect(b.findings).toContainEqual(
      expect.objectContaining({ atId: "AT-U2", code: "invalid_declaration_row" }),
    );
    expect(b.findings).not.toContainEqual(
      expect.objectContaining({ code: "duplicate_declaration_id" }),
    );
  });

  it.fails("CANDIDATE-U-ATCARRY-016 (AC-078 c): 宣言集合との期待 ID 差分を acceptance_ci_mismatch で示し、空の CI 記録は別ケースの finding にする", async () => {
    const rows = [declaration("AT-M1"), declaration("AT-M2")];
    const diff = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-M1", "AT-M2"], rows },
      headBaseline,
      {
        expected_ats: ["AT-M1", "AT-M9"],
        executed_ats: ["AT-M1"],
      },
    );
    expect(diff.findings).toContainEqual(
      expect.objectContaining({
        code: "acceptance_ci_mismatch",
        missing: ["AT-M2"],
        extra: ["AT-M9"],
      }),
    );
    const empty = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-M1", "AT-M2"], rows },
      headBaseline,
      {
        expected_ats: [],
        executed_ats: [],
      },
    );
    expect(empty.findings).toContainEqual(
      expect.objectContaining({ code: "acceptance_ci_mismatch" }),
    );
    expect(empty.complete).toBe(false);
  });

  it.fails("CANDIDATE-U-ATCARRY-017 (AC-078 c): 本文の AT 参照・例・AT-NFR/AT-ENGINE/AT-CANARY-UPGRADE-007 は宣言に数えず、宣言 127 件の母集団を崩さない", async () => {
    const body = [
      "| **AT-R1** | 宣言 |",
      "本文で AT-ID と AT-NFR-01 と AT-ENGINE-02 と AT-CANARY-UPGRADE-007 を参照する。",
      "例: `AT-CANARY-UPGRADE-007` は前回の例。",
    ].join("\n");
    const out = await call("classifyAcceptanceSource", [
      { path: L12_MAIN, text: body, graphIds: ["AT-R1", "AT-NFR-01"] },
    ]);
    expect(out.declaredAtIds).toEqual(["AT-R1"]);
    expect(out.referenceIds).toEqual(
      expect.arrayContaining(["AT-NFR-01", "AT-ENGINE-02", "AT-CANARY-UPGRADE-007"]),
    );
    expect(out.referenceIds).not.toContain("AT-ID");
  });

  it.fails("CANDIDATE-U-ATCARRY-018 (AC-078 c): 宣言位置の不正・壊れた ID は unresolved に残し、本文参照と混ぜない。正しい consumer checklist の新 ID は宣言候補にする", async () => {
    const consumer = [
      "| `AT-CANARY-UPGRADE-` | 壊れたID |",
      "| `AT-CANARY-UPGRADE-008` | 正しい宣言 |",
      "## 未検証の確認",
      "- `AT-CANARY-UPGRADE-008` (対象: consumer) 確認",
      "- `AT-CANARY-UPGRADE-009` 宣言位置らしいが形式不正",
      "本文: AT-CANARY-UPGRADE-010 を参照",
    ].join("\n");
    const out = await call("classifyAcceptanceSource", [
      { path: L12_CONSUMER, text: consumer, graphIds: ["AT-CANARY-UPGRADE-010"] },
    ]);
    expect(out.declaredAtIds).toContain("AT-CANARY-UPGRADE-008");
    expect(out.unresolvedAtIds).toEqual(expect.arrayContaining(["AT-CANARY-UPGRADE-009"]));
    expect(out.declaredAtIds).not.toContain("AT-CANARY-UPGRADE-010");
    expect(out.referenceIds).toContain("AT-CANARY-UPGRADE-010");
  });
});
