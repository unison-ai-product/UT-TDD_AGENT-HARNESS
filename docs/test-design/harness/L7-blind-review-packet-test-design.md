---
title: "L7 blind review packet test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/blind-review-packet.md
status: confirmed
updated: 2026-12-10
issue: 2480
---

# blind review の packet 生成と反証の検査 テスト設計 (issue #2480)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/blind-review-packet.md` の §4 方式、§5 不変条件、§6 単体契約である。共有の `docs/test-design/harness/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-BLPKT-001`〜`009` を記録する。正式 ID `U-BLPKT-*` への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 純粋関数の test であり、実 repo・実ネットワーク・実 provider CLI は使わない。
- 抽出の入力は文字列のログ、packet の入力は object literal、tier の入力は `MODEL_IDS` の model 文字列を使う。
- 配線 (008) は `validCrossReviewSource` に最小の `ReviewReceiptSource` を組んで渡す。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-BLPKT-001` | 自由欄が入らない | 入力: `{ diff, oracle, exactHead, claim: "x" }` と `{ diff, oracle }` (鍵が足りない)。期待: どちらも `blind_packet_free_field` で拒否され、reason に `claim` の鍵名は出るが値 `x` は出ない。反例: 余分な鍵を黙って捨てる実装、値を reason に出す実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-002` | packet の中身 | 入力: 正しい 3 項目。期待: 本文に 3 項目の値が含まれる。空の diff / oracle は `blind_packet_input_empty`、16 進でない head は `blind_packet_head_invalid`。固定部分に行頭 `ATTACK:` / `VERDICT:` が無い。反例: 本文に author 識別を足す実装、行頭の `VERDICT:` を持つ実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-003` | ATTACK 行の計数 | 入力: 行頭 `ATTACK: a`、`ATTACK:` (空)、字下げ `    ATTACK: b`、`ATTACK: c` を含むログ。期待: `attackTrials` は 2。反例: 字下げや空の行を数える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-004` | 反証 0 件の PASS を降格 | 入力: `VERDICT: PASS` で `ATTACK:` 行が無い抽出結果。期待: `applyAttackDemotion` が `PASS-WEAK` を返し、入力 object は変わらない。反例: PASS のまま返す実装、入力を書き換える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-005` | 降格しない場合 | 入力: (a) `ATTACK:` 1 件の PASS、(b) PASS-WEAK、(c) FLAG (`attackTrials` 0)。期待: いずれも verdict は不変。反例: FLAG や PASS-WEAK を別の値へ変える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-006` | tier の比較 | 入力: (fable, fable)、(opus, fable)、(sol, luna)、(luna, sol)、(opus, 未知の model)。期待: 順に true、false、true、false、false。反例: 未知を通す実装、族をまたぐ比較を除外する実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-007` | 入口の検査 | 入力: author が codex (`gpt-6.1-sol`)、reviewer が claude の `claude-sonnet-5-5` / `claude-opus-5-5`、`authorModel` の有無。期待: `authorModel` 指定ありで下位は `reviewer_tier_below_author`、同位以上は undefined。`authorModel` なしは従来の結果。反例: `authorModel` なしでも拒否する実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-008` | attackTrials の配線 | 入力: 有効な `ReviewReceiptSource` の `attackTrials` に、(a) 降格した PASS-WEAK の抽出結果 (0)、(b) 反証 1 件の PASS の抽出結果 (1) をそれぞれ渡す。期待: (a) は `validCrossReviewSource` が false、(b) は true。反例: 降格しても true になる実装、閾値を変える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-009` | 既存規則の不変 | 入力: `VERDICT: FLAG` の後に `ATTACK:` 行があり `FINDING:` が無いログ、`VERDICT: PASS` の後に `FINDING:` があるログ。期待: `flag_without_findings` と `findings_on_pass` のまま。反例: `ATTACK:` 行で FLAG が成立する実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `tests/review-verdict-contract.test.ts` | `extractVerdict` の既存 case は不変。`attackTrials` の追加で退行しないことを確認する |
| `tests/agent-guard-delegation-boundary.test.ts` の `U-AGBOUND-036` | model の下限の検査。本書は author との比較を足し、下限の検査は変えない |
| `tests/review-request-admission.test.ts` | `reviewerAdmissionDenial` の既存 case。`authorModel` 無しの挙動が不変であることを確認する |
