---
title: "L7 harness-check の単位の選択実行と全単位の受け入れ テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: docs/design/harness/L6-function-design/ci-unit-selection.md
created: 2026-11-30
issue: 2072
---

# harness-check の単位の選択実行と全単位の受け入れ テスト設計 (Issue #2072)

## 1. 位置付け

正本は `docs/design/harness/L6-function-design/ci-unit-selection.md` である。本書は、その契約を確かめる候補 oracle `CANDIDATE-U-CISPLIT-013`〜`023` を置く。`U-CISPLIT-001`〜`012` は `docs/test-design/harness/L7-ci-job-split-test-design.md` が持つ (同じ oracle family `U-CISPLIT` の続き番号)。正式 ID への昇格は Red PR で行う。

fixture は、実リポジトリの `.github/workflows/harness-check.yml` と、`deriveUnitSelection`・`admitUnitRun` の入出力を固定した fixture を、同じ exact HEAD から読む。YAML は文字列の grep ではなく、parse した構造で比べる。変異は、parse 結果や入力を複製して 1 か所だけ書き換え、同じ比較を流す。変異した入力では、比較が不一致を返さなければならない。

## 2. 候補 oracle

| ID | 対象・入力 | 期待 / Red にする変異 |
|---|---|---|
| `CANDIDATE-U-CISPLIT-013` | fail-fast: 軽量単位の失敗で重い単位を止める (L6 §10.1) | 契約 1〜5 を、実 workflow の構造と、fixture の run (各 job の開始・終了の時刻、`result`、event) で確かめる。(1) `pull_request` で軽量 2 つがそろい (`t_f`) どちらかが `failure` のとき、`t_f` で実行中の重い単位は `success` にならず (`cancelled`)、未起動の重い単位は起動しない。`t_f` より前に完了した重い単位の結果は変えない (完了済みの `success` を `cancelled` に書き換えることは要求しない)。集約は軽量の `failure` で失敗する。順序の変異で判定する: (a) `node-generation` が先に `success`、後から `static` が `failure` の run は、`node-generation` の `success` を保ったまま集約が失敗すれば合格。(b) `pr-discipline` が即 `failure`、`static` が実行中の run では、`static` が終わるまで重い単位を止めない (軽量どうしの両方の失敗を見る)。`static` が終わった時点で実行中の重い単位は `success` にならない。(c) 軽量が両方終わった後も重い単位が `success` まで走る実装は赤になる。(2) その run の集約の summary に「軽量単位の失敗による cancel」が出る。(3) 軽量が全部 `success` の run では、全 6 単位が走る (どの単位も cancel・skip されない)。(4) `push` など `pull_request` 以外の event では、軽量が失敗しても重い単位を止めない。(5) `harness-check-windows` の `strategy` は `fail-fast: false` で `matrix.shard` は `1/3`・`2/3`・`3/3` のまま。変異: 軽量が全 `success` なのに重い単位を止める、`push` でも止める、`fail-fast: true` にする、集約が `cancelled` を成功にする。いずれも赤になる (AC-077 に fail-fast の項は無い。FR-064 本文と #729 の AC の固定。止める方式は縛らない) |
| `CANDIDATE-U-CISPLIT-014` | (a) 影響導出と根拠 | oracle は fixture の tree (テストファイル、`docs/test-design/harness/L12-*.md` の AT、それらが依存する path) を持ち、変更ファイルごとの期待集合 (`impacted_tests`、`impacted_ats`、`proposed_units`) を fixture に書く。`deriveUnitSelection` の出力が、期待集合と一致する。`impacted_tests` と `not_impacted` (kind = test) はテスト全体を重複なく分け、`impacted_ats` と `not_impacted` (kind = at) は AT 全体を重複なく分ける。`not_impacted` の各項と `excluded` の各単位は `basis` を持つ。同じ tree なら同じ出力になる。別 HEAD の拒否: `graph.built_from` が `head_tree` と違うとき、`graph_status = tree_mismatch` で、`proposed_units` は全 6 単位、`impacted_tests` は全テスト、`impacted_ats` は全 AT になる。変異: AT を導出しない実装 (`impacted_ats` が常に空)、保存した別 HEAD のグラフを使う実装、`basis` を空にする実装。いずれも赤になる |
| `CANDIDATE-U-CISPLIT-015` | (b) 宣言されていない依存 | グラフにどの単位との対応も無い path、読めない参照を含む path、`.github/`・選択ロジック自身・`package.json`・lockfile・`scripts/`・`tests/fixtures/ci/` の変更、変更ファイルが 0 件のとき、`proposed_units` は全 6 単位になる。単調性: 変更ファイルを足しても `proposed_units` は縮まない (性質テスト)。変異: 未知の path を「影響なし」と読む実装は赤になる |
| `CANDIDATE-U-CISPLIT-016` | (c) 一致を示さずに省く | `applied_units` が全 6 単位でないのに `equivalence` が `null` か無効なとき、`admitUnitRun` は `omitted_without_equivalence` で deny する。無効の条件: `rule_digest` が現行と違う、見逃し (選択案の外で単位が `failure`) が 1 件以上、`min_runs` / `min_failed_runs` の閾値に未達、閾値が未設定。緑の run だけの記録は、`min_failed_runs` を満たさず無効になる。flaky の除外を渡す入力が存在しないこと (型・引数に除外の欄が無いこと) も確かめる |
| `CANDIDATE-U-CISPLIT-017` | (d) stable への昇格 | `purpose` が `stable-promotion` のとき、`equivalence` が有効でも `enabled = true` でも、`proposed_units` と `applied_units` は全 6 単位で、`impacted_ats` は全 AT になる。`main-push` と `release` も同じ。さらに `admitUnitRun` は、`expect.expected_ats` (HEAD の全 AT) の各 ID が `run.executed_ats` にあるときだけ通り、1 件でも欠けたら `acceptance_not_run` で deny する。変異: AT を 1 件省いた `executed_ats`、昇格で選択案を使う実装、6 単位を返すだけで AT の対応を見ない実装。いずれも赤になる |
| `CANDIDATE-U-CISPLIT-018` | (e) 一致が示された後の文書だけの変更 | `equivalence` が有効 (fixture)、`enabled = true`、`purpose = pr`、グラフが「どの単位のテストも読まない」と宣言している文書だけの変更のとき、関係しない単位は `applied_units` に入らない。同じ入力で `equivalence = null` なら全 6 単位になる。`docs/design/` と `docs/test-design/` の変更 (PR #2050 の型) は、読まれる文書として全 6 単位になる。変異: `DOC_LANE_PREFIXES` に `docs/design/` を足すと、この比較が赤になる |
| `CANDIDATE-U-CISPLIT-019` | (g) main への merge 後・リリースの前 | `classify-changes` は、`pull_request` 以外の event (`push`、`workflow_dispatch`、`schedule`) では、diff が doc-safe path だけでも lane を `full` にする。`admitUnitRun` は、`event` が `pull_request` 以外、または `purpose` が `main-push` / `release` / `stable-promotion` で、`applied_units` が全 6 単位でないとき、`partial_units_on_full_required` で deny する。全単位なら通る。変異: `push` で `before...sha` の diff から `doc` を返す実装は赤になる |
| `CANDIDATE-U-CISPLIT-020` | (h) 別 HEAD・別 attempt の単位結果 | `expect` は `head_sha`・`run_id`・`run_attempt` を持つ。`run` 自身と 6 単位のどれかが、`expect` や他の単位と違うとき、`unit_head_mismatch` で deny する。変異: 1 単位だけ別 HEAD の結果を混ぜる、`run_attempt` だけ違う結果を 1 つ混ぜる、`run.run_attempt` が `expect` と違う、**全 6 単位がそろって旧 attempt (同じ HEAD の attempt 1) の成功結果で、現在は attempt 2 の入力**、結果の `head_sha` が 40 桁の小文字 hex でない。いずれも deny になる。判定は他の reason より先に行う |
| `CANDIDATE-U-CISPLIT-021` | (i) テストの件数 | 判定は (単位, 環境, lane) の組ごとの比較で、全単位の合計ではない。組は、検査を実際に担当する単位で決める (L6 §3 の配置、§13 の表)。期待は、full lane の `harness-check-linux` (回帰) が HEAD の全テスト、`harness-check-windows` が全テストから `test:windows` の除外を引いた集合、doc lane の `harness-check-static` が `test:doc-lane` のファイル。ほかの組 (full lane の `harness-check-static`、doc lane の回帰と `harness-check-windows`、`harness-check-pr-discipline`、`node-generation-*`) は空である。期待の各ファイルが `run.executed` にあり、各ファイルの `cases` が期待以上なら通る。正常な doc lane の run は、`harness-check-static` に `test:doc-lane` の記録があり、回帰の組が空なので通る (回帰側に `test:doc-lane` の実行を要求しない)。変異: Linux が 100 件、Windows が 99 件 (1 ファイルを除外) の run (合計は 199 で、全体の 100 以上) は、Windows の組が不足で `denominator_shrunk` になる。full lane の Linux 回帰で vitest の step を省く run、ファイルの `cases` を減らした run、期待が空でない組の `executed` が欠けている run、doc lane の `harness-check-static` の `test:doc-lane` の記録が欠けた run も `denominator_shrunk` になる。`expected` を分割後の workflow から生成した実装は、L6 §6.1 に反するとして赤になる (生成元の script を持たないことの確認) |
| `CANDIDATE-U-CISPLIT-022` | (j) 影響ありの単位を回さない | `equivalence` が有効、`purpose = pr`、`enabled = true` で、`proposed_units` の単位の `result` が `skipped` か欠落のとき、`admitUnitRun` は `affected_unit_not_run` で deny し、集約 job の step は非 0 で終わる。集約 `harness-check` は必須 check のままなので、merge gate (`merge-gate-check-run-selection.md`) の既存の経路で deny になる。merge gate の判定コードに本機能のための分岐が増えていないことを確かめる |
| `CANDIDATE-U-CISPLIT-023` | shadow mode の不変条件 (L6 §14) | 実 workflow が `deriveUnitSelection` に渡す `enabled` は `false` で、`true` を書くと赤になる。実行する単位は常に全 6 単位。run ごとに `EquivalenceRecord` が書かれ、`head_sha`・`run_id`・`run_attempt` と `rule_digest` を持つ。`rule_digest` は選択関数・対応表・workflow の job 構成のどれを変えても変わり、HEAD だけが変わっても変わらない。変異: `enabled: true` を渡す、記録を書かない、`rule_digest` に HEAD の SHA を含める。いずれも赤になる |

## 3. 実行の約束

- `CANDIDATE-U-CISPLIT-013`〜`023` は新しい関数 (`deriveUnitSelection`、`admitUnitRun`)、`classify-changes` の event 固定、軽量単位の失敗で重い単位を止める構造を求めるので、Red PR では `it.fails` とし、Green PR で `it` に戻す。AC-077 の (a)〜(j) との対応は L6 (`ci-unit-selection.md`) §9 の表である。(f) は既存の `U-CISPLIT-006` (`L7-ci-job-split-test-design.md`) が受ける。
- 変異テストは YAML ファイルを書き換えず、メモリ上の parse 結果を書き換える (`.github/` を変えない)。
- 正式 ID への昇格 (`CANDIDATE-` を外す) は Red PR で行う。
