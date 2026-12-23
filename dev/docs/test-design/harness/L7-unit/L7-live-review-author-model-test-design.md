---
title: "L7 live review author model test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/live-review-author-model.md
status: confirmed
updated: 2026-12-24
issue: 2480
owner: PM
---

# live review の author model の記録と束縛 テスト設計 (issue #2480)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/live-review-author-model.md` の §3 方式、§4 不変条件、§5 単体契約である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-RVAUM-001`〜`009` を記録する。正式 ID への昇格は、citing test が main に入った後の docs PR で行う。author model は自己申告であり、機械的な取得は Issue #2522 が持つ。

## 2. fixture

- 一時ディレクトリの git repo を使い、実ネットワーク・実 provider CLI は使わない。provider の起動は `consumeLiveReview` の `runReview` port の差し替えで観測する。
- request は `issueReviewRequest` で作り、`review live-dispatch` は CLI の登録関数に port の差し替えを渡して実行する (既存の `dev/tests/review-live-cli.test.ts` と同じ形)。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-RVAUM-001` | author model の不在と空白 | 入力: `dispatchLiveReview` に authorModel を (a) 渡さない、(b) 空文字列、(c) 空白のみで渡す。期待: (a) は request を発行し、本文に `authorModel` を持たない。(b) と (c) は `review_author_model_required` で拒否し、発行しない。反例: 不在で止める実装、default 値を入れる実装。レベル: unit。 |
| `CANDIDATE-U-RVAUM-002` | family の整合 | 入力: author family が codex で claude の model、author family が claude で codex の model、未知の文字列、`toString`、`__proto__`。期待: 前者 2 つは `review_author_model_family_mismatch`、後ろ 3 つは `review_author_model_unknown`。正しい組は通る。反例: 継承キーを通す実装、族を見ない実装。レベル: unit。 |
| `CANDIDATE-U-RVAUM-003` | digest への束縛 | 入力: 同じ identity で authorModel が違う 2 つの request、authorModel の無い request。期待: authorModel ありの 2 つは `requestDigest` と `rv1-` の revision が異なり、無い request の digest は従来の v1 の値と一致する。反例: authorModel を identity に含めない実装、v1 の digest を変える実装。レベル: unit。 |
| `CANDIDATE-U-RVAUM-004` | authorModel の無い request | 入力: authorModel の無い request (v1) を persisted し、対応する envelope で `consumeLiveReview` を実行する。期待: `runReview` が 1 回呼ばれ、args に `--review-author-model` が無い。反例: 不在で止める実装、仮定値を渡す実装。レベル: unit。 |
| `CANDIDATE-U-RVAUM-005` | 改ざんの検出 | 入力: authorModel ありの request を persisted した後、request の `authorModel` を別の値に書き換える。期待: digest が envelope の `requestDigest` と一致せず `invalid_review_envelope` で止まり、`runReview` は呼ばれない。反例: digest を検証しない実装。レベル: unit。 |
| `CANDIDATE-U-RVAUM-006` | 鍵の完全一致 | 入力: persisted request の鍵が (a) authorModel を含む 8 個、(b) 含まない 7 個、(c) 8 個に余分な鍵 1 個。期待: (a) は読める、(b) は読めて 004 のとおり進む、(c) は `invalid_review_envelope`。反例: 余分な鍵を黙って通す実装。レベル: unit。 |
| `CANDIDATE-U-RVAUM-007` | dispatch から委譲 CLI までの identity | 入力: `issueReviewRequest` の strict 発行 (dispatch と同じ) で authorModel ありの v2 request を作り、envelope を用意して `consumeLiveReview` の `runReview` に実際の `executeLiveReviewDelegation` (stub の provider) を渡す。期待: receipt が立ち (`ok: true`)、`invalid_review_revision` にならない。反例: 委譲 CLI が authorModel を落として組み立てる実装 (v1 の digest になり全 live review が止まる)。レベル: integration。 |
| `CANDIDATE-U-RVAUM-008` | authorModel を落とした組み立て | 入力: 007 と同じ構成で、consume が渡す args から `--review-author-model=` を除いて委譲 CLI へ渡す。期待: consume は `--review-author-model=<authorModel>` を渡しており (args に含まれる)、除いた呼び出しは `ok: false` になる。反例: 落としても通る実装 (identity を検証しない実装)。レベル: integration。 |
| `CANDIDATE-U-RVAUM-009` | consume の検査 | 入力: authorModel が `toString`、他 family の model、空白の request を、一致する v2 digest と envelope で `consumeLiveReview` へ渡す。期待: 順に `review_author_model_unknown`、`review_author_model_family_mismatch`、`review_author_model_required` で止まり、`runReview` は呼ばれない。consume の `authorModelDenial` 呼び出しを消すと失敗する。反例: consume が検査しない実装 (dispatch だけで検査する実装)。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `dev/tests/live-review-projection.test.ts` | request の鍵の検査と consume の既存 case。authorModel を持つ request の入力を足す |
| `dev/tests/review-live-cli.test.ts` | `live-dispatch` の CLI の fixture を流用する。`--author-model` を足す |
| `dev/tests/review-verdict-custody.test.ts` | v1 の digest が変わらないことの回帰 |
