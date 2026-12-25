---
title: "L7 正本文書だけの PR に対する design lane テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/ci-unit-selection-design-lane.md
parent_doc: dev/docs/test-design/harness/L7-unit/L7-ci-unit-selection-test-design.md
created: 2026-12-07
issue: 2321
---

# 正本文書だけの PR に対する design lane テスト設計 (Issue #2321 案2)

## 1. 位置付け

正本は `dev/docs/design/harness/L6-function-design/ci-unit-selection-design-lane.md` である。本書は、`dev/docs/design/harness/L6-function-design/ci-unit-selection.md` と Requirements §6.9.5 が定める design lane 契約を確かめる oracle `CANDIDATE-U-CISPLIT-025`〜`030` を置く。`CANDIDATE-U-CISPLIT-013`〜`024` と `U-CISPLIT-001`〜`012` は親の L7 文書と `L7-ci-job-split-test-design.md` が持つ。同じ oracle family の続き番号である。

## 2. 候補 oracle

| ID | 対象 | 期待 / Red にする変異 |
|---|---|---|
| `CANDIDATE-U-CISPLIT-025` | design lane の分類 (L6 §2) | PR の変更 path と同じ HEAD tree の dependency graph から lane を分類する。`docs/design/`・`docs/test-design/`・`docs/governance/` のみで構成され、全 path を graph が解釈し、Windows test 依存を 1 件以上導けるときだけ `design`。通常 `doc` lane は既存条件のまま。source/workflow/lockfile 混在、未知 path、graph 不完全、tree mismatch、Windows test 0 件、変更 0 件は `full`。重複条件では `design` を優先する。 |
| `CANDIDATE-U-CISPLIT-026` | compensation shard の導出 (L6 §2) | 変更文書から HEAD dependency graph を逆引きし、helper / fixture / imported document を介した読取依存を推移的に辿って、Windows 対応の影響 test 全件を path 順・case 数付きで `design-read` shard として作る。動的 path、未解決 reference、読み取り先を一意に決められない helper、coverage 不足は空の shard にせず `full` に倒す。手書き test/path 対応表は持たず、shard id / path 集合 / graph tree id を evidence に記録する。Windows typecheck、DB rebuild、toolchain doctor、doc lane source doctor は維持し、回帰の shard だけを差し替える。 |
| `CANDIDATE-U-CISPLIT-027` | design lane の `denominator_shrunk` (L6 §4) | design lane の Linux 期待は immutable plan commit の全 test、Windows は同 plan commit の `test:windows` inventory と graph 由来 `design-read` 全 test、static / PR discipline / Node generation は既存担当チェックを分割前 inventory から得る。expected artifact は plan commit SHA / tree / expected path-case digest を持ち run+attempt に束縛する。artifact 不在・読取不能・commit/tree/digest 不一致・期待 file 欠落・case 数不足は組ごとに `denominator_shrunk`。workflow shard 入力から期待集合を作る変異や空集合への fail-open は Red。 |
| `CANDIDATE-U-CISPLIT-028` | miss count / freeze / shadow (L6 §§3, 5) | shadow 中は Windows full baseline (3 shard / 全 `test:windows` inventory) を実行し、graph 由来 `design-read` test set の外で起きた失敗 (同じ HEAD の別の attempt で成功した flaky を除く) を miss として run ごとに記録する。同一 `run_attempt` の全 shard result / report / path mapping が必要。欠落・曖昧 telemetry は miss-free success に数えず shadow admission failure として期間をやり直す。miss 0・`denominator_shrunk` 0・tree mismatch 0 を連続 24 時間以上満たすことは親 §12.2 の `min_runs` / `min_failed_runs` と未決閾値に追加する最低条件であり、置き換えない。2026-12-09 夜の tripwire まで workflow / CI policy / aggregate gate は凍結し、再計測で org concurrency 上限への張り付き継続と tripwire Green の両方が揃う前に実装しない。retained checks の欠落、同じ HEAD で一度も成功していない失敗の除外、期間の短縮も Red。 |
| `CANDIDATE-U-CISPLIT-029` | Linux prerequisite の needs stage (L6 §2, §5) | `harness-check-pr-discipline` と `harness-check-static` の `needs` は既存条件、`harness-check-linux` success は新しい prerequisite とする。`harness-check-windows` の `needs` に3 job 全てがあり、全て success のときだけ Windows shard の checkout / setup / install が開始する。`node-generation-windows` も同じ `needs` (3 job 全て) と起動条件を持ち、Node generation の起動順もこの oracle の対象とする (`harness-check-linux` を `needs` から外す変異は Red)。`pull_request` event で、各 prerequisite を単独で `failure`、`cancelled`、`skipped` にする変異では `harness-check-windows` / `node-generation-windows` とその shard が開始しない。`push` などの非 PR event では gate を適用せず、両 Windows job は 3 job の結果に依らず従来どおり起動することを確認する (`ci-unit-selection.md` §10.2、AC-077 (g))。変異: `harness-check-linux` の `needs` を外す、3 job のいずれかの失敗・cancel・skip でも開始する、判定前に Windows job を開始する、無条件 `always()` で stage を迂回する。 |
| `CANDIDATE-U-CISPLIT-031` | Windows 2 job の needs / if 必須 (L6 §2, §5) | CI policy lint は `harness-check-windows` と `node-generation-windows` に正準の `needs` と `if` の組を必須とする。両方を外した job、`needs` だけ・`if` だけを持つ job、`if` が `undefined` の job は違反を返し、`failFast` 無しの job として stage 検査を素通りさせない。変異: Windows job から `needs` と `if` の両方を削る、片方だけ削る、`if` を省略する。非 Windows job の任意 `needs` / `if` の扱いは変えない。 |
| `CANDIDATE-U-CISPLIT-030` | tripwire 再計測指標 (L6 §5) | #2329 / #2320 merge 後、#2321 と同じ 8.5 時間の窓・集計定義で (1) run 作成から最初の Windows job 開始までの wait time の累積分、sample count、p50 / p90、(2) superseded / discarded run の数と実行済み job duration 合計 (job-minutes) を記録する。window 終了までに Windows job が始まらない run は right-censored の件数と経過 wait を別計上し、percentile から除外したことを示す。discarded run の未開始 job 数も報告に残す。#2321 の 138 は全 event の run 数であり、同じ PR wait 母集団は run records から抽出する。percentile の変化を主張する場合は baseline p50 / p90 も run-level wait records から再導出する。基準は累積 wait 約 320 分、置換 32 run / 23 PR で約 591 runner 分。workflow / code は 12/9 夜の tripwire まで凍結し、継続する queue contention と tripwire Green の両方を満たす前に着手しない。peak concurrency / raw total runner-minutes に置き換える変異は Red。 |

**design lane の期待集合**: `harness-check-linux` は immutable plan commit と同じ full lane 全 test、Windows はその commit の dependency graph から直接・推移的に導いた `design-read` 全 test、static は doc lane と同じ適用検査とする。期待 artifact は plan commit SHA / tree と expected path-case digest を保持し、run+attempt に束縛する。PR discipline と両 `node-generation-*` は既存どおり実行し、Vitest の期待集合は空である。期待の source は分割前 inventory と同じ immutable plan commit の graph であり、workflow の shard 入力から生成しない。

## 3. 実行の約束

- retained checks は `harness-check-pr-discipline`、`harness-check-static` の全適用検査、Linux 全回帰、両 `node-generation-*`、Windows typecheck / DB rebuild / toolchain doctor / doc lane source doctor、Windows graph 由来 `design-read` shard、required aggregate と exact run/attempt admission である。Windows job は既存2 job (`harness-check-pr-discipline`, `harness-check-static`) と新 prerequisite `harness-check-linux` の全てが success の後に限って開始する。非 PR event は引き続き Windows 3 shard 全てを要求する。
- 正式 ID への昇格 (`CANDIDATE-` を外す) は Red PR で行う。
