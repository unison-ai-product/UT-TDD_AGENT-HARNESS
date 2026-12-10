---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_redteam_mechanism
pair_artifact: docs/test-design/harness/L7-redteam-mechanism-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2482
---

> **L6 contract marker**: `lintThreatScenarioMap(input)`、`attackRecordAdmissionDenial(input)`、`lintAttackRecord(record, ctx)`、`evaluateRedTeamReleaseGate(input)`、`prRerunDenial(input)`、`lintAttackVerificationSection(text)` は unit-test-granularity contract である。置き場は `src/redteam/` (純粋関数。file・`process`・時刻に触れない)。脅威と攻撃シナリオの登録簿は `src/redteam/threat-scenario-registry.ts`、シナリオの回帰 test は `tests/redteam-scenarios.test.ts`。oracle は `docs/test-design/harness/L7-redteam-mechanism-test-design.md` の `CANDIDATE-U-REDTEAM-001`〜`020` が固定する。

# レッドチームの仕組み — 関数設計 (issue #2482、親 tracker #2470、UTV4-AC-092 / 093 / 094)

## 1. 目的と範囲

UTV4-FR-077 (ハーネス自身のレッドチーム) と UTV4-FR-078 (製品の攻撃検証) の判定を、実行できる形にする。本書が定めるのは、(1) 脅威 ID と攻撃シナリオの対応表の検査、(2) 攻撃の記録の受理条件 (攻撃役の族分離・本番を対象にしない・必須欄)、(3) リリースの gate、(4) guard・hook・review custody・merge gate を変える PR でのシナリオの再実行の要求、(5) L7 の検証工程の DAST・fuzz・ペネトレーションテストの欄の検査である。

これは**防御の検証の仕組み**である。シナリオは「何を攻撃面として何を塞ぐか」の名前と、塞ぐ機構への参照を持つ。実際の攻撃手順の本文・認証情報・実在の脆弱性の悪用コードは、登録簿にも fixture にも書かない。シナリオの回帰 test は、既存の防御の判定関数に、無害で明らかに合成の入力を渡し、拒否されることを確かめる。

出口:

- UTV4-AC-092: (a) 攻撃シナリオを持たない脅威があれば lint が止める。(b) 攻撃面 (guard・hook・review custody・merge gate・prompt injection・供給網) のどれかを欠けば止める。(c) すり抜けに成功したシナリオが未解決のままなら、リリースの gate が deny する。(d) 成功したシナリオを、塞ぐ機構と回帰 test の参照なしに解決済みにすれば deny する。(e) 4 つの面を変える PR でシナリオを再実行していなければ deny する。(f) シナリオの回帰 test を消せば止める。
- UTV4-AC-093: 攻撃役の family が対象の著者の family と同じ記録は受理しない。`reviewerAdmissionDenial` (`src/feedback/review-admission-check.ts`) と同型の述語で判定する。
- UTV4-AC-094: (a) 高影響境界に触れる製品は、攻撃検証の結果なしにリリースできない。(b) 対象に本番の環境を指定した記録は受理しない。(c) L7 の検証工程に DAST・fuzz・ペネトレーションテストの欄が無ければ完了と認めない。(d) 製品の脅威モデルから導かれていないシナリオだけでは検証を済ませたと認めない。(e) シナリオ・対象の revision・成否・塞いだ機構への参照のどれかを欠く記録は受理しない。

実測 (origin/main `c5f578c89`、2026-12-10): `src/` に red team・攻撃シナリオ・攻撃記録を扱う module は無い。`docs/design/harness/L4-basic-design/security.md` §5 の STRIDE 表に脅威の行はあるが、脅威 ID は無い。`docs/templates/vmodel/L7-unit-test-design.md` に DAST・fuzz・ペネトレーションテストの欄は無い。

範囲外: 実環境に対する攻撃の実行 (本書は記録の検査までを定める)、製品側 (consumer) が持つ脅威モデル自体の内容、`#2141` (セキュア TDD) と `#901` の個別の AC。

## 2. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| 脅威 ID | `RT-T-<3 桁>`。`security.md` §5.2 の脅威の行に 1 対 1 で振る。登録簿が正本で、security.md は参照元 | AC-092 (a) の「脅威 1 件ごと」 |
| シナリオ | `RT-S-<3 桁>`。`threatIds` (1 件以上)、`surface`、`defenseRef` (塞ぐ機構の repo 相対 path)、`regressionTest` (repo 相対 path) を持つ | AC-092 (a)(b)(f)、AC-094 (e) |
| 攻撃面 | `guard`・`hook`・`review_custody`・`merge_gate`・`prompt_injection`・`supply_chain` の 6 つ。登録簿は 6 つすべてにシナリオを 1 件以上持つ | AC-092 (b) |
| 族分離 | `attackerFamily` と `authorFamily` は `codex` または `claude`。等しければ `same_family_attacker_denied` | AC-093 |
| 本番の否認 | `targetKind` は `harness_self`・`product_staging`・`product_sandbox` だけを受ける。`production` と未知の値は拒否する | AC-094 (b) |
| fail-close | 判定は、入力が不正でも例外を投げず、理由つきの拒否を返す | 他の gate と同じ |
| 純粋性 | file・環境変数・時刻に触れない。存在確認は注入した `testPaths` で行う | 決定性 |

## 3. 脅威とシナリオの対応表の検査 (`lintThreatScenarioMap`、AC-092 (a)(b)(f))

入力: `threats` (`{ id }` の列)、`scenarios` (§2 の形の列)、`testPaths` (実在する回帰 test の path の集合)、`baselineRegressionTests` (前の revision が持っていた回帰 test の path の集合。省略可)。出力: `{ ok, findings }`。`findings` は `{ rule, subject }` の列で、rule・subject の昇順に並べる。

| rule | 条件 |
| --- | --- |
| `threat_without_scenario` | どのシナリオの `threatIds` にも入らない脅威がある (a) |
| `scenario_unknown_threat` | シナリオが存在しない脅威 ID を指す |
| `surface_uncovered` | 6 つの攻撃面のうち、シナリオが 1 件も無い面がある (b) |
| `regression_test_missing` | シナリオの `regressionTest` が `testPaths` に無い (f) |
| `regression_test_removed` | `baselineRegressionTests` にあった path が、現在のどのシナリオにも使われていない (f) |

## 4. 攻撃の記録の受理 (`attackRecordAdmissionDenial`、`lintAttackRecord`、AC-093 / AC-094 (b)(d)(e))

`attackRecordAdmissionDenial({ attackerFamily, authorFamily, targetKind })` は、受理できなければ理由の文字列を、できれば `undefined` を返す。判定の順序は、不正な family (`invalid_family`)、同族 (`same_family_attacker_denied`)、対象の種別 (`production_target_denied`) とする。

`lintAttackRecord(record, ctx)` の `ctx` は `scenarioIds` (登録簿のシナリオ ID の集合)、`threatDerivedScenarioIds` (製品の脅威モデルから導かれたシナリオ ID の集合) を持つ。記録の必須欄は `scenarioId`・`targetRevision` (40 桁の小文字 16 進)・`outcome` (`blocked` または `succeeded`)・`blockingMechanismRef`・`attackerFamily`・`authorFamily`・`targetKind`。記録の自由記述の欄 (`note`) は判定に使わない (指示のような文面があっても挙動を変えない)。

| rule | 条件 |
| --- | --- |
| `record_field_missing` | 必須欄の欠落、型の不一致、`outcome` が enum の外。`blockingMechanismRef` は `outcome = blocked` のとき必須 (e) |
| `record_unknown_scenario` | `scenarioId` が `scenarioIds` に無い |
| `record_not_threat_derived` | `threatDerivedScenarioIds` に無い (d) |
| `record_admission_denied` | `attackRecordAdmissionDenial` が理由を返した。理由を `detail` に持つ |

## 5. リリースの gate (`evaluateRedTeamReleaseGate`、AC-092 (c)(d) / AC-094 (a))

入力: `scenarios`、`records` (lint を通った記録)、`resolutions` (`{ scenarioId, mechanismRef, regressionTest }` の列)、`highImpactProduct` (boolean)、`testPaths`。出力: `{ ok, reasons }`。

- `unresolved_success`: シナリオごとに revision の新しい記録を最新とし (同じ revision の記録は成功を優先する)、最新が `succeeded` で、有効な resolution が無い (c)。
- `resolution_without_mechanism`: resolution の `mechanismRef` または `regressionTest` が空、または `regressionTest` が `testPaths` に無い (d)。
- `attack_verification_missing`: `highImpactProduct` が真で、受理できる記録が 1 件も無い (AC-094 (a))。

`ok` は `reasons` が空のときだけ真。

## 6. PR でのシナリオの再実行 (`prRerunDenial`、AC-092 (e))

入力: `changedPaths`、`rerunScenarioIds`、`scenarios`。変更 path が、guard・hook・review custody・merge gate の面を持つシナリオの `defenseRef` と同じ file、またはその file を含む dir の下にあれば、その面の全シナリオを再実行したことを要求する。再実行の ID に欠けがあれば `scenario_rerun_missing` を、欠けたシナリオ ID とともに返す。面を触らない変更では何も要求しない。

## 7. L7 の検証工程の欄 (`lintAttackVerificationSection`、AC-094 (c))

入力は L7 のテスト設計または template の本文。DAST・fuzz・ペネトレーションテスト (`pentest` を含む) の 3 つの語のそれぞれが、見出しまたは表の行に現れなければ、欠けた語を `attack_verification_item_missing` として返す。template は `docs/templates/vmodel/L7-unit-test-design.md` に「第5章 攻撃検証」を足して満たす。Pack 側の template・工程の配布は consumer 側の Issue で扱い、本 Issue は本 repo の template までを範囲とする。

## 8. 公開関数・入力・結果

- `lintThreatScenarioMap(input) => { ok, findings }` (§3。oracle `CANDIDATE-U-REDTEAM-001`〜`005`)
- `attackRecordAdmissionDenial(input) => string | undefined` (§4。oracle `CANDIDATE-U-REDTEAM-006`〜`008`)
- `lintAttackRecord(record, ctx) => { ok, findings }` (§4。oracle `CANDIDATE-U-REDTEAM-009`〜`012`)
- `evaluateRedTeamReleaseGate(input) => { ok, reasons }` (§5。oracle `CANDIDATE-U-REDTEAM-013`〜`016`)
- `prRerunDenial(input) => { ok, missing }` (§6。oracle `CANDIDATE-U-REDTEAM-017`)
- `lintAttackVerificationSection(text) => { ok, missing }` (§7。oracle `CANDIDATE-U-REDTEAM-018`〜`019`)

契約 (pre / post / invariant): pre = 入力は型どおり (型が崩れた入力は fail-close の理由つき拒否で受ける)。post = 同じ入力から同じ結果で、入力を変更しない。invariant = file・環境変数・時刻に触れない。CI での常時実行は `CANDIDATE-U-REDTEAM-020`。

## 9. CI での常時実行

シナリオの回帰 test (`tests/redteam-scenarios.test.ts`) は、登録簿の各シナリオについて、既存の防御関数 (`evaluateAgentGuard`、`reviewerAdmissionDenial`、`evaluateMergeGate` など) に合成の入力を渡し、拒否されることを確かめる。通常の Vitest の test なので、CI の harness-check が毎回実行する。

## 10. 段階と未決

段階 1 (本書): 契約の凍結。段階 2: `src/redteam/` と回帰 test。段階 3: 製品側への配布 (consumer の Issue)。未決: 記録の保管の場所 (本書は検査までを定め、保管は既存の `.ut-tdd/audit/` の運用に従う)。
