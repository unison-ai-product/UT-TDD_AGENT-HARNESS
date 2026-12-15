---
title: "L7 author model delegation record test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/author-model-delegation-record.md
status: draft
updated: 2026-12-15
issue: 2522
owner: PM
---

# 委譲の記録からの author model の導出 テスト設計 (issue #2522)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/author-model-delegation-record.md` の §3 方式 (§3.1 の起動前の確保・終了時の確定・予約の解決、§3.2.1 の回収を含む)、§4 不変条件、§5 単体契約である。候補の oracle `CANDIDATE-U-AMREC-001`〜`022` を記録する。正式 ID への昇格は、citing test が main に入った後の docs PR で行う。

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
| `CANDIDATE-U-AMREC-012` | 終了時の確定の失敗 (E1) | 入力: 起動前の確保は成功し、子プロセスの終了後の `.json` 作成だけが失敗する (spawn port の中で records dir を file に差し替える等)。期待: 子プロセスは 1 回起動済みで、委譲は非 0 終了・reason `delegation_record_commit_failed`、`.json` は 0 件 (部分ファイル・`.tmp` も無い)、`.reserved` は残り `model` を持つ。その後の同 head・同 family の導出は、他に record が無ければ予約の model を導出し、別 model の正常 record があれば `review_author_model_record_ambiguous` (018 で追う)。反例: 例外を握りつぶして成功終了する実装、部分書き込みの `.json` を残す実装、予約を候補に数えない実装。レベル: integration。 |
| `CANDIDATE-U-AMREC-013` | provider の絞り込み | 入力: author family が codex、exactHead が `H1`。(a) provider が claude で有効な record (model が claude の model ID、head `H1`、`reviewLane: false`)、(b) (a) に加えて provider が codex で model `M1` の record。期待: (a) だけなら `review_author_model_record_missing` (別 provider の record は候補から外れ、family 検査にも進まない)。(b) は (a) を無視して `M1` を導出する。反例: provider を見ずに全 record を候補にする実装 (a だけで `family_mismatch` や model 導出になる、(b) で `ambiguous` になる)。レベル: unit。 |
| `CANDIDATE-U-AMREC-014` | 未解決の予約と既存 record の共存 (blocking) | 入力: 同じ family・同じ HEAD `H1` に model `M1` の正常 record (`.json`) があり、続けて model `M2` の `.reserved` だけが残っている (同じ `recordId` の `.json` も `.abandoned` も無い)。期待: 導出は `review_author_model_record_ambiguous` で止まり、`M1` を導出しない。`live-dispatch` は request を書かず provider も起動しない。予約の model が `M1` なら `M1` を導出する。反例: `.reserved` を読み取り対象外にして既存の `M1` を唯一の候補として導出する実装。レベル: unit (導出) と integration (`live-dispatch`)。 |
| `CANDIDATE-U-AMREC-015` | 後から確定した record との関係 | 入力: 014 の状態に加えて、後から `M2` の別 run が `.json` を確定した (014 の予約は未解決のまま)。期待: 候補は `M1` と `M2` なので `review_author_model_record_ambiguous` のまま。014 の予約の run が確定した (`.json` ができた) 状態でも同じ。反例: 後の確定で未解決の予約が消えると見なす実装、`M2` の最新を採る実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-016` | 予約の解決 | 入力: (a) `M1` の `.reserved` と同じ `recordId` の `.json` が両方ある (`.reserved` の削除に失敗して残った場合)、(b) `.reserved` と同じ `recordId` の `.abandoned` がある (spawn port が起動前に失敗し、起動しなかった run)。期待: どちらも解決済みで、導出は通常どおり。(a) は `.json` の model (`M1`) を導出する。(b) だけで他に record が無ければ `review_author_model_record_missing` (予約の model は候補に入らない)。spawn が起動前に失敗する委譲を実行すると `.abandoned` が作られ `.json` は 0 件。`.abandoned` の作成も失敗する場合 (E6) は予約が未解決のまま残り、予約の model が候補になる。反例: `.json` があっても予約が候補に残る実装、`.abandoned` を作らない実装、起動に至った run に `.abandoned` を作る実装。レベル: unit と integration。 |
| `CANDIDATE-U-AMREC-017` | 予約の範囲 (開始 HEAD は照合の鍵でない) | 入力: author family が codex、exactHead が `H2`、有効な `M1` の record (head `H2`) がある。未解決の予約を (a) provider が claude、(b) `reviewLane: true`、(c) `headAtStart` が `H1` (`H2` の祖先)、model `M2`、(d) `headAtStart` が `null`、model `M2`、(e) `headAtStart` が `H3` (`H2` の子孫、`H2` はその真の祖先)、model `M2` で置く。期待: (a)(b)(e) は候補から外れ `M1` を導出する。(c)(d) は候補で `review_author_model_record_ambiguous`。予約の JSON 不正や exact keys 不一致は `review_author_model_record_invalid`。git の祖先判定が失敗する場合も範囲内で `ambiguous`。反例: 開始 HEAD が違う予約を無視する実装 (018 の再発)、他 family・reviewer の予約で止まる実装、`headAtStart` が `null` の予約を無視する実装、祖先判定の失敗で範囲外にする実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-018` | 委譲中の HEAD 移動 + 確定失敗 + 過去の別 model record (E3、blocking) | 入力: codex、model `M2` の委譲を HEAD `H1` で開始し、実行中に HEAD が `H2` に進み、確定が失敗する (予約 `headAtStart: H1`、`model: M2`、`.json` 無し)。別に model `M1` の正常 record (`headAtStart` と `headAtEnd` が `H2`、過去の run または並行 run) がある。exactHead は `H2`。期待: `review_author_model_record_ambiguous` で止まり、`M1` を導出しない。予約 `M2` を `.json` 無しの HEAD 不一致として無視する実装は失敗する。反例: 予約を開始 HEAD (`H1`) だけで照合する実装、`.json` の無い run を数えない実装。レベル: unit と integration。 |
| `CANDIDATE-U-AMREC-019` | 親の crash による予約の残存 (E2) | 入力: 予約 (`model: M2`、`ownerPid` が死んでいる、`deadlineAt` が未来。親が死んでも子が動き続け得る) だけが残り、`.json` が無い。別に `M1` の正常 record が exactHead にある。期待: 回収前は `review_author_model_record_ambiguous` (`M1` を導出しない)。予約の model が `M1` なら `M1`。`.tmp` だけが残る場合 (確定中の crash、E5) は `.tmp` を読まず、予約が候補のまま。反例: crash した run を数えない実装、`.tmp` を `.json` として読む実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-020` | 回収 (reap) と停止性 | 入力: 019 の予約で `ownerPid` が死んでいて、(a) `now < deadlineAt`、(b) `now >= deadlineAt`、(c) `ownerHost` が違う、(d) `ownerPid` が生きている。期待: (b)(c) 相当 (期限後かつ owner 不在) だけ `.reaped` が作られ、`headAtReap` が現在の HEAD に、`reapReason` が `owner_dead_deadline_passed` (終了未確認) になる。(a)(d) は回収されない。回収は子の終了の証拠ではないので範囲を閉じない (回収後の head でも `headAtStart` の子孫なら 023 の tombstone で止まる)。回収の失敗 (`.reaped` を作れない) は委譲・導出を妨げず、予約は未回収のまま fail-close。`live-dispatch` は導出の前に回収し、導出単体は回収の file を書かない (書くのは 023 の `.terminated` だけ)。反例: 期限前に回収する実装、生きた owner の予約を回収する実装、回収で予約を消す (model を失う) 実装、回収を「子が終了した」証拠として範囲を閉じる実装。レベル: unit と integration。 |
| `CANDIDATE-U-AMREC-021` | `.abandoned` / `.reaped` の書式 | 入力: (a) 空の `.abandoned`、(b) 余分な key を持つ `.abandoned`、(c) `recordId` が file 名と違う `.abandoned`、(d) 正しい exact keys の `.abandoned` / `.reaped` (`.reaped` は `reapReason` を含み、値が列挙外・欠落なら `review_author_model_record_invalid`)。期待: (a)〜(c) は `review_author_model_record_invalid` で止まる。(d) は通る。書き込み側が作る `.abandoned` はこの書式を満たす。反例: 空 file を作る書き込みと JSON を要求する導出が別々に成り立つ実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-022` | 並行 run (E4) | 入力: 同じ provider の run A (`M2`、実行中。予約のみ、owner は生きている) と run B (`M1`、確定済みの `.json`) が同じ exactHead に重なる。期待: A が終わるまで `review_author_model_record_ambiguous`。A が `.json` を確定したら、2 件の model が同じなら導出、違えば `ambiguous`。A の `.json` が確定せず owner が死に `deadlineAt` を過ぎたら 020 の回収に進み、023 の tombstone になる。反例: 実行中の別 run を無視して B だけで導出する実装。レベル: unit。 |
| `CANDIDATE-U-AMREC-023` | 親の kill 後の孤児の子と終点 head (tombstone、blocking) | 共通入力: codex、model `M2` の予約 (`headAtStart: H1`、`reviewLane: false`、`ownerHost` は同じ host) を親の kill で残し、`deadlineAt` 後の回収 (020) で `.reaped` (`reapReason: owner_dead_deadline_passed`) になる。孤児の子が `H1` の子孫 `H2` を commit した (`.json` は無い)。`H2` に別 model `M1` の有効な record がある。boot time・hostname は注入 port、`T` の取得元 (repoRoot の `git rev-parse HEAD`) と祖先判定は注入 git port。**commit 時刻は使わない。** (a) 終点 head が未記録 (再起動なし・起動時刻が `startedAt` より前・安全マージン内・起動時刻が不明・`ownerHost` が違う): `deriveAuthorModel(H2)` は `review_author_model_record_unconfirmed` で止まり `M1` を導出しない。`H1` 自身、`headAtStart` が `null`、git 判定不能の head も止まる。`live-dispatch` は request を書かず provider を起動しない。(b) 向き: tombstone の対象は `headAtStart` が `exactHead` の祖先または同一か `null` のとき。`H1` の真の祖先 `H0` は予約が範囲外で通常の導出。`H1` と無関係な系統の head `HX` は `unconfirmed` にならず、予約は手順 3 の (4) に沿って候補のまま (`M1` の record があれば `ambiguous`、予約だけなら `M2`)。(c) 同じ `recordId` の `.json` が確定していれば tombstone ではなく通常の導出。(d) provider が違う・`reviewLane: true` の `.reaped` は止めない。(e) 記録: `ownerHost` が同じで起動時刻が `startedAt` + 5 分以降のとき、最初の導出が `T` (repoRoot の HEAD、例: `H2`) を `<recordId>.terminated` に 1 回だけ書く。(e1) `T` と同一・祖先 (`H1` 以降) の head `H2` は予約が候補のままで、`M1` の record があれば `ambiguous` (`M1` を返さない。これは正しい結果)。(e2) `T` の子孫 `H3` (再起動後の commit、`M1` の record が `H3`) は範囲外で通常の導出 `M1`。(e3) `T` の記録後は `unconfirmed` を返さない。(f) CAS: 2 つの導出が同時に別の `T` を観測しても、`.terminated` は 1 つだけ残り (排他作成)、負けた側は勝った `T` を読んで同じ結果を返す。`.terminated` の JSON 不正・exact keys 不一致・`recordId` 不一致は `review_author_model_record_invalid`。(g) 観測した `T` が `headAtStart` の子孫でない (branch の reset・削除、`T` が `null`、`headAtStart` が `null`): 記録せず `unconfirmed` のまま。(h) 導出が書く file は `.terminated` の 1 つだけ。(i) 時計が戻って起動時刻が `startedAt` より前に見える場合は記録せず `unconfirmed`。`unconfirmed` と `ambiguous` のどちらでも `live-dispatch` は止まり、上限 model で続けない。反例: 範囲の判定に commit 時刻を使う実装、`T` を導出中の `exactHead` から取る実装、`T` を記録せず毎回の HEAD で範囲を決める実装、記録を上書きできる実装 (CAS なし)、`T` が `headAtStart` の子孫か確かめない実装、回収を終了の証拠として範囲を閉じる実装、範囲内の `ambiguous` を `M1` にする実装、他 host や起動時刻の不明で記録する実装。既知の限界 (本 oracle は固定しない): 孤児の子の未 commit の変更が後で別の人に commit された head、rebase / cherry-pick / squash による SHA の変化、`startedAt` と起動の間の時計の戻し。レベル: unit と integration。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `tests/review-live-cli.test.ts` | `live-dispatch` の CLI の fixture を流用する。record の置き場を足す |
| `tests/cli-delegation.test.ts` | `executeAdapterPlanForCli` の spawn port を流用する。record の書き込みを足す |
| `tests/live-review-author-model.test.ts` | `authorModelDenial` の既存 case を流用する (#2480) |
