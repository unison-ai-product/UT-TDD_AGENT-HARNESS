---
title: "L7 Claude model alias test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/claude-model-alias.md
status: confirmed
updated: 2026-12-22
issue: 733
owner: PM
---

# Claude の model 指定の alias 化 テスト設計 (issue #733)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/claude-model-alias.md` である。test は既存の `dev/tests/model-id-ssot-drift.test.ts` に足す。

## 2. fixture

実 repo の file と純粋関数だけを使う。provider の CLI は起動しない。alias の解決先は CLI の版で決まるので、unit test では固定せず、実装 PR に probe の実測を残す。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-MODELALIAS-001` | 指定値 | 入力: `MODEL_IDS.claude`、`CLAUDE_MODEL_FAMILY_CATALOG`、blind-review lane。期待: 4 family とも値は family 名の alias、blind-review は `opus`。unit |
| `CANDIDATE-U-MODELALIAS-002` | 版付き ID の再混入 | 入力: `src/`・`dev/scripts/`・adapter テンプレート・hook・指示ファイル・`operating-rules-*.md` (価格表・記録の検証定数・過去の literal を説明するコメントを除く)。期待: 版付きの Claude ID が 0 件。unit |
| `CANDIDATE-U-MODELALIAS-003` | 版付き ID の表引き | 入力: 各 family の版付き ID (`5-2` / `5-5` / `5-6` / 将来版 / 日付付き)。`[1m]` の付いた版付き ID と alias (`claude-opus-5-6[1m]`、`opus[1m]`、`claude-sonnet-5-6[1m]`)。未知の対照: `claude-opus`、`claude-opus-next`、`claude-opus-5-6-mini`、`claude-opus-5-6[2m]`、`claude-opus-5-6[1m][1m]`、`claude-mythos-5`、`claude-mythos-5[1m]`、`gpt-6.1-sol[1m]`、`best`、`gpt-opus-5`、`toString`。Codex の対照: `gpt-6.1-sol`、`gpt-6-luna`。期待: 版付き ID は floor・author model・effort の次段・advisor 多用の判定が alias と同じ (同じ model で effort だけを上げる段は、入力の model 文字列を返す)。`[1m]` の付いたものは、floor と author model の判定が接尾語の無いものと同じ。未知の対照は、claude の floor 未満で、claude の author としては `review_author_model_unknown`。Codex の対照は `canonicalModelId` が書き換えず、codex の author としては受理し、claude の author としては `review_author_model_family_mismatch`。codex の floor は `gpt-6.1-sol` が満たし、`gpt-6-luna` は満たさない。unit |
| `CANDIDATE-U-MODELALIAS-004` | `fable` の受理 | 入力: `fable` を provider 判定・team schema・claude の advisor 経路へ渡す。期待: provider は claude、schema は受理、advisor の model は `fable`。unit |
