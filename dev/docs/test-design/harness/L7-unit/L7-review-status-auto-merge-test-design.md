---
title: "L7 review status and auto-merge test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/review-status-auto-merge.md
status: confirmed
updated: 2026-12-08
issue: 2373
---

# review の verdict の commit status と自動 merge テスト設計 (issue #2373)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/review-status-auto-merge.md` (以下「設計」、未実装の目標契約) である。本書は設計の §4 status を書く主体と内容、§5 判定関数の共有、§6 head の更新、§9 PR 単位の停止、§10 merge 記録と事後照合、§11 名前の予約を検証する oracle を、候補 ID `CANDIDATE-U-RVSTAT-001`〜`023` で宣言する。004 (b)、005、021、023 は、設計 §5 の受理の述語の再検査が `ut-tdd pr merge` (`evaluateMergeGate` と `runPrMerge`) にも効くこと (設計 §7 の意図した厳格化) を固定し、015 と 022 は `reviewerModel` を持たない旧 receipt の結論が変わらないこと (設計 §5.1、I7) を固定する。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない (本書が正本である)。

進め方は設計保護 gate の三段階に従う。Red の PR が候補 ID を引用した `it.fails` を `dev/tests/review-status.test.ts` に入れ、src を含まない昇格 PR で `U-RVSTAT-*` へ 1:1 で昇格し、実装 PR で `it` に戻す。設計 §8 の `"$revision"` の検算は別の子 Issue の設計と oracle が持ち、本書は扱わない。設計 §12 の段階 2〜4 (実際の GitHub の挙動の観測) は L7 の対象外である。

受入条件との対応:

| 受入条件 (Issue #2373) | L7 の oracle | 実環境での確認 |
|---|---|---|
| review の PASS が無い PR は、CI が緑でも merge されない | 003、004、005、009、019、021 (status が `success` にならず、予約もされない) | 設計 §12 段階 4 (d) |
| head が更新されると review の status が無効になる | 010、011 (新しい head に書かない、旧 head の status を流用しない) | 設計 §12 段階 2 の head 更新の観測 |
| control が止まっていても条件の揃った PR が merge される | 008、016 (review lane と `--sweep` が control なしで予約まで行う) | 設計 §12 段階 4 (c) |

## 2. fixture

- gh の port (`viewPullRequest`、`createCommitStatus`、`enableAutoMerge`、`disableAutoMerge`、`setDraft`、`readRepoSettings`、`listCommitStatuses`、`commentPullRequest`) を注入し、呼び出しの引数と順序を記録する。実ネットワークは使わない。
- review の入力 (requests / receipts / verdicts) は temp directory の `.ut-tdd/review/` に手で書く。既存の `dev/tests/review-merge-gate.test.ts` の fixture builder を再利用する。
- 1 つの行は規則を 1 本だけ殺すように、入力を 1 か所だけ変える。

## 3. 候補行

| ID | 入力 | 期待 (oracle) | 反例 (must-not) |
|---|---|---|---|
| `CANDIDATE-U-RVSTAT-001` | 異族 (author `codex`、reviewer `claude`、床以上の model) の `PASS` が head `H` に 1 件。gh の view は 2 回とも `H`、`OPEN`、非 draft。`allow_auto_merge: true` | `createCommitStatus` が SHA `H`、context `ut-tdd/review`、`state: success` で 1 回。`description` は `PASS by claude/<model> author=codex rev=<rev>` で 140 文字以内。その後 `enableAutoMerge(pr, H)` が `--auto --merge --match-head-commit H` の引数で 1 回。receipt `review_status` が `success` で書かれる | `H` 以外の SHA に書く。context 名が違う。予約を status より先に行う |
| `CANDIDATE-U-RVSTAT-002` | 001 の verdict を `PASS-WEAK` にする | `state: success`、`description` に `PASS-WEAK` が出る。予約される | `PASS-WEAK` を `failure` / `pending` にする |
| `CANDIDATE-U-RVSTAT-003` | 001 の verdict を `FLAG` (blocking 2 件) にする | `state: failure`、`description` は `FLAG blocking=2`。`enableAutoMerge` の呼び出し 0 | `success` を書く。FLAG で予約する |
| `CANDIDATE-U-RVSTAT-004` | 001 の reviewer を author と同族 (`codex`) にする。(a) dispatch が `same_family_reviewer` を出す fixture (b) dispatch の判定は通るが、verdict receipt の `reviewerFamily` が request の `authorFamily` と同族 (受理の述語の再検査だけが拒否する形。receipt は `reviewerModel` を持つ形と持たない形の 2 通り)。(a) (b) の同じ入力を `evaluateReviewStatus` と `evaluateMergeGate` の両方に通す | `evaluateReviewStatus`: (a) (b) とも `state: failure`、reason は (a) `same_family_reviewer` (b) `same_family_reviewer_denied`、予約 0。`evaluateMergeGate`: (a) (b) とも `ok: false` で、reasons に同じ reason が入る (I1 が両側で成り立つ) | どちらかの関数で (b) を通す (再検査が status の経路だけにあり、merge gate が緩いまま残る) |
| `CANDIDATE-U-RVSTAT-005` | 001 の verdict receipt の `reviewerModel` を床未満の model にする (dispatch は `merge_ready` を返す)。同じ入力を `evaluateReviewStatus` と `evaluateMergeGate` の両方に通す | `evaluateReviewStatus`: `state: failure`、reason `reviewer_model_below_floor`、予約 0。`evaluateMergeGate`: `ok: false`、reasons に `reviewer_model_below_floor` | どちらかの関数で床未満の model の PASS を通す |
| `CANDIDATE-U-RVSTAT-006` | head `H` に request はあるが verdict が無い | `state: pending`、`description` は `verdict missing` (または `review requested`)。予約 0 | `success` / `failure` を書く。何も書かずに終わる |
| `CANDIDATE-U-RVSTAT-007` | head `H` に request が 0 件 (別の head `G` の PASS だけがある) | 判定 `none`。`createCommitStatus` の呼び出し 0、予約 0 | `G` の PASS で `H` に `success` を書く |
| `CANDIDATE-U-RVSTAT-008` | review lane の完了を模した呼び出し (verdict receipt の書き込みの直後に `publishReviewStatus`)。control 用の state や pilot の file は fixture に置かない | 001 と同じ status と予約が、review lane の process 内で行われる。control の state を読む呼び出し 0 | control の存在 (pilot の state、control の session) を前提にする |
| `CANDIDATE-U-RVSTAT-009` | 001 で `allow_auto_merge: false` | `success` は書く。`enableAutoMerge` の呼び出し 0、結果に `auto_merge_unavailable` | 設定が無効なのに予約を試みて失敗を verdict の失敗として返す |
| `CANDIDATE-U-RVSTAT-010` | gh の view が 1 回目 `H`、2 回目 (書く直前の再観測) `H2` を返す | 判定 `head_moved`。`createCommitStatus` の呼び出し 0、予約 0 | `H` か `H2` のどちらかに書く |
| `CANDIDATE-U-RVSTAT-011` | PR の現在の head は `H2` で、`H2` に request が無い。旧 head `H` には PASS がある | `H2` への書き込み 0 (判定 `none`)、予約 0。`H` への再書き込みもしない | 旧 head の PASS を新しい head に持ち越す |
| `CANDIDATE-U-RVSTAT-012` | 同じ head `H` に、先に `PASS` (attempt 1)、後に `FLAG` (attempt 2) の verdict がある | `state: failure` を書く (後の status が前の `success` を上書きする前提で、書く値が `failure`) | 先の `PASS` を採って `success` を書く |
| `CANDIDATE-U-RVSTAT-013` | 001 で PR が draft | `success` は書く。予約 0 | draft の PR に予約する |
| `CANDIDATE-U-RVSTAT-014` | `createCommitStatus` が例外を投げる。review lane の完了経路から呼ぶ | stderr に `review_status_publish_failed:` が出る。review の exit code と verdict の封印は変わらない (例外を出さない fixture と同じ) | status の失敗で review を失敗にする。verdict を書き換える |
| `CANDIDATE-U-RVSTAT-015` | `evaluateMergeGate` の既存 fixture (`U-RVMG-*` の review 由来の deny と merge_ready) を、`evaluateReviewStatus` にも同じ入力で通す | 各 fixture で「`evaluateMergeGate` の review 由来の reasons が空」⇔「`evaluateReviewStatus` が `success`」が成り立つ。既存 fixture の receipt は `reviewerModel` を持たない旧 receipt で reviewer は異族なので、床の検査は飛ばされ、`evaluateMergeGate` の `ok` と `reasons` は現行と同一 (回帰)。`merge_ready` の fixture では `notes` に `legacy_receipt_no_model` が出る。床未満・同族の入力での変更は 004 (b)、005、021、023 が持つ | 片方だけが `merge_ready` / `success` になる入力がある。旧 receipt を `invalid_attempt_outcome` / `reviewer_model_invalid` で拒否する。`legacy_receipt_no_model` を `reasons` に入れる |
| `CANDIDATE-U-RVSTAT-016` | `--sweep`。open な PR が 3 本: (a) ローカルに PASS があり status 未記入 (b) ローカルに review の記録が無い (c) 既に `success` を書き予約済み。merge 済みの PR が 3 本: (d) merged head に `success` があり、ローカルで `success` を再現 (e) merged head に `success` があるが、ローカルの記録では再現しない (f) `ut-tdd/review` が無い | (a) 001 と同じ書き込みと予約 (b) 呼び出し 0 (c) 同じ status を冪等に書き、予約は成功扱い (d) merge result receipt を `reason: merged_by_auto_merge` で書き、backstop の finding 0 (e) receipt を書かず、finding `status_without_custody` (f) 既存の `bypass_merge` | (e) を merged_by_auto_merge として通す。(b) に status を書く |
| `CANDIDATE-U-RVSTAT-017` | `ut-tdd pr hold --pr N --reason r`、続いて `ut-tdd pr release --pr N` (head `H` に PASS あり) | hold: `disableAutoMerge(N)` → `setDraft(N, true)` の順、comment と receipt `hold` に `r`。release: `setDraft(N, false)` の後に 001 の手順 (status `success` と予約) | hold で予約の解除を省く。release で予約し直さない。PASS が無いのに release で予約する |
| `CANDIDATE-U-RVSTAT-018` | 名前の予約の lint。workflow の fixture を (a) job の `name: ut-tdd/review` (b) workflow の `name: ut-tdd/x` (c) step が context `ut-tdd/review` の status を書く (d) `ut-tdd` を含むが `ut-tdd/` で始まらない名前 (`harness-check`、`run ut-tdd doctor`) | (a)〜(c) は fail-close で、file と位置を出す。(d) は finding 0 | 予約名を使う job を見逃す。(d) を誤検知する |
| `CANDIDATE-U-RVSTAT-019` | 同じ head `H` に entry が 2 件: (a) 1 件は FLAG、もう 1 件は verdict が無い (b) 1 件は同族で拒否、もう 1 件は verdict が無い | (a) (b) とも `state: failure` (`pending` にしない)。reasons に `verdict_missing` と拒否の reason の両方が入る。予約 0 | `pending` を書く (拒否より verdict 待ちを優先する) |
| `CANDIDATE-U-RVSTAT-020` | gh の view が `state` を (a) `MERGED` (b) `CLOSED` で返す。head `H` には異族の PASS がある | (a) (b) とも結果は `not_open`。`createCommitStatus`、`enableAutoMerge` の呼び出し 0、review 入力の評価も行わない | merge 済み・close 済みの PR に status を書く、予約する |
| `CANDIDATE-U-RVSTAT-021` | 004 (b) と 005 の入力で、CI 緑・非 draft・`MERGEABLE` の facts を返す port を注入して `runPrMerge` を呼ぶ | どちらも `decision: deny`、reason に `same_family_reviewer_denied` / `reviewer_model_below_floor` が入る。`mergePullRequest` の呼び出し 0、merge intent receipt を書かない | `ut-tdd pr merge` が床未満・同族の verdict で merge する (再検査が status の経路だけにある) |
| `CANDIDATE-U-RVSTAT-022` | 001 の verdict receipt から `reviewerModel` の key を除く (旧 receipt)。(a) 異族 (b) 同族。(c) `reviewerModel: ""` (d) `reviewerModel: 7`。どれも同じ入力を `evaluateReviewStatus` と `evaluateMergeGate` に通す | (a) `success` / `ok: true`、`notes` に `legacy_receipt_no_model`、`description` に `legacy`。(b) 両方で `same_family_reviewer_denied` (族の検査は旧 receipt にもかかる)。(c) (d) 両方で `failure` / `ok: false`、reason `reviewer_model_invalid` | (a) を拒否する。(b) を床の検査と一緒に飛ばす。(c) (d) を旧 receipt として通す |
| `CANDIDATE-U-RVSTAT-023` | verdict receipt の書き込み (`review-attestation.ts` の `kind: "verdict"`) を、attestation の model が (a) 床以上 (b) 床未満の 2 通りで実行し、書かれた receipt を `evaluateReviewStatus` と `evaluateMergeGate` に通す | 書かれた receipt の `reviewerModel` が attestation の model (strict custody では envelope の `reviewerModel`) と一致する。(a) 両方で `success` / `ok: true`、`notes` に `legacy_receipt_no_model` が出ない (b) 両方で `reviewer_model_below_floor` の deny | receipt に model を書かない。片方の関数だけが (b) を拒否する |
