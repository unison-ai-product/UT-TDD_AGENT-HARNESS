---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_merge_readiness_required_check
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-merge-readiness-required-check-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-18
issue: 2793
---

> **L6 contract marker (draft)**: 本書は、`ut-tdd pr merge` の merge 前の判定のうち exact head だけで決まる部分を、GitHub の commit status `ut-tdd/merge-readiness` として 1 本にまとめ、hold を別の status `merge-hold` として GitHub Actions に持たせる契約である (未実装の目標契約)。判定は純関数 `evaluateMergeReadiness(input) => MergeReadinessDecision` と `evaluateHold` (既存、`src/feedback/merge-hold.ts`) が持つ。本書は confirmed の `review-status-auto-merge.md` (#2373、以下「親設計」) の差分であり、親設計の §4 の context 名、§9、§12 段階 3 の設定内容を置き換える。それ以外の節は親設計のまま有効である。oracle は対の L7 の候補 ID `CANDIDATE-U-MRDY-001`〜`020` が固定する。実測は 2026-12-18 の `origin/main` (`93982a10e`) と GitHub の設定の読み取りで取った。

# merge の判定を GitHub の required check にし、control session なしで merge する — 機能設計 (Issue #2793)

## 1. 目的と範囲

PO の指示 (2026-12-17):「GitHub に任せておけばいい状態にしたら?」。いまの merge は、control の PC で動く pilot が CI と review を確かめて `ut-tdd pr merge` を呼ぶ形であり、PC と control session が止まると merge も止まる。

親設計 (#2373、2026-12-08 confirmed) は review の verdict を commit status `ut-tdd/review` にして GitHub の自動 merge に任せる契約を置いた。その後 `runPrMerge` (`src/feedback/run-pr-merge.ts`) に次の関門が足され、`ut-tdd/review` だけを required にしても `ut-tdd pr merge` と同じ条件にならなくなった。

- hold ラベル (#2477、`label-control-hold-backflow.md` §2)。PR のラベルと、PR が参照する open Issue のラベルを読む。
- Harness Policy Guard の段 B (#2556、`harness-policy-guard.md` §7)。`harness-policy` status と custody の両方を要求する。
- 自己 admission の印と evidence tier (#2473、`merge-receipt-evidence-tier.md`)。

本書は次を定める。

- required にする context の組 (§3) と、`ut-tdd pr merge` の関門の写像 (§4)。
- `ut-tdd/merge-readiness` を誰が・どの資格情報で書くか、exact head と族の束縛を GitHub にどこまで示せるか (§5、§6)。
- hold を local の process 無しで効かせる経路 (§7)。
- 新しい push・ラベルの変化・後からの FLAG で自動 merge がどう振る舞うか (§8)。
- 失敗の型 (§9)、導入の順序と pilot への rollback (§10)、PO の承認が要る GitHub 側の変更 (§11)。

非目標: merge queue (親設計 §8.1 のまま)。review の request を出す主体の置き換え (新しい head の review を誰が依頼するかは control と pilot の現行のまま。本書は PASS が出た後の merge だけを扱う)。GitHub App と secret の新設 (§6 の末尾)。consumer repo の経路 (`merge-gate-consumer.md`)。

## 2. 現状 (実測、2026-12-18)

- repo: `allow_auto_merge: false`、`allow_merge_commit: true`、`delete_branch_on_merge: true`、public。user 所有の repo なので merge queue は使えない。
- branch protection (`main`): required は `harness-check` だけ (`app_id` 15368)、`strict: false`、`enforce_admins: true`、approval は無し。ruleset `main-stage1` (id 19098984、active) も `harness-check` だけを required にし、`strict_required_status_checks_policy: false`、bypass actor なし。正本の記述は `dev/docs/governance/github-repository-policy.yaml`。
- 親設計の `ut-tdd/review` は未実装である。`dev/tests/review-status.test.ts` に Red (`CANDIDATE-U-RVSTAT-*`) があり、`src` に `publishReviewStatus` / `evaluateReviewStatus` は無い。
- `harness-policy` status は 2 か所が書く。CI の段 A (`harness-check.yml` の step、`GITHUB_TOKEN` の `statuses: write`) と、review lane の local の `ut-tdd` (`src/cli/review-policy.ts`、既存の `gh` 資格情報)。段 A の `failure` は step の exit code 1 で `harness-check` を赤にする (`runPolicyStageACommand`)。
- `harness-check.yml` の `pull_request` には `types` の指定が無い。既定の `opened`・`synchronize`・`reopened` だけで走り、ラベルの変化では走らない。
- `readGhAdmission` の admitter は、merge を実行する `gh` の利用者 (`gh api user`) である。
- 全 runtime が 1 つの GitHub アカウントの `gh` 資格情報を共有する。GitHub 上の主体で runtime や族を区別できない (親設計 §3)。user の token では check run を作れない (check run の作成は GitHub App の token に限られる)。user の token で書けるのは commit status だけである。

## 3. required にする context

GitHub の自動 merge は、次の 3 つがすべて `success` になった head だけを merge する。

| context | 書く主体 | 意味 |
|---|---|---|
| `harness-check` | GitHub Actions (既存) | CI、design-protection、privacy、policy 段 A。変えない |
| `ut-tdd/merge-readiness` | review を実行した local の `ut-tdd` (§5) | exact head だけで決まる merge 前の判定の全部 (§4) |
| `merge-hold` | GitHub Actions の新 workflow (§7) | hold ラベルが無いこと |

選んだ方式と、採らなかった案 (advisor `claude-fable-5-2`、2026-12-18 の design 相談の結論に従う):

- **採用 (B′)**: exact head で決まる判定を 1 本の status にまとめ、head の外の状態 (ラベル、main の先端) は status に入れない。required の数が 3 で固定され、今後 `runPrMerge` に head だけで決まる関門が足されても ruleset を触らずに済む。
- 不採用 (A): 関門ごとに status を分ける案。関門を足すたびに required が増え、そのたびに PO の承認が要る設定変更になる。
- 不採用 (C): GitHub Actions が PR に書かれた機械可読の verdict 記録 (comment など) から再判定する案。PR の workflow は PR 自身が書き換えられるので信頼は上がらず (親設計 §3)、verdict の正本 (custody) は local にしか無い。
- 不採用 (D): 専用の GitHub App と environment secret で書く案。偽装に強いが、新しい資格情報と secret を作る高影響境界である (§6 の末尾)。
- `harness-policy` は required にしない。その判定は `ut-tdd/merge-readiness` の中に入る (§4)。

## 4. `ut-tdd pr merge` の関門の写像

| 関門 (`runPrMerge` の順) | 移行後 | 理由 |
|---|---|---|
| PR の facts の取得と二重観測 (`head_mismatch`) | §5 の手順 1・3 の再観測と、status の SHA 束縛 | 親設計 §6 |
| hold (`holdDenyReason`) | `merge-hold` (§7) | ラベルは head の外の状態で、解除のたびに local の再投稿が要る形を避ける |
| review の判定 (`evaluateMergeGate` の review 部分) | `ut-tdd/merge-readiness` | 親設計 §5 の `evaluateReviewStatus` をそのまま使う |
| policy 段 B (`evaluatePolicyGate`) | `ut-tdd/merge-readiness` | custody と exact head で決まる |
| `merge_authorization_incomplete` | `ut-tdd/merge-readiness` | 同上 |
| 自己 admission の印と evidence tier (`admissionAndTier`) | `ut-tdd/merge-readiness` | 判定に使う admitter は status を書く process の `gh` の利用者で、自動 merge を予約する主体と同じである |
| baseline conflict | 入れない。親設計 §8 のまま (`"$revision"` 行の textual conflict と、main の `harness-check` による事後の検知) | PR の head と main の先端の組で決まるので、exact head の status に焼くと merge の時点で古くなる |
| draft、`CONFLICTING`、`mergeable` の計算待ち | GitHub の自動 merge 自身 | 親設計 §7 |
| CI、design doc の status freeze (design-protection)、privacy | `harness-check` (既存) | 変えない |
| Refactor 判定欄 (#1300、未実装) | 実装されたら `evaluateMergeReadiness` に入れる | head だけで決まる |
| merge intent / result receipt | 親設計 §10 の事後照合 | 自動 merge では誰も merge の直前に書けない |

`evaluateMergeReadiness({ pr, facts, requests, receipts, policy, admission, now }) => MergeReadinessDecision` を純関数として `src/feedback/` に置く。`MergeReadinessDecision = { state: "success" | "failure" | "pending" | "none"; exactHead; reasons: string[]; notes: string[]; review: ReviewStatusDecision }`。

- review の部分は `evaluateReviewStatus` (親設計 §5) を呼ぶ。review が `none` なら全体も `none`、review が `pending` で他に拒否が無ければ `pending`、どれかに拒否があれば `failure`、すべて通れば `success`。`failure` は `pending` より強い (親設計 §5 と同じ)。
- `runPrMerge` は、hold と baseline conflict を除いた部分をこの関数で判定する形に改める。不変条件 I8: 同じ入力で、`runPrMerge` が hold と baseline conflict 以外の理由で deny しないこと ⇔ `evaluateMergeReadiness` が `success` を返すこと。親設計の I1 (review だけの同値) はその部分集合として残る。
- `ut-tdd pr merge` は `ut-tdd/merge-readiness` と `merge-hold` の status を**読まない**。local の証跡と GitHub の facts だけで判定する。status が壊れていても rollback 後に merge を続けられるようにするためである (§10)。

## 5. `ut-tdd/merge-readiness` を書く主体と手順

親設計 §4 の `publishReviewStatus` を `publishMergeReadiness` に改める。入口 (review lane の完了直後、`ut-tdd pr review-status --pr <N>`、`--sweep`) と失敗時の扱い (stderr に `merge_readiness_publish_failed:<理由>`、review の exit code と verdict の封印は変えない) は親設計のまま。サブコマンド名は `ut-tdd pr merge-readiness` に改め、`review-status` は同じ処理の別名として残す。

手順:

1. `gh pr view <N> --json headRefOid,state,isDraft,author` で head を取る。`OPEN` でなければ何もしない (`not_open`)。
2. local の review 入力、policy の事実 (`readPolicyFacts(pr, head)`)、admission の identity で `evaluateMergeReadiness` を評価する。
3. 1 と同じ view をもう一度取り、head が変わっていたら何も書かない (`head_moved`)。
4. 判定が `none` でなければ、判定が束縛した exact head にだけ `POST repos/{owner}/{repo}/statuses/<exactHead>` を context `ut-tdd/merge-readiness` で書く。
5. 判定が `success` で、PR が draft でなく、`allow_auto_merge` が true なら `gh pr merge <N> --auto --merge --match-head-commit <exactHead>` で予約する。判定が `failure` なら `gh pr merge <N> --disable-auto` で予約を外す (予約が無ければ何もしない)。`allow_auto_merge` が false の間は予約も解除もせず、結果に `auto_merge_unavailable` を出す。
6. receipt (`receiptKind: "merge_readiness"`、pr・exactHead・state・reasons・notes・timestamp) を `.ut-tdd/review/receipts/` に書く。

status の内容 (`description` は 140 文字以内):

| 判定 | `state` | `description` |
|---|---|---|
| `success` | `success` | `PASS by <reviewerFamily>/<model> author=<authorFamily> rev=<reviewRevision> receipt=<receipt id の先頭 12 文字>` (旧 receipt は `legacy` を付ける) |
| `failure` | `failure` | 先頭の deny reason と件数。例 `FLAG blocking=2`、`policy_violation`、`same_family_reviewer_denied` |
| `pending` | `pending` | `review requested` / `verdict missing` |
| `none` | 書かない | head に review の request が 1 件も無い |

## 6. exact head と族の束縛を GitHub にどこまで示せるか

**exact head の束縛。**

commit status は SHA ごとに付く。書く SHA は判定が束縛した head だけで、書く直前の再観測で head が同じときだけ書く (I2 を全判定へ広げる)。新しい push の head には status が無いので、required が「報告待ち」になり GitHub は merge しない。予約は `--match-head-commit` で head に束縛する。GitHub はこの束縛を SHA の一致として自分で検査する。

**族と reviewer の model の束縛。**

GitHub はこれを検証できない。status を書く主体が 1 つのアカウントで、誰が書いたかで族を区別できないからである (§2)。本書は親設計 §3 の水準 (事故の防止と custody の境界であって、敵対的な runtime に対する security の境界ではない) を変えない。代わりに次で補う。

- 族の検査 (`same_family_reviewer_denied`) と model の床の検査は、`evaluateMergeReadiness` の中で custody の receipt に対して行う (親設計 §5、§5.1)。
- `description` に review revision と receipt id の先頭を載せ、GitHub 上の status から local の custody へ辿れるようにする。
- 事後照合 (親設計 §10) を `ut-tdd/merge-readiness` の全 reason へ広げる。merge された head に `success` があり、local の `evaluateMergeReadiness` がその head で `success` を再現できなければ、receipt を書かず finding `status_without_custody` を出す。`merge-hold` は次の 2 段で照合する。merge された head の `merge-hold` (`merged_at` 以前で最新のもの) が `success` でなければ finding `merged_without_hold_check` を出す。`success` でも、その判定が事実を読んだ時刻 (description の `at=<t0>`、§7 の処理 1) が、`merged_at` 以前の最新のラベルの event (PR と、merge の時点の PR 本文が `Closes` / `Refs` する全 Issue の `labeled` / `unlabeled` / `closed` / `reopened`、Issue の events API の `created_at`) より古ければ、その success は merge の時点の hold を反映していないので finding `merged_with_stale_hold_check` を出す。status の `created_at` は比べない。読み取りの後、status を書く前にラベルが動いた場合、`created_at` はその event より新しくなり、古い判定を見逃すからである。`at=` を解釈できない `success` も同じ finding にする (fail-close)。`t0` は 2 回の読み取りのうち早い方の開始時刻なので、比べ方は止める側に倒れる。どちらの finding でも merge result receipt は書かない。
- 名前の予約 (親設計 §11) の対象に `ut-tdd/merge-readiness` を含める。`merge-hold` は §7 の workflow だけが書く名前として予約し、`.github/workflows/merge-hold.yml` 以外の workflow が使えば fail-close する。

**GitHub に証明させたい場合 (本書では採らない)。**

族の分離を GitHub 側で強制するには、族ごとに別の主体 (GitHub App 2 つ、または族ごとの machine user) を作り、`ut-tdd/merge-readiness` をその主体だけが書けるようにする必要がある。これは新しい資格情報と secret の作成であり、Safety Boundaries の高影響境界に当たる。本書の範囲外とし、必要になったら別 Issue で PO の承認を得る。

## 7. hold を GitHub Actions に持たせる (`merge-hold`)

hold は head の外の状態なので、local の status には入れない。local の status に入れると、ラベルを外しても誰かが local で再投稿するまで赤のまま残り、#2793 が消したい「control session が無いと止まる」に戻る。

新しい workflow `.github/workflows/merge-hold.yml`:

- **trigger**: `pull_request` (`types: [opened, reopened, synchronize, edited, labeled, unlabeled, ready_for_review]`、同じリポジトリの PR だけ: job の `if` で `github.event.pull_request.head.repo.full_name == github.repository`)、`issues` (`types: [labeled, unlabeled, closed, reopened]`)、`workflow_dispatch`。`schedule` は置かない (30 分間隔だと open PR 約 13 head で 1 日あたり約 624 job になり、runner の枠を食って CI の待ちを伸ばすため)。どの trigger でも対象は `pr hold-targets --all-open` で決める。`edited` は本文の `Closes` / `Refs` の変更を拾う。`harness-check.yml` には足さない (ラベルのたびに全回帰が走り、`cancel-in-progress` で本体の run を止めうるため)。
- **trigger の選定理由 (実測)**: 当初案の `pull_request_target` は、公開リポジトリでは GitHub が既定で制限する。run 50245594117 の startup の注記は「GitHub restricts `pull_request_target` on public repositories by default. To allow the event trigger, configure an Actions policy.」である。`merge-hold` の run は `pull_request_target` が 39 件中 39 件 `startup_failure`、同じ job 単位の matrix 付き concurrency を持つ `issues` は 2 件中 2 件 success だった。したがって matrix が原因だとする説は否定される (同じ構文の `issues` が成功している)。リポジトリの Actions の設定は変えない。`pull_request` はリポジトリの Actions policy に依らず既定の GitHub で動く (Pack で導入した公開リポジトリでも同じ)。
- **trigger の契約と限界**: fork の PR は `pull_request` では token の権限が足りず書けない。fork の PR と取りこぼした run は、`workflow_dispatch` (既定ブランチからの再出し直し) と、`ut-tdd pr merge` が merge の直前に hold の事実を読み直すことで補う。hold の状態を確認できないときは merge を止める。conflict のある PR には `pull_request` の run が起きない (そもそも merge できない)。新しい head に `merge-hold` が無い間がありうる (次の run まで)。これは遅れであり、無い status は required check ではない限り merge を止めない。diagnostic の規則: workflow が `startup_failure` になったら、原因を決める前に、その run の annotation の文言を証跡として記録する。
- **脅威モデル**: 同じリポジトリへ push できる者は、どの方式でも commit status を書ける。本当の guard は、`ut-tdd pr merge` が merge の直前に hold の事実を自分で読み直すことである。`merge-hold` を required check にする (#2835) のは、(1) PR の push で起動した run の success が実際の PR で観測される、(2) merge 経路の自己投稿がある、(3) 全 open PR の出し直しの fan-out が rate limit に収まると測れる、の 3 つが揃うまで見送る。required check の変更そのものが PO の承認を要する。
- **job の構成と排他**: job は **単一の `publish`** だけで、matrix は使わない。既定ブランチを 1 回 checkout し、`npm ci` を 1 回走らせ、`node src/cli.ts pr hold-status --all-open` を実行する。対象は event の種類によらず **全 open PR** で、head の SHA ごとに 1 件へ重複を除く。同じ head を複数の open PR が共有するときは、その head の status を **それらの PR の hold の事実の和集合** から決める (どれか 1 本でも hold なら `failure`)。重複除去で hold を落とさない。open な PR は `gh pr list --state open` で全件 (ページ送りを含む) 取る。検索 API (index の反映が遅れうる) は使わない。排他は **workflow 単位の定数 group `merge-hold`、`cancel-in-progress: false`** で与える。これで PR の event と Issue の event を通して run は 1 本ずつしか走らない。job 単位の `concurrency` と `strategy.max-parallel` は置かない。job 単位の concurrency と `strategy.max-parallel` は置かず、PR / Issue の番号ごとの group も採らない (排他にならない)。定数 group では、待機中の古い run を GitHub が最新の 1 本に置き換える (中間の run は捨てられる)。捨てられた run が担当した PR を取りこぼさないよう、どの run も **全 open PR の `merge-hold` を現在の事実から出し直す**。落ちた run の分は次の run が補う。head ごとの失敗は分離する (`publishAllHoldStatuses`)。1 つの head の投稿が失敗しても他の head を止めず、失敗した SHA を stderr に列挙し、1 件でも失敗したら終了コード 1 にする。代償は、run の時間が open PR の数に比例して伸びることである。
- **投稿後の再読 (多層防御)**: `publishHoldStatus` は投稿の後に現在の事実と最新の status を読み直す。再読が失敗し、かつ `success` を投稿した後なら、`failure` (理由 `reconcile_failed`) を投稿し、エラー経路に `success` を残さない。**残るリスク**: 投稿そのものが失敗すると、status は更新されないまま古い値で残りうる。次の run が出し直すまで続く。merge 側の `ut-tdd pr merge` は hold の事実を自分で読み直すので、この古さだけで merge を通すことはない。
- **残るリスク (TOCTOU、control が許容と決めた)**: 1 回の run の中で、事実を読んだ後に事実が変わりうる (たとえば Issue に `hold` が付く)。その場合、古い事実から `success` が投稿される。窓は、run が事実を読んでから投稿するまでの間である。緩和策は、(1) 次の run (定数 group で最新の待機 1 本) が現在の事実から全 open PR を出し直す、(2) 投稿後の再読が食い違いを見つけて `failure` を再投稿する、(3) `ut-tdd pr merge` 経由の merge は hold の事実を自分で読み直す、の 3 つである。GitHub のネイティブ auto-merge だけは、この窓の間に古い `success` を使いうる唯一の経路である。設計では解消せず、残るリスクとして受け入れる。
- **permissions**: `contents: read`、`pull-requests: read`、`issues: read`、`statuses: write`。secret は使わない。
- **code**: 既定ブランチだけを checkout する (`ref` は既定ブランチ)。PR の head は checkout せず、実行もしない。このため判定の code は PR 自身が書き換えられない。
- **処理**: `ut-tdd pr hold-status --pr <N>` が次の順で 1 本の PR を処理する。
  1. 読み始めの時刻 `t0` を取り、既存の `readGhHoldFacts` で PR の head・ラベル・参照 Issue とそのラベルを読み、`evaluateHold` で判定する。事実を読めなければ判定は `failure` (`hold_labels_unreadable`、fail-close)。
  2. 判定が `success` なら、書く直前に同じ事実をもう一度読む。head、PR のラベル、参照 Issue の組、各 Issue のラベルと open / closed のどれかが 1 回目と違えば、判定を `failure` (`hold_facts_changed`) に替える。ラベルが動いた直後は、迷えば止める側に倒す。そのラベルの event が起こした後続の run が、直列化の順で正しい値を書き直す。
  3. head の `merge-hold` の最新の status を読み、その description の `at=` が `t0` より新しければ何も書かない (`stale_decision_skipped`)。古い判定が新しい判定を上書きしない。
  4. PR の head に context `merge-hold` の status を書く。`success` なら description は `no hold at=<t0>`、`failure` なら `evaluateHold` の reason (例 `hold_pr_label` / `hold_issue:#123`) か上の reason に ` at=<t0>` を付ける。
- **`ut-tdd pr hold --pr <N> --reason <text>`**: PR に `hold` ラベルを付け、`gh pr merge <N> --disable-auto` で予約を外し、理由を comment と receipt (`receiptKind: "hold"`) に残す。予約を同期的に外すのは、workflow が `failure` を書くまでの数十秒の窓を閉じるためである。`ut-tdd pr release --pr <N>` はラベルを外し、§5 の手順を実行して予約し直す。

親設計 §9 (draft を停止の表現にし、ラベルを採らない) は本節で置き換える。停止の正本は `hold` ラベル (`label-control-hold-backflow.md` §2) の 1 系統とする。draft は GitHub が merge しない WIP の印として残るが、停止の手段としては使わない。

## 8. 自動 merge の振る舞い

| 事象 | 振る舞い |
|---|---|
| 新しい push (head が `H` → `H2`) | `H2` には `ut-tdd/merge-readiness` が無く、GitHub は merge しない。`merge-hold` は `synchronize` で `H2` に書き直される。予約が残るかは GitHub の挙動に依るが、安全性は依らない。`H2` に PASS が出たら §5 の手順 5 が予約し直す。`H2` の review の依頼は現行どおり control と pilot が出す (§1 の非目標) |
| PR か参照 Issue に `hold` が付く | workflow が `merge-hold` を `failure` にする。`ut-tdd pr hold` 経由なら予約も同期的に外れる |
| `hold` が外れる | workflow が `success` を書く。他の 2 つが `success` で予約があれば、そのまま merge される。local の process は要らない |
| 同じ head に後から FLAG / policy の VIOLATION | review lane が `failure` を上書きし、予約を外す。ただし 3 つが揃った時点で GitHub は即座に merge するので、後からの FLAG は間に合わないことがある。`hold` についても同じで、事実を読んでから投稿するまでの窓 (§7 の TOCTOU) では、古い `success` で GitHub のネイティブ auto-merge が走りうる。「3 つが揃えば即 merge」は、この窓の間は安全とは言えない (親設計 §6)。2 回目の review を待つ PR には、verdict の確定前に hold をかける |
| CI の段 A が同じ head で再実行され `failure` | `harness-check` が赤になり merge されない |
| `harness-check` が赤 | merge されない。CI の再実行は親設計の非目標のまま (#2321) |
| main が進んで baseline が衝突する | 親設計 §8 のまま |

## 9. 失敗の型

| 失敗 | 結果 | 回収 |
|---|---|---|
| status の書き込みに失敗 (network、token の失効) | required が報告待ちのまま、merge されない (fail-close) | `--sweep` が再投稿する。review の結果は変わらない (I4) |
| 予約に失敗 | status は `success` だが merge されない | `--sweep` が予約し直す |
| `merge-hold` の workflow が失敗・遅延 | `merge-hold` が無い head は merge されない (fail-close) | workflow の再実行。PR の再ラベルでも起動する |
| `issues` の event で対象の PR を選び損ねる (open な PR の一覧の取得失敗、event の未配信) | その PR の `merge-hold` は古い `success` のまま | job `resolve` の失敗は run の失敗として見える。次の PR の event で読み直す。merge された場合は `--sweep` の事後照合が `merged_with_stale_hold_check` (§6) を出す。件数は §10 段階 2・4 で数える |
| 同じ PR の判定が並行・逆順に終わる | 直列化 (§7) で同じ PR の書き込みは並ばない。並んだ場合も、`success` は 2 回目の読み取りで事実が変わらないときだけ書き、`at=` が新しい既存の status は上書きしない | — |
| 偽装 (同じアカウントで `success` を直接書く) | GitHub は merge する | 事後照合の `status_without_custody` (§6 の族の束縛)。親設計 §3 の水準 |
| 判定の不一致 (`ut-tdd pr merge` と status) | I8 の違反 | §10 段階 2 の shadow で 0 件を合格条件にする |

## 10. 導入の順序と pilot への rollback

親設計 §12 の段階を次のように改める。pilot は段階 4 まで fallback として残る。

1. **段階 1 (実装、設定は変えない)**: `evaluateMergeReadiness`、`publishMergeReadiness`、`ut-tdd pr hold-status`、`merge-hold.yml`、名前の予約、事後照合の拡張。required でなく `allow_auto_merge` が false なので、status は書かれるが merge には効かない。`merge-hold.yml` の追加は §11 の 4 の承認の後に入れる。
2. **段階 2 (shadow)**: pilot が `ut-tdd pr merge` を呼ぶたびに、その head の `ut-tdd/merge-readiness` と `merge-hold` を、`runPrMerge` の結論 (baseline conflict を除く) と突き合わせる。合格の基準は親設計 §12 段階 2 に、hold の付け外しと Issue 側の hold をそれぞれ 1 回以上観測することを足したものとする。
3. **段階 3 (設定変更、§11 の PO 承認の後)**: 次の順で行う。(1) pilot の merge の呼び出しを外す (event の通知は残す)。(2) required に `ut-tdd/merge-readiness` と `merge-hold` を足す。(3) `allow_auto_merge` を true にする。(4) open な PR に `--sweep` を 1 回かける。(1) を先にするのは、pilot と自動 merge が同じ PR を同時に merge しようとする二重実行を避けるためである。同じ時に CLAUDE.md の Git Rules と `operating-rules-review-merge.md` の「PR merge は必ず `ut-tdd pr merge --pr <N>` 経由」を「`ut-tdd` が予約した GitHub の自動 merge、または `ut-tdd pr merge`」に改める (`gh pr merge` の直叩きの禁止は残す)。
4. **段階 4 (退役)**: 親設計 §12 段階 4 の条件に、`merged_without_hold_check` と `merged_with_stale_hold_check` がともに 0 件であること、hold の解除だけで (local の process 無しで) merge された実績が 1 件以上あることを足す。
5. **rollback** (段階 3 以降いつでも): 次の順で行う。(1) `allow_auto_merge` を false にする。(2) open な PR の予約を `gh pr merge <N> --disable-auto` で全部外す。(3) required から `ut-tdd/merge-readiness` と `merge-hold` を外す。(4) pilot の merge の呼び出しを戻す。`ut-tdd pr merge` は status を読まない (§4) ので、status が壊れていても merge を続けられる。`merge-hold.yml` は required から外れた後は無害で、消さなくてよい。

## 11. PO の承認が要る GitHub 側の変更

本書は GitHub の設定・secret・ruleset を変えない。段階 1 と 3 で次の変更が要り、いずれも PO の明示の承認を得てから行う。親設計の承認 (2026-12-07 20:58) は `ut-tdd/review` 1 本を required にする内容だったので、context の名前と数が変わる本書の内容は改めて承認を得る。

1. repo の設定 `allow_auto_merge` を `false` から `true` にする。
2. branch protection (`main`) の required status checks に `ut-tdd/merge-readiness` と `merge-hold` を足す (`harness-check` は残す。`strict: false` のまま)。
3. ruleset `main-stage1` (id 19098984) の `required_status_checks` に同じ 2 つを足す (`strict_required_status_checks_policy: false` のまま、bypass actor は足さない)。
4. 新しい workflow `merge-hold.yml` を入れる。`pull_request` (同じリポジトリの PR だけ)・`issues`・`workflow_dispatch` の trigger を使い、`GITHUB_TOKEN` に `statuses: write` を与える (新しい secret は作らない)。親設計の I6 (workflow の書き込み権限を足さない) を本書は変えるので、この 1 点は承認の対象である。
5. `dev/docs/governance/github-repository-policy.yaml` の `required_status_checks` に同じ 2 つを足す (1〜3 の正本の記述。`ut-tdd github policy diff` が乖離を検出する)。
6. CLAUDE.md の Git Rules の文の改訂 (§10 段階 3)。PO ルールの文面の変更である。

新しい secret、token、GitHub App、bypass actor は足さない。

## 12. 不変条件

- I2′: `ut-tdd/merge-readiness` の `success` は、判定が束縛した exact head に、書く直前の再観測で head が同じときだけ書く。
- I8: 同じ入力で、`runPrMerge` が hold と baseline conflict 以外の理由で deny しない ⇔ `evaluateMergeReadiness` が `success`。
- I9: `ut-tdd pr merge` は `ut-tdd/merge-readiness` と `merge-hold` の status を判定に使わない。
- I10: `merge-hold` の判定の code は既定ブランチの code で、PR の head を checkout も実行もしない。
- I11: `failure` / `pending` の判定で予約しない。`failure` を書いたときは予約を外す。
- I12: `merge-hold` の書き込みは、workflow 単位の定数 group `merge-hold` (cancel しない) で全 event を通して 1 本ずつ走り、どの run も全 open PR の status を現在の事実から出し直す。`success` は 2 回の読み取りで事実が一致したときだけ書き、description の `at=` が新しい既存の status を上書きしない。投稿後の再読が失敗したら `failure` (`reconcile_failed`) を投稿し、エラー経路に `success` を残さない。残るリスクは 2 つある。投稿そのものの失敗で status が古いまま残り、次の run まで続くこと。run の中で事実を読んだ後に事実が変わる TOCTOU (§7 の残るリスク)。
- I13: merge された head の `merge-hold` の `success` は、観測の時刻 `at=<t0>` が `merged_at` 以前の最新のラベルの event より新しいものだけを有効とする (status の `created_at` では判断しない)。そうでなければ事後照合が `merged_with_stale_hold_check` を出す。
- 親設計の I3〜I5、I7 はそのまま有効である。I6 は §11 の 4 の範囲だけ緩める。

## 13. 親設計と既存 Red への影響

- 親設計 (confirmed) の本文は書き換えない。本書の凍結の後、親設計と対の L7 を改訂する別の PR で、§4 の context 名、§9、§12 段階 3・5 の記述を本書への参照に置き換える。
- `dev/tests/review-status.test.ts` の Red (`CANDIDATE-U-RVSTAT-001` などが context `ut-tdd/review` を期待する行) は、上の L7 の改訂と同じ PR で context 名を `ut-tdd/merge-readiness` に改める。review だけの判定 (`evaluateReviewStatus`) の oracle は変えない。

## 14. oracle 対応

`CANDIDATE-U-MRDY-001`〜`020` を `dev/docs/test-design/harness/L7-unit/L7-merge-readiness-required-check-test-design.md` に置く。fixture は注入した gh の port と local の review 入力だけを使い、実ネットワークと実 repo の設定は読まない。段階 2〜4 の観測 (実際の GitHub の挙動) は L7 の対象外で、§10 の基準で確かめる。
