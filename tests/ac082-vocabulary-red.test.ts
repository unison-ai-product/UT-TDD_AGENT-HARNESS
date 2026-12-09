import { describe, expect, it } from "vitest";
import {
  findOldLayerVocabulary,
  OLD_VOCAB_ALLOWED_FILES,
  V4_LAYER_ALIASES,
  V31_LAYER_TERMS,
} from "../src/lint/ac082-vocabulary.ts";
import { lrgOk } from "./support/layer-registry-fixture.ts";

const registry = lrgOk().registry;

describe("issue #2419 AC-082 old vocabulary", () => {
  it("U-TPREG-015: keeps the frozen vocabulary values and derives renamed layers from the registry", () => {
    expect(V31_LAYER_TERMS).toEqual({
      L7: ["実装", "implementation"],
      L8: ["結合テスト", "結合", "integration"],
      L9: ["総合テスト", "総合", "system"],
      L10: ["UX 磨き", "UX磨き", "磨き", "UX"],
      L11: ["総合レビュー", "UAT", "trace", "トレース"],
      L12: ["デプロイ", "deploy"],
    });
    expect(V4_LAYER_ALIASES.L9).toEqual(["結合", "integration"]);
    expect(OLD_VOCAB_ALLOWED_FILES).toContain(
      "dev/docs/design/harness/L6-function-design/old-vocabulary-boundary.md",
    );
    expect(OLD_VOCAB_ALLOWED_FILES).toContain(
      "dev/docs/test-design/harness/L7-unit/L7-old-vocabulary-boundary-test-design.md",
    );
    expect(OLD_VOCAB_ALLOWED_FILES).toContain(
      "dev/docs/test-design/harness/L7-unit/L7-target-placement-registry-test-design.md",
    );
    const result = findOldLayerVocabulary({
      registry,
      files: [{ path: "dev/docs/a.md", text: "L8 as-built\nL8 結合テスト\nL11 受入\nL12 受入" }],
    });
    expect(result.ok).toBe(true);
    expect(result.violations?.map(({ layer, term }) => [layer, term])).toEqual([
      ["L8", "結合テスト"],
      ["L11", "受入"],
    ]);
  });

  it("U-TPREG-016/017: applies token, pair, word-boundary, and delimiter boundaries", () => {
    const input = [
      "L8 結合テスト",
      "L8-integration-test-design.md",
      "結合テスト (L8)",
      "L9 総合テスト",
      "L9 システムテスト",
      "L10 UX 磨き",
      "L10-ux-validation.md",
      "L11 総合レビュー",
      "L11 UAT",
      "L11-trace-uat.md",
      "L12 デプロイ",
      "L7 実装",
      "UX 磨き",
      "総合テスト",
      "総合レビュー",
      "デプロイ + 受入",
      "L8 integrations",
      "L10 uxbridge",
      "L8    結合テスト",
      "L8   結合テスト",
      "PLAN-L8-001",
      "L8-L12",
      "L8〜L12",
      "L8/L9 結合テスト",
      "L9 結合テスト",
    ].join("\n");
    const result = findOldLayerVocabulary({
      registry,
      files: [{ path: "dev/docs/x.md", text: input }],
    });
    expect(
      result.violations?.filter(({ term }) => term === "結合テスト").map(({ line }) => line),
    ).toEqual([1, 3, 20]);
    expect(
      result.violations?.filter(({ term }) => term === "デプロイ").map(({ line }) => line),
    ).toEqual([11]);
    expect(result.violations?.some(({ term }) => term === "integration")).toBe(true);
    expect(
      result.violations?.some(({ term }) => term === "integrations" || term === "uxbridge"),
    ).toBe(false);
  });

  it("U-TPREG-018: gives scope exclusions precedence over allowed files and reports duplicates non-fatally", () => {
    const excluded = OLD_VOCAB_ALLOWED_FILES[0];
    const result = findOldLayerVocabulary({
      registry,
      transitional: ["dev/docs/", "src/"],
      allowedFiles: [excluded],
      files: [
        { path: excluded, text: "L9 総合テスト" },
        { path: "dev/docs/current.md", text: "L8 結合\nL8 結合" },
        { path: "dev/docs/archive/plans/p.md", text: "L8 結合" },
        { path: "dev/docs/governance/candidates/v4-roadmap/migration/table.md", text: "L8 結合" },
        { path: "src/x.ts", text: "L8 結合\nL8 結合" },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.allowed).toEqual({ v31: 0, allowed_file: 0, duplicate_exclusion: [excluded] });
    expect(result.violations).toEqual([]);
    expect(result.srcCount).toBe(2);
  });

  it("resolves an old path through the frozen move alias before applying the target-tree scope", () => {
    const result = findOldLayerVocabulary({
      registry,
      pathAliases: [{ from: "docs/design/", to: "dev/docs/design/" }],
      files: [{ path: "docs/design/current.md", text: "L8 結合テスト" }],
    });
    expect(result.violations).toEqual([
      {
        path: "dev/docs/design/current.md",
        line: 1,
        column: 4,
        layer: "L8",
        term: "結合テスト",
        kind: "paired",
      },
    ]);
  });

  it("keeps migration evidence excluded after path aliasing and reports audit, evidence, and src separately", () => {
    const result = findOldLayerVocabulary({
      registry,
      pathAliases: [
        {
          from: "docs/governance/",
          to: "dev/docs/governance/",
        },
      ],
      files: [
        {
          path: "docs/governance/candidates/v4-roadmap/migration/table.json",
          text: "L8 結合",
        },
        { path: ".ut-tdd/audit/run.md", text: "L8 結合" },
        { path: ".ut-tdd/evidence/run.md", text: "L8 結合" },
        { path: "src/process.ts", text: "L8 結合" },
        { path: "dev/docs/current.md", text: "L8 結合" },
      ],
    });

    expect(result.ok).toBe(true);
    expect(result.violations?.map(({ path }) => path)).toEqual(["dev/docs/current.md"]);
    expect(result.auditCount).toBe(1);
    expect(result.evidenceCount).toBe(1);
    expect(result.srcCount).toBe(1);
  });

  it("U-TPREG-019: separates audit and evidence record counts while scanning placed state", () => {
    const result = findOldLayerVocabulary({
      registry,
      files: [
        { path: "dev/docs/d.md", text: "L8 結合" },
        { path: ".ut-tdd/audit/a.md", text: "L8 結合\nL8 結合" },
        { path: ".ut-tdd/evidence/e.md", text: "L9 総合テスト" },
        { path: ".ut-tdd/state/raw.md", text: "L8 結合" },
        { path: "dev/.ut-tdd/state/placed.md", text: "L8 結合" },
      ],
    });

    expect(result.violations?.map(({ path }) => path)).toEqual([
      "dev/.ut-tdd/state/placed.md",
      "dev/docs/d.md",
    ]);
    expect(result.recordCount).toBe(3);
    expect(result.auditCount).toBe(2);
    expect(result.evidenceCount).toBe(1);
    expect(result.srcCount).toBe(0);
  });

  it("U-TPREG-020: reports allowlist and transitional overlaps without counting them", () => {
    const overlap = "dev/docs/x/allowed.md";
    const clear = "dev/docs/z.md";
    const result = findOldLayerVocabulary({
      registry,
      transitional: [{ path: "dev/docs/x/" }],
      allowedFiles: [overlap, clear],
      files: [
        { path: overlap, text: "L9 総合テスト\nL9 総合テスト" },
        { path: clear, text: "L9 総合テスト\nL9 総合テスト" },
      ],
    });

    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.allowed?.allowed_file).toBe(2);
    expect(result.overlaps).toEqual([overlap]);
    expect(result.allowed?.duplicate_exclusion).toEqual([overlap]);
  });
});
