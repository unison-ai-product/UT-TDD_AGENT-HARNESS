import { describe, expect, it } from "vitest";
import {
  analyzeDesignLanguage,
  type DesignLanguageDoc,
  designLanguageMessages,
} from "../../src/lint/design-language.ts";

function doc(text: string): DesignLanguageDoc {
  return { path: "docs/design/harness/example.md", text };
}

describe("design-language lint", () => {
  it("fails English prose in design documents", () => {
    const result = analyzeDesignLanguage([
      doc("# English Design Heading\n\nThis document explains the product workflow boundary."),
    ]);

    expect(result.ok).toBe(false);
    // 見出しは判定せず、日本語がほとんど無い段落だけを止める (#3088 C-28)。
    expect(result.violations.map((v) => [v.reason, v.line])).toEqual([["english-prose", 3]]);
    expect(designLanguageMessages(result)[0]).toContain("design-language - violation");
  });

  it("allows Japanese prose with technical terms, code fences, and frontmatter", () => {
    const result = analyzeDesignLanguage([
      doc(
        [
          "---",
          "layer: L6",
          "status: confirmed",
          "---",
          "# L6 設計契約",
          "",
          "この doc は CLI / API / PLAN ID を扱う設計契約である。",
          "",
          "```ts",
          "type EnglishIdentifier = { workflowBoundary: string };",
          "```",
        ].join("\n"),
      ),
    ]);

    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it("passes a paragraph that carries Japanese even when a line lists English terms", () => {
    const result = analyzeDesignLanguage([
      doc(
        "# Harness Policy Guard\n\nNode Toolchain Provenance Manifest\nは、導入時の検証に使う記録である。",
      ),
    ]);

    expect(result.violations).toEqual([]);
  });

  it("allows machine-readable Markdown table identifier headers without exempting prose cells", () => {
    const identifiers = analyzeDesignLanguage([
      doc("# 設計\n\n| meta_source_ref | allowed_source_status | source_file_policy | reason |"),
    ]);
    const prose = analyzeDesignLanguage([
      doc("# 設計\n\n| This document explains the product workflow boundary |"),
    ]);

    expect(identifiers.ok).toBe(true);
    expect(prose.violations.map((violation) => violation.reason)).toEqual(["english-prose"]);
  });
});
