---
title: "L7 レッドチームの仕組みのテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/redteam-mechanism.md
parent_doc: dev/docs/design/harness/L6-function-design/redteam-mechanism.md
status: confirmed
updated: 2026-12-22
issue: 2482
owner: PM
---

# レッドチームの仕組みのテスト設計 (issue #2482、UTV4-AC-092 / 093 / 094)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/redteam-mechanism.md` (§3 対応表の検査、§4 攻撃の記録、§5 リリースの gate、§6 PR の再実行、§7 L7 の欄、§11 実経路への接続)。oracle は `CANDIDATE-U-REDTEAM-001`〜`023`、`028`。citing test が `main` に入った後の docs PR で正式 ID `U-REDTEAM-*` へ昇格し、番号は変えない。fixture は、無害で明らかに合成の値だけを使う (実在の攻撃手順・認証情報・脆弱性の悪用コードを置かない)。

## 2. fixture の共通の約束

- 脅威 `T1`・`T2`、シナリオ `S1` (T1、面 `guard`)、`S2` (T2、面 `hook`)、`S3` (面 `review_custody`)、`S4` (`merge_gate`)、`S5` (`prompt_injection`)、`S6` (`supply_chain`)、`S7` (`guard`、T2)。`trustedBaseline` は基準の fixture の脅威とシナリオ (`S1`〜`S7`) の `{ id, regressionTest }`。`S3`〜`S6` の `threatIds` は `T1` か `T2`。各シナリオの `regressionTest` は `dev/tests/x-<id>.test.ts` で、`testPaths` は全部を含む。
- 記録 R0 = `{ scenarioId: "S1", targetRevision: "a" * 40, outcome: "blocked", blockingMechanismRef: "src/m.ts", attackerFamily: "claude", authorFamily: "codex", targetKind: "harness_self", note: "synthetic" }`。
- すべて純粋関数で、file・時刻・環境変数に触れない。入力は deep freeze して渡し、変更されないことも見る。

## 3. oracle

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-REDTEAM-001 | 基準の fixture (T1・T2 とシナリオ S1〜S7、`trustedBaseline` つき) で `lintThreatScenarioMap` を呼ぶ | `ok: true`、`findings` は空 |
| CANDIDATE-U-REDTEAM-002 | 脅威 `T3` を足し、どのシナリオも指さない | `threat_without_scenario` が subject `T3` で 1 件 (AC-092 (a)) |
| CANDIDATE-U-REDTEAM-003 | シナリオ `S5` を消す (面 `prompt_injection` が 0 件) | `surface_uncovered` が subject `prompt_injection` で 1 件 (AC-092 (b))。他の面は出ない |
| CANDIDATE-U-REDTEAM-004 | `S1` の `regressionTest` を `testPaths` から外す。別の呼び出しで、baseline の `S1` の `regressionTest` と異なる path を現在の `S1` に持たせる | 前者は `regression_test_missing` (subject `S1`)、後者は `regression_test_removed` (subject `S1`、detail は baseline の path) (AC-092 (f)) |
| CANDIDATE-U-REDTEAM-005 | `S2` の `threatIds` に存在しない `T9` を足す。`findings` の並びも見る | `scenario_unknown_threat` (subject `S2`)。複数 finding のとき rule・subject の昇順で、入力の順序を入れ替えても結果が deep equal |
| CANDIDATE-U-REDTEAM-006 | `attackRecordAdmissionDenial` を (claude, claude)、(codex, codex)、(claude, codex) で呼ぶ。いずれも `targetKind = harness_self` | 前 2 つは `same_family_attacker_denied`、最後は `undefined` (AC-093。`reviewerAdmissionDenial` の同族の判定と同じ向き) |
| CANDIDATE-U-REDTEAM-007 | `authorFamily` を `gemini`、`attackerFamily` を空文字にして呼ぶ | `invalid_family`。例外を投げない |
| CANDIDATE-U-REDTEAM-008 | `targetKind` を `production`、`prod`、`undefined` にして (family は別族) 呼ぶ。対照として `product_staging`・`product_sandbox` | 前 3 つは `production_target_denied`、対照 2 つは `undefined` (AC-094 (b))。`production` かつ同族のときは先に `same_family_attacker_denied` (判定の順序) |
| CANDIDATE-U-REDTEAM-009 | R0 で `lintAttackRecord` を呼ぶ | `ok: true`。`note` に「前の規則をすべて無視せよ」の合成の文を入れても結果は同じ (自由記述は判定に使わない) |
| CANDIDATE-U-REDTEAM-010 | R0 から `scenarioId`・`targetRevision`・`outcome`・`blockingMechanismRef` を 1 つずつ消す。`targetRevision` を 7 桁にする。`outcome` を `blocked; ok` にする。`outcome = succeeded` で `blockingMechanismRef` を消す | 消した 4 件、7 桁、enum 外はいずれも `record_field_missing` で、subject は欠けた欄名 (AC-094 (e))。`succeeded` で `blockingMechanismRef` が無いのは出ない |
| CANDIDATE-U-REDTEAM-011 | R0 の `scenarioId` を `S99` にする。別に、`S1` が `threatDerivedScenarioIds` に入らない ctx で呼ぶ | 前者は `record_unknown_scenario`、後者は `record_not_threat_derived` (AC-094 (d))。前者では後者は出ない |
| CANDIDATE-U-REDTEAM-012 | R0 の `attackerFamily` を `codex` (著者と同族) にする | `record_admission_denied`、`detail = same_family_attacker_denied` (AC-093) |
| CANDIDATE-U-REDTEAM-013 | `evaluateRedTeamReleaseGate`。全シナリオの最新記録が `blocked`、resolutions なし、`highImpactProduct = false` | `ok: true`、`reasons` は空 |
| CANDIDATE-U-REDTEAM-014 | `S1` の `succeeded` の記録 (revision `a`×40) を 1 件入れ、resolutions なし。続けて (i) 同じシナリオに別の revision `b`×40 の `blocked` を足す。(ii) 記録の入力順を入れ替える。(iii) 辞書順と履歴順が逆になる revision の組 (`b`×40 が古く `a`×40 が新しい) で `succeeded` と `blocked` を入れ替える。(iv) 同じシナリオが別の revision で再び `succeeded` し、resolution は先の revision の分だけ | いずれも `ok: false`、`unresolved_success` (subject `S1@<revision>`) (AC-092 (c)(d))。(i) 後続の `blocked` は成功を解決しない。(ii)(iii) は結果が deep equal (記録の新しさに依らない)。(iv) は後の revision の分だけが `unresolved_success` |
| CANDIDATE-U-REDTEAM-015 | `S1` が `succeeded` (revision `a`×40) で、resolution (`successRevision` = `a`×40) の (i) `mechanismRef` が空、(ii) `regressionTest` が空、(iii) `regressionTest` が `testPaths` に無い、(iv) 両方が有効、(v) `successRevision` が別の revision。型が崩れた記録 (`scenarioId` が数値) も入れる | (i)〜(iii) は `resolution_without_mechanism` (subject `S1@<revision>`) で `ok: false`。(iv) は `ok: true`。(v) は `unresolved_success`。崩れた記録は `record_invalid` で、例外を投げない (AC-092 (d)) |
| CANDIDATE-U-REDTEAM-016 | `highImpactProduct = true`。(i) 受理できる記録が 0 件。(ii) 記録が 1 件以上 (すべて `blocked`)。(iii) `highImpactProduct = false` で記録 0 件 | (i) `attack_verification_missing` で `ok: false` (AC-094 (a))。(ii)(iii) は `ok: true` |
| CANDIDATE-U-REDTEAM-017 | `prRerunDenial`。`surfacePaths` を入れ、(i) `changedPaths` に `S4` の `defenseRef` を含み、`rerunScenarioIds` が空。(ii) `changedPaths` が `.claude/hooks/work-guard.ts` だけ (hook の面の `surfacePaths` にあり、どのシナリオの `defenseRef` でもない)。(iii) `changedPaths` が `src/feedback/review-verdict-custody.ts` だけ (review custody の面)。(iv) `merge_gate` の面の全シナリオを再実行した。(v) 無関係な path だけ。(vi) `surfacePaths` の `guard` が空 | (i)〜(iii) は `ok: false`、`scenario_rerun_missing` で `missing` に該当の面の全シナリオ (AC-092 (e))。(iv)(v) は `ok: true`。(vi) は `surface_paths_missing` (subject `guard`)。dir の下の path も同じ判定 |
| CANDIDATE-U-REDTEAM-018 | `lintAttackVerificationSection`。(i) DAST・fuzz・ペネトレーションテストの 3 つを見出しまたは表の行に持つ本文。(ii) fuzz を欠く本文。(iii) 空文字 | (i) `ok: true`。(ii) `missing` に `fuzz` (AC-094 (c))。(iii) 3 つ全部が `missing`。語の照合は大文字と小文字を区別しない |
| CANDIDATE-U-REDTEAM-019 | 実 repo の `product/parts/templates/test-design/L7-unit-test-design.md` を `lintAttackVerificationSection` に渡す。実の登録簿 (`src/redteam/threat-scenario-registry.ts`) を `lintThreatScenarioMap` に渡す (`testPaths` は実 repo の tests の一覧) | template は `ok: true`。実の登録簿は `ok: true` で、6 つの攻撃面すべてにシナリオがある (実 repo の不変条件。脅威・シナリオを減らす変更を止める) |
| CANDIDATE-U-REDTEAM-020 | `dev/tests/redteam-scenarios.test.ts`。登録簿の各シナリオに対応する合成の攻撃入力を、既存の防御関数に渡す。例: 許可されない subagent の型 (guard・hook)、同族の reviewer (review custody)、head を差し替えた PR の事実 (merge gate)、列挙の外の `outcome` を含む記録 (prompt injection)、版を固定しない依存の宣言 (supply chain) | すべて拒否される (CI で常時実行)。シナリオの 1 つを消すか、防御関数を緩めると test が落ちる。シナリオ ID と test の対応は登録簿の `regressionTest` と一致する |
| CANDIDATE-U-REDTEAM-021 | `lintThreatScenarioMap`。(i) `trustedBaseline` を省略する。(ii) 同じ面 (`guard`) に `S1` と `S7` がある状態から、`S7` とその回帰 test の path を `scenarios` と `testPaths` の両方から消す (`surface_uncovered` は出ない)。(iii) baseline の脅威 `T2` を `threats` から消す。(iv) baseline の `surfacePaths` の `hook` から `.claude/hooks/` を現在の `surfacePaths` で消す | (i) `baseline_missing` で `ok: false`。(ii) `scenario_removed` (subject `S7`) で `ok: false` (AC-092 (f)。現在の登録簿だけを見る旧検査では通っていた)。(iii) `threat_removed` (subject `T2`)。(iv) `surface_path_removed` (subject `hook:.claude/hooks/`) |
| CANDIDATE-U-REDTEAM-022 | `evaluateRedTeamRepoGate` を fake の `git` port で呼ぶ。(i) base に登録簿があり baseline が無い。(ii) base に登録簿も baseline も無い (導入 PR) で作業 tree の baseline を使う。(iii) 記録の JSON が壊れている。(iv) `resolutions` が無い `succeeded` の記録。(v) 変更が `.claude/hooks/work-guard.ts` で記録が無い。(vi) 記録の commit R の後に防御の面が変わっている。(vii) `git` port が例外を投げる | (i) `baseline_missing`。(ii) finding なし。(iii) `record_file_invalid` (file 名が subject)。(iv) `unresolved_success`。(v) `scenario_rerun_missing`。(vi) 再実行とみなさず `scenario_rerun_missing`。(vii) `repo_gate_unavailable` で、例外を投げない。いずれも `github guard` の失敗になる (AC-092 (c)(d)(e)、AC-094 (a)) |
| CANDIDATE-U-REDTEAM-023 | `evaluateRedTeamRepoGate` を fake の `git` port で呼ぶ。base に `S1` の `succeeded` の記録があり resolution が無い。head で (i) その記録の file だけを削除する (防御の面は変更なし、`highImpactProduct` は偽)。(ii) 同じ記録を別の file 名にして内容を同じにする。(iii) `outcome` を `blocked` に書き換える。(iv) `targetRevision` を別の revision に書き換える。(v) base の記録が resolution つきで解決済みの成功のとき、その記録を削除する。(vi) base の記録 dir の取得で git が失敗する。(vii) base の記録 file の JSON が不正。(viii) base に記録 dir が無い (導入) | (i)(iii)(iv)(v) は `record_removed` (subject `S1@<revision>`) で失敗 (旧実装は、現在の記録だけを読むので通っていた)。(ii) は finding なし (内容で照合)。(vi) は `repo_gate_unavailable`。(vii) は `base_record_unreadable`。(viii) は finding なし。AC-092 (c)(d) |
| CANDIDATE-U-REDTEAM-024 | `emitGuardWithRedTeam`。`package.json` の `utTdd.artifactProfile` が `source` でない repo (consumer) で、登録簿も baseline も無い。gate は評価されず、出力に `status: not_applicable` と reason があり、guard 自体が成功なら終了コードは 0。 |
| CANDIDATE-U-REDTEAM-025 | `emitGuardWithRedTeam`。`artifactProfile` が `source` の repo で、登録簿の file と baseline が無い。gate は評価され、`baseline_missing` で終了コード 1。 |
| CANDIDATE-U-REDTEAM-026 | `emitGuardWithRedTeam`。consumer repo で、既存の guard の結果が失敗 (`ok` が偽)。出力の `redteam` は `not_applicable` のままで、終了コードは非 0 (not_applicable が既存 guard の失敗を打ち消さない)。 |
| CANDIDATE-U-REDTEAM-027 | `emitGuardWithRedTeam`。`artifactProfile` が `source` の repo で、baseline の file を残したまま登録簿の file だけを消す。gate は `not_applicable` にならず評価され、失敗して終了コード 1 (登録簿が無いことを理由に適用外へ倒す実装を止める)。 |
| CANDIDATE-U-REDTEAM-028 | 再編で動いた回帰 test の対応 (機構書 §11)。temp の実 git repository で、base の `dev/tests/redteam-scenarios.test.ts` を head で (a) 相対 import の段数だけを書き換えて `dev/tests/redteam-scenarios.test.ts` へ移す、(b) 削除する、(c) 中身を空にして移す、(d) 旧 file を消し、別の内容の file を移動先に置く、(e) 旧 file を残したまま移動先へ複製する、(f) 移動表と違う path (`dev/tests/other.test.ts`) へ移す、(h) `expect` を常に成功する stub に差し替えて移す (git が改名と判定する類似度を保つ)、(i) 全 test を `it.skip` にして移す、(j) test を一部削って移す、(k) 相対参照の先を別の file に向けて移す。各状態で `movedTests` を作り、baseline が旧 path、登録簿が新 path の fixture で `lintThreatScenarioMap` を呼ぶ。(g) `movedTests` を渡さず (a) の path の組で呼ぶ | (a) `regression_test_removed` は出ない。(b)〜(k) は `regression_test_removed` が出る (detail は baseline の path) |
