---
layer: L5
sub_doc: physical-data
artifact_role: topic_harness_db_schema_inventory
status: confirmed
owner: PM
pair_artifact: dev/docs/test-design/harness/L9-integration/L9-harness-db-schema-inventory-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_br: dev/docs/design/harness/L1-requirements/business-requirements.md
next_pair_freeze: L8
issue: 1128
---

# Harness DB スキーマ一覧と migration による退役照合

## 1. 目的と範囲

本書は UTV4-AC-036 の read-only schema inventory と migration による schema object 退役照合を定義する草案である。実装済みを意味しない。DB row の出所、保持、再構築可能性、table ownership は扱わず、AC-012 の判断と分離する。

正本 inventory は `src/schema/harness-db.ts` の `SCHEMA_VERSION`、`HARNESS_DB_TABLES`、`src/schema/harness-db-indexes.ts` の `HARNESS_DB_INDEXES` を単一の catalog として拡張する。各 schema version は table/column 型・NULL/default・PK・UNIQUE・CHECK・FK、および index の column 順・unique 性・partial predicate を持つ。未登録の user-defined table/column/index/constraint は drift とする。ただし、migration が既存 table に PK column を追加し、SQLite の制約を維持するために作る互換 unique index は、manifest 上で PK と宣言された column が実 table で PK 制約になっていない場合に限り、その PK の代替表現として照合する。index 名は `idx_<table>_<column>_pk_compat` と完全一致し、index は当該 column 1 列のみ、ASC、既定 collation、unique、non-partial で、式を含まないことを要する。table・column・PK の対応または形状が一致しない index、および実 table に PK 制約がある場合の余分な index は drift とする。

現 catalog に trigger/view の登録面がないため、現時点の期待 user-defined trigger/view 集合は空と明示する。将来必要なら同じ versioned catalog に登録する。SQLite catalog 自身 (`sqlite_schema` 等) は比較対象外とし、PK/UNIQUE から SQLite が生成する `sqlite_autoindex_*` は名前ではなく宣言元 constraint で照合する。その他の `sqlite_%` 名を一括許可する規則は設けない。

各 schema version の manifest は deterministic な canonical serialization で識別する。retirement は current catalog からの消去だけでは認めず、source version、target version、migration identity、対象 object 名、drop/rebuild disposition、data preservation 手順を持つ明示的な transition record を必要とする。Doctor は version に対応する期待 schema と実 schema、さらに到達可能な transition chain を読み取り専用で照合する。migration が宣言していない object 欠落、transition にない object drop、欠落した transition、未知または未来の `user_version` は fail-close finding とし、Doctor 自身は migration・修復・`user_version` 更新を行わない。

## 2. 現行 migration に記載された再構築対象

現行 `SCHEMA_VERSION=32` migration source は、次の projection table を drop して現行 DDL で再作成する: `<26` transition の `document_scale_profile_reviews`、`document_scale_profile_entries`、`document_catalog_entries`、`<30` transition の `vmodel_item_target_edges`、および `<31` transition の `document_scale_profile_entries`。これらは現行 catalog に登録されており、schema object の恒久的な退役ではない。transition inventory では「退役」と「再構築」を別 disposition として記録し、再構築の場合は対象 version の期待 schema と再投影後の検証条件を示す。重複して drop される `document_scale_profile_entries` は、適用条件ごとの transition として記録する。この既存コード列挙は完全な旧版 schema manifest や lossless 証明ではない。version ごとの完全な inventory と transition data-preservation 証拠は実装時に埋める必要がある。

`SCHEMA_VERSION=32` の `<32` transition (`rebuildVersion32TargetTables`) は、v30/v31 の旧 CHECK (target kind に退役済みの `plan_alias` を許容) を持つ `vmodel_source_target_edges` と `vmodel_item_target_edges` を、行を保持したまま現行 DDL で rebuild する。対象は既知の v30/v31 旧 DDL と現行 DDL のみで、それ以外の形状は `unsupported legacy schema for v32 migration` で fail-close する。`plan_alias` 行が 1 件でも残る DB は行を保持できないため `cannot preserve retired plan_alias rows ...; rebuild from canonical V-model sources` で拒否し、`user_version` は進めない。復旧経路: 当該 `harness.db` を退避 (rename) し、`ut-tdd db rebuild` で正本の V-model source から投影を再生成する。再生成の対象外の表の行は退避した file 側で確認する。

## 3. 未達の前提

現行 migration は不足列・table/index を自動追加し、旧 table を削除する。このため read-only Doctor は migration より前に実行し、過去 version manifests と明示的 transition inventory を追加する必要がある。本草案はその実装経路を承認済みと主張しない。
