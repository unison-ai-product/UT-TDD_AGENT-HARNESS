---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_ci_unit_selection_design_lane
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-ci-unit-selection-design-lane-test-design.md
parent_doc: dev/docs/design/harness/L6-function-design/ci-unit-selection.md
issue: 2321
created: 2026-12-07
---

# 正本文書だけの PR に対する design lane - 機能設計 (Issue #2321 案2)

## 1. 位置付け

正本は `dev/docs/design/harness/L6-function-design/ci-unit-selection.md` である。本書は、その §11.5 の文書変更に対する lane 選択、§12.2 の全回帰との一致、§13 の分母、§14 の shadow / 有効化に追加する design lane 固有の契約を定める。要件は `dev/docs/governance/ut-tdd-agent-harness-requirements_v1.2.md` §6.9.5、対になる oracle は `dev/docs/test-design/harness/L7-unit/L7-ci-unit-selection-design-lane-test-design.md` の `CANDIDATE-U-CISPLIT-025`〜`030` である。

本書で追加するのは、親 §11.1 の `deriveUnitSelection` が既に定める `input` と `UnitSelection` の設計上の条件であり、新しい関数や実装済み API ではない。`UnitSelection.impacted_tests` は design lane の `design-read` に渡す依存先を表し、親 §11.1 の他の出力と fail-close 規則はそのまま適用する。

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `deriveUnitSelection` | `deriveUnitSelection(input) => UnitSelection` (input/output は親 §11.1) | `purpose = "pr"`、`changedFiles` は正規化済み、`graph.built_from = head_tree`。design lane の候補は変更 path が `docs/design/`・`docs/test-design/`・`docs/governance/` 配下の文書だけである。 | graph が全変更 path と推移的な read dependency を解釈でき、Windows 回帰 test を 1 件以上導ける場合、`impacted_tests` はその全 test path を含み、これを固定順の `design-read` shard とする。 | path / reference が未解決、coverage 不足、変更 path が対象外、graph/tree mismatch、または Windows test が 0 件なら `design-read` を空にせず既存の `full` lane に倒す。`UnitSelection` の `proposed_units` / `impacted_tests` の既存 fail-close 条件を緩めない。 | `CANDIDATE-U-CISPLIT-025`、`CANDIDATE-U-CISPLIT-026` |

## 2. design lane の分類と保持する検査

`design` は、PR 専用の追加 lane である。変更 path が `docs/design/`、`docs/test-design/`、または `docs/governance/` 配下の文書だけで、HEAD の dependency graph が全変更 path を解釈でき、少なくとも 1 つの Windows 回帰 test への依存を導けるときに限り選ぶ。graph は test から helper / fixture / imported document へ続く依存を推移的に辿る。動的 path、未解決 reference、読み取り先を一意に定められない helper、または読取依存の coverage 不足があれば `design-read` を空集合にせず `full` に倒す。変更が 0 件、未知・未解釈の path、コードや workflow の変更、graph/tree の不一致、または Windows test を導けない場合も `full` に倒す。既存 `doc` lane の変更はそのまま `doc` とし、`design` の条件との重複時は `design` を優先する。

`design` lane でも `harness-check-pr-discipline`、`harness-check-static` の全適用検査、Linux の全回帰 (`test`)、および両 OS の `node-generation-*` を残す。Windows job は typecheck、DB rebuild、toolchain doctor、doc lane source doctor を維持し、Windows 回帰だけを変更文書から HEAD の dependency graph を逆引きして得た Windows 対応 test 全件を固定順で実行する 1 つの `design-read` compensation shard に置き換える。これは既存 `harness-check-windows` job の matrix leg 1 つであり、新しい job / CI unit は追加しない。`harness-check` の Windows shard evidence admission は `design-read` の証跡を検査する。手書きの test path / shard 対応表を持たない。集合が空、曖昧、又は shard の入力に完全に表現できないときは `full` に倒し、既存 3 shard の全回帰を実行する。`main-push`、`release`、`stable-promotion` は本 lane を使わず、既存どおり全単位を要求する。

この lane の判定は PR の変更 path と HEAD の graph から再計算し、選択対象の shard ID、path 集合、graph tree ID を run evidence に記録する。選択後の workflow の引数から期待集合を生成してはならない (parent §13)。

`harness-check-pr-discipline` と `harness-check-static` は既存の Windows prerequisites である。加えて `harness-check-linux` の full regression success を Windows shard の新しい prerequisite とする。`harness-check-windows` は `needs: [harness-check-pr-discipline, harness-check-static, harness-check-linux]` を持ち、3 job 全てが `success` の場合だけ shard の checkout / setup / install を始める。いずれかが `failure`、`cancelled`、`skipped` なら Windows shard は起動しない。stage を迂回する無条件 `always()` は置かない。`node-generation-windows` も同じ `needs` と起動条件を持つ。この gate は `pull_request` の event にだけ適用する。他の event (`push` to `main`、`workflow_dispatch`、`schedule`) では 3 job の結果に依らず両 Windows job を従来どおり回す (`ci-unit-selection.md` §10.2、AC-077 (g))。CI policy lint は両 Windows job に正準の `needs` と `if` の組を必須とする (外した job は違反。L7 `CANDIDATE-U-CISPLIT-029` / `031`)。

実測 (設計の入力): 2026-11-30 の PR #2050 は `dev/docs/design/harness/L6-function-design/unused-export-lint.md` と `dev/docs/test-design/harness/L7-unit/L7-unused-export-lint-test-design.md` だけを変えて `lane = full` になった。この判定は fail-close どおりで、誤りではない。windows 3/3 で `dev/tests/doc-split-integration.test.ts` の `beforeAll` が 60 秒で時間切れになったのは、選択の誤りではなく、Windows の準備 hook が時間切れになる既存の問題 (#1809、#1956) である。本書は、この flaky を隠すために doc lane の prefix を広げない。なお、全単位が回る限り、この種の flaky は選択案の外では起きない。選択を有効にした後に、選択の外の単位で flaky が落ちた場合は、見逃しとして数える (parent §12.2)。

## 3. 全回帰 shadow 中の miss admission

`design` lane の shadow 中も Windows 全 3 shard を実行する。各 shard の JSON report の失敗 test path を graph 由来 `design-read` test set と比較し、その集合の外の失敗は見逃し run として数える。同じ HEAD の別の attempt で成功した test の失敗は flaky であり、見逃しに数えない (parent §12.2)。miss count は (lane, rule_digest) ごとに全 shadow run を分母として保持し、成功・失敗・cancelled・欠落の各 shard 結果と、見逃しとなった shard/test を記録する。flaky と判定した失敗も記録には残す。手で除外する入力は持たない。

1 run の `design-read` 期待 test set に含まれない Windows test が 1 件以上失敗したら、その run を miss 1 件として数える。`windows_shards` は当該 run/attempt の全 shard を列挙し、失敗 test path と report digest を記録する。shard 結果または report が欠ける、または run/attempt・shard・test path の対応が一意でない run は shadow 成功に数えず、shadow admission failure とする (fail-close)。retry は別 `run_attempt` として残す。

## 4. design lane の分母

`lane = design` の期待集合は parent §13 の表に追加する。Linux は `full` と同じ全テスト、static / PR discipline / Node generation は既存担当検査、Windows は immutable `plan_commit` / `plan_tree` 上の `test:windows` inventory のうち、dependency graph が直接・推移的に導いた `design-read` 全 test path とその list-mode case 数である。Windows typecheck、DB rebuild、toolchain doctor、doc lane source doctor は既存どおり実行し、他の Windows test は `expected` に含めず実行も要求しない。期待 artifact は `plan_commit`、`plan_tree`、lane と expected path-case 集合の digest を持ち、run と exact attempt に束縛する。`design-read` の期待 artifact が無い・読めない・tree/digest と一致しない、または `executed` の file/case 数が期待を下回る場合は、従来どおり `denominator_shrunk` で deny する。動的 / 未解決の read dependency や coverage 不足は空の期待集合に変換せず、`full` lane に倒す。期待集合は workflow の shard 入力からではなく、immutable plan commit の分割前 test inventory と dependency graph から作る。

## 5. 凍結・計測・shadow・有効化

本 delta は workflow / code の変更や lane の有効化を許可しない。2026-12-09 夜の tripwire までは、`harness-check.yml`、`github-ci-policy.ts`、集約 gate を凍結する。#2329 と #2320 の merge 後に、#2321 と同じ 8.5 時間の窓で次を再計測する。(1) PR run の wait time は run 作成から最初の Windows job 開始までとし、累積 wait 分、sample count、p50、p90 を記録する。window 終了までに Windows job が始まらなかった run は right-censored として件数と終了時点の経過 wait を別に記録し、percentile から除外したことを明示する。(2) superseded / discarded run は run 数、開始済み・未開始 job 数と、それら全 run の実行済み job duration 合計 (job-minutes) を記録する。#2321 の観測 baseline は 8.5 時間 / 138 harness-check run、累積 wait 約 320 分、置換 32 run / 23 PR の浪費約 591 runner 分である。138 は全 event の harness-check 総数で、PR wait の sample count とみなさず、run records から同じ PR 母集団を抽出する。比較には同じ集計定義・窓を使い、percentile の変化を述べる場合は #2321 の run-level wait から baseline p50 / p90 も再導出する。concurrency 上限への張り付きが続くことと tripwire が Green であることの両方を確認してから、別の実装 Issue に着手する。

実装はまず 24 時間以上 `design` lane の選択案を記録しながら Windows full baseline (3 shard と全 `test:windows` inventory) を実行する shadow とする。baseline の各 report を graph 由来 `design-read` test set と比較し、set 外で失敗した test (flaky を除く、§3) が 1 件以上あれば miss 1 run とする。各 shard の result / report / test path を exact run+attempt に一意に束縛できない、欠けている、または曖昧な telemetry は miss-free success ではなく shadow admission failure であり、修正後に 24 時間をやり直す。期間中は miss count 0、`denominator_shrunk` 0、graph/tree mismatch 0 を満たすまで省略を有効にしない。この 24 時間は parent §12.2 の `min_runs` / `min_failed_runs` と、未決の閾値に代わる条件ではなく追加の最低条件である。条件未達なら全 Windows 回帰を維持し、graph / lane / expected set の設計を改訂して再度 shadow を始める。shadow 終了後に省略を有効化する場合も、`harness-check-pr-discipline`、全 static checks、Linux 全回帰、Windows `design-read` shard、両 Node generation job、required aggregate / attempt-binding admission は残す。非 PR event と通常の full lane の Windows 3 shard は省かない。
