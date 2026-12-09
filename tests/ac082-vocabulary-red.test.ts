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
});
