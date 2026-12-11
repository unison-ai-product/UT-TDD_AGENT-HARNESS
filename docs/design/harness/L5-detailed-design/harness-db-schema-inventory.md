---
layer: L5
sub_doc: physical-data
artifact_role: topic_harness_db_schema_inventory
status: draft
owner: PM
pair_artifact: docs/test-design/harness/L8-harness-db-schema-inventory-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_br: docs/design/harness/L1-requirements/business-requirements.md
next_pair_freeze: L8
issue: 1128
---

# Harness DB スキーマ一覧と migration による退役照合

## 1. 目的と範囲

本書は UTV4-AC-036 の read-only schema inventory と migration による schema object 退役照合を定義する草案である。実装済みを意味しない。DB row の出所、保持、再構築可能性、table ownership は扱わず、AC-012 の判断と分離する。

正本 inventory は `src/schema/harness-db.ts` の `SCHEMA_VERSION`、`HARNESS_DB_TABLES`、`src/schema/harness-db-indexes.ts` の `HARNESS_DB_INDEXES` を単一の catalog として拡張する。各 schema version は table/column 型・NULL/default・PK・UNIQUE・CHECK・FK、および index の column 順・unique 性・partial predicate を持つ。未登録の user-defined table/column/index/constraint は drift とする。

現 catalog に trigger/view の登録面がないため、現時点の期待 user-defined trigger/view 集合は空と明示する。将来必要なら同じ versioned catalog に登録する。SQLite catalog 自身 (`sqlite_schema` 等) は比較対象外とし、PK/UNIQUE から SQLite が生成する `sqlite_autoindex_*` は名前ではなく宣言元 constraint で照合する。その他の `sqlite_%` 名を一括許可する規則は設けない。

各 schema version の manifest は deterministic な canonical serialization で識別する。retirement は current catalog からの消去だけでは認めず、source version、target version、migration identity、対象 object 名、drop/rebuild disposition、data preservation 手順を持つ明示的な transition record を必要とする。Doctor は version に対応する期待 schema と実 schema、さらに到達可能な transition chain を読み取り専用で照合する。migration が宣言していない object 欠落、transition にない object drop、欠落した transition、未知または未来の `user_version` は fail-close finding とし、Doctor 自身は migration・修復・`user_version` 更新を行わない。

## 2. 現行 migration に記載された退役対象

現行 `SCHEMA_VERSION=31` migration source の retirement inventory は少なくとも次を明示する: `<26` transition retires `document_scale_profile_reviews`, `document_scale_profile_entries`, `document_catalog_entries`; `<30` retires `vmodel_item_target_edges`; `<31` retires `document_scale_profile_entries` (重複宣言を記録し、最初に適用された transition を正本化する)。この既存コード列挙は完全な旧版 schema manifest や lossless 証明ではない。version ごとの完全な inventory と transition data-preservation 証拠は実装時に埋める必要がある。

## 3. 未達の前提

現行 migration は不足列・table/index を自動追加し、旧 table を削除する。このため read-only Doctor は migration より前に実行し、過去 version manifests と明示的 transition inventory を追加する必要がある。本草案はその実装経路を承認済みと主張しない。
