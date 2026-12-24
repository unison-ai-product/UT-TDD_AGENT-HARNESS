---
layer: L6
artifact_type: design_doc
sub_doc: function-spec
artifact_role: topic_harness_db_schema_inventory
status: confirmed
owner: PM
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-harness-db-schema-inventory-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1128
---

# 読み取り専用 Harness DB スキーマ一覧 Doctor — 関数設計

## 1. 契約

`inspectHarnessDbSchema(input, deps) => SchemaInventoryResult` は接続済み DB の `user_version`、SQLite catalog、版ごとの正規 schema manifest、および migration transition inventory を読み取る。`HARNESS_DB_TABLES` / `HARNESS_DB_INDEXES` が定義する table と index に加え、各 table の column、PK、UNIQUE、CHECK、FK 形状を比較し、欠落・予期しない追加・形状不一致と未照合の退役・再構築を構造化 finding として返す。generated `sqlite_autoindex_*` は宣言元 constraint と照合し、SQLite 自身の catalog object は対象外とする。migration が既存 table に PK column を追加する際に作る互換 unique index は、manifest 上で PK と宣言された column が実 table で PK 制約になっていない場合に限り、その PK の代替表現として照合する。index 名は `idx_<table>_<column>_pk_compat` と完全一致し、当該 column 1 列のみ、ASC、既定 collation、unique、non-partial で式を含まないことを要する。table・column・PK の対応または形状が一致しない index、および実 table に PK 制約がある場合の余分な index は drift とする。

処理順は version の妥当性確認、当該 version manifest との現物比較、target version への migration transition chain の検証である。migration inventory のない欠落 object は migration で自動修復され得る前に Doctor が報告する。未知/未来 version、manifest/transition 欠落、曖昧な retirement は fail-close する。関数は読み取り専用で、DDL/DML、migration 実行、`user_version` 変更をしない。結果に schema digest と比較対象 version を含め、同一 DB snapshot と manifest では決定的に同じ finding を返す。

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `inspectHarnessDbSchema` | `(input, deps) => SchemaInventoryResult` | DB snapshot、当該 version の canonical manifest、および migration transition inventory を読み取り可能な入力として受け取る。 | schema version/digest と schema 差異・退役・再構築の構造化 finding を返す。同一 snapshot と manifest では同一結果。 | read-only。DDL/DML、migration 実行、`user_version` 変更を行わない。 | [CANDIDATE-U-SCHEMA-INVENTORY-001〜006](../../../test-design/harness/L7-unit/L7-harness-db-schema-inventory-test-design.md) |

この関数は DB row の出所、保持、再構築可能性を判定しない。AC-012 の table ownership / decision receipt 契約と合成せず、schema inventory と migration による退役・再構築の照合のみを担当する。本関数の実装には migration より前の read-only 呼出位置と過去 version manifests の整備が必要である。

## 2. Doctor 配線 (`schema-inventory` check)

`checkSchemaInventory(repoRoot) => { messages, ok }` は `inspectHarnessDbSchema` を doctor の check として呼ぶ I/O adapter である (`src/lint/schema-inventory-inputs.ts`)。純関数は変えない。

- **入力**: `<repoRoot>/.ut-tdd/harness.db` を read-only 接続 (`readOnly: true`) で開く。現行 manifest は `SCHEMA_VERSION` の `HARNESS_DB_TABLES` / `HARNESS_DB_INDEXES` から作る。前 version までの manifest は tracked の `dev/docs/governance/harness-db-schema-manifests.json` (配列。無ければ空) から読み、現行 manifest と合わせて純関数へ渡す (前 version にあって現行に無い object が transition 無しなら `retirement_unapproved`)。transition inventory は tracked の `dev/docs/governance/harness-db-schema-transitions.json` (無ければ空配列) を読む。DB は開くだけで DDL/DML/`user_version` 変更をしない。
- **DB が無い**: 退役させる object が存在しないので pass (メッセージに「DB 無し」と出す)。
- **`user_version` が現行より古い**: 当該 version の manifest (tracked の履歴 manifests) と DB 現物を、migration による自動修復の前に照合する。現物の欠落は `table_missing` / `index_missing` 等で fail する。当該 version の manifest が無く検査できない場合は `unknown_version` で fail-close し、無検査で pass にしない。
- **`user_version` が現行と同じ**: 現行 manifest (`HARNESS_DB_TABLES` / `HARNESS_DB_INDEXES` の正本) と DB 現物を照合する。現行 manifest に残る object の現物欠落 (例: `artifact_registry` の DROP) は `table_missing` で fail する。`retirement_unapproved` は現物欠落ではなく、前 version の manifest にあって現行 manifest から消えた object に transition 記録が無い場合の finding であり、現行 manifest だけからは生成されない。
- **履歴 manifests の検証**: 履歴に現行 version 以上の version、または同一 version の重複が含まれる場合は fail-close する (履歴で現行の正本定義を上書きさせない。現行 version の検査は常に正本定義で行う)。
- **`user_version` が現行 (`SCHEMA_VERSION`) より新しい**: 履歴 JSON の内容に依存せず `unknown_version` で fail-close する (L6 §1 の未来 version 契約)。
- **manifest が壊れている、DB や transition が読めない**: fail-close (`unknown_version` / `manifest_corrupt` / 読取不能)。例外を握りつぶして pass にしない。
- `lint-wiring` の `DEFERRED_LINTS` から `schema-inventory` を撤去する。`db-constraint-surplus` は `schema-inventory` が import する部品で、配線により到達可能になるため、同時に保留登録を撤去する (残すと staleDeferred 違反)。

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `checkSchemaInventory` | `(repoRoot) => { messages, ok }` | repo root が存在する。 | 上記の分岐に従い ok と finding 付きメッセージを返す。 | read-only。DB を変更しない。読取失敗は ok=false。 | [CANDIDATE-U-SCHEMA-INVENTORY-007〜009](../../../test-design/harness/L7-unit/L7-harness-db-schema-inventory-test-design.md) |
