---
title: "L7 guard timeout upgrade migration test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/guard-timeout-upgrade-migration.md
status: confirmed
updated: 2026-12-01
issue: 2091
---

# 版上げでの guard の timeout の移行テスト設計 (issue #2091)

[L6 guard-timeout-upgrade-migration](../../design/harness/L6-function-design/guard-timeout-upgrade-migration.md) を検証する。実 consumer の settings ファイルを一時 dir に置き、`migrateCanary7ClaudeGuards` を呼ぶ単体テストである (`tests/consumer-claude-guard-timeout-migration.test.ts`)。

| ID | 入力 | 期待結果 |
| --- | --- | --- |
| `CANDIDATE-U-GUARDTIMEOUT-001` | canary.8 以降の標準の guard 2 つ (timeout 5) | 戻り値 true。2 つとも `timeout` が `hookTimeoutSeconds(id)`、他のフィールドは不変 |
| `CANDIDATE-U-GUARDTIMEOUT-002` | canary.8 以降の形で、guard の一方の timeout が 17 | 17 の entry は byte 不変。もう一方 (5) だけ移る |
| `CANDIDATE-U-GUARDTIMEOUT-003` | 既に 60 の標準の guard | 戻り値 false、file は byte 不変 (冪等) |
| `CANDIDATE-U-GUARDTIMEOUT-004` | 標準の entry に利用者が追加のフィールドを足した guard (timeout 5) | 書き換えない |

既存の `U-RTUPD-012`・`013` (canary.7 の標準 settings の移行) の oracle は、移行後の guard の timeout が 5 のまま保たれる前提を、`hookTimeoutSeconds(id)` へ改める。
