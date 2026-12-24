---
title: "L7 共通の実証シナリオ ランナー テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/scenario-run.md
status: confirmed
created: 2026-12-21
issue: 2470
owner: PM
---

# 共通の実証シナリオ ランナー テスト設計 (issue #2470)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/scenario-run.md` の §4 方式、§5 不変条件、§6 単体契約である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-SCNRUN-001`〜`014` を記録する。正式 ID `U-SCNRUN-*` への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 実 repo・実ネットワーク・実 provider CLI は使わない。manifest は object literal、step の実行は `node -e` で終了コードだけを返す小さな command を使う。
- 証跡 root は `mkdtempSync(tmpdir())` で作った使い捨て dir を使う (`.ut-tdd` を含まない絶対パス)。
- repo root は注入する port で与え、repo 内 root の負例は使い捨て dir を repo root に見立てる。
- main の SHA は注入する port で与え、取得失敗の case では port が失敗を返す。
- 初回 9 件の実 manifest (`dev/tests/fixtures/scenarios/*.json`) は、本書の test が「参照する step が実在する test file を指す」ことだけを確認する。AC の合否は確認しない。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-SCNRUN-001` | manifest の正常読み込み | 入力: step 2 件、`AcCondition` 3 件 (うち 2 件が同じ step を参照) の manifest。期待: ok。1 つの step が複数条件から参照できる。反例: 1 step 1 条件に限る実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-002` | step id と条件の重複 | 入力: (a) 同じ `id` の step が 2 件、(b) 同じ `(ac, condition)` で `observes` が `[s1]` と `[s2]` の条件が 2 件。期待: (a) `scenario_step_duplicate`、(b) `scenario_condition_duplicate`。反例: 後勝ちで通す実装、投影で片方の証跡を落とす実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-003` | 未知の step の参照 | 入力: `observes` が存在しない step を指す条件。期待: `scenario_observes_unknown_step`。反例: 参照先を検査しない実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-004` | 観測先の無い条件 | 入力: `observes` が空で `inapplicable` も無い条件。期待: `scenario_condition_unobserved`。`inapplicable` に理由があれば ok。反例: 空を通す実装、理由の無い `inapplicable` を通す実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-005` | 人手の step と未知の鍵 | 入力: (a) 人手の操作を前提にする語を含む `cmd`、(b) 未知の鍵を持つ manifest。期待: (a) `scenario_human_step`、(b) `scenario_unknown_key`。reason に入力値を含めない。反例: 語彙検査を持たない実装、未知の鍵を捨てる実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-006` | run-id の生成と SHA | 入力: SHA 取得に成功する port、失敗する port。期待: 成功時の run-id は `<scenario>-<UTC>-<短縮 SHA>`、失敗時は何も書かず `EXIT.INPUT`。反例: SHA 不明で実行を続ける実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-007` | 証跡 root の検査と上書き禁止 | 入力: (a) 相対パス、(b) `.ut-tdd` を含むパス、(c) 既に存在する run-id dir、(d) repo root そのものと、その配下の既存 dir (絶対パス)。期待: いずれも `EXIT.INPUT` で、何も書かれず、既存の内容は変わらない。反例: 相対パスを通す実装、`validateEvidenceRoot` だけで repo 内を通す実装、既存 dir を上書きする実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-008` | 生ログの書き出し | 入力: step 2 件 (終了コード 0 と 1)。期待: `run.json`、`steps/01-*.stdout|stderr|exit`、`steps/02-*`、`observations.jsonl` (2 行) が出る。`exit` は実際の終了コードを持つ。反例: stderr を捨てる実装、終了コードを正規化する実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-009` | 失敗でも後続を止めない | 入力: 1 件目が想定外の終了コードで失敗する 3 step の manifest。期待: 3 step すべてが 1 回ずつ実行され、観測は 3 行で、1 行目の `matched` が false。全体の終了コードは `EXIT.CHECK`。反例: 失敗で打ち切る実装、再実行する実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-010` | 観測は終了コードだけを見る | 入力: stdout に `FAIL` と書いて終了コード 0 を返す step (`expectExit` 0)。期待: `matched` は true。反例: stdout を解釈して `matched` を決める実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-011` | AC シートは判定を書かない | 入力: 観測が全件 `matched` の実行。期待: 全シートの `verdict` は `NOT-RUN` か `N/A` のみで、`PASS` / `FAIL` が 1 件も無い。`judge` は null。反例: 全 matched を PASS にする実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-012` | `N/A` の転記 | 入力: `inapplicable: { reason: "1.0.0 適用外" }` を持つ条件。期待: シートの `verdict` が `N/A` で、`reason` が転記される。観測は紐づかない。反例: `N/A` を `NOT-RUN` に戻す実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-013` | 同じ step を共有する AC の独立 | 入力: AC-X(a) と AC-Y(a) が同じ step を `observes` に持つ manifest で、シート生成後に AC-X(a) のシートだけ `verdict` を書き換える。期待: AC-Y(a) のシートは変わらない。各シートは同じ `obs_id` を別行で参照する。反例: AC 間で verdict を共有する実装。レベル: unit。 |
| `CANDIDATE-U-SCNRUN-014` | 実 manifest の参照先 | 入力: `dev/tests/fixtures/scenarios/*.json` の全 step の `cmd` が指す test file。期待: 全 file が repo に存在し、`acs` が初回 9 件の AC (010 / 022 / 023 / 032 / 060 / 062 / 098 / 099 / 080) の条件だけを持つ。反例: 存在しない test を指す manifest。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `dev/tests/restructure-upgrade-acceptance.test.ts` | `EXIT` の語彙と空 `--work` の規則を共有する。本書は語彙を変えない |
| `src/acceptance/e4-phase-evidence.ts` の test | `validateEvidenceRoot` の既存 case は不変。007 はその再利用を確認する |
| `acceptance-human-step` の test | 語彙の定義元。005 は同じ語彙で拒否することを確認する |
| `dev/tests/ac-pr-merge-entry-evidence.test.ts` ほか初回 9 件の既存 test | ランナーが呼ぶ対象。本書は呼び出しの枠だけを検査し、各 AC の条件の検査は再実装しない |
