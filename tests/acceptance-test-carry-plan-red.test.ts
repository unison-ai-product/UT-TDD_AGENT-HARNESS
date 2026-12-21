/**
 * issue #2470 Red tests (release 計画・事前検査・実行 (AC-078 c,d))。
 * 契約: docs/design/harness/L6-function-design/acceptance-test-carry.md (§関数契約)
 * test-design: docs/test-design/harness/L7-acceptance-test-carry-test-design.md。
 * 実装 (Green) の PR で `it.fails` を `it` に戻す。共通 fixture は support/acceptance-test-carry-fixtures.ts。
 */
import { describe, expect, it } from "vitest";
import {
  call,
  declaration,
  headBaseline,
  L12_MAIN,
  loadModule,
  MODULE_PATH,
  type Obj,
} from "./support/acceptance-test-carry-fixtures.ts";
import { moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";

describe("Issue #2470 Red: release 計画・事前検査・実行 (AC-078 c,d)", () => {
  it("precondition: 実装の module は、在るなら読み込める", async () => {
    expect(["absent", "loaded"]).toContain(await moduleLoadState(MODULE_PATH, loadModule));
  });

  it.fails("CANDIDATE-U-ATCARRY-005 (AC-078 c): 宣言 path が base-to-head の変更 path と交わる完全有効 AT は理由つき required、同じ入力は同じ結果", async () => {
    const plan = {
      currentBase: "base-1",
      candidateHead: "head-1",
      changedPaths: ["src/github/acceptance-test-carry.ts"],
      declarations: [declaration("AT-C1")],
      priorAccepted: null,
    };
    const graph = {
      head: "head-1",
      edges: [{ atId: "AT-C1", path: "src/github/acceptance-test-carry.ts" }],
    };
    const a = await call("deriveAcceptanceRunPlan", plan, graph);
    const b = await call("deriveAcceptanceRunPlan", plan, graph);
    expect(b).toEqual(a);
    expect(a.dispositions).toContainEqual(
      expect.objectContaining({
        atId: "AT-C1",
        disposition: "required",
        reason: expect.stringContaining("path"),
      }),
    );
  });

  it.fails("CANDIDATE-U-ATCARRY-006 (AC-078 c): 変更集合と交わらず、exact prior_accepted_head の PASS と全依存 fingerprint が一致する AT だけ carry", async () => {
    const plan = {
      currentBase: "base-2",
      candidateHead: "head-2",
      changedPaths: ["docs/unrelated.md"],
      declarations: [declaration("AT-C2")],
      priorAccepted: {
        head: "head-1",
        declarationDigest: "sha256:decl-1",
        dependencyFingerprints: { "src/github/acceptance-test-carry.ts": "sha256:dep-1" },
        inputFingerprint: "sha256:in-1",
        environmentFingerprint: "sha256:env-1",
        result: "PASS",
        binding: "strong",
      },
      candidateFingerprints: {
        dependencyFingerprints: { "src/github/acceptance-test-carry.ts": "sha256:dep-1" },
        inputFingerprint: "sha256:in-1",
        environmentFingerprint: "sha256:env-1",
        declarationDigest: "sha256:decl-1",
      },
    };
    const graph = { head: "head-2", edges: [] };
    const out = await call("deriveAcceptanceRunPlan", plan, graph);
    expect(out.dispositions).toContainEqual(
      expect.objectContaining({ atId: "AT-C2", disposition: "carry" }),
    );
    expect(out.executorCalls).toBe(0);
  });

  it.fails("CANDIDATE-U-ATCARRY-007 (AC-078 c): PASS-WEAK・古い prior head・証跡欠落・別 digest/fingerprint・範囲不明のいずれでも carry しない", async () => {
    const base = {
      currentBase: "base-2",
      candidateHead: "head-2",
      changedPaths: ["docs/unrelated.md"],
      declarations: [declaration("AT-C7")],
      priorAccepted: {
        head: "head-1",
        declarationDigest: "sha256:decl-1",
        dependencyFingerprints: { "src/github/acceptance-test-carry.ts": "sha256:dep-1" },
        inputFingerprint: "sha256:in-1",
        environmentFingerprint: "sha256:env-1",
        result: "PASS",
        binding: "strong",
      },
      candidateFingerprints: {
        dependencyFingerprints: { "src/github/acceptance-test-carry.ts": "sha256:dep-1" },
        inputFingerprint: "sha256:in-1",
        environmentFingerprint: "sha256:env-1",
        declarationDigest: "sha256:decl-1",
      },
    };
    const variants: Obj[] = [
      { priorAccepted: { ...base.priorAccepted, result: "PASS-WEAK", binding: "weak" } },
      { priorAccepted: { ...base.priorAccepted, head: "head-0" } },
      { priorAccepted: undefined },
      {
        candidateFingerprints: { ...base.candidateFingerprints, declarationDigest: "sha256:other" },
      },
      {
        candidateFingerprints: { ...base.candidateFingerprints, inputFingerprint: "sha256:other" },
      },
      {
        candidateFingerprints: {
          ...base.candidateFingerprints,
          environmentFingerprint: "sha256:other",
        },
      },
      { candidateFingerprints: { ...base.candidateFingerprints, dependencyFingerprints: {} } },
      { currentBase: undefined },
      { changedPaths: undefined },
    ];
    for (const variant of variants) {
      const out = await call(
        "deriveAcceptanceRunPlan",
        { ...base, ...variant },
        { head: "head-2", edges: [] },
      );
      expect(out.dispositions).not.toContainEqual(
        expect.objectContaining({ atId: "AT-C7", disposition: "carry" }),
      );
    }
  });

  it.fails("CANDIDATE-U-ATCARRY-008 (AC-078 c): dependency_completeness unknown は宣言欠落と別の finding で carry 不可。非正規 path は別に invalid", async () => {
    const unknown = declaration("AT-D1", { dependency_completeness: "unknown" });
    const badPath = declaration("AT-D2", { dependency_paths: ["../outside.ts"] });
    const reader = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-D1", "AT-D2"], rows: [unknown, badPath] },
      headBaseline,
      { expected_ats: ["AT-D1", "AT-D2"], executed_ats: [] },
    );
    const findings = reader.findings as Obj[];
    expect(findings).toContainEqual(
      expect.objectContaining({ atId: "AT-D1", code: "dependency_unknown" }),
    );
    expect(findings).not.toContainEqual(
      expect.objectContaining({ atId: "AT-D1", code: "missing_declaration" }),
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ atId: "AT-D2", code: "invalid_path" }),
    );
    const plan = await call(
      "deriveAcceptanceRunPlan",
      {
        currentBase: "b",
        candidateHead: "h",
        changedPaths: [],
        declarations: [unknown],
        priorAccepted: null,
      },
      { head: "h", edges: [] },
    );
    expect(plan.dispositions).not.toContainEqual(
      expect.objectContaining({ atId: "AT-D1", disposition: "carry" }),
    );
  });

  it.fails("CANDIDATE-U-ATCARRY-009 (AC-078 d): 宣言前提が欠落・不適合・未知のとき理由つき blocked、executor は 0 回、同じ観測に同じ結果", async () => {
    const at = declaration("AT-P1", { environment: { os: "linux", tools: ["jq>=1.7"] } });
    const calls: string[] = [];
    const executors = { "unit-test": (id: string) => calls.push(id) };
    const observations = [[{ key: "os", value: "windows" }], [{ key: "jq", value: "unknown" }], []];
    for (const observed of observations) {
      const first = await call("preflightAcceptanceEnvironment", at, observed);
      const second = await call("preflightAcceptanceEnvironment", at, observed);
      expect(second).toEqual(first);
      expect(first.status).toBe("blocked");
      expect(first.reasons).not.toHaveLength(0);
      await call(
        "executeAcceptancePlan",
        { dispositions: [{ atId: "AT-P1", disposition: "required" }], findings: [] },
        { "AT-P1": first },
        executors,
        [at],
      );
    }
    expect(calls).toEqual([]);
  });

  it.fails("CANDIDATE-U-ATCARRY-010 (AC-078 d): 登録済み実行種別と全前提が揃う必須 AT だけを executor へ渡す", async () => {
    const calls: string[] = [];
    const executors = { "unit-test": (id: string) => calls.push(id) };
    const plan = {
      dispositions: [
        { atId: "AT-E1", disposition: "required" },
        { atId: "AT-E2", disposition: "carry" },
        { atId: "AT-E3", disposition: "not_applicable" },
      ],
      findings: [],
    };
    const preflight = {
      "AT-E1": { status: "ready" },
      "AT-E2": { status: "ready" },
      "AT-E3": { status: "ready" },
    };
    const declarations = [declaration("AT-E1"), declaration("AT-E2"), declaration("AT-E3")];
    const out = await call("executeAcceptancePlan", plan, preflight, executors, declarations);
    expect(calls).toEqual(["AT-E1"]);
    expect(out.complete).toBe(true);
  });

  it.fails("CANDIDATE-U-ATCARRY-011 (AC-078 d): 新 credential・権限昇格・tool download・runtime 代替を要する前提は理由つき blocked。導入や fallback をしない", async () => {
    const needs = [
      { key: "credential", value: "missing" },
      { key: "permission", value: "elevation-required" },
      { key: "tool-download", value: "required" },
      { key: "fallback-runtime", value: "python" },
    ];
    const at = declaration("AT-X1", { environment: { requires: needs.map((n) => n.key) } });
    const out = await call("preflightAcceptanceEnvironment", at, needs);
    expect(out.status).toBe("blocked");
    for (const need of needs) {
      expect(out.reasons).toContainEqual(expect.objectContaining({ key: need.key }));
    }
    expect(out.sideEffects).toEqual([]);
  });

  it.fails("CANDIDATE-U-ATCARRY-012 (AC-078 a,c,d): legacy・有効 carry 対象・前提欠落の必須 AT を同時に渡すと、3 件を個別に分類して報告する", async () => {
    const legacy = { path: L12_MAIN, id: "AT-S1", digest: "sha256:old", text: "| **AT-S1** |" };
    const carryAt = declaration("AT-S2");
    const requiredAt = declaration("AT-S3", { environment: { requires: ["credential"] } });
    const reader = await call(
      "readAcceptanceSource",
      { declaredAtIds: ["AT-S1"], rows: [legacy] },
      headBaseline,
      {
        expected_ats: ["AT-S1"],
        executed_ats: [],
      },
    );
    expect(reader.findings).toContainEqual(
      expect.objectContaining({ atId: "AT-S1", code: "legacy_unclassified" }),
    );
    const pre = await call("preflightAcceptanceEnvironment", requiredAt, [
      { key: "credential", value: "missing" },
    ]);
    expect(pre.status).toBe("blocked");
    const out = await call(
      "deriveAcceptanceRunPlan",
      {
        currentBase: "b",
        candidateHead: "h",
        changedPaths: [],
        declarations: [carryAt, requiredAt],
        priorAccepted: null,
      },
      { head: "h", edges: [] },
    );
    expect(out.dispositions).toContainEqual(
      expect.objectContaining({ atId: "AT-S2", disposition: "carry" }),
    );
    expect(out.dispositions).toContainEqual(
      expect.objectContaining({ atId: "AT-S3", disposition: "required" }),
    );
  });

  it.fails("CANDIDATE-U-ATCARRY-013 (AC-078 c,d): mandatory_when が不成立の有効 AT は not_applicable、executor 0 回、carry にも数えず、他の判定を妨げない", async () => {
    const off = declaration("AT-N1", { mandatory_when: { release: "0.4.0" } });
    const on = declaration("AT-N2");
    const out = await call(
      "deriveAcceptanceRunPlan",
      {
        currentBase: "b",
        candidateHead: "h",
        changedPaths: [],
        declarations: [off, on],
        priorAccepted: null,
        release: "1.0.0",
      },
      { head: "h", edges: [] },
    );
    expect(out.dispositions).toContainEqual(
      expect.objectContaining({ atId: "AT-N1", disposition: "not_applicable" }),
    );
    expect(out.dispositions).toContainEqual(
      expect.objectContaining({ atId: "AT-N2", disposition: "required" }),
    );
    expect(out.carriedAtIds).not.toContain("AT-N1");
    expect(out.executorCalls).toBe(0);
  });
});
