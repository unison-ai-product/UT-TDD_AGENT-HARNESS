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
| `CANDIDATE-U-GUARDTIMEOUT-001` | 現行の bootstrap の標準の guard 2 つ (timeout 5) | 戻り値 true。2 つとも `timeout` が `hookTimeoutSeconds(id)`、他のフィールドは不変 (bootstrap は現行のまま) |
| `CANDIDATE-U-GUARDTIMEOUT-002` | 現行の bootstrap の形で、guard の一方の timeout が 17 | 17 の entry は byte 不変。もう一方 (5) だけ移る |
| `CANDIDATE-U-GUARDTIMEOUT-003` | 既に現行の登録 (現行の bootstrap、timeout 60) の guard | 戻り値 false、file は byte 不変 (冪等) |
| `CANDIDATE-U-GUARDTIMEOUT-004` | 標準の entry に利用者が追加のフィールドを足した guard (timeout 5) | 書き換えない |
| `CANDIDATE-U-GUARDTIMEOUT-005` | 公開した canary.10 の実 settings.json (`tests/fixtures/consumer-claude-settings-canary10-real.json`、公開した bootstrap、timeout 5) | 戻り値 true。guard 2 つが現行の bootstrap と `hookTimeoutSeconds(id)` になり、他の設定は不変。2 回目は false |
| `CANDIDATE-U-GUARDTIMEOUT-006` | canary.7 の旧 argv 形に canary.8 以降の statusMessage を足した混合形 | 書き換えない (公開した形ではない) |
| `CANDIDATE-U-GUARDTIMEOUT-007` | 公開した canary.11 の実 settings.json (`consumer-claude-settings-canary11-real.json`、公開した bootstrap、timeout 60)。移行前は `checkSetupSmoke` が `claude-hook` の欠落を報告する | 005 と同じ移行。移行後は `checkSetupSmoke` が `claude-hook` の欠落を報告しない |
| `CANDIDATE-U-GUARDTIMEOUT-008` | canary.11 の実 settings で、agent-guard の bootstrap を利用者が書き換えた | 書き換えた guard は byte 不変、もう一方の標準の guard だけ現行の登録になる |
| `CANDIDATE-U-GUARDTIMEOUT-009` | canary.11 の実 settings で、2 つの guard の timeout が 17 | 戻り値 false、file は byte 不変 |
| `CANDIDATE-U-GUARDTIMEOUT-010` | canary.11 の実 settings で、agent-guard の statusMessage を canary.7 の文言にした (公開した bootstrap、timeout 60。公開していない組合せ) | その guard は byte 不変、もう一方の標準の guard だけ現行の登録になる |

`CANDIDATE-U-GUARDTIMEOUT-005` は #2152 の導入後の公開 bootstrap の移行を、timeout だけでなく bootstrap も現行へ移す期待に改めた (canary.12 の公開前受入 C の 1 の FAIL を受けた)。

既存の `U-RTUPD-012`・`013` (canary.7 の標準 settings の移行) の oracle は、移行後の guard の timeout が 5 のまま保たれる前提を、`hookTimeoutSeconds(id)` へ改める。
