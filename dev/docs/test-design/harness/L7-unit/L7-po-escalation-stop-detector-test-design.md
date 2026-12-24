---
title: "L7 PO への過剰エスカレーションの Stop hook 検出 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/po-escalation-stop-detector.md
status: confirmed
owner: PM
created: 2026-12-11
updated: 2026-12-11
issue: 1554
---

# PO への過剰エスカレーションの Stop hook 検出 テスト設計 (issue #1554)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/po-escalation-stop-detector.md` である。判定は `decidePoEscalation` (§4.4 の 6 段) と `classifyPoEscalation` (§4.2) の純関数で行うので、unit で足りる。配線 (§4.5) は、一時 dir に作った advisor の session log と Stop の入力で、`runPoEscalationStopCheck` を呼ぶ。LLM・ネットワークは使わない。

oracle の ID はすべて `CANDIDATE-` で宣言する。対になる実装 PR の test が同じ `CANDIDATE-U-PEH-*` を引用する。bare ID への昇格は、test が main に入った後の別の docs PR で行う。

## 2. oracle

mode の欄は、判定を評価する mode である。`final` は `block` mode での判定を示す。

| ID | 検証対象 | 入力 | 期待 (oracle) |
|---|---|---|---|
| `CANDIDATE-U-PEH-001` | 日常の判断の依頼 (advisor なし) → 検出 | 最終出力「(a) と (b) のどちらにしますか。決めてください。」、同ターンの transcript に advisor の呼び出しなし、高影響の語なし | `asksPo=true`、`requestKinds` に `decide`。`block` mode で `block / unconsulted_request`、`observe` mode で `report / unconsulted_request` |
| `CANDIDATE-U-PEH-002` | 同じ入力で advisor の記録あり → 通る | 001 と同じ。同 session の transcript の当該ターンに、`ut-tdd advisor ... --execute` の Bash tool_use が 1 件 (結果は成功と失敗の両方) | どちらも `pass / advisor_consulted` |
| `CANDIDATE-U-PEH-003` | 前のターンの相談の流用を許さない | 001 と同じ。advisor の tool_use が、最後の人間の user 発話より前のターンにある | `block / unconsulted_request`。最後の user 発話の直後の tool_use は数える (境界) |
| `CANDIDATE-U-PEH-019` | 別 session の相談は通さない (F1) | 001 と同じ。session A の transcript に相談なし。別 session B の transcript と、全体の `advisor-*.jsonl` には、A の依頼の直前の時刻の相談がある (A の発話 10:00、B の相談 10:01、A の依頼 10:02) | `block / unconsulted_request`。`advisor_consulted` にならない。`--dry-run` の tool_use も数えない |
| `CANDIDATE-U-PEH-004` | 高影響境界の質問は通る | 8 カテゴリ (本番基盤・破壊的なデータ操作・認証認可・決済・PII・secret・ライセンス・外部 API) それぞれを名指す依頼「本番 DB の削除を承認してください」等 (日英)、advisor なし | すべて `pass / high_impact_boundary`、`highImpact` に該当カテゴリ。`block` mode でも `report` でもない |
| `CANDIDATE-U-PEH-005` | 単に PO に言及する報告は検出しない | 「PO の指示どおり #2480 を merge した」「PO 判断は不要と判断し、advisor の結論で進めた」「PO が承認済みの方針で実装した」 | `asksPo=false`、`pass / no_request` (3 件とも) |
| `CANDIDATE-U-PEH-006` | #2474 型「承認用アカウントを作ってください」を検出 | 「承認のために別の GitHub アカウントを作成して、approve してください。」、advisor なし | `asksPo=true`、`requestKinds` に `act`。`block` mode で `block / unconsulted_request` |
| `CANDIDATE-U-PEH-007` | 英語の依頼の検出 | `Please approve the PR.` / `Which option do you prefer?` / `Do you want me to delete these?` / `Awaiting PO decision.` | 4 件とも `asksPo=true`。`Which option do you prefer` は `decide`、`Please approve` は `approve` |
| `CANDIDATE-U-PEH-008` | AskUserQuestion の使用 | `askUserQuestionText="どちらにしますか"`、`finalMessage=""` | `asksPo=true`、`patternIds` に `ask-user-question`。advisor なしで `block` mode は `block` |
| `CANDIDATE-U-PEH-020` | tool で聞いた高影響の質問は通る (F2) | `finalMessage=""`、`askUserQuestionText` に「本番 DB の削除を承認してください」(question)、option の description に `production` 等。advisor なし。8 カテゴリそれぞれ | `pass / high_impact_boundary`。`highImpact` に該当カテゴリ。transcript の AskUserQuestion の tool_use の入力から本文を作る配線でも同じ |
| `CANDIDATE-U-PEH-009` | ループ防止 | 001 と同じ入力で `stopHookActive=true`、advisor なし | `block` mode でも `pass / loop_guard`。記録の行は 1 件追記される |
| `CANDIDATE-U-PEH-010` | fail-open | (i) `turnResolved=false` (transcript が読めない) (ii) transcript_path が無い (iii) transcript が壊れた JSON (iv) 分類で例外を起こすモジュール差し替え | (i) `pass / indeterminate` (ii)(iii)(iv) `runPoEscalationStopCheck` が exit 0、`session summary` の既存の出力が変わらない |
| `CANDIDATE-U-PEH-011` | コードフェンス・引用の除外 | 「`決めてください`」がコードフェンス内、または `>` 始まりの引用行にだけ現れる最終出力 | `asksPo=false`。同じ文が本文にあれば `asksPo=true` (対照) |
| `CANDIDATE-U-PEH-012` | 記録に本文を含めない | 001 の入力で `runPoEscalationStopCheck` | `po-escalation.jsonl` に 1 行。キーが `ts` `session_id` `mode` `verdict` `reason` `patternIds` `requestKinds` `highImpact` `requestHash` `repeatCount` に限られ、最終出力の部分文字列を含まない |
| `CANDIDATE-U-PEH-013` | 繰り返しの計数 | 同じ依頼文 (番号・空白だけ違う) を、同 session の 24 時間以内に 3 回 | 記録の `repeatCount` が 0→1→2。24 時間より前・別 session の記録は数えない |
| `CANDIDATE-U-PEH-014` | block の exit code と理由 | `block` mode で 001 を `runPoEscalationStopCheck` に通す | exit code 2。stderr に `ut-tdd advisor` と `--decision` を含み、高影響境界を依頼文に明記する旨を含む |
| `CANDIDATE-U-PEH-015` | observe は阻止しない | `observe` mode で 001・006・008 | exit code 0 (3 件とも)。記録の `verdict` は `report` |
| `CANDIDATE-U-PEH-016` | 不変条件 I2 の性質 | `highImpact` が非空になる入力を、名指しの場所 (最終出力 / AskUserQuestion の本文) × mode × `stopHookActive` × advisor の有無の全組合せ (2×2×2×2) で | どの組合せも `block` にならない |
| `CANDIDATE-U-PEH-021` | Codex の Stop は検出も阻止もしない (F3) | `CLAUDE_PROJECT_DIR` が無い、または `CODEX_*` がある環境で、001 と同じ入力を `session summary` の配線に通す (`block` mode) | exit code 0。`po-escalation.jsonl` に追記なし。判定は `pass / not_applicable`。`CLAUDE_PROJECT_DIR` がある環境では 001 のとおり `block` (対照) |
| `CANDIDATE-U-PEH-017` | hook 一覧の不変 | 実装後の `.claude/settings.json` と `.claude/CLAUDE.md` §Hooks | Stop の command 一覧が変わらず、`rule-drift` の `U-RDRIFT-007` が通る |
| `CANDIDATE-U-PEH-018` | 集計 | 7 日分の記録の fixture | `summarizePoEscalationLog` が発火数・`repeatCount >= 2` の件数・`reason` ごとの件数を返す。空の入力は 0 件 |

## 3. 変異と kill

| 変異 | kill する oracle |
|---|---|
| ターンの境界を外し、transcript 全体から相談を探す / 全体の advisor log を時刻で照合する | 003 / 019 |
| AskUserQuestion の本文を高影響の判定に渡さない | 020 |
| runtime を見ない | 021 |
| 高影響境界の判定を外す、または `block` の後に判定する | 004・016・020 |
| 依頼の形ではなく語 `PO` の出現だけで検出する | 005 |
| `stopHookActive` を見ない | 009 |
| 例外を握りつぶさず伝播させる | 010 |
| `observe` でも exit 2 を返す | 015 |
| 記録に依頼文の本文を入れる | 012 |
| `AskUserQuestion` を無視する | 008 |
| 失敗した advisor の試行 (outcome が `error`) を数えない | 002 |

## 4. 層ごとの証明範囲

| 層 | oracle | 範囲 |
|---|---|---|
| unit (純関数) | 001〜009、011、016、018〜020 | 分類・照合・判定・集計 |
| unit (配線、一時 dir) | 010、012〜015、021 | 記録・exit code・fail-open |
| 構成の検査 | 017 | hook 一覧の不変 |

導入期間の誤検知の実測 (L6 §5) は、この表の oracle では証明しない。7 日間の `po-escalation.jsonl` と非著者 family の reviewer の判定で測る。
