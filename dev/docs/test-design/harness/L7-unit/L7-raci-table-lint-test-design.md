---
title: "L7 RACI 表 lint テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/raci-table-lint.md
status: confirmed
owner: PM
updated: 2026-12-11
issue: 770
---

# RACI 表 lint テスト設計 (issue #770)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/raci-table-lint.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない。本書が oracle の正本であり、`CANDIDATE-U-RACI-001`〜`011` を候補として宣言する。昇格・実装は別 PR である。Red は `it.fails` で先に入れ、Green で `it` に戻す (設計書保護 gate)。

## 2. Issue #770 の受入項目との対応

| 受入項目 | oracle |
| --- | --- |
| UTV4-AC-003: A が 0 個または 2 個以上の行を作ると lint が fail-close する (negative テスト) | 003、004、005 |
| 工程 × 役割の RACI 表 (AI 役割の対応付き)。ops を G1 / G3 / G4 の review に置かず、非著者 family の AI review に置き換える | 006、007、008 |
| 実 repo の表で main が赤にならない / 読めないのに pass しない | 009、010 |
| UTV4-FR-002 の「各工程」: gate-design の全 gate (G0.5、G1〜G14) の責任分担が表にある | 011 |

## 3. fixtures

メモリ上の markdown 文字列。`raci-ok` は §2 の列集合 10 列と、必須 gate (G0.5、G1〜G14) を過不足なく覆う行 (`G0.5`、`G1`〜`G4`、`G5-G6`、`G7`、`G8-G9`、`G10`、`G11`、`G12-G14` の 11 行) を持ち、各行の A がちょうど 1 つの表である。各 oracle は `raci-ok` に 1 つだけ変更を加える。010 だけが実 file と一時 repo を使う。

## 4. 候補の oracle

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `CANDIDATE-U-RACI-001` | `raci-ok` を `parseRaciTable` に渡す | columns が 11 (工程名 + 10 役割)、rows が 11 | 見出し行・区切り行を行に数える |
| `CANDIDATE-U-RACI-002` | 表の前後の凡例に `A` を含む文と別の表を置く | 最初の表だけを読む。凡例を行に数えない | 本文の A を数える |
| `CANDIDATE-U-RACI-003` | 1 行の A を全部外す | その行が `raci.row_a_zero`。`ok` は false | A が無い行を通す |
| `CANDIDATE-U-RACI-004` | 1 行で 2 つの cell に A を置く (`A` と `A/R`) | `raci.row_a_multiple`。`ok` は false | 2 つ目以降を見ない |
| `CANDIDATE-U-RACI-005` | `A/R` の 1 cell だけを持つ行 (と `raci-ok` 自体) | finding なし。`ok` は true (`A/R` は A 1 つ) | `A/R` を 0 または 2 と数える |
| `CANDIDATE-U-RACI-006` | `ops` の列を足す。発注者の列を足す | どちらも `raci.column_unknown` | ops や契約形態の属性を黙って受ける |
| `CANDIDATE-U-RACI-007` | 役割の列を 1 つ除く (`reviewer`) | `raci.column_missing` | reviewer 列が無くても通す (非著者 family の AI review の置き場が消える) |
| `CANDIDATE-U-RACI-008` | cell に `X`、`A/A`、`a` を置く | それぞれ `raci.cell_invalid` | 未知の語・重複を A の数に混ぜる |
| `CANDIDATE-U-RACI-009` | 表が無い文書、工程の行が 0 の表、空文字 | `raci.table_missing`。例外を投げない。同じ入力の再実行で出力は同一 | 表が無いのに ok にする / 例外で落とす |
| `CANDIDATE-U-RACI-010` | doctor check `raci-table` を、(a) 実 repo、(b) finding のある一時 repo、(c) raci.md が無い一時 repo で実行する。doctor の full group の定義を調べる | (a) `ok: true`。(b) finding ごとに `raci-table - violation:` で `ok: false`。(c) `raci table could not be read` で `ok: false`。`raci-table` が full group に 1 件登録されている | 読めないのに pass する / check を登録しない / 実 repo の表で main を赤にする |
| `CANDIDATE-U-RACI-011` | `raci-ok` から (a) `G2` の行、(b) `G0.5` の行、(c) `G8-G9` の行を 1 つずつ除く。(d) `G5-G6` の行に加え `G6` の行を足す。(e) 実 repo の `dev/docs/governance/raci.md` と `dev/docs/governance/gate-design.md` の gate 表 | (a) `raci.gate_missing` (工程名 `G2`)、(b) `G0.5`、(c) `G8` と `G9` の 2 件。(d) `raci.gate_duplicate` (工程名 `G6`)。(e) gate-design の表の全 gate ID が raci.md の行に覆われ、finding なし | 実 repo の必須工程 (G0.5・G2) の欠落を検出しない / 範囲 (`G8-G9`) を展開せず先頭だけ数える / 重複を許す |

## 5. 範囲と実行

- 001〜009 は純関数の fixture テストで、file も git もネットワークも使わない。010 と 011 (e) は実 file と一時ディレクトリを使う。
- 実行環境による分岐 (`skipIf` など) は置かない。
- 各 oracle の「反例」を通す実装は、Red の段階で `it.fails` にしたとき緑になってはならない。
- 本設計は人の手順を含まない。ops の review 参加を要求する oracle は置かない (006 は ops 列を拒否する)。
