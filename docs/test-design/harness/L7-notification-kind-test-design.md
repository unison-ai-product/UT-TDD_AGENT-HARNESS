---
title: "L7 通知の種類 noticeKind テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/notification-kind.md
status: draft
updated: 2026-12-11
issue: 1062
---

# 通知の種類 `noticeKind` テスト設計 (Pack#46、issue #1062)

対になる設計文書は `docs/design/harness/L6-function-design/notification-kind.md` である。

## 1. oracle (Pack#46)

先行 Red を持たない新規 oracle なので、`CANDIDATE-` のまま宣言する。対の code / test PR が同じ ID を引用し、昇格は引用するテストが main に入った後の別の docs PR で行う。fixture は `L7-state-channel-consolidation-test-design.md` §2 と同じ (一時 git repo、runtime bus の entry を直接書き、Stop hook の選択関数・描画関数を直接呼ぶ)。

| 候補 ID | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| CANDIDATE-U-NOTIFKIND-001 | `noticeKind` key の無い entry (v3 / v4 / v1 の旧形) と、`noticeKind: "action"` の entry を pending に置き、Stop hook の選択を実行 | どちらも配送され、`exit 2` になる。`resolveNoticeKind` は両方 `action` | key なしを `status` や破棄として扱う (既定値の誤り) |
| CANDIDATE-U-NOTIFKIND-002 | `noticeKind: "status"` の entry だけを pending に置き、`waitForClaudeMemory` を短い `maxWaitMs` で実行 | `kind: "timeout"` を返し `exit 2` を出さない。entry は claim されず pending のまま (terminal marker なし)。待機時間は `maxWaitMs` を超えて延びない | `status` を配送する / claim する / `status` の到着で待機を延長・終了する |
| CANDIDATE-U-NOTIFKIND-003 | `status` と `action` を同時に pending に置いて Stop hook の選択 | `action` だけが配送され、`status` は pending のまま。`selectStopDeliverable` の返り値に `status` が 0 件 | `status` を `action` と同じ経路で選ぶ |
| CANDIDATE-U-NOTIFKIND-004 | `noticeKind` が `"progress"` / `""` / `1` / `null` の entry を読む | 落とさず `action` として配送され、監査 log に `notice_kind_unknown` が 1 行出る | 不明値を `status` として握りつぶす / entry を破棄する / 例外で hook を落とす |
| CANDIDATE-U-NOTIFKIND-005 | `notify claude --notice-kind foo`、および `memory add --notify-claude --notice-kind foo` | どちらも exit 1、`notice_kind_invalid`。runtime bus に entry なし。`memory add` では `.ut-tdd/memory` に新規ファイルも無い (検査が `writeMemory` より前) | 不正値を `action` に倒して発行する / 検査を書き込みの後ろへ置く |
| CANDIDATE-U-NOTIFKIND-006 | `--notice-kind` なしで `notify claude` と `memory add --notify-claude` を実行 | 作られた entry は `action` として読まれ、Stop hook が配送する。`noticeKind` key は無くてもよい (あるなら `action`) | 省略時を `status` にする |
| CANDIDATE-U-NOTIFKIND-007 | `purpose=review` の request を `noticeKind: "status"` で発行 (`review live-dispatch` 経路と entry の decode の両方) | 発行は `notice_kind_conflict` で拒否され entry を書かない。decode した場合も `action` として読まれ配送される | review に `status` を許す / decode で `status` を信じる |
| CANDIDATE-U-NOTIFKIND-008 | 同じ送り手 (`provider` + `sessionId`) の `status` を `createdAt` 昇順で 5 件、別の送り手の `status` 1 件、`action` 1 件を発行 | pending に残る `status` は同じ送り手の最新 1 件と別の送り手の 1 件の計 2 件、`action` は 1 件。古い 4 件は `status_superseded` の terminal marker を持ち、ファイルは削除されない。同時刻の 2 件は `id` の大きい方が残る。入力順を入れ替えても結果が同じ | 送り手を区別せず全体で 1 件にする / `action` も畳む / 畳まない / 最新ではなく最古を残す / 削除する / 入力順に依存する |
| CANDIDATE-U-NOTIFKIND-009 | pending の `status` を提示境界 (`SessionStart` digest、および配線されていれば `UserPromptSubmit`) で提示し、同じ session で再度提示。さらに `createdAt` を 24 時間超過させた `status` | 1 回目だけ 1 行 (`[UT_TDD_STATUS] ...`) が stdout に出て exit 0。stderr は空。2 回目は出ない (`status-seen/<sessionId>.json`)。別 session では出る。24 時間超過分は `status_expired` で提示されない。提示は `status` の claim・terminal 化を (期限切れ以外では) 起こさない | 毎回出す / stderr に出す / exit 2 にする / 提示で terminal 化して別 session に届かなくする / 期限切れを出す |
| CANDIDATE-U-NOTIFKIND-010 | `renderStatusLine` と `renderClaudeWakeMessage` の出力を、`status` と `action` それぞれで比較。本文に改行・`[`・`<` を含めた入力も与える | `status` の行は 1 行で、「再確認して処理」「error」「blocking」を含まない。`action` の描画は従来の文言 (「再確認して処理してください」) を保つ。本文の `[` / `<` は既存どおりエスケープされ、`status` の行が `[/UT_TDD_CLAUDE_INBOX]` を偽装できない | `status` にも処理の指示を付ける / `action` の文言を消す / 本文の改行で複数行にする |

本節の oracle はすべて機械判定である (人・PO の確認を期待値に含めない)。L6 `notification-kind.md` §6 の不変条件 (a)〜(e) は 002 / 001・004 / 007 / 008 / 009・010 が対応する。
