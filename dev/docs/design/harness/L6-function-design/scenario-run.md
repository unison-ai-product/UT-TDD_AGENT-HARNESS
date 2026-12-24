---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_scenario_run
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-scenario-run-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-21
issue: 2470
owner: PM
---

> **L6 contract marker**: `loadScenarioManifest(raw) => Outcome<ScenarioManifest>`、`runScenario(manifest, ports) => ScenarioRunResult`、`collectObservations(steps) => Observation[]`、`projectAcSheets(manifest, observations) => AcSheet[]` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。入口は `dev/scripts/scenario-run.mjs` (新規 1 本)。oracle は `dev/docs/test-design/harness/L7-unit/L7-scenario-run-test-design.md` の `CANDIDATE-U-SCNRUN-001`〜`014` が固定する (L7 pair は本書と同時に起票する)。

# 共通の実証シナリオ ランナー - 機能設計 (Issue #2470)

## 1. 目的と範囲

#2470 の 2026-12-21 方針 (comment 7905439664) は、実行環境・準備・入力・ログを共通にし、**合否は AC ごとに個別に判定する**。本書はその共通部分 (ランナー) の契約を定める。④-C (ディレクトリ再編の正式実行) の通過後に最初の 1 本として作る。

範囲:

- シナリオを宣言する manifest の形 (§4.1)。
- 1 回の実行が 1 つの run-id で生ログと観測を書く規則 (§4.2)。
- 観測から AC × 条件の「証跡の表」を作る投影 (§4.3)。
- 初回の対象は、既存の test と判定関数だけで走る 9 件: AC-010 / 022 / 023 / 032 / 060 / 062 (PR 提出 → merge)、AC-098 / 099 (CI 失敗・次作業選択と滞留)、AC-080 (L8 の食い違い)。

範囲外 (理由つき):

- AC の合否の判定。判定は非著者 family の lane が条件ごとに行う。ランナーは「証跡の表」までしか出さない (AC_COVERAGE 前文の「テスト通過 = 受入」の同一視禁止を守る)。
- 実装残の AC (033 / 043 / 063 / 066 / 067 / 077 / 078 / 071 / 087 / 102) と Pack シナリオ (083 / 084 / 095 / 101 / 103 / 111、#2924 の担当)。manifest へ行を足せば載るが、本書は足さない。
- 新しい台帳・永続機構・設定項目・環境変数・CLI の追加 (ADR-001 決定 4)。台帳への反映は control 方針 (#2868) どおり、④-D の後の 1 本の台帳 PR で `AC_COVERAGE.md` の「状態」列だけを直す。
- 実 GitHub 上の sandbox repo の作成。必要になった時点で control へ依頼する。

## 2. 現状 (origin/main で実測)

- 隔離 consumer を空 dir から作って検証する型は `dev/scripts/at-restructure-upgrade-083.mjs` が持つ。終了コードは `EXIT = { PASS: 0, CHECK: 1, INPUT: 2, PIN: 3, NO_POST: 4 }`、`--work` は必ず新規の空 dir を渡す。
- 証跡 root の検査は `src/acceptance/e4-phase-evidence.ts` の `validateEvidenceRoot` (絶対パス・symlink 無し・`.ut-tdd` を含まない・既存 dir) が持つ。
- 人手を前提にする手順を文書に書けなくする検査は `src/lint/acceptance-human-step.ts` (`acceptance-human-step`) が持つ。
- 初回対象の 9 件は、AC_COVERAGE が引く既存 test (`dev/tests/ac-pr-merge-entry-evidence.test.ts`、`review-request-split-guard.test.ts`、`merge-hold.test.ts`、`roadmap-next-red-select.test.ts`、`stall-detection-red.test.ts`、`l8-discrepancy-register.test.ts` ほか) で観測できる。ランナーはこれらを再実装せず、1 つの run-id の下で呼び出す。
- AC の証跡を公開する場所は、#2470 の Issue コメントと CI の run URL である (AC_COVERAGE の既存行と同じ)。新しい記録先は要らない。

## 3. 型

```text
ScenarioManifest = {
  scenario: string,                 // 例 "pr-submit-merge"
  steps: Step[],
  acs: AcCondition[]
}
Step = {
  id: string,                       // step の識別 (一意)
  cmd: string[],                    // 既存コマンド (vitest の対象 file と -t 名 など)。人手を含まない
  expectExit: number                // 想定する終了コード
}
AcCondition = {
  ac: string,                       // "AC-010"
  condition: string,                // "a" | "b" ...
  observes: string[],               // 判定の根拠にする step.id の集合 (1 つ以上)
  inapplicable?: { reason: string } // 撤回・1.0.0 適用外を AC_COVERAGE の記述と同じ語で明記
}
```

- `acs` は「この条件はどの step の観測で決まるか」だけを持つ。**合否や期待値を manifest に持たない** (判定は非著者)。
- 1 つの step は複数の `AcCondition` から参照してよい。これが「1 回の実行で複数 AC の証跡を取る」形である。逆に 1 つの `AcCondition` が別 AC の条件を代行する欄は持たない。

## 4. 方式

### 4.1 manifest の読み込み (`loadScenarioManifest`)

- manifest は `dev/tests/fixtures/scenarios/<scenario>.json` に置く素の JSON (新しい schema 機構は足さず、型の検査は関数内で行う)。
- 拒否する入力: step の `id` 重複 (`scenario_step_duplicate`)、`acs` の `(ac, condition)` の組の重複 (`scenario_condition_duplicate`。統合せず拒否する。§4.3 の投影で片方の `observes` が消えるため)、`observes` が存在しない step を指す (`scenario_observes_unknown_step`)、`observes` が空で `inapplicable` も無い (`scenario_condition_unobserved`)、`cmd` が空 (`scenario_step_empty`)。
- `cmd` の各要素は `acceptance-human-step` と同じ語彙の検査を通す。人手の操作を前提にする語を含む場合は `scenario_human_step` で拒否する。
- 未知の鍵は拒否する (`scenario_unknown_key`)。

### 4.2 実行 (`runScenario`)

- run-id は `<scenario>-<UTC yyyymmddThhmmss>-<main の短縮 SHA>`。main の SHA は実行時の exact HEAD で、取れなければ `EXIT.INPUT` で止める (版を特定できない実行は証跡にしない)。
- 生ログ root は `--evidence <abs>` で受け、`validateEvidenceRoot` を通す。同関数は repo 内の絶対パスも受け付けるため、ランナーは続けて、返った canonical root が repo root (realpath) と同じか配下なら `EXIT.INPUT` で止め、何も書かない。root の下に `<run-id>/` を新規に作り、既存なら `EXIT.INPUT` (上書きしない)。
- 書くもの:
  - `run.json`: run-id、SHA、`node -v`、OS、scenario、各 step の開始・終了時刻。
  - `steps/<NN>-<id>.stdout|stderr|exit`: 生出力と終了コード。
  - `observations.jsonl`: step ごとに 1 行 `{ obs_id, step, exit, expect_exit, matched }`。`matched` は終了コードが `expectExit` と一致したかだけで、内容の意味づけをしない。
- 実行は step の宣言順に直列で行い、1 つの step の失敗で後続を止めない (失敗も観測として残す)。doctor を含む step は singleton の規則に従い、exit 2 は待つ (再起動しない)。
- 終了コードは `dev/scripts/at-restructure-upgrade-083.mjs` の `EXIT` を再利用する。全 step が一致なら `PASS`、不一致があれば `CHECK`、入力不正は `INPUT`。
- 隔離: 初回の 9 件は repo 内の既存 test だけで足りるため、新しい consumer や remote を作らない。consumer が要る step を足す場合は、083 と同じく空の `--work` dir を必須とする。

### 4.3 AC シートの投影 (`projectAcSheets`)

- `ac/AC-NNN.json` を AC ごとに書く: `{ ac, conditions: { "<c>": { observes: [obs_id...], verdict: "NOT-RUN" | "N/A", reason? } }, judge: null }`。
- `verdict` の初期値は、`inapplicable` を持つ条件が `N/A` (理由を転記)、それ以外は `NOT-RUN` (判定待ち)。**ランナーは `PASS` / `FAIL` を書かない**。非著者 lane が `judge` と `verdict` を条件ごとに追記する。
- 同じ step を参照する別 AC の条件は、それぞれ別のシートに別行で現れる。1 つの `obs_id` の合格が他の AC の `verdict` を変えることはない。

### 4.4 公開記録

- 実行後の要約 (`run.json` と `ac/*.json`) は、**#2470 のコメント 1 件 (シナリオごと)** に貼る。生ログの sha256 を添える。既存の Issue コメント運用の延長であり、新しい書き込み先を作らない。
- 台帳に書く文言は既存行と同じ型にする: 「main `<SHA>` の run `<id>` で `(a)(b)` を非著者が判定。公開版合格は主張しない」。公開版の合格は Pack シナリオ (#2924) の公開版実行だけが言える。
- CI で動かす場合は、GitHub Actions の job URL が記録になる。

## 5. 不変条件

1. ランナーは AC の `PASS` / `FAIL` を書かない。判定は非著者 lane である。
2. 1 つの AC 条件は、自分の `observes` が指す step だけを根拠にする。他 AC の条件を代行する欄は無い。
3. 同じ run-id のディレクトリを上書きしない。SHA を特定できない実行は記録しない。
4. 新しい台帳・永続状態・設定項目・環境変数を足さない。出力は repo 外の証跡 root と Issue コメントだけである。
5. 人手を前提にする step を manifest に書けない。

## 6. 単体契約 (unit contract)

### DbC

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `loadScenarioManifest` | 任意の JSON 値 | ok のとき step の id と `(ac, condition)` の組はそれぞれ一意で、全 `observes` が既存 step を指す。拒否のとき reason は §4.1 の語彙 | 値を reason に含めない。入力を破壊しない |
| `runScenario` | 検証済み manifest、`validateEvidenceRoot` を通り repo 外にある root、取得できた SHA | run-id 配下に `run.json`、step ごとの 3 ファイル、`observations.jsonl` を書く。全 step を宣言順に 1 回ずつ実行する | 既存の run-id dir を上書きしない。step 失敗で後続を止めない |
| `collectObservations` | step の実行結果 | step 1 件につき観測 1 行。`matched` は終了コードの一致のみ | 意味づけをしない (stdout の内容を解釈しない) |
| `projectAcSheets` | manifest と観測 | AC ごとにシートを返す。`verdict` は `NOT-RUN` または `N/A` のみ | `PASS` / `FAIL` を返さない。AC をまたいで verdict を共有しない |

### oracle (L7 pair で固定する)

| ID | 検査 |
|---|---|
| CANDIDATE-U-SCNRUN-001 〜 014 | 正本: L7 |

## 7. 実装順序 (別 PR)

1. L7 oracle の Red (`CANDIDATE-U-SCNRUN-*` を引用する test)。
2. `dev/scripts/scenario-run.mjs` と `dev/tests/fixtures/scenarios/pr-submit-merge.json`、`ci-failure-rerun.json` (初回 9 件)。
3. ④-C 通過後の main SHA で 1 回実行し、`ac/*.json` を非著者 lane へ渡して判定する。
