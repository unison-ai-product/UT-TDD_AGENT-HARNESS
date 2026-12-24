---
title: "L7 guard timeout upgrade migration test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/guard-timeout-upgrade-migration.md
status: confirmed
updated: 2026-12-07
issue: 2091
---

# 版上げでの guard の timeout の移行テスト設計 (issue #2091。#2317・#2293 で改訂)

[L6 guard-timeout-upgrade-migration](../../../design/harness/L6-function-design/guard-timeout-upgrade-migration.md) を検証する。実 consumer の設定ファイルを一時 dir に置き、`migrateCanary7ClaudeGuards` (001〜014、`dev/tests/consumer-claude-guard-timeout-migration.test.ts`) と `migrateCanary7CodexGuards` (015〜022、`dev/tests/consumer-codex-guard-timeout-migration.test.ts`) を呼ぶ単体テストである。

## Claude の `.claude/settings.json` (L6 冒頭の契約と DbC)

| ID | 入力 | 期待結果 |
| --- | --- | --- |
| `CANDIDATE-U-GUARDTIMEOUT-001` | 現行の bootstrap の標準の guard 2 つ (timeout 5) | 戻り値 true。2 つとも `timeout` が `hookTimeoutSeconds(id)`、他のフィールドは不変 (bootstrap は現行のまま) |
| `CANDIDATE-U-GUARDTIMEOUT-002` | 現行の bootstrap の形で、guard の一方の timeout が 17 | 17 の entry は byte 不変。もう一方 (5) だけ移る |
| `CANDIDATE-U-GUARDTIMEOUT-003` | 既に現行の登録 (現行の bootstrap、timeout 60) の guard | 戻り値 false、file は byte 不変 (冪等) |
| `CANDIDATE-U-GUARDTIMEOUT-004` | 標準の entry に利用者が追加のフィールドを足した guard (timeout 5) | 書き換えない |
| `CANDIDATE-U-GUARDTIMEOUT-005` | 公開した canary.10 の実 settings.json (`dev/tests/fixtures/consumer-claude-settings-canary10-real.json`、公開した bootstrap、timeout 5) | 戻り値 true。guard 2 つが現行の bootstrap と `hookTimeoutSeconds(id)` になり、他の設定は不変。2 回目は false |
| `CANDIDATE-U-GUARDTIMEOUT-006` | canary.7 の旧 argv 形に canary.8 以降の statusMessage を足した混合形 | 書き換えない (公開した形ではない) |
| `CANDIDATE-U-GUARDTIMEOUT-007` | 公開した canary.11 の実 settings.json (`consumer-claude-settings-canary11-real.json`、公開した bootstrap、timeout 60)。移行前は `checkSetupSmoke` が `claude-hook` の欠落を報告する | 005 と同じ移行。移行後は `checkSetupSmoke` が `claude-hook` の欠落を報告しない |
| `CANDIDATE-U-GUARDTIMEOUT-008` | canary.11 の実 settings で、agent-guard の bootstrap を利用者が書き換えた | 書き換えた guard は byte 不変、もう一方の標準の guard だけ現行の登録になる |
| `CANDIDATE-U-GUARDTIMEOUT-009` | canary.11 の実 settings で、2 つの guard の timeout が 17 | 戻り値 false、file は byte 不変 |
| `CANDIDATE-U-GUARDTIMEOUT-010` | canary.11 の実 settings で、agent-guard の statusMessage を canary.7 の文言にした (公開した bootstrap、timeout 60。L6 の移行元 (5)、#2317 の観測形) | 戻り値 true。agent-guard は現行の bootstrap と `hookTimeoutSeconds(id)` になり、statusMessage は canary.7 の文言のまま。work-guard も現行の登録になる |
| `CANDIDATE-U-GUARDTIMEOUT-011` | canary.7 → canary.11 → canary.14 の経路の settings。公開した canary.7 の実 bytes (`dev/tests/support/canary7-claude-settings.ts`) の guard 2 つを、canary.11 の移行の書き込み結果 (1 つ前の bootstrap、timeout 60、各 guard の canary.7 の statusMessage) にしたもの。移行前は `checkSetupSmoke` が `claude-hook` の欠落を報告する | 戻り値 true。guard 2 つが現行の登録になり、guard 以外の bytes は不変。移行後は `checkSetupSmoke` が `claude-hook` の欠落を報告しない。2 回目の呼び出しは false で file は byte 不変 (冪等) |
| `CANDIDATE-U-GUARDTIMEOUT-012` | 010 の形 (移行元 (5)) で、agent-guard の timeout が 17 | 戻り値 true だが agent-guard は byte 不変 (利用者の値)。work-guard だけ移る |
| `CANDIDATE-U-GUARDTIMEOUT-013` | canary.7 の旧 argv 形 (`blockOnFailure`、canary.7 の statusMessage) で timeout 60 の guard 2 つ (移行元の全数に入らない形) | 戻り値 false、file は byte 不変。`checkSetupSmoke` は従来どおり `claude-hook` の欠落を報告する (未知の形の報告) |
| `CANDIDATE-U-GUARDTIMEOUT-014` | 011 の settings で、一時 file を書いた後・rename の前に file を別の内容へ書き換える (`dev/tests/consumer-claude-guard-migration-race.test.ts` と同じ注入) | `consumer_runtime_settings_changed` の例外。file は書き換えた後の bytes のままで移行の内容を含まず、`.ut-tdd-guard-settings-*.tmp` は残らない |

`CANDIDATE-U-GUARDTIMEOUT-005` は #2152 の導入後の公開 bootstrap の移行を、timeout だけでなく bootstrap も現行へ移す期待に改めた (canary.12 の公開前受入 C の 1 の FAIL を受けた)。

`CANDIDATE-U-GUARDTIMEOUT-010` は #2317 で期待を「書き換えない」から「移す」に改めた。この形は公開していない組合せではなく、canary.11 の移行が canary.7 の登録から書いた形である (L6 「移行元の全数」)。既存のテストの 010 は、実装の PR で同じ ID のまま期待を改める (Red → Green)。

既存の `U-RTUPD-012`・`013` (canary.7 の標準 settings の移行) の oracle は、移行後の guard の timeout が 5 のまま保たれる前提を、`hookTimeoutSeconds(id)` へ改める。

## Codex の `.codex/hooks.json` (L6 §2)

fixture は L6 §2.4 の実 bytes (`dev/tests/support/canary7-codex-hooks.ts`、`dev/tests/support/canary10-codex-hooks.ts`) に限る。取得できないうちは 015〜017 を Red にしない。

| ID | 入力 | 期待結果 |
| --- | --- | --- |
| `CANDIDATE-U-GUARDTIMEOUT-015` | 公開した canary.7 の実 `.codex/hooks.json` (移行元 (C1)・(C3)) | `{ written: true, unrecognized: [] }`。agent-guard・work-guard の `timeout` が `hookTimeoutSeconds(id)` になり、`matcher`・`command`・`statusMessage` (canary.7 の文言) は不変。`description`・SessionStart・PostToolUse・Stop の bytes と元の字下げ・改行は不変 |
| `CANDIDATE-U-GUARDTIMEOUT-016` | 公開した canary.10 の実 `.codex/hooks.json` (移行元 (C2)・(C3)) | 015 と同じ移行 (statusMessage は canary.8 以降の文言のまま) |
| `CANDIDATE-U-GUARDTIMEOUT-017` | 015 の移行後の file に 2 回目の呼び出し。別に、現行の生成物 (canary.11 以降、timeout 60) の file | どちらも `{ written: false, unrecognized: [] }`、file は byte 不変 (冪等) |
| `CANDIDATE-U-GUARDTIMEOUT-018` | canary.7 の実 file で、work-guard の timeout が 17 | agent-guard だけ移り `written: true`。work-guard は byte 不変で、`unrecognized` は `["work-guard"]` |
| `CANDIDATE-U-GUARDTIMEOUT-019` | 標準の matcher のまま移行元に一致しない形を 1 つずつ置いた file: (a) canary.7 の agent-guard の文言に timeout 60、(b) (C3) に追加のフィールド、(c) (C1) の command を利用者が書き換えたもの、(d) (C3) の標準の matcher・command・`timeout: 5` のまま `statusMessage` だけを表に無い文言 (例 `"work-guard: custom"`) にしたもの (agent-guard の entry は置かない) | どれも `{ written: false }`、file は byte 不変。`unrecognized` はその guard の id を 1 件含む ((d) は `["work-guard"]`)。(d) は `statusMessage` を照合から外す実装 (timeout・matcher・command だけで移行元と判定する) を落とす |
| `CANDIDATE-U-GUARDTIMEOUT-020` | canary.7 の実 file で、一時 file を書いた後・rename の前に file を別の内容へ書き換える | `consumer_runtime_settings_changed` の例外。file は書き換えた後の bytes のまま、`.ut-tdd-guard-hooks-*.tmp` は残らない。`.claude/settings.json` は byte 不変 |
| `CANDIDATE-U-GUARDTIMEOUT-021` | `.codex/hooks.json` が無い / symlink / 不正な JSON / `hooks.PreToolUse` が無い | どれも `{ written: false, unrecognized: [] }`、書き込みをせず例外も出さない |
| `CANDIDATE-U-GUARDTIMEOUT-022` | `update` に、Claude が 011 の形、Codex が canary.7 の実 file の consumer を渡す。別に、`update` の `fault` を barrier が `beforeCodexGuardMigration` (L6 §2.3) のときだけ例外を投げる callback にして版上げし、その後 `fault` なしで同じ Release の setup を再実行する (replay) | `written` は `[".claude/settings.json", ".codex/hooks.json"]` の順で各 1 回。018 の形を渡すと `notices` に `codex_guard_migration_skipped:work-guard` が 1 件入る。例外の注入では callback がちょうど 1 回 (その barrier で) 到達し、`consumer_runtime_indeterminate:post_publish` になる。その直後の `.claude/settings.json` は移行済み、`.codex/hooks.json` の guard は `timeout: 5` のまま (#2266 が未実装なら fixture と bytes 同一)。その後の replay で Codex の guard だけが移り、Claude の file は byte 不変のまま。反例: barrier を Claude の移行の前に置く (注入直後に Claude の file が未移行) / barrier を呼ばない (callback が到達しない) / replay から `migrateCanary7CodexGuards` の呼び出しを外す |

## 改訂履歴

| 日付 | Issue | 内容 |
|---|---|---|
| 2026-12-01 | #2091 | 新設 (001〜010) |
| 2026-12-07 | #2317 | 010 の期待を「移す」に改め、canary.7 由来の経路 (011)、利用者の値 (012)、未知の形 (013)、競合時の元の bytes の保持 (014) を足した |
| 2026-12-07 | #2293 | Codex の guard の移行の 015〜022 を足した |
| 2026-12-07 | #2293 | review FLAG (round 1) の是正: 019 に `statusMessage` だけが未知の形 (d) を足した。022 の注入点を L6 §2.3 の `beforeCodexGuardMigration` に固定した |
