---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_review_status_auto_merge
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-review-status-auto-merge-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-08
issue: 2373
---

> **L6 contract marker**: 本書は、exact head に対する review の verdict を GitHub の commit status `ut-tdd/review` として書き、branch protection の required check と GitHub の自動 merge で merge させる契約である (未実装の目標契約)。判定は純関数 `evaluateReviewStatus(input) => ReviewStatusDecision` が持ち、`evaluateMergeGate` (`src/feedback/review-merge-gate.ts`) の review の判定と同じ関数を共有する。GitHub への書き込みは port 越しに注入する。oracle は `dev/docs/test-design/harness/L7-unit/L7-review-status-auto-merge-test-design.md` の候補 ID `CANDIDATE-U-RVSTAT-001`〜`023` が固定する。行番号と実測は 2026-12-08 の `main` (`5b0aec0cb`) で取った。

# review の verdict を commit status にし、GitHub の自動 merge で merge する — 機能設計 (Issue #2373)

## 1. 目的と範囲

いま merge は、control の PC で動くホームの `.claude` 配下のスクリプト置き場にある `ut-control/pilot.sh` が 120 秒ごとに `ut-tdd pr merge --pr <N>` を呼んで行う。review の verdict はローカルの `.ut-tdd/review/` (requests / receipts / verdicts) にしかなく、GitHub はそれを知らない。そのため control のセッションが止まると merge も止まる (2026-12-07 の閉店時に、review も CI も通った PR が 6 本残った)。

本書は次を定める。

- status を書く主体、書く内容、使う資格情報 (§4)。偽装への耐性の水準 (§3)。
- `ut-tdd pr merge` の関門のうち、status・required check・GitHub の機能に移すものと残すもの (§7、§8)。
- head が変わったときの status の扱い (§6)。PR 単位の停止 (HOLD の代わり、§9)。
- merge の記録と事後照合 (§10)、導入の順序と pilot の退役の基準 (§12)。

PO は 2026-12-07 20:58 にこの方向を承認した。承認は branch protection (ruleset `main-stage1` を含む) と自動 merge の設定変更を含む。

非目標: consumer repo の merge 経路 (`ut-tdd pr merge` と `merge-gate-consumer.md` の規則はそのまま残す)。GitHub App の新設と secret の追加 (§3 で扱いを決める)。merge queue の導入 (§8.1 で次段の方針と前提だけを置く。実装は別の子 Issue)。CI の flaky の再実行 (#2321 が持つ)。

## 2. 現状 (実測、2026-12-08)

- repo 設定: `allow_auto_merge: false`、`allow_merge_commit: true`、`delete_branch_on_merge: true`、public。
- branch protection (`main`): required は `harness-check` (source は GitHub Actions、`app_id` 15368)、`strict: false`、`enforce_admins: true`。ruleset `main-stage1` も `harness-check` を required にし、`strict_required_status_checks_policy: false`、bypass actor なし。
- Claude と Codex の両 runtime は、同じ GitHub アカウントの `gh` 資格情報で push と API 呼び出しを行う。GitHub 上の主体で runtime や family を区別できない。
- `ut-tdd pr merge` (`runPrMerge`) の順: PR facts の取得 (二重観測) → `evaluateMergeGate` (exact head の review dispatch が `merge_ready`) → baseline conflict (`merge-gate-check-run-selection.md` §6) → merge intent receipt → `gh pr merge --merge --match-head-commit <head>` → merge result receipt。
- 同族 reviewer の拒否は 2 か所にある。入口の受理 (`reviewerAdmissionDenial`、`src/feedback/review-admission-check.ts`) と、dispatch の解析 (`analyzeReviewDispatch` が同族の verdict receipt を `same_family_reviewer` として `merge_ready` にしない、`src/feedback/review-dispatch.ts`)。`PASS` と `PASS-WEAK` は `merge_ready` になる。
- design-protection は `harness-check` の job の 1 step として走る (`.github/workflows/harness-check.yml`)。
- `review-attestation.yml` は `workflow_dispatch` だけで動く custody receipt の発行器で、reviewer family は自己申告のため admit の終端が `unverified_family` になる。この workflow は merge を gate しないと契約している (PLAN-L7-465)。
- pilot.sh は HOLD を script 内の変数で持ち、draft の PR を対象から外し、CI の失敗を 1 回だけ再実行し、`harness-check` が pass のときだけ `ut-tdd pr merge` を呼ぶ。
- `post-merge-backstop.ts` は、merge 済みの PR に merge result receipt が無いと `bypass_merge` を出す。

## 3. 脅威モデルと信頼の水準

`ut-tdd/review` は**事故の防止と custody の境界**であり、敵対的な runtime に対する security の境界ではない。理由は次のとおりで、どの方式でもこれを超えられない。

- 全 runtime が同じアカウントで動くので、GitHub 上で「誰が書いたか」による区別ができない。
- required check は、commit status の context と check run の名前のどちらにも一致する。PR の workflow に `name: ut-tdd/review` の job を足すだけで、source が GitHub Actions の check run が緑になる。source を GitHub Actions に固定しても防げない。
- `workflow_dispatch` は指定した ref の workflow ファイルで走るので、「既定ブランチの code で検証する」workflow も、呼び出し側が ref を変えれば差し替えられる。
- `harness-check` は PR 側の code で走るので、CI 内の検査は PR 自身が書き換えられる。

それでも現状より弱くはならない。現状でも共有の資格情報で `gh pr merge` を直接叩ける。本書の目標は、正規の経路から外れた merge を**起こりにくくし、起きたら事後に必ず検知する**ことである (§10 の照合、§11 の名前の予約)。

採らなかった案: 専用の GitHub App を作り、その秘密鍵を `main` 限定の environment secret に置いて status を書かせる案。PR の workflow が鍵に届かないので偽装に強いが、新しい資格情報と secret を作る (Safety Boundaries の高影響境界)。本 Issue の PO 承認の範囲外なので採らず、必要になったら別 Issue で PO の承認を得る。

## 4. status を書く主体と内容

**主体**: review を実行したローカルの `ut-tdd` が、verdict を custody に封印した直後に書く。新しい workflow は作らない (§3 のとおり workflow にしても信頼は上がらず、verdict の正本がローカルにあるので、GitHub 側で再判定できない)。資格情報は、その `ut-tdd` が既に使う `gh` の資格情報である。新しい token・secret・workflow の権限は足さない。

**入口**:

1. review lane の完了: `ut-tdd claude|codex --role <reviewer 系 role> --execute` が attempt を完了し、verdict receipt を書いた直後に、同じ process が `publishReviewStatus({ pr })` を呼ぶ。失敗しても review の結果は変えず、stderr に `review_status_publish_failed:<理由>` を出して exit code は変えない (verdict の封印が正本であり、status はその投影である)。
2. 手動と再試行: `ut-tdd pr review-status --pr <N> [--json]`。冪等で、同じ入力なら同じ status を書く。
3. 取りこぼしの回収: `ut-tdd pr review-status --sweep`。open な PR のうち、ローカルに review の記録があるものを順に 2 で処理する。session start から呼んでよい (control が無くても、review を回したどの lane からでも回収できる)。

**手順** (`publishReviewStatus`):

1. `gh pr view <N> --json headRefOid,state,isDraft` で head を取る。`state` が `OPEN` でなければ何もしない (`not_open`)。
2. ローカルの review 入力 (`loadReviewInputs`、linked worktree を含む) と 1 の head で `evaluateReviewStatus` を評価する (§5)。
3. 1 と同じ view をもう一度取り、head が変わっていたら何も書かない (`head_moved`)。
4. 判定が `none` でなければ、`POST repos/{owner}/{repo}/statuses/<exactHead>` に context `ut-tdd/review` で書く。書く SHA は判定が束縛した exact head だけで、他の SHA には書かない。
5. 判定が `success` で、PR が draft でなく、repo の `allow_auto_merge` が true のとき、`gh pr merge <N> --auto --merge --match-head-commit <exactHead>` で自動 merge を予約する。既に予約済みなら成功として扱う。`allow_auto_merge` が false の間は予約せず、結果に `auto_merge_unavailable` を出す (導入の段階 1 で、設定を変える前から status だけを書けるようにするため)。
6. 結果を receipt (`receiptKind: "review_status"`、pr・exactHead・state・reasons・timestamp) として `.ut-tdd/review/receipts/` に書く。

**status の内容**:

| 判定 | `state` | `description` (140 文字以内) |
|---|---|---|
| `success` | `success` | `PASS by <reviewerFamily>/<model> author=<authorFamily> rev=<reviewRevision>` (`PASS-WEAK` はその語を出す) |
| `failure` | `failure` | 先頭の deny reason と件数。例 `FLAG blocking=2` / `same_family_reviewer` |
| `pending` | `pending` | `review requested` または `verdict missing` |
| `none` | 書かない | (request が head に 1 件も無い) |

`target_url` は付けない (ローカルの証跡に URL が無いため)。

## 5. 判定関数の共有

`evaluateReviewStatus({ pr, headSha, requests, receipts, now }) => ReviewStatusDecision` を純関数として `src/feedback/review-merge-gate.ts` の隣に置く。`ReviewStatusDecision = { state: "success" | "failure" | "pending" | "none"; exactHead; reasons: string[]; verdict; reviewerFamily; authorFamily; model; reviewRevision }`。

- `evaluateMergeGate` の review の部分 (head に束縛した dispatch entry の抽出、diagnostics の投影、`merge_ready` の判定) をこの関数へ移し、`evaluateMergeGate` はこの関数を呼ぶ形にする。同じ入力で、`evaluateMergeGate` の review 由来の reasons が空であることと、`evaluateReviewStatus` が `success` を返すことは同値である (不変条件 I1)。`ut-tdd pr merge` と status が別の規則で判定することはない。
- 写像: head の entry が 0 件 → `none`。それ以外は、entry ごとに FLAG、blocking finding、同族、受理の拒否、不正な verdict のどれかがあれば `failure`、それが無く verdict の無い entry があれば `pending`、すべての entry が `merge_ready` で reasons が空なら `success`。`failure` は `pending` より強い (同じ head に拒否された entry と verdict 待ちの entry が並ぶときは `failure`)。
- 受理の述語の再検査 (`ut-tdd pr merge` にも効く意図した変更): `analyzeReviewDispatch` の同族判定に加え、`merge_ready` の entry それぞれについて、その verdict receipt の `reviewerFamily` (provider) と `reviewerModel` に受理の述語をかけ、拒否なら `failure` (reason はその拒否名、`same_family_reviewer_denied` / `reviewer_model_below_floor`) にする。model の出所と、model を持たない旧 receipt の扱いは §5.1 による。この再検査は `evaluateReviewStatus` の中に置くので、それを呼ぶ `evaluateMergeGate` にも同じく効く。現行の `analyzeReviewDispatch` には model の床の検査が無く、入口で受理された後に床が上がった場合や、入口を通らずに書かれた verdict の場合は `merge_ready` になりうる。本書はこの穴を両方の経路で同時に閉じる (§7)。入口・dispatch・判定関数の 3 か所が同じ述語を使う。
- `merge-gate-refactor-stage.md` の `REFACTOR:` 欄の検査 (#1300) は、実装されたらこの関数に入れる。status と `ut-tdd pr merge` の両方に同時に効く。

### 5.1 reviewer の model の出所と旧 receipt

現行の `ReviewReceipt` (`src/feedback/review-dispatch.ts`) は `reviewerFamily` だけを持ち、model を持たない。判定関数の入力 (`requests`、`receipts`) に model が無いまま `reviewerAdmissionDenial` を呼ぶと、空の model は `invalid_attempt_outcome` になり、既存の `merge_ready` がすべて拒否される。これを避けるため、次のように定める。

- **receipt の形**: `ReviewReceipt` に任意の `reviewerModel?: string` を足す。verdict receipt を書く `src/feedback/review-attestation.ts` (`kind: "verdict"` の receipt を組む箇所) が、`input.attestation.model` を入れる。strict custody では、この値は封印した verdict envelope の `reviewerModel` と一致することが既に検査されている (一致しなければ `verdict_identity_mismatch` で receipt を書かない) ので、envelope の値と同じである。progress receipt には足さない。
- **検査の分け方**: 判定関数は、族の検査と床の検査を分けて行う。族の検査 (`reviewerFamily` と request の `authorFamily` が同族なら `same_family_reviewer_denied`) は、すべての verdict receipt にかける。床の検査 (`isReviewFloorModel(provider, reviewerModel)` が偽なら `reviewer_model_below_floor`) は、`reviewerModel` が空でない string のときだけかける。空の string、string でない値は receipt の形の不正として `failure` (`reviewer_model_invalid`) にする。
- **旧 receipt**: `reviewerModel` の key を持たない receipt (この変更より前に書かれたもの) は、族の検査だけを行い、床の検査は飛ばす。拒否にはせず、判定結果の `notes` に `legacy_receipt_no_model` を出す (`reasons` には入れないので、`merge_ready` の判定と I1 に影響しない)。status の `description` にも `legacy` と付ける。
- **旧 receipt の扱いの終わり**: §12 の段階 4 (pilot の退役) の完了をもって終える。その後は `reviewerModel` の無い verdict receipt を `reviewer_model_invalid` で `failure` にする。終える変更は、本書の改訂として別の PR で行う (終える前に、open な PR に旧 receipt が残っていないことを `--sweep` の結果で確かめる)。

## 6. head の更新と無効化

- commit status は SHA ごとに付く。head が更新されると、新しい SHA には `ut-tdd/review` が無く、required check が「報告待ち」になるので、GitHub は merge しない。消す操作は要らない。
- 自動 merge の予約は `--match-head-commit` で予約時の head に束縛する。head の更新後も予約が残るかどうかは GitHub の挙動に依るが、安全性はそれに依らない (新しい SHA に status が無い限り merge されない)。新しい head に PASS が出たら §4 の手順 5 が予約し直す。
- 同じ head に後から FLAG が出たら `failure` を書く。同じ context の最新の status が有効になるので、PASS の `success` は上書きされる。ただし、`success` と CI の緑が揃った時点で GitHub は即座に merge するので、後から来る FLAG は間に合わないことがある。2 回目の review を待つべき PR、PO が「merge しない」と言った PR は、verdict の確定前に §9 の停止をかける。
- 古い head へ force push で戻ったときは、その SHA の過去の status が再び有効になる。その status はその SHA を review した結果なので、exact head の束縛は保たれる。

## 7. 関門の移し先

| 関門 (現 `ut-tdd pr merge`) | 移行後 |
|---|---|
| exact head の束縛 (`head_mismatch`、二重観測、`--match-head-commit`) | SHA ごとの status (§6) と、予約時の `--match-head-commit` |
| review の verdict (`merge_ready`、FLAG、pending、blocking、同族、受理の述語の再検査) | `evaluateReviewStatus` → `ut-tdd/review` (§4、§5) |
| CI の状態 | required の `harness-check` (既存の設定) |
| design-protection | `harness-check` の 1 step のまま (変えない) |
| draft、`CONFLICTING`、`mergeable` の計算待ち | GitHub の自動 merge が自分で待つ・止まる |
| baseline conflict | §8 |
| HOLD (pilot の変数) | §9 の draft |
| merge intent / result receipt | §10 の事後照合 |
| CI の 1 回だけの再実行 (pilot) | 移さない (非目標。#2321 が持つ) |

`ut-tdd pr merge` は削除しない。手動の merge、consumer repo、自動 merge を止めている期間 (§12 の rollback) の経路として残す。規則の変更は 1 つだけで、§5 の受理の述語の再検査が `evaluateMergeGate` にも効くようになる (意図した厳格化。これまで `merge_ready` で merge できた、床未満の model や同族の reviewer の verdict を、`ut-tdd pr merge` も拒否する)。床の検査は `reviewerModel` を持つ receipt だけにかかり、旧 receipt は族の検査だけで、現行と同じ結論になる (§5.1)。それ以外の関門 (CI、draft、競合、baseline conflict、receipt) の規則は変えない。CLAUDE.md の「PR merge は必ず `ut-tdd pr merge --pr <N>` 経由」は PO ルールなので、§12 の段階 3 で「`ut-tdd` が予約した GitHub の自動 merge、または `ut-tdd pr merge`」へ改める (`gh pr merge` の直叩きの禁止は残す)。

## 8. baseline conflict の扱い

baseline conflict は「PR の head」と「merge する時点の main の先端」の組で決まる。exact head に束縛した status では表せない (status を書いた後に main が進む)。次の 2 つで受ける。

1. **baseline の改訂行で textual conflict にする**: doc-split と code-size の baseline (`dev/docs/governance/doc-split-baseline.json`、`dev/docs/governance/code-size-baseline.json`) の 2 行目に、残りの内容の digest を値に持つ key `"$revision"` を置く。各 gate は読むときに digest を検算し、一致しなければ fail-close する (内容だけ変えて `"$revision"` を直し忘れた PR は CI で落ちる)。同じ baseline を変える 2 本の PR は必ず同じ行を変えるので、後から merge する側が `CONFLICTING` になり、GitHub が merge しない (`merge-gate-check-run-selection.md` §6.2 の条件 2・3 のうち、両方が baseline ファイルを変える場合を GitHub の機能で止める)。解消には main の取り込みと再計算が要り、head が変わるので review も取り直しになる (現行の `baseline_conflict` と同じ負担)。
2. **残りは事後に検知する**: 片方だけが baseline を変える場合、両方が同じ対象ファイルを baseline なしで変える場合は、1 では止まらない。現行の §6.3 と同じく、main への push で走る `harness-check` (doc-split と code-size の hard gate) が検知する。自動 merge では merge 直前の判定が無くなるので窓は広がる。この残りの頻度は §12 の段階 2 で数える。

`"$revision"` の形と gate 側の検算は、doc-split gate と code-size gate の設計文書を改める別の子 Issue で定める (本書は要件だけを置く)。§12 の段階 3 (設定変更) の前に入れる。

採らなかった案: required check を「up to date を必須」(strict) にする案は、main が進むたびに全 PR の取り込みと再 review を強いる (`merge-gate-check-run-selection.md` §6.4 と同じ理由)。status を書く時に baseline conflict も判定する案は、merge の時点で古くなっている。GitHub の merge queue は合成した tree で `harness-check` を走らせるので最も確実だが、`harness-check` に `merge_group` の trigger が無く、merge group の commit にも `ut-tdd/review` を出す仕組み (§11 の名前の予約の例外になる) と、queue に入った後の FLAG と停止の経路が要る。段階 2 で残りの頻度が週 1 件を超えたら、merge queue を別 Issue で再検討する。

### 8.1 merge queue への移行 (次段の設計、PO 方針 2026-12-08、#2321)

PO は 2026-12-08 に「直列の作業は自動の merge train に載せ、判定は Actions 側で行う」方向を示した。上の「採らなかった案」のうち merge queue を、段階 2 の頻度の条件を待たずに次段として設計する。本節は方針と前提だけを定め、workflow・code・設定は変えない。実装は 12/9 夜の tripwire と `ci-unit-selection-design-lane.md` §5 の凍結 (`harness-check.yml`・`github-ci-policy.ts`・集約 gate) が解けた後に、別の子 Issue で L6 (`ci-unit-selection.md`) と対の L7 の改訂から始める。

1. **trigger**: required の context `harness-check` を出す workflow は `harness-check.yml` だけである (branch protection と ruleset `main-stage1` の required は `harness-check` 1 つ、2026-12-08 実測)。この workflow に `merge_group` の trigger を足す。他の workflow (`security`・`code-health`・`release-upgrade`) は required ではないので足さなくてよい。queue を有効にする設定は PO の承認事項で、本節は変えない。
2. **lane の分割**: `merge_group` では lane を `full` に固定する (`ci-unit-selection.md` §10.2 の「`pull_request` 以外は `full`」がそのまま効く)。Linux 全回帰、Windows 3 shard、両 `node-generation-*` は `merge_group` で必ず走る。`pull_request` では軽い lane (classify、`harness-check-pr-discipline`、`harness-check-static`、Linux 全回帰) にし、Windows 3 shard と `node-generation-windows` を merge group に寄せる案を本命とする。PR の段階で Linux 全回帰を残すのは、正本文書を読む test が多く (`dev/tests/` の約 4 割)、文書だけの PR でも落ちうるため、review 前に検出したいからである。
3. **集約の受け入れ**: `pull_request` の軽い lane でも required の `harness-check` が success で完了するよう、`ci-unit-selection.md` §13 の期待集合に `pr-light` (仮称) の行を足す。`merge_group` の run は全単位を要求する。軽い lane の success は「merge してよい」の意味を持たず、queue に入る条件 (review の PASS と軽い lane) だけを表す。
4. **PR の性質を見る step**: oracle baseline ratchet、design-protection、privacy の diff、branch-type guard は `pull_request` の event の値を読む。`merge_group` では `github.event.merge_group.base_sha` / `head_sha` を使うか、PR の段階の結果で足りる step は `merge_group` で実行しない (集約は event ごとの期待集合で判定する)。どちらにするかは子 Issue の L6 で決める。
5. **concurrency**: `merge_group` の run は cancel しない (`cancel-in-progress` を `pull_request` のときだけ true にする)。merge group の ref (`gh-readonly-queue/main/...`) ごとに group を分ける。
6. **`ut-tdd/review` との関係**: 段階 3 で `ut-tdd/review` を required にすると、merge group の commit にもその status が要る。GitHub は PR の head の status を merge group へ引き継がないため、そのままでは queue が止まる。merge group の commit への書き方 (§11 の名前の予約の例外) と、queue に入った後の FLAG と停止の経路 (§9) を子 Issue で決める。決まるまでは queue を有効にしない。
7. **期待する効果と危険**: PR の push ごとの Windows 3 shard と `node-generation-windows` が消え、Windows の全回帰は merge 1 回につき 1 回になる。Windows だけの失敗の検出が queue の時点に遅れ、その PR は queue から外れて作り直しになる。この頻度 (#2321 実測で Windows だけで落ちる attempt 8.5%) を、有効化の前に Windows の flaky の修正 (#2321 案3a) で下げておく。

## 9. PR 単位の停止 (HOLD の代わり)

停止は **draft に戻すこと**で表す。GitHub は draft の PR を merge しないので、status や workflow に依らず確実に止まる。label は採らない (label を status に反映するには label の event を聞く主体が要り、ローカルの verdict を持たない workflow は解除時に `success` を再現できない)。

- `ut-tdd pr hold --pr <N> --reason "<text>"`: `gh pr merge <N> --disable-auto` → `gh pr ready <N> --undo` の順に行い、理由を PR の comment と receipt (`receiptKind: "hold"`) に残す。自動 merge の予約も明示的に外す (draft への変更で予約が外れるかどうかの GitHub の挙動に依らないため)。
- `ut-tdd pr release --pr <N>`: `gh pr ready <N>` の後、§4 の手順を実行する (status が `success` なら予約し直す)。
- 作業中の PR を draft で開く運用 (WIP) と停止は区別しない。どちらも「merge しない」を意味する。WIP の PR を ready にするときも `ut-tdd pr release` を使う (直接 `gh pr ready` すると、既にある PASS に対して予約が入らない。そのときは `--sweep` が回収する)。

## 10. merge 記録と事後照合

自動 merge では `ut-tdd pr merge` が書いていた merge intent / result receipt を誰も書かない。`ut-tdd pr review-status --sweep` は、open な PR の処理に加えて、`ut-tdd/review` を書いた PR のうち merge 済みになったものを照合する。

- merge された head (`headRefOid`) に `ut-tdd/review` の `success` があり、ローカルの `evaluateReviewStatus` がその head で `success` を再現する → merge result receipt を `reason: "merged_by_auto_merge"` で書く。`post-merge-backstop.ts` の成功 reason の集合にこの値を足す。
- `ut-tdd/review` の `success` はあるが、ローカルで `success` を再現できない → receipt を書かず、backstop の finding `status_without_custody` を出す (正規の経路を通らない status、すなわち偽装か取り違えを事後に検知する。§3)。
- `ut-tdd/review` が無いまま merge された → 既存の `bypass_merge` のまま。

## 11. 名前の予約 (事故防止の lint)

context 名 `ut-tdd/review` と接頭辞 `ut-tdd/` を予約する。`harness-check` の static 単位に lint を 1 つ足し、`.github/workflows/*.yml` のうち、workflow の `name`、job の id と `name`、step から書く status の context に `ut-tdd/` で始まる値を使うものがあれば fail-close する。目的は事故 (job 名の取り違え、複製した workflow) の防止で、§3 のとおり PR 自身が lint を外すことは防げない。その場合は review と §10 の照合が受ける。

## 12. 導入の順序と pilot の退役

12/9 夜の tripwire (#2196 の再編。その前に merge を止める) の**後**に実装を入れる。理由: 設計の review と pair-freeze、実装、shadow の観測を 12/9 までに終えられず、途中で入れると再編の移動と衝突する。tripwire までの merge は従来どおり pilot が行う。

1. **段階 1 (実装、設定は変えない)**: §4〜§6、§9〜§11 の実装を入れる。`allow_auto_merge` が false なので status だけが書かれ、予約は `auto_merge_unavailable` で飛ばされる。required でもないので merge に影響しない。pilot はそのまま merge する。
2. **段階 2 (shadow の観測)**: pilot が `ut-tdd pr merge` を呼ぶたびに、その head の `ut-tdd/review` と `pr merge` の review の判定を突き合わせる。合格の基準: 連続 20 件以上で不一致 0 件、かつ FLAG、head の更新、§9 の停止、§8 の 1 による `CONFLICTING` をそれぞれ 1 回以上観測する。§8 の 2 の残り (main が baseline で赤になった件数) も数える。§8 の `"$revision"` はこの段階で入れる。
3. **段階 3 (設定変更、PO 承認済み)**: ruleset `main-stage1` と branch protection の required に `ut-tdd/review` を足し、`allow_auto_merge` を true にする。同じ時に CLAUDE.md の Git Rules と `operating-rules-review-merge.md` を §7 の文に改める。この時点で open な PR に `--sweep` を 1 回かけて予約を入れる。pilot は merge を止め (`pr merge` の呼び出しを外す)、event の通知 (verdict の完了、CI の失敗、review の無い新しい head) だけを続ける。
4. **段階 4 (退役)**: 段階 3 から 7 日間、次を満たしたら pilot.sh を消す。(a) merge がすべて自動 merge による。(b) backstop の `bypass_merge` と `status_without_custody` が 0 件。(c) control のセッションが止まっている間に、条件の揃った PR が merge された実績が 1 件以上ある。(d) review の PASS の無い PR が、CI が緑でも merge されなかった実績が 1 件以上ある。
5. **rollback** (段階 3 以降でいつでも): `allow_auto_merge` を false に戻し、required から `ut-tdd/review` を外し、open な PR の予約を `gh pr merge --disable-auto` で外し、pilot の merge を戻す。`ut-tdd pr merge` は残っているので、そのまま merge を続けられる。

## 13. 不変条件

- I1: 同じ入力で、`evaluateMergeGate` の review 由来の reasons が空 ⇔ `evaluateReviewStatus` が `success`。
- I2: `success` を書くのは、判定が束縛した exact head に対してだけで、書く直前の再観測で head が同じときだけである。
- I3: `failure` / `pending` の判定で、自動 merge を予約しない。draft の PR にも予約しない。
- I4: status の書き込みや予約の失敗は、verdict の封印と review の exit code を変えない。
- I5: 同族の reviewer の verdict、または `reviewerModel` が床未満の verdict は、入口・dispatch・判定関数のどこを通っても `success` にならず、`ut-tdd pr merge` でも merge されない。
- I7: `reviewerModel` を持たない旧 receipt に対する判定関数の結論 (`success` か否か、`evaluateMergeGate` の `ok` と `reasons`) は、本書の変更の前と同じである (§5.1 の終わりまで)。
- I6: 新しい資格情報、secret、workflow の書き込み権限を足さない。

## 14. oracle 対応

`CANDIDATE-U-RVSTAT-001`〜`023` を `dev/docs/test-design/harness/L7-unit/L7-review-status-auto-merge-test-design.md` に置く。fixture は注入した gh の port とローカルの review 入力だけを使い、実ネットワークと実 repo の設定は読まない。段階 2〜4 の観測 (実際の GitHub の挙動) は L7 の対象外で、§12 の基準で確かめる。
