---
title: "L7 右腕文書の workflow 検査 v2 対応 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/function-spec.md
status: confirmed
created: 2026-12-23
issue: 2868
owner: PM
---

# 右腕文書の workflow 検査の schema v2 対応 テスト設計 (issue #2868)

## 1. 位置付け

対になる設計は `function-spec.md` の `analyzeRightLungDocGovernance` の行である。共有の `L7-unit-test-design.md` には行を足さない。本書は oracle を `CANDIDATE-U-RLG-005`〜`012` として宣言する (対応する test が main に入った後の別 PR で正式 ID へ昇格する)。この宣言は実行済みや Green を主張しない。

## 2. fixtures

一時ディレクトリの repo を使う。正本の v1 契約をメモリ上で v2 の最終構成に組み替えた契約と、正本の `vmodel-layer-registry.yaml` の写しを置き、各 `governance_artifact` に 9 項目と case ID の行を持つ最小の文書を作る。repository の契約と文書は書き換えない。各 oracle は基準の入力に 1 つだけ変更を加える。

## 3. oracle

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `CANDIDATE-U-RLG-005` | v2 の最終構成の基準入力 | discrepancy register の obligation を除く 6 件と、legacy の G11 の 1 件の計 7 件を読み、違反 0 件 | DSR の文書に WORKFLOW 節を要求する / legacy の文書を黙って落とす |
| `CANDIDATE-U-RLG-006` | discrepancy register の obligation の (a) `required_artifacts`、(b) `evidence_families` に他の値を 1 つ足す | 対象に残り、節の不足が違反になる | 1 つの値を含むだけで対象から外す / 層番号 L8 を直書きして外す |
| `CANDIDATE-U-RLG-007` | L9 / L10 / L11 の文書の節を、それぞれ G8 / G9 / G10 の番号にする | 違反 0 件 | 現在の番号しか受け付けず、移動直後の文書を拒む |
| `CANDIDATE-U-RLG-008` | (a) L9 の節を G7、(b) G10、(c) L12 の節を G11 の番号にする | その文書が `<現在の gate>-WORKFLOW` の不足で違反になる | 「1 つ前なら何でもよい」や任意の番号を受け付ける / `v31_layers` が 2 件の行で旧番号を受け付ける |
| `CANDIDATE-U-RLG-009` | legacy の G11 の文書の節を G10 の番号にする | `G11-WORKFLOW` の不足で違反になる | legacy の文書にも旧番号の受け付けを適用する |
| `CANDIDATE-U-RLG-010` | legacy の G11 の文書を消す | `canLoadRightLungDocGovernanceInput` は false で、読み込みは例外を投げる | 欠けた legacy の文書を飛ばして合格にする |
| `CANDIDATE-U-RLG-011` | schema v1 の基準入力で、L9 の節を G8 の番号にする | 右腕の全 7 件を対象にし、L9 は `G9-WORKFLOW` の不足で違反になる | 旧番号の受け付けを v1 にも適用して判定を緩める |
| `CANDIDATE-U-RLG-012` | v2 の最終構成で、registry を (a) 消す、(b) YAML として不正にする、(c) `layers` を無くす、(d) `layers` を空にする、(e) 行の `v31_layers` を文字列にする | どれも `canLoadRightLungDocGovernanceInput` は false、読み込みは例外、`checkRightLungDocGovernance` は `ok: false` | 固定の旧番号へフォールバックする / 旧番号なしで判定を続けて合格にする |

v2 の path-only 段階は v1 と同じ扱いで、既存の H_move 経路の test が守る。

## 4. 範囲と実行

file と一時ディレクトリだけを使い、git とネットワークは使わない。実行環境による分岐は置かない。
