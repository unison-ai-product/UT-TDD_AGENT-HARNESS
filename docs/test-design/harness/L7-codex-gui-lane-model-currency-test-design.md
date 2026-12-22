---
title: "L7 Codex GUI lane model currency test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/codex-gui-lane-model-currency.md
status: draft
updated: 2026-12-22
issue: 2939
owner: PM
---

# Codex GUI lane のモデルを最新世代に保つ テスト設計 (Issue #2939)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/codex-gui-lane-model-currency.md` である。本書は候補の oracle `CANDIDATE-U-CXGUI-001`〜`012` を記録する。正式 ID への昇格は、引用する test が main に入った後の docs PR で行う。

## 2. fixture

- hook の入力は、L6 §2.2 で採った形 (`tool_name: collaborationspawn_agent`、暗号化された `message` を含む) を固定 fixture にする。値は作り直し、実 session の ID や path は入れない。
- 最新の ID は astra `gpt-6.3-astra`、sol `gpt-6.2-sol`、terra `gpt-6.1-terra`、luna `gpt-6-luna` とし、port で渡す。実 Codex、実 `~/.codex` は使わない。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-CXGUI-001` | matcher | 入力: 現物と配布用テンプレートの `.codex/hooks.json`。期待: agent-guard の matcher が `collaborationspawn_agent`、`spawn_agent`、`spawn_agents_on_csv` に完全一致する。旧 matcher に戻した写しは adapter の検査が失敗する。反例: 実際の `tool_name` に一致しない matcher を合格にする検査。レベル: unit。 |
| `CANDIDATE-U-CXGUI-002` | 最新の Luna | 入力: 実形の fixture で `gpt-6-luna`、effort は指定なし、`medium`、`high`。期待: すべて終了コード 0。反例: Claude の系列の規則で拒否する実装。レベル: integration (hook の command を実行)。 |
| `CANDIDATE-U-CXGUI-003` | 古い世代 | 入力: `gpt-5.6-luna`、`gpt-6.1-sol`。期待: 終了コード 2 で、stderr に同じ系列の最新の ID と `fork_turns` の案内が出る。反例: 別の系列を勧める実装、警告だけで通す実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-004` | 指定なしと未知 | 入力: `model` 無し、空白、`gpt-reserve`、`luna`、`sonnet`。期待: すべて終了コード 2。指定なしの文には Luna の最新が入る。反例: 指定なしを通して root のモデルを引き継がせる実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-005` | 最新より新しい ID | 入力: 保存済みの最新が `gpt-6-luna` のときに `gpt-6.2-luna`。期待: 許可。反例: 完全一致だけを通し、新しい世代を止める実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-006` | 最新が不明 | 入力: 最新を求められない状態で `gpt-6-luna` と、`model` 無し。期待: 前者は許可され stderr に確かめられなかったことが出る。後者は拒否。反例: 黙って通す実装、GUI の作業を止める実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-007` | Claude 側の回帰 | 入力: `Agent` と `Task` の既存の fixture、`spawn_agents_on_csv`。期待: 判定は変わらない。反例: Codex の規則を Claude の道具に当てる実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-008` | root の知らせ | 入力: root が (a) `gpt-6.2-astra` / `medium`、(b) `gpt-6.3-astra` / `low`、(c) `gpt-6.3-astra` / `medium`。期待: (a) は旧世代と選択欄の案内、(b) は基準外の effort、(c) は 4 系列の最新の ID だけ。どの文も、切り替えたとは書かない。反例: 系列の選び方を誤りとして出す実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-009` | 繰り返しと変化 | 入力: 同じ session で UserPromptSubmit を 3 回。3 回目の前に Astra の最新が `gpt-6.4-astra` に変わる。期待: 1 回目に出て、2 回目は出ず、3 回目に旧世代の知らせが出る。反例: 毎回出す実装、SessionStart でしか比べない実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-010` | 対象の thread | 入力: `session_meta` が GUI の root、GUI の subagent、`codex_exec`。期待: 知らせは GUI の root だけに出る。反例: review の実行に知らせを混ぜる実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-011` | 失敗と大きな transcript | 入力: 最新を求められない、transcript が無い、末尾 4 MB に `turn_context` が無い 10 MB の transcript。期待: hook は終了コード 0。1 つ目は「確かめられない」と出て ID は出ない。2 つ目と 3 つ目は effort に触れない。反例: 全文を読む実装、古い ID を最新として出す実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-012` | 既定の設定と取得元 | 入力: 古い世代と `low` を既定に持つ `config.toml` で SessionStart。拡張機能の directory に 2 つの版を置く。期待: 既定についての知らせが出て、`config.toml` の bytes は変わらない。新しいほうの同梱 `codex` で一覧を取る。保存済みの結果が 1 時間以内なら取得は 0 回。反例: 利用者の設定を書き換える実装、npm の CLI の一覧を GUI に使う実装。レベル: integration。 |

## 4. 実機の確認 (CI 外)

hook を変えて Codex で承認した後、GUI の新しい turn で最新の Luna を 1 体、古い ID を 1 回起動し、前者が通り後者が拒否されること、知らせが lane の返答に出ることを確かめる。結果は Issue #2939 に記録する。
