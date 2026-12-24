---
title: "L8 Harness DB スキーマ一覧の結合テスト設計"
layer: L5
executed_at_layer: L8
artifact_type: test_design
artifact_role: topic_harness_db_schema_inventory
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L5-detailed-design/harness-db-schema-inventory.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_l5_physical_data: dev/docs/design/harness/L5-detailed-design/harness-db-schema-inventory.md
next_pair_freeze: L5
updated: 2026-12-11
issue: 1128
---

# Harness DB スキーマ一覧と退役照合 — 結合テスト設計

対応する L5 物理設計は [Harness DB スキーマ一覧と migration による退役照合](../../../design/harness/L5-detailed-design/harness-db-schema-inventory.md) である。

| 候補 ID | 一時 DB／migration の設定 | 期待する結合テスト結果 |
|---|---|---|
| `CANDIDATE-IT-SCHEMA-INVENTORY-001` | `SCHEMA_VERSION` の全 object と一致する一時 DB | Doctor pass、repeat run の findings/digest 一致、DB bytes unchanged |
| `CANDIDATE-IT-SCHEMA-INVENTORY-002` | user table/column/index/constraint を欠落・追加・変更 | Doctor fail-close。migration や Doctor repair より前に差異を列挙 |
| `CANDIDATE-IT-SCHEMA-INVENTORY-003` | version N から N+1 の承認済み retirement/rebuild と、transition が保持を要求する無関係な seeded row | migration 後の期待 schema、保持対象 row の保持、再構築対象の出力条件、transition evidence が一致する。drop/rebuild された projection table の旧 row は、transition が保持を明示しない限り保持保証の対象に数えない |
| `CANDIDATE-IT-SCHEMA-INVENTORY-004` | drop 実施済みだが対応 migration record のない object | migration で作り直される前の read-only Doctor が fail-close |
| `CANDIDATE-IT-SCHEMA-INVENTORY-005` | missing/ambiguous history または future/unknown `user_version` | fail-close、schema/data/version unchanged |

すべて synthetic temporary DB で実施し、既存 local harness DB は対象にしない。data preservation は transition record が保持対象として明示したデータに限って照合し、drop/rebuild される projection table の既存 row を保持済みと推定しない。再構築対象は transition に記録された再作成後の期待 schema と出力条件で照合する。AC-012 の正本データの所有・保全方針は本設計の対象外とする。current code の migration transition を全旧 version schema manifest・data-preservation 証跡へ結び付ける作業は後続実装の acceptance gap とする。候補 ID は Red test と実装を揃える後続 PR で正式 ID へ昇格する。
