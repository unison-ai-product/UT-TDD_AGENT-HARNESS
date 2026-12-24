/**
 * FR registry audit lint test (A-57 ledger).
 * 機能一覧 (L1 functional §1) の漏れ監査自動化。
 * PO 指摘「機能一覧の漏れ監査の自動化と登録の機構」反映。
 */
import { describe, expect, it } from "vitest";
import {
  analyzeFrRegistry,
  extractExplainedGapNums,
  loadFrDocs,
  parseFrRows,
} from "../../src/lint/fr-registry-audit.ts";

describe("FR registry audit (機能一覧 漏れ監査)", () => {
  const docs = loadFrDocs();
  const result = analyzeFrRegistry(docs);

  it("§1 機能一覧 table を構造化抽出し、件数を表の行から数える", () => {
    const rows = parseFrRows(docs.l1Functional);
    const count = (priority: string) => rows.filter((row) => row.priority === priority).length;
    expect(rows.length).toBeGreaterThan(0);
    expect(result.totals).toEqual({
      registered: rows.length,
      p0: count("P0"),
      p1: count("P1"),
      p2: count("P2"),
    });
  });

  it("文書に手書きした件数が実数と違っても違反にしない (件数は表から数える)", () => {
    const l1Functional = `${docs.l1Functional}\n計 1 件 (P0: 1 / P1: 0 / P2: 0)\n`;
    expect(analyzeFrRegistry({ ...docs, l1Functional })).toEqual(result);
  });

  it("carry/forward 宣言の欠番 = {} (空) を認識 (FR-L1-36/38/43 は登録済のため除外)", () => {
    const explained = extractExplainedGapNums(docs.l1Functional);
    // FR-L1-36 は PLAN-L7-53 で実装・登録済み → carry 宣言不要
    expect(explained.has(36)).toBe(false);
    // FR-L1-38 は PLAN-L7-53 で実装・登録済み → carry 宣言不要
    expect(explained.has(38)).toBe(false);
    // FR-L1-43 は PLAN-L7-53 で実装・登録済み → carry 宣言不要
    expect(explained.has(43)).toBe(false);
  });

  it("漏れ型1 登録漏れ: screen/L3 参照 FR-L1 が全件 §1 登録済 (orphan = 0)", () => {
    expect(result.unregistered).toEqual([]);
  });

  it("漏れ型2 欠番漏れ: carry 宣言なき連番 gap = 0 (36/38/43 は登録済)", () => {
    expect(result.unexplainedGaps).toEqual([]);
  });

  it("漏れ型3 属性漏れ: 全 42 行が必須 7 列 + 有効重要度を持つ (orphan = 0)", () => {
    expect(result.attributeOrphans).toEqual([]);
  });

  it("漏れ型4 画面被覆: 全 P0 FR-L1 に対応画面あり (orphan = 0)", () => {
    expect(result.screenCoverageOrphans).toEqual([]);
  });

  it("FR-L1-45 (L3 back-propagation 由来) が registry に登録済", () => {
    expect(result.registered).toContain("FR-L1-45");
  });

  it("FR-L1-50 registry entry is present", () => {
    expect(result.registered).toContain("FR-L1-50");
  });
});
