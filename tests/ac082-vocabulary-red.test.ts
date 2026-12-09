import { describe, expect, it } from "vitest";
import {
  findOldLayerVocabulary,
  OLD_VOCAB_ALLOWED_FILES,
  V4_LAYER_ALIASES,
  V31_LAYER_STANDALONE_TERMS,
  V31_LAYER_TERMS,
} from "../src/lint/ac082-vocabulary.ts";
import { TARGET_PLACEMENT_ROWS } from "../src/schema/file-placement-table.ts";
import { lrgOk } from "./support/layer-registry-fixture.ts";

const registry = lrgOk().registry;
const cloneRegistry = () => structuredClone(registry);
const EXPECTED_OLD = {
  L7: ["実装", "implementation"],
  L8: ["結合テスト", "結合", "integration"],
  L9: ["総合テスト", "総合", "system"],
  L10: ["UX 磨き", "UX磨き", "磨き", "UX"],
  L11: ["総合レビュー", "UAT", "trace", "トレース"],
  L12: ["デプロイ", "deploy"],
};
const EXPECTED_ALIASES = {
  L7: ["単体", "unit"],
  L8: ["仕様書", "as-built"],
  L9: ["結合", "integration"],
  L10: ["システム", "system"],
  L11: ["UX"],
  L12: ["受入", "UAT", "acceptance"],
  L13: ["post-deploy"],
  L14: ["operational"],
};
const expectedStandalone = [
  "総合テスト",
  "UX 磨き",
  "UX磨き",
  "総合レビュー",
  "デプロイ + 受入",
  "デプロイ+受入",
];
const expectedTargets = [
  "L7-unit",
  "L9-integration",
  "L10-system",
  "L11-ux",
  "L12-acceptance",
  "L12-acceptance",
  "L13-post-deploy",
  "L14-operational",
  "L8-as-built",
];
const check = (files: { path: string; text: string }[], extra: object = {}) =>
  findOldLayerVocabulary({ registry: cloneRegistry(), files, ...extra });

describe("issue #2419 AC-082 old vocabulary", () => {
  it("U-TPREG-015: matches both frozen tables, standalone terms, slugs, and rejects inconsistent inputs", () => {
    expect(V31_LAYER_TERMS).toEqual(EXPECTED_OLD);
    expect(V4_LAYER_ALIASES).toEqual(EXPECTED_ALIASES);
    expect(V31_LAYER_STANDALONE_TERMS).toEqual(expectedStandalone);
    const result = check([
      { path: "dev/docs/x.md", text: "L8 結合テスト\nL11 受入\nL11 UAT\nL12 受入\nL7 実装" },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.violations.map(({ layer, term }) => [layer, term])).toEqual([
        ["L8", "結合テスト"],
        ["L11", "受入"],
        ["L11", "UAT"],
        ["L7", "実装"],
      ]);
    }
    const targets = TARGET_PLACEMENT_ROWS.filter((row) => /^TPR-03[0-8]$/.test(row.id)).map((row) =>
      row.target.split("/").filter(Boolean).at(-1),
    );
    expect(targets).toEqual(expectedTargets);
    const variants = [
      {
        registry: {
          ...cloneRegistry(),
          layers: cloneRegistry().layers.map((r) =>
            r.layer === "L14" ? { ...r, v31_layers: [...r.v31_layers, "L13"] } : r,
          ),
        },
      },
      { vocabulary: { oldTerms: { ...EXPECTED_OLD, L12: [...EXPECTED_OLD.L12, "受入"] } } },
      { vocabulary: { oldTerms: { ...EXPECTED_OLD, L8: [] } } },
      { vocabulary: { standaloneTerms: [...expectedStandalone, "UX"] } },
      {
        registry: {
          ...cloneRegistry(),
          layers: cloneRegistry().layers.map((r) =>
            r.layer === "L9" ? { ...r, name: "結合試験" } : r,
          ),
        },
      },
    ];
    for (const variant of variants) {
      const invalid = findOldLayerVocabulary({
        registry: cloneRegistry(),
        files: [],
        ...variant,
      } as Parameters<typeof findOldLayerVocabulary>[0]);
      expect(invalid).toMatchObject({ ok: false, code: "vocabulary_invalid" });
      expect("violations" in invalid).toBe(false);
    }
  });

  it("U-TPREG-016 / U-TPREG-017: reports every positive example once and rejects each negative example", () => {
    const positives = [
      "L8 結合テスト",
      "L8-integration-test-design.md",
      "結合テスト (L8)",
      "L9 総合テスト",
      "L9 システムテスト",
      "L9-system-test-design.md",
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
      "L8 の結合",
      "L8（結合）",
      "integration L8",
      "L10: UX",
      "l10 UX 磨き",
    ];
    const pos = check(positives.map((text) => ({ path: "dev/docs/x.md", text })));
    expect(pos.ok).toBe(true);
    if (pos.ok) {
      expect(pos.violations).toHaveLength(positives.length);
      const expectedHits: [string | undefined, string, "paired" | "standalone"][] = [
        ["L8", "結合テスト", "paired"],
        ["L8", "integration", "paired"],
        ["L8", "結合テスト", "paired"],
        ["L9", "総合テスト", "paired"],
        ["L9", "システムテスト", "paired"],
        ["L9", "system", "paired"],
        ["L10", "UX 磨き", "paired"],
        ["L10", "ux", "paired"],
        ["L11", "総合レビュー", "paired"],
        ["L11", "UAT", "paired"],
        ["L11", "trace", "paired"],
        ["L12", "デプロイ", "paired"],
        ["L7", "実装", "paired"],
        [undefined, "UX 磨き", "standalone"],
        [undefined, "総合テスト", "standalone"],
        [undefined, "総合レビュー", "standalone"],
        [undefined, "デプロイ + 受入", "standalone"],
        ["L8", "結合", "paired"],
        ["L8", "結合", "paired"],
        ["L8", "integration", "paired"],
        ["L10", "UX", "paired"],
        [undefined, "UX 磨き", "standalone"],
      ];
      expect(
        pos.violations.map(({ line, column, layer, term, kind }) => [
          line,
          column,
          layer,
          term,
          kind,
        ]),
      ).toEqual(
        expectedHits.map(([layer, term, kind], i) => [
          i + 1,
          positives[i].indexOf(term) + 1,
          layer,
          term,
          kind,
        ]),
      );
      expect(pos.violations.find((h) => h.line === 7)).toMatchObject({
        layer: "L10",
        term: "UX 磨き",
      });
    }
    const negatives = [
      "L7 単体テスト",
      "L8 仕様書作成 (as-built)",
      "L9 結合テスト",
      "L10 システムテスト",
      "L11 UX 検証",
      "L12 受入 (UAT を含む)",
      "L13 デプロイ後検証",
      "L8-as-built/",
      "L9-integration/L9-integration-test-design.md",
      "L10-system/L10-system-test-design.md",
      "L11-ux/L11-ux-validation.md",
      "L12-acceptance/L12-trace-uat.md",
      "L13-post-deploy/",
      "L8-L12",
      "L8〜L12",
      "L10〜L12 の受入",
      "PLAN-L8-001",
      "IT-001",
      "UAT-003",
      "G8",
      "g8-integration",
      "TPR-031",
      "new/l9/",
      "結合テスト",
      "UX",
      "システム",
      "デプロイ",
      "L1-integration",
      "L120 結合",
      "L8/L9 結合テスト",
      "L8 integrations",
      "L10 uxbridge",
      "L8    結合テスト",
    ];
    const neg = check(negatives.map((text) => ({ path: "dev/docs/y.md", text })));
    expect(neg.ok).toBe(true);
    if (neg.ok) expect(neg.violations).toEqual([]);
    const boundary = check([{ path: "dev/docs/y2.md", text: "L8   結合テスト" }]);
    if (boundary.ok)
      expect(boundary.violations).toMatchObject([
        { layer: "L8", term: "結合テスト", kind: "paired", column: 7 },
      ]);
    const postDeployment = check([{ path: "dev/docs/y.md", text: "L12 デプロイ後検証" }]);
    if (postDeployment.ok)
      expect(postDeployment.violations).toMatchObject([
        { layer: "L12", term: "デプロイ", kind: "paired", column: 5 },
      ]);
  });

  it("U-TPREG-018: checks citesV31, allowed files, tables, scope, and stable ordering", () => {
    expect(OLD_VOCAB_ALLOWED_FILES).toEqual([
      "dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md",
      "dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md",
      "dev/docs/design/harness/L6-function-design/target-placement-registry.md",
      "dev/docs/test-design/harness/L7-unit/L7-target-placement-registry-test-design.md",
      "dev/docs/design/harness/L6-function-design/old-vocabulary-boundary.md",
      "dev/docs/test-design/harness/L7-unit/L7-old-vocabulary-boundary-test-design.md",
      "dev/docs/design/harness/L6-function-design/vmodel-layer-registry.md",
      "dev/docs/test-design/harness/L7-unit/L7-vmodel-layer-registry-test-design.md",
    ]);
    const files = [
      { path: "dev/docs/a.md", text: "v3.1 の L8 結合テスト\nV3.1: L10 UX 磨き\n旧 L8 結合テスト" },
      { path: "dev/docs/b.md", text: "L9 総合テスト\nL9 総合テスト" },
      {
        path: "dev/docs/c.md",
        text: "| L8 結合テスト | L9 結合テスト |\n| L8 | 結合テスト |\n| L8 結合テスト",
      },
      { path: "src/x.ts", text: "L8 結合\nL8 結合" },
      { path: "dev/docs/archive/plans/p.md", text: "L8 結合" },
      { path: "docs/governance/candidates/v4-roadmap/migration/t.json", text: "L8 結合" },
      { path: "dev/docs/design/harness/L10-ux/x.md", text: "L8 結合" },
    ];
    const allowed = ["dev/docs/b.md"];
    const a = check(files, {
      allowedFiles: allowed,
      transitional: ["src/", "dev/docs/design/harness/L10-ux/"],
    });
    const b = check([...files].reverse(), {
      allowedFiles: allowed,
      transitional: ["src/", "dev/docs/design/harness/L10-ux/"],
    });
    expect(a).toEqual(b);
    if (a.ok) {
      expect(a.violations).toEqual([
        {
          path: "dev/docs/a.md",
          line: 3,
          column: 6,
          layer: "L8",
          term: "結合テスト",
          kind: "paired",
        },
        {
          path: "dev/docs/c.md",
          line: 1,
          column: 5,
          layer: "L8",
          term: "結合テスト",
          kind: "paired",
        },
        {
          path: "dev/docs/c.md",
          line: 3,
          column: 6,
          layer: "L8",
          term: "結合テスト",
          kind: "paired",
        },
      ]);
      expect(a.allowed).toMatchObject({ v31: 2, allowed_file: 2 });
      expect(a.srcCount).toBe(2);
    }
  });

  it("U-TPREG-019: counts audit/evidence records separately and leaves state in scan scope", () => {
    const result = check([
      { path: "dev/docs/d.md", text: "L8 結合" },
      { path: ".ut-tdd/audit/a.md", text: "L8 結合\nL8 結合" },
      { path: ".ut-tdd/evidence/e.md", text: "L9 総合テスト" },
      { path: ".ut-tdd/state/s.md", text: "L8 結合" },
    ]);
    if (result.ok) {
      expect(result.violations.map(({ path }) => path)).toEqual([
        ".ut-tdd/state/s.md",
        "dev/docs/d.md",
      ]);
      expect(result.recordCount).toBe(3);
      expect(result.srcCount).toBe(0);
    }
    const records = check([
      { path: ".ut-tdd/audit/a.md", text: "L8 結合" },
      { path: ".ut-tdd/evidence/e.md", text: "L8 結合" },
    ]);
    if (records.ok) expect([records.violations, records.recordCount]).toEqual([[], 2]);
  });

  it("U-TPREG-020: reports allowlist/transitional overlaps once without counting them", () => {
    const overlap = "dev/docs/x/allowed.md";
    const clear = "dev/docs/z.md";
    const input = {
      registry: cloneRegistry(),
      transitional: [{ path: "dev/docs/x/" }],
      allowedFiles: [overlap, clear],
      files: [
        { path: overlap, text: "L9 総合テスト\nL9 総合テスト" },
        { path: clear, text: "L9 総合テスト\nL9 総合テスト" },
      ],
    };
    const a = findOldLayerVocabulary(input);
    const b = findOldLayerVocabulary({ ...input, files: [...input.files].reverse() });
    expect(a).toEqual(b);
    if (a.ok) {
      expect(a.violations).toEqual([]);
      expect(a.allowed.allowed_file).toBe(2);
      expect(a.overlaps).toEqual([overlap]);
    }
  });
});
