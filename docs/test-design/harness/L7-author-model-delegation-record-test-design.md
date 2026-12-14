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

対になる設計文書は `docs/design/harness/L6-function-design/author-model-delegation-record.md` の §3 方式 (§3.1 の起動前の確保・終了時の確定・予約の解決を含む)、§4 不変条件、§5 単体契約である。候補の oracle `CANDIDATE-U-AMREC-001`〜`017` を記録する。正式 ID への昇格は、citing test が main に入った後の docs PR で行う。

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
| `CANDIDATE-U-AMREC-011` | 起動前の確保の失敗 | 入力: `.ut-tdd/delegation/records` を file で塞ぐ等で、`.reserved` を作れない状態で `--execute` の委譲を実行する。期待: `spawnSync` port が 1 回も呼ばれず (no-spawn)、非 0 終了で reason `delegation_record_reserve_failed`、`.json` は 0 件。反例: 起動後に書けなくて初めて気づく実装、書けなくても起動する実装。レベル: integration。 |
| `CANDIDATE-U-AMREC-012` | 終了時の確定の失敗 | 入力: 起動前の確保は成功し、子プロセスの終了後の `.json` 作成だけが失敗する (spawn port の中で records dir を file に差し替える等)。期待: 子プロセスは 1 回起動済みで、委譲は非 0 終了・reason `delegation_record_commit_failed`、`.json` は 0 件 (部分ファイルも無い)、`.reserved` は残る。その後の同 head・同 family の導出は `delegation_record_unresolved_reservation` で止まる。反例: 例外を握りつぶして成功終了する実装、部分書き込みの `.json` を残す実装、`.reserved` を導出の候補に数える実装、未解決の予約を見ない実装 (014 で追う)。レベル: integration。 |
| `CANDIDATE-U-AMREC-013` | provider の絞り込み | 入力: author family が codex、exactHead が `H1`。(a) provider が claude で有効な record (model が claude の model ID、head `H1`、`reviewLane: false`)、(b) (a) に加えて provider が codex で model `M1` の record。期待: (a) だけなら `review_author_model_record_missing` (別 provider の record は候補から外れ、family 検査にも進まない)。(b) は (a) を無視して `M1` を導出する。反例: provider を見ずに全 record を候補にする実装 (a だけで `family_mismatch` や model 導出になる、(b) で `ambiguous` になる)。レベル: unit。 |
| `CANDIDATE-U-AMREC-014` | 未解決の予約と既存 record の共存 (blocking) | 入力: 同じ family・同じ HEAD `H1` に model `M1` の正常 record (`.json`) があり、続けて model `M2` の `.reserved` だけが残っている (確定失敗の run。同じ `recordId` の `.json` も `.abandoned` も無い)。期待: 導出は `delegation_record_unresolved_reservation` で止まり、`M1` を導出しない。`live-dispatch` は request を書かず provider も起動しない。反例: `.reserved` を読み取り対象外にして既存の `M1` を唯一の候補として導出する実装。レベル: unit (導出) と integration (`live-dispatch`)。 |
| `CANDIDATE-U-AMREC-015` | 後から確定した record との関係 | 入力: 014 の状態に加えて、後から `M2` の別 run が確定した (`M2` の `.json` が増える。014 の予約は未解決のまま)。期待: 未解決の予約が残る間は `delegation_record_unresolved_reservation`。予約の run が確定した状態 (016) では、候補 `M1` と `M2` が同じ HEAD・family にあるので §3.2 の既存規則どおり `review_author_model_record_ambiguous`。反例: 後の確定で未解決の予約が消えると見なす実装、`M2` の最新を採る実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-016` | 予約の解決 | 入力: (a) `M1` の `.reserved` と同じ `recordId` の `.json` が両方ある (`.reserved` の削除に失敗して残った場合)、(b) `.reserved` と同じ `recordId` の `.abandoned` がある (spawn port が起動前に失敗し、起動しなかった run)。期待: どちらも解決済みで、導出は通常どおり。(a) は `.json` の model (`M1`) を導出する (予約の存在で止まらない)。(b) だけで他に record が無ければ `review_author_model_record_missing` (予約では止まらず、候補が無いので missing)。spawn が起動前に失敗する委譲を実行すると `.abandoned` が作られ `.json` は 0 件。`.abandoned` の作成も失敗する場合は予約が未解決のまま残り、導出は `delegation_record_unresolved_reservation`。反例: `.json` があっても `.reserved` の残存で止まる実装、`.abandoned` を作らない実装、起動に至った run に `.abandoned` を作る実装。レベル: unit と integration。 |
| `CANDIDATE-U-AMREC-017` | 予約の照合範囲 | 入力: author family が codex、exactHead が `H1`、有効な `M1` の record (head `H1`) がある。未解決の予約を (a) provider が claude、(b) `reviewLane: true`、(c) `headAtStart` が `H2`、(d) `headAtStart` が `null` で置く。期待: (a)〜(c) は無視され `M1` を導出する。(d) は fail-close で `delegation_record_unresolved_reservation`。予約の JSON 不正や exact keys 不一致は `review_author_model_record_invalid`。反例: 他 family・reviewer・別 HEAD の予約で止まる実装、`headAtStart` が `null` の予約を無視する実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `tests/review-live-cli.test.ts` | `live-dispatch` の CLI の fixture を流用する。record の置き場を足す |
| `tests/cli-delegation.test.ts` | `executeAdapterPlanForCli` の spawn port を流用する。record の書き込みを足す |
| `tests/live-review-author-model.test.ts` | `authorModelDenial` の既存 case を流用する (#2480) |
