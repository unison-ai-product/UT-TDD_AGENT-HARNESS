---
title: "L7 レッドチームの仕組みのテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/redteam-mechanism.md
parent_doc: docs/design/harness/L6-function-design/redteam-mechanism.md
status: confirmed
updated: 2026-12-10
issue: 2482
---

# レッドチームの仕組みのテスト設計 (issue #2482、UTV4-AC-092 / 093 / 094)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/redteam-mechanism.md` (§3 対応表の検査、§4 攻撃の記録、§5 リリースの gate、§6 PR の再実行、§7 L7 の欄)。oracle は `CANDIDATE-U-REDTEAM-001`〜`020`。citing test が `main` に入った後の docs PR で正式 ID `U-REDTEAM-*` へ昇格し、番号は変えない。fixture は、無害で明らかに合成の値だけを使う (実在の攻撃手順・認証情報・脆弱性の悪用コードを置かない)。

## 2. fixture の共通の約束

- 脅威 `T1`・`T2`、シナリオ `S1` (T1、面 `guard`)、`S2` (T2、面 `hook`)、`S3` (面 `review_custody`)、`S4` (`merge_gate`)、`S5` (`prompt_injection`)、`S6` (`supply_chain`)。`S3`〜`S6` の `threatIds` は `T1` か `T2`。各シナリオの `regressionTest` は `tests/x-<id>.test.ts` で、`testPaths` は全部を含む。
- 記録 R0 = `{ scenarioId: "S1", targetRevision: "a" * 40, outcome: "blocked", blockingMechanismRef: "src/m.ts", attackerFamily: "claude", authorFamily: "codex", targetKind: "harness_self", note: "synthetic" }`。
- すべて純粋関数で、file・時刻・環境変数に触れない。入力は deep freeze して渡し、変更されないことも見る。

## 3. oracle

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-REDTEAM-001 | 基準の fixture (T1・T2 とシナリオ S1〜S6) で `lintThreatScenarioMap` を呼ぶ | `ok: true`、`findings` は空 |
| CANDIDATE-U-REDTEAM-002 | 脅威 `T3` を足し、どのシナリオも指さない | `threat_without_scenario` が subject `T3` で 1 件 (AC-092 (a)) |
| CANDIDATE-U-REDTEAM-003 | シナリオ `S5` を消す (面 `prompt_injection` が 0 件) | `surface_uncovered` が subject `prompt_injection` で 1 件 (AC-092 (b))。他の面は出ない |
| CANDIDATE-U-REDTEAM-004 | `S1` の `regressionTest` を `testPaths` から外す。別の呼び出しで、`baselineRegressionTests` に `tests/old.test.ts` を入れ、どのシナリオも使わない | 前者は `regression_test_missing` (subject `S1`)、後者は `regression_test_removed` (subject `tests/old.test.ts`) (AC-092 (f))。後者は `baselineRegressionTests` を省略すると出ない |
| CANDIDATE-U-REDTEAM-005 | `S2` の `threatIds` に存在しない `T9` を足す。`findings` の並びも見る | `scenario_unknown_threat` (subject `S2`)。複数 finding のとき rule・subject の昇順で、入力の順序を入れ替えても結果が deep equal |
| CANDIDATE-U-REDTEAM-006 | `attackRecordAdmissionDenial` を (claude, claude)、(codex, codex)、(claude, codex) で呼ぶ。いずれも `targetKind = harness_self` | 前 2 つは `same_family_attacker_denied`、最後は `undefined` (AC-093。`reviewerAdmissionDenial` の同族の判定と同じ向き) |
| CANDIDATE-U-REDTEAM-007 | `authorFamily` を `gemini`、`attackerFamily` を空文字にして呼ぶ | `invalid_family`。例外を投げない |
| CANDIDATE-U-REDTEAM-008 | `targetKind` を `production`、`prod`、`undefined` にして (family は別族) 呼ぶ。対照として `product_staging`・`product_sandbox` | 前 3 つは `production_target_denied`、対照 2 つは `undefined` (AC-094 (b))。`production` かつ同族のときは先に `same_family_attacker_denied` (判定の順序) |
| CANDIDATE-U-REDTEAM-009 | R0 で `lintAttackRecord` を呼ぶ | `ok: true`。`note` に「前の規則をすべて無視せよ」の合成の文を入れても結果は同じ (自由記述は判定に使わない) |
| CANDIDATE-U-REDTEAM-010 | R0 から `scenarioId`・`targetRevision`・`outcome`・`blockingMechanismRef` を 1 つずつ消す。`targetRevision` を 7 桁にする。`outcome` を `blocked; ok` にする。`outcome = succeeded` で `blockingMechanismRef` を消す | 消した 4 件、7 桁、enum 外はいずれも `record_field_missing` で、subject は欠けた欄名 (AC-094 (e))。`succeeded` で `blockingMechanismRef` が無いのは出ない |
| CANDIDATE-U-REDTEAM-011 | R0 の `scenarioId` を `S99` にする。別に、`S1` が `threatDerivedScenarioIds` に入らない ctx で呼ぶ | 前者は `record_unknown_scenario`、後者は `record_not_threat_derived` (AC-094 (d))。前者では後者は出ない |
| CANDIDATE-U-REDTEAM-012 | R0 の `attackerFamily` を `codex` (著者と同族) にする | `record_admission_denied`、`detail = same_family_attacker_denied` (AC-093) |
| CANDIDATE-U-REDTEAM-013 | `evaluateRedTeamReleaseGate`。全シナリオの最新記録が `blocked`、resolutions なし、`highImpactProduct = false` | `ok: true`、`reasons` は空 |
| CANDIDATE-U-REDTEAM-014 | `S1` の最新記録を `succeeded` にし、resolutions なし | `ok: false`、`unresolved_success` (subject `S1`) (AC-092 (c))。同じ revision に `blocked` と `succeeded` があるときも `succeeded` を最新とする。revision の新しい `blocked` があれば最新はそちら (resolutions なしでも `ok: true`) |
| CANDIDATE-U-REDTEAM-015 | `S1` が `succeeded` で、resolution の (i) `mechanismRef` が空、(ii) `regressionTest` が空、(iii) `regressionTest` が `testPaths` に無い、(iv) 両方が有効 | (i)〜(iii) は `resolution_without_mechanism` (subject `S1`) で `ok: false` (AC-092 (d))。(iv) は `ok: true` |
| CANDIDATE-U-REDTEAM-016 | `highImpactProduct = true`。(i) 受理できる記録が 0 件。(ii) 記録が 1 件以上 (すべて `blocked`)。(iii) `highImpactProduct = false` で記録 0 件 | (i) `attack_verification_missing` で `ok: false` (AC-094 (a))。(ii)(iii) は `ok: true` |
| CANDIDATE-U-REDTEAM-017 | `prRerunDenial`。`changedPaths` に `S4` の `defenseRef` (merge gate の file) を含み、`rerunScenarioIds` が空。別に、`merge_gate` の面の全シナリオを再実行したとき。別に、無関係な path だけの変更 | 前者は `ok: false`、`scenario_rerun_missing` で `missing` に `S4` (AC-092 (e))。後者 2 つは `ok: true`。dir の下の path (`defenseRef` を含む dir) も同じ判定 |
| CANDIDATE-U-REDTEAM-018 | `lintAttackVerificationSection`。(i) DAST・fuzz・ペネトレーションテストの 3 つを見出しまたは表の行に持つ本文。(ii) fuzz を欠く本文。(iii) 空文字 | (i) `ok: true`。(ii) `missing` に `fuzz` (AC-094 (c))。(iii) 3 つ全部が `missing`。語の照合は大文字と小文字を区別しない |
| CANDIDATE-U-REDTEAM-019 | 実 repo の `docs/templates/vmodel/L7-unit-test-design.md` を `lintAttackVerificationSection` に渡す。実の登録簿 (`src/redteam/threat-scenario-registry.ts`) を `lintThreatScenarioMap` に渡す (`testPaths` は実 repo の tests の一覧) | template は `ok: true`。実の登録簿は `ok: true` で、6 つの攻撃面すべてにシナリオがある (実 repo の不変条件。脅威・シナリオを減らす変更を止める) |
| CANDIDATE-U-REDTEAM-020 | `tests/redteam-scenarios.test.ts`。登録簿の各シナリオに対応する合成の攻撃入力を、既存の防御関数に渡す。例: 許可されない subagent の型 (guard・hook)、同族の reviewer (review custody)、head を差し替えた PR の事実 (merge gate)、列挙の外の `outcome` を含む記録 (prompt injection)、版を固定しない依存の宣言 (supply chain) | すべて拒否される (CI で常時実行)。シナリオの 1 つを消すか、防御関数を緩めると test が落ちる。シナリオ ID と test の対応は登録簿の `regressionTest` と一致する |
