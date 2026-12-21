---
title: "L7 Harness DB スキーマ一覧の単体テスト設計"
layer: L6
executed_at_layer: L7
artifact_type: test_design
artifact_role: topic_harness_db_schema_inventory
status: confirmed
owner: PM
pair_artifact: docs/design/harness/L6-function-design/harness-db-schema-inventory.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_l6_function_spec: docs/design/harness/L6-function-design/harness-db-schema-inventory.md
next_pair_freeze: L6
updated: 2026-12-11
issue: 1128
---

# Harness DB スキーマ一覧 Doctor — 単体テスト設計

対応する L6 関数設計は [Harness DB スキーマ一覧 Doctor](../../design/harness/L6-function-design/harness-db-schema-inventory.md) である。

| 候補 ID | 入力／変更 | 期待結果 |
|---|---|---|
| `CANDIDATE-U-SCHEMA-INVENTORY-001` | 完全な versioned manifest と一致する synthetic DB | pass。schema version/digest と canonical object 集合が決定的 |
| `CANDIDATE-U-SCHEMA-INVENTORY-002` | table/column/index/PK/UNIQUE/CHECK/FK を各々欠落・追加・形状変更 | drift finding を返し fail-close |
| `CANDIDATE-U-SCHEMA-INVENTORY-003` | PK/UNIQUE に対応する autoindex、SQLite catalog metadata、および `idx_<table>_<column>_pk_compat` 形式の index | autoindex は宣言元制約へ正規化する。互換 index は、manifest の PK column が実 table で PK 制約になっていない場合に、正確な名前・同 column 1 列・ASC・既定 collation・unique・non-partial・非式の全条件を満たせば PK 代替として許可する。形状や対応先が違う index、および実 PK 制約がある table の余分な index は drift とする |
| `CANDIDATE-U-SCHEMA-INVENTORY-004` | current catalog から旧 object が消えたが transition record がない、または transition にある退役・再構築の disposition が現物と食い違う | 未承認退役または未承認再構築 finding。current schema だけから承認を推定しない |
| `CANDIDATE-U-SCHEMA-INVENTORY-005` | 対象 object と data preservation を列挙した有効な version transition | 対象 version でのみ認定し、無関係な欠落は依然 fail |
| `CANDIDATE-U-SCHEMA-INVENTORY-006` | missing/ambiguous transition、unknown/future user_version、corrupt manifest | fail-close。fixture DB の schema/data/user_version delta は 0 |
| `CANDIDATE-U-SCHEMA-INVENTORY-007` | `checkSchemaInventory` に (i) 現行 version の temp DB から table を DROP、(ii) 前 version manifest にだけ在る object で transition 無し | (i) ok=false (`table_missing`)。(ii) ok=false (`retirement_unapproved`)。(ii) に有効な transition を足すと ok=true、無関係な object の transition では ok=false のまま |
| `CANDIDATE-U-SCHEMA-INVENTORY-008` | DB 無し / `user_version` が現行より古い / 新しい / transition JSON が壊れている | DB 無しと古い版は ok=true (advisory メッセージ)。新しい版と壊れた JSON は ok=false (fail-open にしない) |
| `CANDIDATE-U-SCHEMA-INVENTORY-009` | doctor の check 登録と DEFERRED_LINTS | `schema-inventory` が doctor の check 定義に配線され、`DEFERRED_LINTS` に残っていない (`db-constraint-surplus` も到達可能になり撤去)。check 実行前後で DB の schema と `user_version` が不変 |

全候補は temp/in-memory fixture のみを使い、Doctor が migration/DDL/DML を実行しないことを確認する。候補 ID は Red test と実装を揃える後続 PR で正式 ID へ昇格する。
