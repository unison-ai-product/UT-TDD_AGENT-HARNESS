---
title: "L7 harness-check の Linux job 分割 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
pair_artifact: docs/design/harness/L6-function-design/ci-job-split.md
created: 2026-11-25
issue: 1981
revised_issue: 2072
---

# harness-check の Linux job を責務ごとに分ける テスト設計 (Issue #1981)

## 1. 位置付け

正本は `docs/design/harness/L6-function-design/ci-job-split.md` である。本書は、その契約を確かめる oracle を定める。`U-CISPLIT-001`〜`012` は正式 ID、`CANDIDATE-U-CISPLIT-013`〜`023` は #2072 (UTV4-FR-064 / AC-077) の改訂で足した候補 ID で、Red PR で `U-CISPLIT-` へ昇格する。

fixture は、実リポジトリの `.github/workflows/harness-check.yml` と `tests/fixtures/ci/harness-check-contract.json` を、同じ exact HEAD から読む。YAML は文字列の grep ではなく、parse した構造で比べる。manifest は **分割前の YAML から固定したもの** であり、分割後の YAML から生成してはならない (L6 §6.1)。

テストの組み立ては次のとおりである。

- 計画の取り出し: workflow を `lane` (`full` / `doc`) と `event` (`pull_request` / `push`) の組ごとに評価し、実行される step の列を得る。job の `if` と step の `if` を評価し、`needs.classify.outputs.lane` に lane を代入する。
- 変異: テストは workflow の parse 結果を複製して 1 か所だけ書き換え、同じ比較を流す。変異した入力では、比較が不一致を返さなければならない。

## 2. 候補 oracle

| ID | 対象・入力 | 期待 / Red にする変異 |
|---|---|---|
| `U-CISPLIT-001` | manifest と分割前の計画 | 分割前の `harness-check.yml` (本書の起草時点の main `21bbe1643`) から取り出した計画が、4 つの組 (full / doc × pull_request / push) のすべてで manifest と集合一致する。Red PR の時点で緑である。manifest を分割後の YAML から生成していないことは、manifest の生成元を別の script が持たないこと (テストが manifest を書き出さないこと) で確かめる |
| `U-CISPLIT-002` | 検査の欠落 | 計画から 1 件を消すと不一致。変異: `privacy scan`、`lint (biome)`、`doctor`、`audit quality` を、それぞれ job から削除する。4 件とも赤になる |
| `U-CISPLIT-003` | 条件の反転 | `condition` が変わると不一致。変異: `typecheck` の `lane == 'full'` を `lane == 'doc'` へ反転する。`design-protection` の `event_name == 'pull_request'` を外す。どちらも赤になる |
| `U-CISPLIT-004` | 検査の重複 | 同じ `check_id` が 2 回現れると不一致。変異: `lint (biome)` を `harness-check-static` と `harness-check-pr-discipline` の両方に置く。赤になる |
| `U-CISPLIT-005` | コマンド・環境の差 | `command`・`env`・`shell`・`continue_on_error` のどれかが違うと不一致。変異: `doctor` の `UT_TDD_DOCTOR_RESULT_FILE` を削る。`vitest-full` の `PAIR_RETIREMENT_BASE_SHA` の式を変える。`audit quality` の `--limit 20` を変える。いずれも赤になる |
| `U-CISPLIT-006` | 集約: skip を失敗にする | 期待は両 lane とも全 job が `success` (L6 §5.1、UTV4-AC-077(f)) で、`skipped` を期待値に持たない。lane = `full` と lane = `doc` の両方で、どの job (`harness-check-linux`、`harness-check-static`、`harness-check-pr-discipline`、`classify` など) の `result` を `skipped` にしても、集約の判定が失敗する。「`success` か `skipped` なら通す」判定の実装は赤になる。doc lane で `harness-check-linux` が `success` のとき、ほかの job も `success` なら成功する (回帰 job は doc lane でも skip しない) |
| `U-CISPLIT-007` | 集約: lane の値 | `needs.classify.outputs.lane` が空、`classify` の `result` が `failure` / `cancelled` / `skipped`、または `full` / `doc` 以外の値 (例: `Full`、`docs`、`unknown`) のとき、判定は失敗する。空や未知の値を `full` や `doc` として扱った場合は赤になる |
| `U-CISPLIT-008` | 集約: `failure` と `cancelled` | どの job でも、`result` が `failure` または `cancelled` なら、期待が何であっても失敗する |
| `U-CISPLIT-009` | 集約 job の構造 | 集約 job の id は `harness-check` のまま。`if: always()` を持ち、`needs` に `classify` と §2 の全 job を含む。変異: `if` を外す、`needs` から 1 つ外す、job 名を変える。いずれも赤になる。branch protection の設定は変更しない (リポジトリのファイルに branch protection の定義が無いことを確かめる) |
| `U-CISPLIT-010` | lane の分類を 1 回だけ行う | `classify-changes` の呼び出しは、Linux の job 群のうち `classify` にだけある (`harness-check-windows` の既存の呼び出しは除く)。ほかの Linux job は `needs` に `classify` を持ち、`steps.classify` を参照しない。変異: `harness-check-static` に分類を足す。赤になる。個々の `if` に `!=` の否定で lane を導く式がないことも確かめる |
| `U-CISPLIT-011` | step の配置と受け渡し | L6 §3 の表のとおりに step が配置される (全 step がちょうど 1 job に現れる。準備の 3 step を除く)。受け渡しの対 (`db rebuild` → `doctor` → `test` → `job summary`、`doctor` → `test` の `UT_TDD_DOCTOR_RESULT_FILE`、lane 証跡の write → upload) は同じ job にある。変異: `doctor` だけを別の job へ移す。赤になる |
| `U-CISPLIT-012` | 失敗の伝播 (`continue-on-error`) | manifest の `continue_on_error` は全エントリで `false` (現行 YAML に `continue-on-error` は 0 件)。変異: `lint (biome)` の step に `continue-on-error: true` を足す。ほかの step への追加、job (`harness-check-static`、`harness-check-linux`、`harness-check-pr-discipline`) への追加も同様。いずれも赤になる。job の `continue-on-error: true` は、step の比較ではなく job のキーの確認で赤になる。`continue-on-error: false` の明記は、値が同じなので緑のままである |
| `CANDIDATE-U-CISPLIT-013` | fail-fast の読み (L6 §10.1) | 実 workflow の parse 結果で次を確かめる。`harness-check-windows` の `strategy` は `fail-fast: false` で、`matrix.shard` は `1/3`・`2/3`・`3/3` のまま。`harness-check-pr-discipline` と `harness-check-static` は `needs` が `[classify]` だけ。重い単位 (`harness-check-linux`、`harness-check-windows`、`node-generation-*`) は、この 2 つの軽量な単位に `needs` を持たない。集約は全単位を `needs` に持つ。変異: 軽量な単位を重い単位の `needs` に足す、重い単位に `needs: [harness-check-static]` を足す、`fail-fast: true` にする。いずれも赤になる (AC-077 に fail-fast の項は無い。要件本文の読みの固定) |
| `CANDIDATE-U-CISPLIT-014` | (a) 影響導出と根拠 | `deriveUnitSelection` に、グラフ・変更ファイルを与える。出力は `proposed_units` と `excluded` が全 6 単位を重複なく分け、`excluded` の各単位は `basis` (影響しないと判断した根拠) を持ち、`reasons` は影響ありの単位ごとにどの path から導いたかを持つ。グラフは呼び出しごとに HEAD の tree から組み、同じ tree なら同じ出力になる。変異: 保存したグラフ (別の HEAD で作ったもの) を渡すと、HEAD の tree と食い違い不一致になる。`basis` を空にした実装は赤になる |
| `CANDIDATE-U-CISPLIT-015` | (b) 宣言されていない依存 | グラフにどの単位との対応も無い path、読めない参照を含む path、`.github/`・選択ロジック自身・`package.json`・lockfile・`scripts/`・`tests/fixtures/ci/` の変更、変更ファイルが 0 件のとき、`proposed_units` は全 6 単位になる。単調性: 変更ファイルを足しても `proposed_units` は縮まない (性質テスト)。変異: 未知の path を「影響なし」と読む実装は赤になる |
| `CANDIDATE-U-CISPLIT-016` | (c) 一致を示さずに省く | `applied_units` が全 6 単位でないのに `equivalence` が `null` か無効なとき、`admitUnitRun` は `omitted_without_equivalence` で deny する。無効の条件: `rule_digest` が現行と違う、見逃し (選択案の外で単位が `failure`) が 1 件以上、`min_runs` / `min_failed_runs` の閾値に未達、閾値が未設定。緑の run だけの記録は、`min_failed_runs` を満たさず無効になる。flaky の除外を渡す入力が存在しないこと (型・引数に除外の欄が無いこと) も確かめる |
| `CANDIDATE-U-CISPLIT-017` | (d) stable への昇格 | `purpose` が `stable-promotion` のとき、`equivalence` が有効でも `enabled = true` でも、`proposed_units` と `applied_units` は全 6 単位で、全受入 (AT) を回す対象になる。`main-push` と `release` も同じ。変異: 昇格で選択案を使う実装は赤になる |
| `CANDIDATE-U-CISPLIT-018` | (e) 一致が示された後の文書だけの変更 | `equivalence` が有効 (fixture)、`enabled = true`、`purpose = pr`、グラフが「どの単位のテストも読まない」と宣言している文書だけの変更のとき、関係しない単位は `applied_units` に入らない。同じ入力で `equivalence = null` なら全 6 単位になる。`docs/design/` と `docs/test-design/` の変更 (PR #2050 の型) は、読まれる文書として全 6 単位になる。変異: `DOC_LANE_PREFIXES` に `docs/design/` を足すと、この比較が赤になる |
| `CANDIDATE-U-CISPLIT-019` | (g) main への merge 後・リリースの前 | `classify-changes` は、`pull_request` 以外の event (`push`、`workflow_dispatch`、`schedule`) では、diff が doc-safe path だけでも lane を `full` にする。`admitUnitRun` は、`event` が `pull_request` 以外、または `purpose` が `main-push` / `release` / `stable-promotion` で、`applied_units` が全 6 単位でないとき、`partial_units_on_full_required` で deny する。全単位なら通る。変異: `push` で `before...sha` の diff から `doc` を返す実装は赤になる |
| `CANDIDATE-U-CISPLIT-020` | (h) 別 HEAD の単位結果 | 6 単位のうち 1 つでも、結果の `head_sha`・`run_id`・`run_attempt` が `expect` や他の単位と違うとき、`unit_head_mismatch` で deny する。変異: 1 単位だけ別 HEAD の結果を混ぜる、`run_attempt` だけ違う結果を混ぜる、結果の `head_sha` が 40 桁の小文字 hex でない。いずれも deny になる。判定は他の reason より先に行う |
| `CANDIDATE-U-CISPLIT-021` | (i) テストの件数 | 全単位の `denominators` の和 (`test_files`・`test_cases`) が `baseline_denominator` (同じ HEAD の全テストの列挙) 以上なら通る。1 件でも少ない、`denominators` の欠落・読めない値のとき、`denominator_shrunk` で fail-close する。変異: ある単位の `--exclude` を 1 ファイル増やして分母を減らす。赤になる |
| `CANDIDATE-U-CISPLIT-022` | (j) 影響ありの単位を回さない | `equivalence` が有効、`purpose = pr`、`enabled = true` で、`proposed_units` の単位の `result` が `skipped` か欠落のとき、`admitUnitRun` は `affected_unit_not_run` で deny し、集約 job の step は非 0 で終わる。集約 `harness-check` は必須 check のままなので、merge gate (`merge-gate-check-run-selection.md`) の既存の経路で deny になる。merge gate の判定コードに本機能のための分岐が増えていないことを確かめる |
| `CANDIDATE-U-CISPLIT-023` | shadow mode の不変条件 (L6 §14) | 実 workflow が `deriveUnitSelection` に渡す `enabled` は `false` で、`true` を書くと赤になる。実行する単位は常に全 6 単位。run ごとに `EquivalenceRecord` が書かれ、`head_sha`・`run_id`・`run_attempt` と `rule_digest` を持つ。`rule_digest` は選択関数・対応表・workflow の job 構成のどれを変えても変わり、HEAD だけが変わっても変わらない。変異: `enabled: true` を渡す、記録を書かない、`rule_digest` に HEAD の SHA を含める。いずれも赤になる |

## 3. 実行の約束

- 001 と CANDIDATE-013 は Red PR で緑にする (013 は現行の workflow がすでに満たす)。002〜012 のうち、分割後の構造を求めるもの (006〜012 と、002〜005 の変異に対する期待) は、Red PR では `it.fails` とし、Green PR で `it` に戻す。
- CANDIDATE-014〜023 は新しい関数 (`deriveUnitSelection`、`admitUnitRun`) と `classify-changes` の event 固定を求めるので、Red PR では `it.fails` とし、Green PR で `it` に戻す。AC-077 の (a)〜(j) との対応は L6 §9 の表である。
- 変異テストは YAML ファイルを書き換えず、メモリ上の parse 結果を書き換える (`.github/` を変えない)。
- 分割後の構造を知らない現行 YAML では、006〜012 の「分割後の job」を参照する比較は成立しない。そのため `it.fails` で包む。
