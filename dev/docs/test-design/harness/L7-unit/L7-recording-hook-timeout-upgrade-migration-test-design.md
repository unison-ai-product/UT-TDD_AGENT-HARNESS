---
title: "L7 recording hook timeout upgrade migration test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/recording-hook-timeout-upgrade-migration.md
status: confirmed
updated: 2026-12-07
issue: 2266
---

# 版上げでの canary.7 の記録 hook の timeout の移行テスト設計 (issue #2266)

[L6 recording-hook-timeout-upgrade-migration](../../../design/harness/L6-function-design/recording-hook-timeout-upgrade-migration.md) を検証する。

## 1. 位置付けと工程

1. **Red の PR**: 本書の oracle を `dev/tests/consumer-recording-hook-timeout-migration.test.ts` に `it.fails` で置き、`dev/tests/support/canary7-codex-hooks.ts` (L6 §5 の実 bytes の fixture) を同じ PR で入れる。`src/` を変えない。対象の関数がまだ無いことで落ちる弱い Red なので、実装 PR は `it` に戻す前に、下の表の「殺す mutant」を 1 つずつ入れてその oracle が落ちることを確かめ、PR 本文に記録する。
2. **実装 PR**: `it.fails` を `it` に戻す。`docs/design/` と `docs/test-design/` を変えない。

001〜010 は一時 dir (`mkdtemp`) に置いた consumer の file に対して `migrateCanary7RecordingHooks` を直接呼ぶ。011〜013 は同じく一時 dir の consumer で、`update` と replay の経路 (`U-RTUPD-012`・`013` と同じ fixture の作り方) を通す。実プロセス・ネットワーク・開発 repo の file を使わないので、Windows と POSIX の両方で `skipIf` なしに走る。改行は fixture の bytes (LF) のほか、`\r\n` に変えた形も 004 で通す。

## 2. fixture

- `canary7SettingsRaw` (`dev/tests/support/canary7-claude-settings.ts`): 公開した canary.7 が生成した Claude の settings の実 bytes。PostToolUse と Stop の session summary が 5、SessionStart が 30、SubagentStop が 5、claude-memory-wake が 930。
- `canary7CodexHooksRaw` (`dev/tests/support/canary7-codex-hooks.ts`、本 Red で追加): 公開した canary.7 が生成した `.codex/hooks.json` の実 bytes。先頭の注記に元の SHA-256 を記録する。guard 2 本と記録 hook 3 本がすべて 5。
- 期待値の entry は、fixture の entry を JSON として読み、`timeout` だけを `hookTimeoutSeconds(id)` に置き換えて作る。現行の template の描画結果を期待値にしない (L6 §5)。

## 3. oracle

| ID | 入力 | 期待結果 | 殺す mutant |
| --- | --- | --- | --- |
| `CANDIDATE-U-RECHOOKMIG-001` | `.claude/settings.json` = `canary7SettingsRaw`、`.codex/hooks.json` は無い | 戻り値 `[".claude/settings.json"]`。PostToolUse と Stop の session summary の `timeout` が `hookTimeoutSeconds("post-tool-use")`・`hookTimeoutSeconds("session-summary")` になる。その 2 つの matcher object を除く bytes は fixture と同じ (SessionStart 30、SubagentStop 5、claude-memory-wake 930、guard 5 のまま) | Claude の表を空にする / Stop の 2 entry をまとめて照合して claude-memory-wake も変える |
| `CANDIDATE-U-RECHOOKMIG-002` | `.codex/hooks.json` = `canary7CodexHooksRaw`、`.claude/settings.json` は無い | 戻り値 `[".codex/hooks.json"]`。SessionStart・PostToolUse・Stop の `timeout` が `hookTimeoutSeconds(id)` になる。guard 2 本 (5) と `description` を含む他の bytes は fixture と同じ | Codex の file を見ない / Codex の guard も移す |
| `CANDIDATE-U-RECHOOKMIG-003` | 001 と 002 の両 file を置き、2 回続けて呼ぶ | 1 回目は `[".claude/settings.json", ".codex/hooks.json"]` (この順)。2 回目は `[]` で、両 file とも 1 回目の後の bytes のまま (冪等) | 移行先も移行元とみなして再書き込みする / 戻り値の順を変える |
| `CANDIDATE-U-RECHOOKMIG-004` | 001 の fixture の改行を `\r\n` にした file | 移行した entry も `\r\n` と元の字下げで描画され、他の bytes は不変 | 再描画で改行を `\n` に固定する |
| `CANDIDATE-U-RECHOOKMIG-005` | 001 の fixture で PostToolUse の `timeout` を 30 にし、Stop の session summary は 5 のまま | PostToolUse の matcher object は bytes 不変。Stop の session summary だけが移る | `timeout` の照合を外し、標準の形なら値にかかわらず移す |
| `CANDIDATE-U-RECHOOKMIG-006` | 002 の fixture で 3 本の記録 hook をすべて 30 にした file (canary.8〜10 の形に相当) | 戻り値 `[]`、file は bytes 不変 | 30 を公開した値として移行元に足す |
| `CANDIDATE-U-RECHOOKMIG-007` | 001 の fixture で Stop の session summary の `statusMessage` を現行の文言 (`session-log: work digest summary (fail-open)`) にし、`timeout` は 5 | その matcher object は bytes 不変 (公開していない組合せ)。PostToolUse だけが移る | `statusMessage` を照合から外す |
| `CANDIDATE-U-RECHOOKMIG-008` | 001 の fixture で PostToolUse の hook に利用者のフィールド (`"async": false`) を足した file | その matcher object は bytes 不変 | deep-equal を「移行元のフィールドを含む」部分一致にする |
| `CANDIDATE-U-RECHOOKMIG-009` | 001 の fixture で PostToolUse の matcher object の中に `"timeout"` の key を重複させ、後の値を 5 にした file (JSON 値は移行元と同じ、bytes の token 数が違う) | その matcher object は bytes 不変 | token 数の一致の検査を外す |
| `CANDIDATE-U-RECHOOKMIG-010` | `.claude/settings.json` が symlink / 不正な UTF-8 / 不正な JSON / `hooks.PostToolUse` と `hooks.Stop` が無い、のそれぞれと、`.codex/hooks.json` = `canary7CodexHooksRaw` | 戻り値 `[".codex/hooks.json"]`。Claude 側は bytes 不変で例外を投げない。symlink の先の file も不変 | 読めない file を例外にする / symlink を辿って書く |
| `CANDIDATE-U-RECHOOKMIG-011` | `canary7SettingsRaw` と `canary7CodexHooksRaw` を持つ consumer の版上げ (`U-RTUPD-012` と同じ `update` の経路) | `written` が `[".claude/settings.json", ".codex/hooks.json"]`。Claude の guard (`U-RTUPD-012` の期待) と記録 hook の両方が移り、Codex の記録 hook 3 本が移る | `update` から本関数の呼び出しを外す / `written` を Claude に固定したままにする |
| `CANDIDATE-U-RECHOOKMIG-012` | 011 と同じ consumer で、現行版が有効なまま同じ Release の setup を再実行する (`U-RTUPD-013` の replay の経路) | 1 回目の再実行で記録 hook が移る。もう 1 回の再実行では両 file とも bytes 不変。bundle・pointer・history は bytes 同一 | replay から本関数の呼び出しを外す |
| `CANDIDATE-U-RECHOOKMIG-013` | 011 と同じ consumer の版上げで、`update` の `fault` を `afterClaudeRecordingMigration` のときだけ例外を投げる callback にする (Claude の書き込みの成功後、Codex の書き込みの前の失敗)。その後、`fault` なしで同じ Release の setup を再実行する。書き込みは既存の fs の spy (`dev/tests/support/consumer-runtime-update-fs-spy.ts` の `runtimePointerIo`) で観測する。1 回目の失敗の直後に spy の `settingsPath` を `.claude/settings.json` にして `settingsDirectWrites` と `settingsRenameCalls` を空にし、spy を有効にしてから再実行を始め、最初の再実行の完了で記録を読む。`.codex/hooks.json` についても同じ spy の観測を別に行う (spy の観測対象の path を Codex の file にした 2 つ目の記録を足す) | 1 回目: `consumer_runtime_indeterminate:post_publish` で失敗し、`.claude/settings.json` は guard と記録 hook が移行済み、`.codex/hooks.json` は fixture と bytes 同一。最初の再実行: `already-installed` の replay の経路で、`.claude/settings.json` への書き込みが 0 回 (`settingsDirectWrites` が空、宛先が Claude の file の `renameSync` が 0 件)。`.codex/hooks.json` への rename はちょうど 1 回で、記録 hook 3 本だけが移る。`.claude/settings.json` の bytes と mtime、runtime の pointer・bundle・history の bytes は 1 回目の失敗の直後と同一。もう 1 回の再実行では両 file への書き込みが 0 回 | 注入点を Claude の書き込みの前に置く / replay から本関数の呼び出しを外す / Codex が未移行の replay のときだけ Claude の file を同じ bytes で再保存する (bytes の比較では通るが、書き込みの回数で落ちる) / 再実行で runtime を再 publish して history を増やす |

## 4. 既存の oracle との関係

- guard の移行の oracle (`CANDIDATE-U-GUARDTIMEOUT-001`〜`010`) は、走査の共有 (L6 §4) の後も同じ期待で通る。実装 PR はそれらを変えない。
- `U-RTUPD-012` の「対象の 2 つの matcher object を除く全 bytes は fixture と一致する」は、`update` が記録 hook も移すので、Claude の PostToolUse と Stop の session summary の matcher object も除く比較になる。`L7-consumer-runtime-update-test-design.md` の `U-RTUPD-012` の行は本 PR で同じ範囲に改めた。実装 PR は `U-RTUPD-012` のテスト (`dev/tests/support/consumer-runtime-claude-guard-migration-oracles.ts`) の比較の範囲だけをこれに合わせる。
