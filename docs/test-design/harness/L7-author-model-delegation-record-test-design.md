---
title: "L7 author model delegation record test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/author-model-delegation-record.md
status: draft
updated: 2026-12-14
issue: 2522
owner: PM
---

# 委譲の記録からの author model の導出 テスト設計 (issue #2522)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/author-model-delegation-record.md` の §3 方式、§4 不変条件、§5 単体契約である。候補の oracle `CANDIDATE-U-AMREC-001`〜`010` を記録する。正式 ID への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 一時ディレクトリの git repo を使い、実ネットワーク・実 provider CLI は使わない。
- 委譲の子プロセスは `executeAdapterPlanForCli` の `spawnSync` port を差し替えて観測する (既存の `tests/cli-delegation.test.ts` と同じ形)。
- record は `.ut-tdd/delegation/records/` に JSON として直接置いて、導出だけを試す場合にも使う。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-AMREC-001` | record の書き込み | 入力: `--execute` で codex の author 委譲 (model `M1`、HEAD `H1`) を実行する。期待: `.ut-tdd/delegation/records/` に 1 件、exact keys の JSON が書かれ、`model` が `M1`、`headAtStart` と `headAtEnd` が `H1`、`reviewLane` が false。dry-run (`--execute` 無し) では何も書かない。反例: 記録を書かない実装、dry-run で書く実装。レベル: integration。 |
| `CANDIDATE-U-AMREC-002` | 失敗した委譲の記録 | 入力: 子プロセスが exit 1 で終わる委譲。期待: record は書かれ、`exitCode` が 1 になる。反例: 成功時だけ書く実装。レベル: integration。 |
| `CANDIDATE-U-AMREC-003` | model 不明 | 入力: routing が model を解決できない委譲。期待: record の `model` が `null`。導出は `review_author_model_record_invalid` で止まる。反例: `unknown` 等の文字列を書く実装 (文字列が導出を通ってしまう)。レベル: unit。 |
| `CANDIDATE-U-AMREC-004` | 記録の不在 | 入力: record の無い repo で `review live-dispatch` を実行する (`--author-model` 無し)。期待: `review_author_model_record_missing` で拒否し、`.ut-tdd/review/requests/` に何も書かず、provider を起動しない。反例: default 値で進む実装、申告値で代用する実装。レベル: integration。 |
| `CANDIDATE-U-AMREC-005` | head の不一致と照合の範囲 | 入力: `headAtStart` のみ `H1`、`headAtEnd` のみ `H2`、両方が `H3` の record を置き、exactHead を `H1`、`H2`、`H3`、`H4` で導出する。期待: `H1`、`H2`、`H3` は導出でき、`H4` は `review_author_model_record_missing`。反例: 最初の 1 件だけを見る実装、順序に依存する実装 (`H1` と `H2` の順を入れ替えても結果が同じ)。レベル: unit。 |
| `CANDIDATE-U-AMREC-006` | 曖昧さ | 入力: 同じ family・同じ head に model `M1` と `M2` の record。別の順序でも試す (`M2` を先に置く)。期待: 両順序とも `review_author_model_record_ambiguous`。同じ model `M1` の 2 件は `M1` として導出できる。反例: 最初の 1 件を採る実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-007` | 壊れた record と reviewer の record | 入力: (a) JSON 不正の file、(b) `schemaVersion` が違う file、(c) exact keys に余分な key、(d) `reviewLane: true` の record (同じ head・同じ family・有効な model)。期待: (a)〜(c) は `review_author_model_record_invalid` で止まる。(d) は候補から外れ、(d) だけなら `review_author_model_record_missing`。反例: 読めない file を無視して進む実装、reviewer の record を候補に入れる実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-008` | family の検査 | 入力: author family が codex の委譲の record で、`model` が claude の model ID。期待: `review_author_model_family_mismatch` で止まる。`toString` の model は `review_author_model_unknown`。反例: `authorModelDenial` を通さない実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-009` | 申告値との照合 | 入力: 導出値 `M1` の record に対し、`--author-model M2` (違う)、`--author-model M1` (同じ)、申告なし。期待: `M2` は `review_author_model_record_mismatch` で拒否し request を書かない。`M1` と申告なしは request の `authorModel` が `M1`。反例: 申告値を優先する実装、申告値の不一致を無視する実装。レベル: integration。 |
| `CANDIDATE-U-AMREC-010` | CLI の入口からの配線 | 入力: 委譲の記録 (model `M1`、head `H1`) を置いた後、`review live-dispatch` を `--author-model` 無しで実行する。期待: request の `authorModel` が `M1` になり、dispatch が通る。`deriveAuthorModel` を呼ばない実装 (テストからだけ呼ばれる) は失敗する。レベル: integration。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `tests/review-live-cli.test.ts` | `live-dispatch` の CLI の fixture を流用する。record の置き場を足す |
| `tests/cli-delegation.test.ts` | `executeAdapterPlanForCli` の spawn port を流用する。record の書き込みを足す |
| `tests/live-review-author-model.test.ts` | `authorModelDenial` の既存 case を流用する (#2480) |
