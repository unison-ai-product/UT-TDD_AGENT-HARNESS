---
layer: L6
artifact_type: design_doc
sub_doc: function-spec
artifact_role: topic_harness_db_schema_inventory
status: draft
owner: PM
pair_artifact: docs/test-design/harness/L7-harness-db-schema-inventory-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1128
---

# 読み取り専用 Harness DB スキーマ一覧 Doctor — 関数設計

## 1. 契約

`inspectHarnessDbSchema(input, deps) => SchemaInventoryResult` は接続済み DB の `user_version`、SQLite catalog、版ごとの正規 schema manifest、および migration transition inventory を読み取る。`HARNESS_DB_TABLES` / `HARNESS_DB_INDEXES` が定義する table と index に加え、各 table の column、PK、UNIQUE、CHECK、FK 形状を比較し、欠落・予期しない追加・形状不一致と未照合 retirement を構造化 finding として返す。generated `sqlite_autoindex_*` は宣言元 constraint と照合し、SQLite 自身の catalog object は対象外とする。

処理順は version の妥当性確認、当該 version manifest との現物比較、target version への migration transition chain の検証である。migration inventory のない欠落 object は migration で自動修復され得る前に Doctor が報告する。未知/未来 version、manifest/transition 欠落、曖昧な retirement は fail-close する。関数は読み取り専用で、DDL/DML、migration 実行、`user_version` 変更をしない。結果に schema digest と比較対象 version を含め、同一 DB snapshot と manifest では決定的に同じ finding を返す。

| Function(s) | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `inspectHarnessDbSchema` | `(input, deps) => SchemaInventoryResult` | DB snapshot、当該 version の canonical manifest、および migration transition inventory を読み取り可能な入力として受け取る。 | schema version/digest と schema 差異・retirement の構造化 finding を返す。同一 snapshot と manifest では同一結果。 | read-only。DDL/DML、migration 実行、`user_version` 変更を行わない。 | [CANDIDATE-U-SCHEMA-INVENTORY-001〜006](../../../test-design/harness/L7-harness-db-schema-inventory-test-design.md) |

この関数は DB row の出所、保持、再構築可能性を判定しない。AC-012 の table ownership / decision receipt 契約と合成せず、schema inventory と migration retirement のみを担当する。本関数の実装には migration より前の read-only 呼出位置と過去 version manifests の整備が必要である。
