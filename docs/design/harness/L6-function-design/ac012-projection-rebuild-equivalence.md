---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_ac012_projection_rebuild_equivalence
pair_artifact: docs/test-design/harness/L7-ac012-projection-rebuild-equivalence-test-design.md
related_l0: docs/governance/candidates/ut-tdd-concept-v4-acceptance.md
next_pair_freeze: L7
created: 2026-12-14
issue: 1128
owner: PM
---

# AC-012 投影再構築の同値性 — 関数設計 (issue #1128)

## 1. 目的と境界

UTV4-AC-012 は「harness.db を消して正本ファイルから作り直す」「作り直しの前後で索引の内容が一致する」「DB にしか無い状態は 0 件」を要求する。本契約は、行数ではなく、既存 projection と独立した空 DB に同じ canonical input snapshot から作った projection の全行内容を比べる oracle を定める。

比較器は `harness.db` を変更・削除しない。既存 DB は read-only で観測し、再構築先は別の `:memory:` DB とする。AC-012 の実機での削除・移行はこの契約や test fixture の実行で行わない。

本書は SQLite schema/index 定義の照合 (AC-036 / harness-db-schema-inventory)、個々の decision receipt の形式・競合・supersede 規則 (#2603)、または永続行の移行手順を再定義しない。既存 #2045 の `db rebuild` 運用は本書の比較 oracle を代替しない。これらの仕様が行の canonical source を定めていない場合、本比較は「未分類」として fail-close する。

## 2. 対象データと canonical source

- 比較対象は `HARNESS_DB_TABLES` が宣言する harness の user table row 全体である。SQLite の内部表、page bytes、index B-tree の物理表現は比較対象にしない。「索引の内容」はこの user table row 内容を指す。
- 各 table の source map は table 名、canonical owner、入力 snapshot への参照、row identity (宣言済み primary key)、および rebuild 方法を持つ。owner は canonical docs/state/log または既存の canonical ledger とする。remote API の現在値や harness.db の既存 row は、それだけでは canonical source として認めない。必要な remote 値は既存の canonical file/ledger に記録された場合にだけ入力とする。projection table 自身を source にしてはならない。
- `clearRebuildableProjectionTables` が消去対象から除く永続 table (`refactor_candidates`, `github_object_bindings`, `github_project_item_projection`, `github_projection_outbox`, `review_evidence_registry`) も比較対象から黙って除外しない。各 row の canonical source と再構築方法が確認できるまでは `source_unmapped` / `comparison_incomplete` とし、AC-012 の pass を返さない。既存の保全・書込権限は本書で変更しない。
- `refactor_candidates` の判断正本は #2603 の decision-receipt pair が所有する。本書はその receipt schema や投影規則を複製せず、freeze 済み owner contract が source map に結ばれるまで当該 table を未分類として扱う。
- 一回の比較で使う source snapshot は両 DB に同じ bytes を与える。snapshot identity は repo input tree と参照する canonical ledger の identity/digest を束ねる。読み込み失敗、snapshot 差替え、途中変化は空集合や成功として扱わない。

## 3. 行比較関数

`compareProjectionRebuildRows(input) => ProjectionRebuildComparison` は純粋な行比較である。`input` は既存 DB の read-only row set、別の fresh DB の rebuild row set、table source map、および同一の `sourceSnapshotId` を持つ。

1. 対象 table は全件列挙され、map のない table / key / source は `source_unmapped` とする。table の欠落も空表として成功扱いしない。
2. 各 table の宣言 primary key で行を整列し、全列の値を型を保って比較する。行数だけの一致は pass 根拠にならない。
3. 差異は `existing_only` (再構築結果に無い既存行)、`rebuilt_only` (既存に無い再構築行)、`content_mismatch` (同じ key の列値差) に分ける。`existing_only` のうち canonical source へ辿れない行は DB-only として数える。
4. `ok=true` は source map が complete で、両方の table/key 集合と全列の行内容が一致し、`dbOnlyCount=0` の場合だけ返す。比較不能、未分類、読取失敗、rebuild失敗は `ok=false` かつ `complete=false` とする。

```ts
interface ProjectionRebuildComparison {
  ok: boolean;
  complete: boolean;
  sourceSnapshotId: string;
  comparedTables: string[];
  dbOnlyCount: number;
  findings: Array<{
    table: string;
    key: Record<string, string | number | null>;
    kind: "existing_only" | "rebuilt_only" | "content_mismatch" | "source_unmapped";
    columns?: string[];
  }>;
}
```

## 4. 成立条件と非目的

- Fresh DB は空の別 memory DB とし、同じ snapshot を使って migration と projection を実行する。既存 DB のコピーや複製を再構築先として使わない。
- 既存 DB を削除せず、production `harness.db` への書込み、VACUUM、schema repair、row migration は行わない。
- 時刻など再構築ごとに変わる列を無視してよい既定規則は置かない。意図的な volatile 列が必要なら、canonical source との同値判定を列単位に定義した設計変更と oracle が先に要る。
- migration/schema の期待物と、行の出所・内容の同値性は別の判定である。schema だけが一致しても AC-012 は pass しない。
