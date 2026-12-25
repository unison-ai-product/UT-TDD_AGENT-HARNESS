---
title: "L7 redteam の再実行と記録の道具のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/redteam-rerun-tool.md
parent_doc: dev/docs/design/harness/L6-function-design/redteam-rerun-tool.md
status: confirmed
owner: PM
updated: 2026-12-11
issue: 2564
---

# redteam の再実行と記録の道具のテスト設計 (issue #2564、親 #2482)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/redteam-rerun-tool.md` (§3 要求シナリオの導出、§4 実行、§5 記録と receipt、§6 family の機械決定、§7 review の流れへの組込み、§8 gate の追加検査、§9 時間切れ)。oracle は `CANDIDATE-U-REDTERUN-001`〜`017`。citing test が `main` に入った後の docs PR で正式 ID `U-REDTERUN-*` へ昇格し、番号は変えない。fixture は無害で明らかに合成の値だけを使う。

## 2. fixture の共通の約束

- シナリオ・面・`surfacePaths` は機構書の L7 (`L7-redteam-mechanism-test-design.md`) の基準 fixture (`S1`〜`S7`) を使う。著者 family は `claude`、runtime の provider は `codex` を既定とする。
- head の revision `R` = `a` を 40 個並べた値、記録だけの commit `H1` = `b` を 40 個並べた値。
- 純粋関数 (`planRedTeamRerun`・`rerunAttackerFamily`・`buildRerunRecord`・`rerunProvenanceFindings`) は入力を deep freeze して渡し、変更されないことも見る。runner の oracle (012〜014) は fake の git port と fake の Vitest 実行 (JSON reporter の結果を返す) を注入し、実 repo・実 Vitest に触れない。

## 3. oracle

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-REDTERUN-001 | `planRedTeamRerun`。(i) `changedPaths` が `merge_gate` の面の file だけ、記録なし。(ii) 面に触れない path だけ。(iii) `changedPaths` が `guard` の面と `hook` の面の両方 | (i) `required` と `toRun` が `merge_gate` の全シナリオ。(ii) `required`・`toRun` が空で `findings` も空。(iii) 両面の全シナリオで、`required` は `prRerunDenial` の `missing` と deep equal (同じ規則を呼ぶ) |
| CANDIDATE-U-REDTERUN-002 | `planRedTeamRerun`。(i) `guard` のシナリオの受理できる記録が R にあり、R から head への差が監査 dir だけ。(ii) 同じ記録だが、R の後に `guard` の面の file が変わった。(iii) 記録の `targetRevision` が解決できない commit | (i) その記録のシナリオは `alreadyCovered` で `toRun` から外れる。(ii) `alreadyCovered` から外れ `toRun` に戻る (記録の後に面を変えたら再実行)。(iii) `alreadyCovered` に入らない |
| CANDIDATE-U-REDTERUN-003 | `planRedTeamRerun`。`surfacePaths` の `guard` が空 | `surface_paths_missing` (subject `guard`) の finding を返し、`toRun` は空 (実行へ進まない)。例外を投げない |
| CANDIDATE-U-REDTERUN-004 | `rerunAttackerFamily`。provider が `codex`、`claude`、`gemini`、空文字、`undefined` | `codex`・`claude` はそのまま。残りは `undefined` (実行しない)。入力に `attackerFamily` を上書きする欄を足しても、値は provider から決まり変わらない |
| CANDIDATE-U-REDTERUN-005 | `runRedTeamRerunForReview`。provider の family と request の `authorFamily` が (i) 同じ `claude`、(ii) 別族 | (i) 何も実行せず何も書かず、`same_family_attacker_denied` で失敗する (fake の Vitest 実行の呼び出し回数 0、file の書き込み 0)。(ii) 実行へ進む (AC: 著者 family は自分の記録を書けない) |
| CANDIDATE-U-REDTERUN-006 | `buildRerunRecord`。(i) 全 test が pass。(ii) 1 件が fail。(iii) test が 0 件。(iv) reporter の結果が読めない | (i) `outcome = blocked` で `blockingMechanismRef` は登録簿の `defenseRef`、`attackerFamily` は provider、`targetKind = harness_self`。記録は `lintAttackRecord` で `ok: true`。(ii) `outcome = succeeded`。(iii)(iv) は記録も receipt も作らず `rerun_not_executed` |
| CANDIDATE-U-REDTERUN-007 | `buildRerunRecord` の receipt。同じ入力で 2 回呼ぶ。別に、記録の `provenance.receiptDigest` を再計算する | 2 回の結果が deep equal。`receiptDigest` は receipt を `canonicalJson` で直列化した bytes の sha256 と一致する。receipt は `runnerProvider`・`testBlobDigest`・`defenseBlobDigest`・`testCounts`・`reporterDigest` を持つ |
| CANDIDATE-U-REDTERUN-008 | `rerunProvenanceFindings`。(i) 道具が書いた記録と receipt が揃っている。(ii) 新規の記録に `provenance` が無い。(iii) `receiptPath` が監査 receipt dir の外。(iv) receipt の file が無い | (i) finding なし。(ii)〜(iv) は `record_provenance_missing` (subject は記録の file 名) |
| CANDIDATE-U-REDTERUN-009 | `rerunProvenanceFindings`。(i) 記録の `outcome` を `succeeded` から `blocked` に手で書き換える。(ii) 記録の `targetRevision` を別の revision に書き換える。(iii) receipt の file の中身を書き換える。(iv) 記録の `attackerFamily` を `claude` に書き換える (著者と同じにしない形でも、`runnerProvider` と違う) | いずれも `record_provenance_mismatch` (subject は記録の file 名、detail に食い違った欄)。手で改変した記録は拒否される |
| CANDIDATE-U-REDTERUN-010 | `rerunProvenanceFindings`。(i) receipt の `testBlobDigest` が R の `dev/tests/redteam-scenarios.test.ts` の blob と違う。(ii) `defenseBlobDigest` が R の `defenseRef` の blob と違う。(iii) 両方一致 | (i)(ii) は `record_provenance_mismatch` (detail に `testBlobDigest` または `defenseBlobDigest`)。(iii) は finding なし (実行した対象が R の実体であることの照合) |
| CANDIDATE-U-REDTERUN-011 | `rerunProvenanceFindings` と merge 時の照合。(i) base にすでにある `provenance` の無い記録 (PR #2547 の既存の形) と同じ内容の記録が head に残る。(ii) exact HEAD の PASS を出した reviewer の family が `codex`、新規の記録の `attackerFamily` が `codex`。(iii) 同じ状況で記録の `attackerFamily` が `claude` | (i) 遡って拒否されない (finding なし)。(ii) `record_family_unattested` は出ない。(iii) `record_family_unattested` が出て merge を拒否する |
| CANDIDATE-U-REDTERUN-012 | `runRedTeamRerunForReview`。面に触れる PR で、全シナリオを fake の runner が pass させる。続けて commit の差分を見る | 記録と receipt が書かれ、commit H1 の変更 path は `.ut-tdd/audit/redteam/` の下だけ (`git add -A` を使わない)。`diffNames(R, H1)` が監査 dir の外を含むなら commit せず失敗する。review の request の `exactHead` は H1。その後 `evaluateRedTeamRepoGate` (fake の port) に渡すと `scenario_rerun_missing` が出ない。面に触れない PR では何も書かず、従来の review にそのまま進む |
| CANDIDATE-U-REDTERUN-013 | `runRedTeamRerunForReview`。(i) 実行中に head が R から動いた (作業 tree の `HEAD` が一致しない、または未コミットの変更がある)。(ii) push が non-fast-forward で拒否される。(iii) 記録を書いた後に面の file を変更した head を `evaluateRedTeamRepoGate` に渡す | (i) `rerun_head_mismatch` で何も書かない。(ii) `rerun_head_moved` で止まり、force しない (fake の push の引数に force が無い)。(iii) 再実行とみなさず `scenario_rerun_missing` (gate を弱めない) |
| CANDIDATE-U-REDTERUN-014 | `runRedTeamRerunForReview`。(i) 共有 lock の待機が時間切れになる。(ii) 3 シナリオのうち 2 件を実行した後に時間切れになる。(iii) 再開時に同じ R、(iv) 再開時に head が動いている | (i) 記録も receipt も書かず `rerun_not_executed`、終了コードは非 0。待機中の表示に PR 番号・R・対象シナリオ・順位がある。(ii) 一部だけ書いた状態を残さない (書かれた file は 0 件)。(iii) receipt のあるシナリオだけが `alreadyCovered` で、残りだけ再投入される。(iv) 新しい R で全体をやり直す |
| CANDIDATE-U-REDTERUN-015 | `rerunProvenanceFindings` の merge 時の照合。著者 family `claude` が、`attackerFamily`・`runnerProvider` = `codex`、正しい R の blob SHA、架空の成功 counts と `reporterDigest` を持つ新規の記録と receipt を手作成し、`receiptDigest` を再計算して整合させる (L6 §8 の偽造例)。H1 を対象にした custody の attempt 開始事象は (i) 存在しない、(ii) 存在するが `redteamReceiptDigests` にその digest が無い、(iii) 存在し digest を含むが provider が `claude` | (i)(ii)(iii) いずれも `record_execution_unbound` (subject は記録の file 名)。`record_provenance_*` は出ないが、merge は拒否される (digest 再計算だけでは通らない) |
| CANDIDATE-U-REDTERUN-016 | `rerunProvenanceFindings`。015 の偽造のうち attempt の事象が正規 (provider `codex`、digest 一覧に含まれる) で、(i) CI の結果ではそのシナリオの test が 1 件 fail、(ii) CI の結果が無い、(iii) CI の結果は全 pass で記録が `blocked`、(iv) receipt の `testCounts`・`reporterDigest` を別の値に変えて digest を再計算 | (i)(ii) `record_outcome_unreproduced` (記録が `blocked` なのに CI で fail、または CI の結果なし)。(iii) finding なし。(iv) 判定は変わらない (counts と reporterDigest は判定に使われない) |
| CANDIDATE-U-REDTERUN-017 | `rerunProvenanceFindings`。正規に再実行した後、(i) 記録を書き換えて digest を再計算する、(ii) receipt を書き換えて記録の `receiptDigest` も更新する (attempt の事象は書き換え前の digest のまま) | (i)(ii) いずれも、attempt の事象の `redteamReceiptDigests` と一致せず `record_execution_unbound` (attempt の後の差し替えを拒否する) |
| CANDIDATE-U-REDTERUN-018 | `runRedTeamRerunForReview` と `rerunProvenanceFindings`。著者 family `claude` が attempt の前に、正しい blob SHA・整合した `receiptDigest` を持つ偽造の記録と receipt を R の tree に置く。続けて非著者 `codex` の正規の review attempt が H1 に対して行われる。(i) 偽造したシナリオが `toRun` に入るか、(ii) attempt の事象の `redteamReceiptDigests` に何が載るか、(iii) 偽造の記録が gate でどう扱われるか | (i) 出所不明の記録は `alreadyCovered` に数えられず `toRun` に入り、道具が実行して書き直す。(ii) 事象には道具がその呼び出しで生成した digest だけが載り、tree にあった偽造の digest は載らない。(iii) 偽造の記録は H1 の commit で削除されるか、残っても `record_execution_unbound` で拒否される (非著者の再実行なしに gate を通らない) |

## 4. 受入条件との対応 (issue #2564)

| 受入条件 | 検証 |
|---|---|
| #2547・#2526・#2517 が、この道具で書いた記録で guard を通る | 実装 PR の完了後に、各 PR の head に対して道具を実行し、`ut-tdd github guard` の redteam の finding が 0 件であることを実測する (oracle 012 の実 repo 版。実装順序 4) |
| 同じ family の実行、面を変えた後の記録、手で改変した記録は拒否される | 同じ family: `005`。面を変えた後: `002` (ii)、`013` (iii)。手で改変した記録: `008`〜`011`、手作成・再計算した記録 (偽造例): `015`〜`018` |
| 人の操作を足していない | `012` (review の 1 回の呼び出しの中で再実行・記録・commit・push が完結し、追加の引数・承認・手順が無い。review の CLI の引数の一覧が変わらないことも見る) |
