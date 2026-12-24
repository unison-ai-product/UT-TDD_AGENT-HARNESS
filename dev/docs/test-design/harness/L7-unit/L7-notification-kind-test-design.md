---
title: "L7 通知の種類 noticeKind テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/notification-kind.md
status: confirmed
owner: PM
updated: 2026-12-11
issue: 1062
---

# 通知の種類 `noticeKind` テスト設計 (Pack#46、issue #1062)

対になる設計文書は `dev/docs/design/harness/L6-function-design/notification-kind.md` である。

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
| CANDIDATE-U-NOTIFKIND-008 | 同じ送り手 (`provider` + `sessionId`) の `status` を `createdAt` 昇順で 5 件、別の送り手の `status` 1 件、`action` 1 件を発行。続けて、畳み込み後の `status_superseded` marker と期限切れ後の `status_expired` marker を、**実際の親 parser** (schema で分岐する既存の厳格 parser。v1 通知と v4 memory entry の両方) に通して再読込する | pending に残る `status` は同じ送り手の最新 1 件と別の送り手の 1 件の計 2 件、`action` は 1 件。古い 4 件は `status_superseded` の terminal marker (6 key、`supersededBy` は残した entry の完全な `id`) を持ち、ファイルは削除されない。同時刻の 2 件は `id` の大きい方が残る。入力順を入れ替えても同じ。再読込: 2 種の marker とも有効と読め、再起動後も pending に戻らない。無効例は fail-close で `notice_marker_invalid` が監査 log に 1 行出て、配送対象から外れる。無効例は、`status_superseded` で `supersededBy` が無い / `status_expired` に `supersededBy` がある / `noticeKind` が `status` でない entry に `status_*` がある / 未知の reason | 送り手を区別せず全体で 1 件にする / `action` も畳む / 畳まない / 最新ではなく最古を残す / 削除する / 入力順に依存する / 親 parser の許可 reason に `status_*` を足さず再読込で無効になる / 専用の緩い parser で読む |
| CANDIDATE-U-NOTIFKIND-009 | pending の `status` を `SessionStart` digest (および配線されていれば `UserPromptSubmit`) で提示し、同じ session で再度提示。別 session でも提示。`createdAt` を 24 時間超過させた `status` | 1 回目だけ 1 行 (`[UT_TDD_STATUS] ...`) が stdout に出て exit 0、stderr は空。2 回目は同じ session に出ない (`status-seen/<sessionId>.json`)、別 session には出る。24 時間超過分は `status_expired` marker (§4.1) を書き提示しない。提示は期限切れ以外では `status` を terminal 化しない | 毎回出す / stderr に出す / exit 2 にする / 提示で terminal 化して別 session に届かなくする / 期限切れを出す |
| CANDIDATE-U-NOTIFKIND-010 | `renderStatusLine` と `renderClaudeWakeMessage` の出力を、`status` と `action` それぞれで比較。本文に改行・`[`・`<` を含めた入力も与える | `status` の行は 1 行で、「再確認して処理」「error」「blocking」を含まない。`action` の描画は従来の文言 (「再確認して処理してください」) を保つ。本文の `[` / `<` は既存どおりエスケープされ、`status` の行が `[/UT_TDD_CLAUDE_INBOX]` を偽装できない | `status` にも処理の指示を付ける / `action` の文言を消す / 本文の改行で複数行にする |
| CANDIDATE-U-NOTIFKIND-011 | session S の `SessionStart` の **後に** `status` を発行 (`target` は `{ scope: "lane", provider: "claude" }`)。S の Stop hook を実行し、続けて別 session T の `SessionStart` を実行 | S の Stop は `status` を選ばず `exit 2` を出さない。T の `SessionStart` が `status` を 1 行提示する (`target.sessionId` による不一致で落とさない)。`status` は S 宛てに固定されていない。`role` 付きの `status` は同じ lane を宣言した session にだけ、`unbound` な session には提示されない (claim はしない) | `status` に `target.sessionId` を持たせる / 発行後の session を宛先にして他 session に出ない / `role` 付きを全 session に出す |
| CANDIDATE-U-NOTIFKIND-012 | S が `status` を提示済みの状態で、同じ session id の resume (`SessionStart` の再実行) と、新しい session id への交代 (`clear` / 再起動) | 同じ session id の再実行では出ない。新しい session id では、未期限の pending な `status` が 1 度だけ出る。提示のたびに `status_shown` が監査 log に出る | resume のたびに出す / session が変わっても出ない / `status-seen` を session id で分けない |
| CANDIDATE-U-NOTIFKIND-013 | `UserPromptSubmit` が未配線の状態で、pending な `status` が 2 送り手分 (計 2 件) ある宛先へ `action` を 1 件発行し、Stop hook を実行 | 1 回の `exit 2` の block に `action` の通知と、末尾に `[UT_TDD_STATUS]` 1 行ずつ 2 行が載る。`status` の行は「再確認して処理」・error・blocking を含まない。追加の Stop block は作られない。`status` は terminal 化せず `<id>.shown` が残り、同じ session の次の配送には出ない。6 件以上の pending では最新 5 件までに制限される。`action` が無いときは相乗りしない | `status` 専用の block を作る / 処理の指示を付ける / 毎回付ける / 上限なし |
| CANDIDATE-U-NOTIFKIND-014 | 一度も提示されていない `status` を `createdAt` から 24 時間超過させ、期限切れの処理を実行。比較として、提示済みの `status` (`<id>.shown` あり) も同じ時間経過させる | 前者は `status_expired` marker と、監査 log の `status_expired_unshown` 1 行。後者は `status_expired` marker と監査 log の `status_expired` 1 行。どちらも提示されない。同じ entry への二重実行で行が増えない (no-clobber) | 提示の有無を区別せず 1 種類の行にする / 期限切れを無記録にする / 二重に記録する |
| CANDIDATE-U-NOTIFKIND-015 | pending な `status` を持つ全状態の列挙 (未提示 / 提示済み / 畳み込み済み / 期限切れ) と、各状態から到達できる提示経路 (`SessionStart` / `action` への相乗り / `UserPromptSubmit`) の対応を、関数の戻り値から導く | 未期限で未提示の `status` は、`SessionStart` か `action` 相乗りのどちらかで提示できる経路を必ず 1 つ以上持つ。経路が 1 つも無いまま pending になる状態は無い。提示されないまま期限切れになった場合は 014 の記録が出る (損失は黙らない) | 宛先を session に固定して経路が 0 になる / 相乗りを action の無い場合にも期待して欠落を放置する |

本節の oracle はすべて機械判定である (人・PO の確認を期待値に含めない)。L6 `notification-kind.md` §6 の不変条件 (a)〜(g) は 002 / 001・004 / 007 / 008 / 009・010 が対応する。(f) は 008、(g) は 009・011〜015 が対応する。
