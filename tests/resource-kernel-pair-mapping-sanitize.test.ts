import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeResourceKernelPairMapping,
  parseContractMappingRows,
  parseFreezeAttributeRows,
  parseLaneDeclarations,
  parseRealRunnerTotal,
} from "../src/lint/resource-kernel-pair-mapping.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

// CodeQL js/incomplete-multi-character-sanitization (#2527) の回帰 fence。
// isBlankMarkdownCell の除去が 1 回の replace で終わらず、固定点まで繰り返されることを固定する。
const L8_DOC = "docs/test-design/harness/L8-integration-test-design.md";
const L5_DOC = "docs/design/harness/L5-detailed-design/resource-kernel-wire-custody.md";

function loadRepoRows() {
  const root = headSnapshotRoot();
  const l8 = readFileSync(join(root, L8_DOC), "utf8");
  return {
    freezeRows: parseFreezeAttributeRows(l8),
    mappingRows: parseContractMappingRows(readFileSync(join(root, L5_DOC), "utf8")),
    laneDeclarations: parseLaneDeclarations(l8),
    declaredRealRunnerTotal: parseRealRunnerTotal(l8),
  };
}

function emptyAttributeRows(fixture: string): string[] {
  const repo = loadRepoRows();
  return analyzeResourceKernelPairMapping({
    ...repo,
    freezeRows: repo.freezeRows.map((row, i) => (i === 0 ? { ...row, fixture } : row)),
  }).rowsWithEmptyAttribute;
}

describe("Resource Kernel pair mapping: isBlankMarkdownCell の多段除去 (#2527)", () => {
  it("U-RGKPAIR-012: 除去結果が新たな comment/tag を作る入力も空欄として扱う", () => {
    for (const nested of ["<!<!---->--x-->", "<scr<!---->ipt>", "<<br>b>", "<!--<!---->-->"]) {
      expect(emptyAttributeRows(nested)).toEqual(["IT-RGK-PHYS-001"]);
    }
  });

  it("U-RGKPAIR-012: 入れ子・重なり・`<` のみの入力は保守側 (空欄) に倒れる", () => {
    for (const odd of ["<!<!---->--", "<<br>br>", "<", ">", "<<>>"]) {
      expect(emptyAttributeRows(odd)).toEqual(["IT-RGK-PHYS-001"]);
    }
  });

  it("U-RGKPAIR-012: 通常の可視テキストは空欄にしない", () => {
    expect(emptyAttributeRows("fixture text")).toEqual([]);
    expect(emptyAttributeRows("a < b")).toEqual([]);
    // `<scr<script>` は 1 つの tag として除去され、後ろの `ipt>` は可視文字として残る (従来挙動のまま)。
    expect(emptyAttributeRows("<scr<script>ipt>")).toEqual([]);
  });

  it("U-RGKPAIR-012: comment/tag の外に可視文字があれば入れ子の除去後も空欄にしない", () => {
    expect(emptyAttributeRows("<!<!---->--x-->visible")).toEqual([]);
  });

  it("U-RGKPAIR-012: 閉じ無し comment は残り、中身が可視文字として扱われる", () => {
    expect(emptyAttributeRows("<!--x")).toEqual([]);
    expect(emptyAttributeRows("<!-->x")).toEqual([]);
  });

  it("U-RGKPAIR-012: `<<!--` 始まりの comment と重なった comment は畳まれる", () => {
    expect(emptyAttributeRows("<<!---->>")).toEqual(["IT-RGK-PHYS-001"]);
    expect(emptyAttributeRows("<!--a<!--b-->")).toEqual(["IT-RGK-PHYS-001"]);
    expect(emptyAttributeRows("<<!--x-->b>")).toEqual(["IT-RGK-PHYS-001"]);
  });

  it("U-RGKPAIR-012: 引用符内の `>` を含む tag は 1 つの tag として畳まれる", () => {
    expect(emptyAttributeRows('<a title=">">')).toEqual(["IT-RGK-PHYS-001"]);
    expect(emptyAttributeRows('<a title=">">text')).toEqual([]);
  });
});
