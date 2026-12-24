---
title: "L7 merge readiness required check test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/merge-readiness-required-check.md
updated: 2026-12-18
issue: 2793
---

# merge の判定の required check テスト設計 (issue #2793)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/merge-readiness-required-check.md` (以下「設計」、未実装の目標契約) である。設計は confirmed の `review-status-auto-merge.md` (#2373) の差分なので、本書も `dev/docs/test-design/harness/L7-unit/L7-review-status-auto-merge-test-design.md` の差分として、設計の §4 写像、§5 書く手順、§6 束縛と事後照合、§7 `merge-hold`、§10 段階の順序のうち unit で確かめられるものを、候補 ID `CANDIDATE-U-MRDY-001`〜`019` で宣言する。review だけの判定 (`evaluateReviewStatus`) の oracle は `CANDIDATE-U-RVSTAT-*` のまま変えない。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない (本書が正本である)。

進め方は設計保護 gate の三段階に従う。Red の PR が候補 ID を引用した `it.fails` を `dev/tests/merge-readiness.test.ts` に入れ、src を含まない昇格 PR で `U-MRDY-*` へ 1:1 で昇格し、実装 PR で `it` に戻す。設計 §10 の段階 2〜4 (実際の GitHub の挙動) は L7 の対象外である。

受入条件との対応:

| 受入条件 (Issue #2793) | L7 の oracle | 実環境での確認 |
|---|---|---|
| CI が緑で、exact head に PASS が付いた PR が、control session なしで merge される | 001、008、011 (review lane と workflow だけで 3 つの status と予約が揃う) | 設計 §10 段階 4 |
| review の FLAG、head の変化、gate の違反のいずれかがあれば merge されない | 002、003、004、005、006、007、009、010 | 設計 §10 段階 2 |
| これらを oracle test で確かめる | 本書の全行 | — |

## 2. fixture

- gh の port (`viewPullRequest`、`createCommitStatus`、`enableAutoMerge`、`disableAutoMerge`、`readRepoSettings`、`listCommitStatuses`、`addLabel`、`removeLabel`、`commentPullRequest`、`listOpenPullRequests`、`listLabelEvents`、`searchPullRequestsReferencingIssue` (呼ばれないことの確認用)) を注入し、呼び出しの引数と順序を記録する。実ネットワークは使わない。
- review の入力は temp directory の `.ut-tdd/review/` に手で書く。`dev/tests/review-merge-gate.test.ts` と `dev/tests/review-status.test.ts` の fixture builder を再利用する。policy の事実と admission の identity は port で注入する。
- 基準の入力 `BASE`: 異族 (author `codex`、reviewer `claude`、床以上の model) の `PASS` が head `H` に 1 件、policy 対象外、admission の identity が解決済み、view は 2 回とも `H`・`OPEN`・非 draft、`allow_auto_merge: true`。
- 1 つの行は規則を 1 本だけ殺すように、`BASE` を 1 か所だけ変える。

## 3. 候補行

| ID | 入力 | 期待 | 殺す誤り |
|---|---|---|---|
| `CANDIDATE-U-MRDY-001` | `BASE` で `publishMergeReadiness` | `createCommitStatus` が SHA `H`、context `ut-tdd/merge-readiness`、`state: success` で 1 回。`description` は `PASS by claude/<model> author=codex rev=<rev> receipt=<12 文字>` で 140 文字以内。その後 `enableAutoMerge(pr, H)` が `--auto --merge --match-head-commit H` で 1 回。receipt `merge_readiness` が `success` | context 名が違う。`H` 以外に書く。予約が status より先 |
| `CANDIDATE-U-MRDY-002` | `BASE` の verdict を `FLAG` (blocking 2 件) にする | `state: failure`、`description` `FLAG blocking=2`。`enableAutoMerge` 0 回、`disableAutoMerge(pr)` 1 回 | FLAG で予約する。既存の予約を外さない |
| `CANDIDATE-U-MRDY-003` | `BASE` を policy 対象にし、policy の事実を `POLICY: VIOLATION` の custody にする | `state: failure`、reasons に `policy_violation`。予約 0、解除 1 | policy の判定を status に入れない (review だけで `success`) |
| `CANDIDATE-U-MRDY-004` | `BASE` を policy 対象にし、`harness-policy` status は `success` だが対応する custody receipt が無い | `state: failure`、reasons に `policy_status_unbacked` | status だけで policy を通す |
| `CANDIDATE-U-MRDY-005` | `BASE` で verdict receipt の族を author と同族にする。author と admitter が同じ login で、自己 admission の印が無い形 | `state: failure`、reasons に `same_family_reviewer_denied` が入り、印の検査の reason (`self_admission_mark_missing`) も落とさない | admission / evidence tier の検査を status から落とす |
| `CANDIDATE-U-MRDY-006` | admission の identity の port が author を `null` で返す | `state: failure`、reasons に `admission_identity_unresolved` | identity を読めないまま `success` にする |
| `CANDIDATE-U-MRDY-007` | view が 1 回目 `H`、2 回目 `H2` | `head_moved`。`createCommitStatus` 0、予約 0 | `H` か `H2` に書く |
| `CANDIDATE-U-MRDY-008` | review lane の完了を模した呼び出し (verdict receipt の書き込みの直後)。control と pilot の state は fixture に置かない | 001 と同じ status と予約が review lane の process 内で行われる。control の state を読む呼び出し 0 | control の存在を前提にする |
| `CANDIDATE-U-MRDY-009` | I8 の同値。`dev/tests/review-merge-gate*.test.ts` の既存 fixture のうち、deny の理由が hold と baseline conflict 以外のもの、および merge する fixture を、同じ入力で `evaluateMergeReadiness` に通す | 各 fixture で「`runPrMerge` が hold と baseline conflict 以外で deny しない」⇔「`success`」が成り立つ。`runPrMerge` の既存の結論は変わらない (回帰) | 片方だけが通す入力がある。`runPrMerge` の結論を変える |
| `CANDIDATE-U-MRDY-010` | `BASE` に baseline conflict を起こす port を足し、hold ラベルも付ける | `evaluateMergeReadiness` は `success` (baseline と hold は入れない)。同じ入力で `runPrMerge` は deny | baseline か hold を status に焼く |
| `CANDIDATE-U-MRDY-011` | `ut-tdd pr hold-status --pr N`。(a) ラベル無し (b) PR に `hold` (c) 参照 Issue `#7` が open で `hold` (d) 参照 Issue `#7` が closed で `hold` (e) Issue のラベルを読めない。逆順の完了: (f) 1 回目の読み取りはラベル無し、2 回目の読み取りで参照 Issue `#7` に `hold` (g) 2 回ともラベル無しだが、head の既存の `merge-hold` が `failure` で `at=` が `t0` より新しい (h) 既存の `merge-hold` の `at=` が `t0` より古い | PR の現在の head に context `merge-hold`。(a) `success` (b) `failure` `hold_pr_label` (c) `failure` `hold_issue:#7` (d) `success` (e) `failure` `hold_labels_unreadable` (f) `failure` `hold_facts_changed` を書き、`success` は 0 回 (g) `createCommitStatus` 0 回、結果に `stale_decision_skipped` (h) `success` を description `no hold at=<t0>` で 1 回 | Issue 側の hold を見ない。読めないまま `success`。遅れて終わった古い判定が、後の `failure` を `success` で上書きする |
| `CANDIDATE-U-MRDY-012` | `issues` の event を模し、Issue `#7` を参照する open な PR が 2 本 (`Closes #7` と `Refs #7`)、参照しない PR が 1 本。open な PR の一覧の port はページ送りがあり、`Refs #7` の PR は 2 ページ目にある | job `resolve` は event によらず全 open PR (3 本、2 ページ目を含む) を対象にし、参照する 2 本は Issue の `hold` の事実で判定し、参照しない PR も現在の事実から出し直して書く (hold の影響を受けない)。検索の port の呼び出し 0 | `Refs` を拾わない。参照する PR を判定から落とす。検索 API に頼り、反映の遅れで PR を取りこぼす。1 ページ目で止まる |
| `CANDIDATE-U-MRDY-013` | `merge-hold.yml` の静的な検査: trigger、permissions、checkout の ref、concurrency、resolve の引数 | trigger が `pull_request`・`issues`・`workflow_dispatch` だけで (`schedule` が無い)、`pull_request_target` が無い。`pull_request` の job に同じリポジトリの PR だけを通す `if` (`head.repo.full_name == github.repository`) がある。permissions は `contents: read`・`pull-requests: read`・`issues: read`・`statuses: write` だけ。checkout の ref が既定ブランチで、PR の head (`github.event.pull_request.head.*`) を参照しない。secret を参照しない。workflow 単位の concurrency が定数 group `merge-hold` で `cancel-in-progress: false`。job 単位の concurrency と `max-parallel` と matrix が無い。job は単一の `publish` だけで、`pr hold-status --all-open` を呼ぶ | `pull_request_target` を使う。fork の PR を通す。PR の code を checkout する。書き込み権限を余分に足す。group に PR / Issue の番号を使う (排他にならない)。job 単位の concurrency を足す。`schedule` を足す。matrix や複数 job にする。`--all-open` が無い |
| `CANDIDATE-U-MRDY-014` | `ut-tdd pr hold --pr N --reason r`、続いて `ut-tdd pr release --pr N` (`H` に PASS) | hold: `addLabel(N, hold)` と `disableAutoMerge(N)` の両方、comment と receipt `hold` に `r`。release: `removeLabel(N, hold)` の後に 001 の手順 | hold で予約を外さない。release で予約し直さない |
| `CANDIDATE-U-MRDY-015` | `runPrMerge` に、`ut-tdd/merge-readiness` と `merge-hold` の status を `failure` で返す `listCommitStatuses` の port を注入し、local の判定は merge できる入力にする | `runPrMerge` は merge する (status を読まない、I9)。`listCommitStatuses` の呼び出し 0 | `ut-tdd pr merge` が status を読み、rollback 後に壊れた status で止まる |
| `CANDIDATE-U-MRDY-016` | `--sweep` の事後照合。merge 済みの PR: (a) head に `ut-tdd/merge-readiness` `success` と `merge-hold` `success`、local で `success` を再現 (b) `merge-readiness` は `success` だが local で再現しない (c) `merge-hold` が無い、または `failure` (d) (a) と同じだが、ラベルの event の port が、`merge-hold` の `success` の `created_at` より後かつ `merged_at` より前に、参照 Issue `#7` の `labeled hold` を返す (古い success) (e) (d) の event が `merged_at` より後にある (f) 観測の後、status を作る前に hold が付いた形: 参照 Issue `#7` の `labeled hold` が `merge-hold` の `success` の `at=<t0>` より後、その status の `created_at` より前、`merged_at` より前にある (g) `merge-hold` の `success` の description に `at=` が無い | (a) merge result receipt を `merged_by_auto_merge` で書く (b) receipt を書かず `status_without_custody` (c) `merged_without_hold_check` (d) receipt を書かず `merged_with_stale_hold_check` (e) (a) と同じ (`merged_at` 後の event は数えない) (f) receipt を書かず `merged_with_stale_hold_check` (g) receipt を書かず `merged_with_stale_hold_check` | (b) (c) (d) (f) (g) を正常な merge として通す。鮮度を `at=<t0>` でなく status の `created_at` で比べる。Issue の event を取りこぼした古い `success` を見逃す。merge 後のラベルで誤検知する |
| `CANDIDATE-U-MRDY-017` | 名前の予約の lint。workflow の fixture: (a) 任意の workflow の job 名 `ut-tdd/merge-readiness` (b) `merge-hold.yml` 以外の workflow が context `merge-hold` を書く (c) `merge-hold.yml` が context `merge-hold` を書く | (a) (b) は fail-close で file と位置を出す。(c) は finding 0 | 予約名の流用を見逃す。正規の workflow を誤検知する |
| `CANDIDATE-U-MRDY-018` | `BASE` で `allow_auto_merge: false`。(a) `PASS` (b) `FLAG` | (a) `success` を書き、予約 0、結果に `auto_merge_unavailable` (b) `failure` を書き、解除も 0 | 設定が無効なのに予約・解除を試みて失敗を review の失敗にする |
| `CANDIDATE-U-MRDY-019` | 逆順の収束と再読の失敗。(a) 古い run の `success` が新しい `failure` の後に投稿される逆順 (b) 投稿後の再読が失敗する (c) `failure` を投稿した後に再読が失敗する | (a) 投稿後の再読で食い違いを検出し、現在の事実から `failure` に収束する (b) `success` を投稿した後の再読の失敗は `failure` (`reconcile_failed`) を投稿し、`success` を残さない (c) `failure` のまま | 逆順で古い `success` が最終になる。再読の失敗後に `success` が残る |
| `CANDIDATE-U-MRDY-020` | `resolveAllOpenTargets`。open な PR が複数 (ページ送りの 2 ページ目を含む)、同じ head の SHA を持つ PR が 2 本で、片方だけ hold | 全 open PR が対象に入り、同じ head の SHA は 1 件に重複除去される。その head の status は 2 本の hold の事実の和集合から決まり、1 本でも hold なら `failure`。検索 API を使わない。さらに `publishAllHoldStatuses` は 1 つの head の POST が失敗しても他の head を止めず、失敗した SHA を列挙して非 0 で終わる | 2 ページ目の PR を落とす。同じ head を重複して書く。重複除去で hold を落とし `success` を書く。1 つの失敗で他を止める。失敗を黙って成功にする |
