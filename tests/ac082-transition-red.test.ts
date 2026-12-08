import { describe, expect, it } from "vitest";

type TrackedFile = { path: string; content: string };
type LegacyTerm = { id: string; text: string };
type Ac082Scan = {
  vmodelTemplatePaths: string[];
  l6TemplatePaths: string[];
  currentReferences: { path: string; termId: string; line: number }[];
  srcReferences: { path: string; termId: string; line: number }[];
};

async function analyze(files: TrackedFile[], terms: LegacyTerm[] = []): Promise<Ac082Scan> {
  const specifier = "../src/lint/ac082-transition.ts";
  const module = (await import(/* @vite-ignore */ specifier)) as {
    analyzeAc082: (input: {
      trackedFiles: readonly TrackedFile[];
      legacyTerms: readonly LegacyTerm[];
    }) => Ac082Scan;
  };
  expect(typeof module.analyzeAc082).toBe("function");
  return module.analyzeAc082({ trackedFiles: files, legacyTerms: terms });
}

describe("issue #2419 AC-082 transition scan Red candidates", () => {
  it("U-A082-001: reports every tracked file still under docs/templates/vmodel", async () => {
    const result = await analyze([
      { path: "docs/templates/vmodel/L6-function-spec.md", content: "template" },
      { path: "docs/templates/vmodel/optional/guide.md", content: "guide" },
      { path: "docs/templates/design/L6-function-spec-template.md", content: "template" },
      { path: "docs/templates/vmodel-unrelated/keep.md", content: "keep" },
    ]);

    expect(result.vmodelTemplatePaths).toEqual([
      "docs/templates/vmodel/L6-function-spec.md",
      "docs/templates/vmodel/optional/guide.md",
    ]);
  });

  it("U-A082-002: has no vmodel paths when the tracked tree has none", async () => {
    const result = await analyze([
      { path: "product/parts/templates/design/L6-function-spec.md", content: "template" },
      { path: "dev/docs/governance/README.md", content: "docs" },
    ]);

    expect(result.vmodelTemplatePaths).toEqual([]);
  });

  it("U-A082-003: counts both known L6 source candidates before preprocessing", async () => {
    const result = await analyze([
      { path: "docs/templates/design/L6-function-spec-template.md", content: "design" },
      { path: "docs/templates/vmodel/L6-function-spec.md", content: "vmodel" },
    ]);

    expect(result.l6TemplatePaths).toEqual([
      "docs/templates/design/L6-function-spec-template.md",
      "docs/templates/vmodel/L6-function-spec.md",
    ]);
  });

  it("U-A082-004: accepts either known L6 candidate as the single retained target", async () => {
    for (const name of ["L6-function-spec-template.md", "L6-function-spec.md"]) {
      const path = `product/parts/templates/design/${name}`;
      const result = await analyze([{ path, content: "retained template" }]);
      expect(result.l6TemplatePaths).toEqual([path]);
    }
  });

  it("U-A082-005: scans supplied legacy terms in product/dev and reports src separately", async () => {
    const files = [
      { path: "product/engine/notes.md", content: "旧語: L9 総合テスト\n" },
      { path: "dev/docs/notes.md", content: "L9 総合テスト\n" },
      { path: "src/workflow.ts", content: "L9 総合テスト\n" },
      { path: "dev/docs/archive/old.md", content: "L9 総合テスト\n" },
      {
        path: "docs/governance/candidates/v4-roadmap/migration/table.md",
        content: "L9 総合テスト\n",
      },
    ];
    const result = await analyze(files, [{ id: "old-l9-name", text: "L9 総合テスト" }]);

    expect(result.currentReferences).toEqual([
      { path: "dev/docs/notes.md", termId: "old-l9-name", line: 1 },
      { path: "product/engine/notes.md", termId: "old-l9-name", line: 1 },
    ]);
    expect(result.srcReferences).toEqual([
      { path: "src/workflow.ts", termId: "old-l9-name", line: 1 },
    ]);
  });

  it("U-A082-006: reports raw matches without deciding whether historical references are violations", async () => {
    const result = await analyze(
      [{ path: "dev/docs/current.md", content: "旧語の説明: L9 総合テスト\n" }],
      [{ id: "old-l9-name", text: "L9 総合テスト" }],
    );

    expect(result.currentReferences).toEqual([
      { path: "dev/docs/current.md", termId: "old-l9-name", line: 1 },
    ]);
  });
});
