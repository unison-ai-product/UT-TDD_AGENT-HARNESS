---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_raci_table_lint
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-raci-table-lint-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 770
---

> **L6 contract marker**: `checkRaciTable(input) => RaciTableResult` (`dev/docs/governance/raci.md` の表を読み、各行の A (最終責任) の数を数える純関数。`src/lint/raci-table.ts` に置く) と、doctor check `raci-table` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `input.text` は raci.md の全文で、入力を書き換えない。post: 違反は finding の配列で返し、例外を投げない。invariant: file を読まず、cell の値の意味 (その role が実在するか) を判定しない。oracle は `dev/docs/test-design/harness/L7-unit/L7-raci-table-lint-test-design.md` の `CANDIDATE-U-RACI-001`〜`011` が固定する (正式 ID への昇格は、src を含まない昇格 PR で行う)。

# 工程 × 役割の RACI 表と lint — 関数設計 (Issue #770、UTV4-AC-003)

## 1. 目的と位置付け

UTV4-FR-002 は、工程 × 役割の markdown 表を 1 つ持ち、各工程の A が 1 つであることを lint で確かめることを求める。UTV4-AC-003 は、A が 0 個または 2 個以上の行を作ると lint が fail-close し、A がちょうど 1 個になるまで表を受け付けないことを求める。表は `dev/docs/governance/raci.md` に置く。

本書は次を決める。(1) 表の形、(2) A の数え方と finding、(3) G1 / G3 / G4 の review の置き方、(4) doctor での報告。高影響境界の変更の承認は UTV4-AC-001 (b) が受けるので、本書は扱わない。設計文書の `owner:` の数え (#2479) は別の lint で、本書は触れない。

## 2. 表の形

- 表は `dev/docs/governance/raci.md` の最初の markdown 表 (見出し行と区切り行を持つ) である。1 列目は工程名、2 列目以降は役割である。
- 役割の列の集合は固定で、`po`、`pm`、`tl`、`se`、`aim`、`qa`、`uiux` (既存 role) と `control`、`worker`、`reviewer` (AI の役割) である。ほかの列 (`ops`、発注者 / 受託者、契約形態の属性) は `raci.column_unknown` とする。
- cell は空か、`R`、`A`、`C`、`I` を `/` でつないだ語である。ほかの語は `raci.cell_invalid` とする。同じ文字の重複 (`A/A`) も `raci.cell_invalid` とする。
- 工程の行は表の本体の全行である。凡例や表の外の本文は数えない。
- 工程名は gate の表記 (`G0.5`、`G1`、`G5-G6` のような範囲) で始める。範囲は両端を含み、整数の gate だけを展開する。
- 表が覆うべき gate の集合は `G0.5`、`G1`〜`G14` である (`dev/docs/governance/gate-design.md` の gate 表の全 gate。G2 は PO のサインオフ済みで、G0.5 は PO の提案として定義済み)。行の工程名が展開した gate の和集合がこの集合を覆わなければ `raci.gate_missing` とする。1 つの gate を 2 行が覆う場合は `raci.gate_duplicate` とする。

## 3. A の数え方

| 状況 | finding |
| --- | --- |
| 行の A を含む cell の数が 0 | `raci.row_a_zero` |
| 行の A を含む cell の数が 2 以上 | `raci.row_a_multiple` |
| 表が無い、または工程の行が 0 | `raci.table_missing` |
| 役割の列が集合に無い | `raci.column_unknown` |
| 役割の列が集合から欠けている | `raci.column_missing` |
| 必須 gate (G0.5、G1〜G14) のどれかをどの行も覆わない | `raci.gate_missing` (工程名は欠けた gate の ID) |
| 同じ gate を 2 行以上が覆う | `raci.gate_duplicate` |
| cell が §2 の形でない | `raci.cell_invalid` |

`A/R` は A を 1 つと数える。finding は行の工程名 (表の欠落は `-`) と code を持ち、`findings` は工程名と code の辞書順である。`ok` は finding が空のときだけ true である。1 つでも finding があれば fail-close で、A がちょうど 1 になるまで通さない。猶予の一覧 (baseline) は持たない (新規の表で、既存の違反が無いため)。

## 4. G1 / G3 / G4 の review の置き方

control の判断 (2026-12-11、#770) に従い、運用チーム (ops) を G1 / G3 / G4 の review に加えない。ops の review に当たる確認は、成果物を書いていない family の AI (`reviewer` 列) が担う。

- 表は G1 / G3 / G4 の行で `reviewer` を C とし、`ops` の列は置かない (置けば `raci.column_unknown`)。
- 本設計は人の手順 (PO の承認・人の確認の step) を新たに足さない。既存の gate の担当 (`gate-design.md`) を表へ写すだけで、lint は機械だけで判定する。
- ops の役割がメンバー registry に実在した時は、別の PR で列と集合を足す (本 PR の範囲外)。

## 5. 関数契約

| 関数 | シグネチャ | 事前条件 | 事後条件 | 不変条件 | oracle |
| --- | --- | --- | --- | --- | --- |
| `parseRaciTable` | `parseRaciTable(text) => { columns, rows } \| null` | `text` は 1 文書の全文 | 最初の表の列名と、各行の工程名と cell を返す。表が無ければ null | 本文や凡例を行に数えない | 001、002 |
| `checkRaciTable` | `checkRaciTable({ text }) => { ok, findings }` | `text` は raci.md の全文 | §3 の規則で finding を返す | 入力を書き換えない。例外を投げない | 003〜009、011 |
| doctor `raci-table` | `checkRaciTableRepo(repoRoot) => { messages, ok }` | repo root | 実 repo の `dev/docs/governance/raci.md` を読み、finding ごとに `raci-table - violation:` を返す。file が読めなければ `violation: raci table could not be read` で fail | 読めないのに pass しない。doctor の full group に登録する | 010 |

## 6. 非スコープ

- 設計文書の `owner:` の lint (#2479)。
- 高影響境界の変更の承認 (UTV4-AC-001 (b))。
- AI の PO 向け質問の admit / deny の機械判定 (作らない。CLAUDE.md と advisor の規律で運用する)。
- 役割の実在検証、ops 列の追加。
