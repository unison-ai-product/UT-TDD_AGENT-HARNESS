---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_redteam_mechanism
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-redteam-mechanism-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2482
owner: PM
---

> **L6 contract marker**: `lintThreatScenarioMap(input)`、`attackRecordAdmissionDenial(input)`、`lintAttackRecord(record, ctx)`、`evaluateRedTeamReleaseGate(input)`、`prRerunDenial(input)`、`lintAttackVerificationSection(text)`、`evaluateRedTeamRepoGate(input)` は unit-test-granularity contract である。置き場は `src/redteam/` (判定は純粋関数。file・`process`・時刻に触れない。repo の実体を読む接続は §11 の port 越しに限る)。脅威と攻撃シナリオの登録簿は `src/redteam/threat-scenario-registry.ts`、シナリオの回帰 test は `dev/tests/redteam-scenarios.test.ts`。oracle は `dev/docs/test-design/harness/L7-unit/L7-redteam-mechanism-test-design.md` の `CANDIDATE-U-REDTEAM-001`〜`027` が固定する。

# レッドチームの仕組み — 関数設計 (issue #2482、親 tracker #2470、UTV4-AC-092 / 093 / 094)

## 1. 目的と範囲

UTV4-FR-077 (ハーネス自身のレッドチーム) と UTV4-FR-078 (製品の攻撃検証) の判定を、実行できる形にする。本書が定めるのは、(1) 脅威 ID と攻撃シナリオの対応表の検査、(2) 攻撃の記録の受理条件 (攻撃役の族分離・本番を対象にしない・必須欄)、(3) リリースの gate、(4) guard・hook・review custody・merge gate を変える PR でのシナリオの再実行の要求、(5) L7 の検証工程の DAST・fuzz・ペネトレーションテストの欄の検査である。

これは**防御の検証の仕組み**である。シナリオは「何を攻撃面として何を塞ぐか」の名前と、塞ぐ機構への参照を持つ。実際の攻撃手順の本文・認証情報・実在の脆弱性の悪用コードは、登録簿にも fixture にも書かない。シナリオの回帰 test は、既存の防御の判定関数に、無害で明らかに合成の入力を渡し、拒否されることを確かめる。

出口:

- UTV4-AC-092: (a) 攻撃シナリオを持たない脅威があれば lint が止める。(b) 攻撃面 (guard・hook・review custody・merge gate・prompt injection・供給網) のどれかを欠けば止める。(c) すり抜けに成功したシナリオが未解決のままなら、リリースの gate が deny する。(d) 成功したシナリオを、塞ぐ機構と回帰 test の参照なしに解決済みにすれば deny する。(e) 4 つの面を変える PR でシナリオを再実行していなければ deny する。(f) シナリオの回帰 test を消せば止める。
- UTV4-AC-093: 攻撃役の family が対象の著者の family と同じ記録は受理しない。`reviewerAdmissionDenial` (`src/feedback/review-admission-check.ts`) と同型の述語で判定する。
- UTV4-AC-094: (a) 高影響境界に触れる製品は、攻撃検証の結果なしにリリースできない。(b) 対象に本番の環境を指定した記録は受理しない。(c) L7 の検証工程に DAST・fuzz・ペネトレーションテストの欄が無ければ完了と認めない。(d) 製品の脅威モデルから導かれていないシナリオだけでは検証を済ませたと認めない。(e) シナリオ・対象の revision・成否・塞いだ機構への参照のどれかを欠く記録は受理しない。

実測 (origin/main `c5f578c89`、2026-12-10): `src/` に red team・攻撃シナリオ・攻撃記録を扱う module は無い。`dev/docs/design/harness/L4-basic-design/security.md` §5 の STRIDE 表に脅威の行はあるが、脅威 ID は無い。`product/parts/templates/test-design/L7-unit-test-design.md` に DAST・fuzz・ペネトレーションテストの欄は無い。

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

入力: `threats` (`{ id }` の列)、`scenarios` (§2 の形の列)、`testPaths` (実在する回帰 test の path の集合)、`trustedBaseline` (**必須**。信頼できる revision が持っていた `{ threatIds, scenarios: [{ id, regressionTest }], surfacePaths }` (`surfacePaths` は §6 の面ごとの path の一覧)。呼び出し側は検査対象の変更の外にある revision (PR の base) から取る)。省略・型の不一致は fail-close で `baseline_missing` を返し、他の検査は続ける。任意の `movedTests` (baseline の path から現在の path への対応) は、ディレクトリ再編で動いた回帰 test を同じ test と扱うための入力で、作り方は §11 に定める。省略時は空で、path の完全一致だけを認める。出力: `{ ok, findings }`。`findings` は `{ rule, subject }` の列で、rule・subject の昇順に並べる。

| rule | 条件 |
| --- | --- |
| `threat_without_scenario` | どのシナリオの `threatIds` にも入らない脅威がある (a) |
| `scenario_unknown_threat` | シナリオが存在しない脅威 ID を指す |
| `surface_uncovered` | 6 つの攻撃面のうち、シナリオが 1 件も無い面がある (b) |
| `regression_test_missing` | シナリオの `regressionTest` が `testPaths` に無い (f) |
| `baseline_missing` | `trustedBaseline` が無い、または形が不正 (fail-close) |
| `threat_removed` | baseline の脅威 ID が、現在の脅威に無い (a) |
| `scenario_removed` | baseline のシナリオ ID が、現在のシナリオに無い。同じ面に別のシナリオが残っていても止める (f) |
| `surface_path_removed` | baseline の `surfacePaths` にあった path が、現在の `surfacePaths` に無い。subject は `<面>:<path>` (§6 の一覧から path を消して再実行の要求を逃れる経路を止める) |
| `regression_test_removed` | baseline のシナリオと同じ ID のシナリオの `regressionTest` が、baseline と異なり、`movedTests` の baseline の path の移動先でもない (f)。detail に baseline の path |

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

入力: `scenarios`、`records` (lint を通った記録。`scenarioId`・`targetRevision`・`outcome` を持つ)、`resolutions` (`{ scenarioId, successRevision, mechanismRef, regressionTest }` の列)、`highImpactProduct` (boolean)、`testPaths`。出力: `{ ok, reasons }`。

記録の「新しさ」は使わない。40 桁の revision の辞書順は履歴の順と無関係で、判定に必要な祖先関係を純粋関数は持たないからである。代わりに、**`succeeded` の記録 1 件ごと**に、同じ `scenarioId` と `successRevision = targetRevision` を持つ有効な resolution を要求する。後から `blocked` の記録を足しても成功は解決済みにならず、記録の入力順にも結果が依らない。同じシナリオが別の revision で再び成功したときは、その revision の resolution が新たに要る。

- `unresolved_success`: `succeeded` の記録に、(`scenarioId`, `successRevision`) が一致する resolution が無い (c)。subject は `<scenarioId>@<targetRevision>`。
- `resolution_without_mechanism`: 一致する resolution の `mechanismRef` または `regressionTest` が空、または `regressionTest` が `testPaths` に無い (d)。subject は同じ。
- `attack_verification_missing`: `highImpactProduct` が真で、受理できる記録が 1 件も無い (AC-094 (a))。
- `record_invalid`: `scenarioId` が `scenarios` に無い、または `scenarioId`・`targetRevision`・`outcome` の型が不正な記録 (fail-close。例外を投げない)。

`ok` は `reasons` が空のときだけ真。

## 6. PR でのシナリオの再実行 (`prRerunDenial`、AC-092 (e))

入力: `changedPaths`、`rerunScenarioIds`、`scenarios`、`surfacePaths` (面ごとの path の一覧。**必須**)。`surfacePaths` の各要素は、`/` で終われば dir (その下のすべて)、それ以外は file の完全一致とする。面の防御は 1 つの file に収まらないので、シナリオの `defenseRef` だけでは変更範囲を覆えない。guard・hook・review custody・merge gate の面の `surfacePaths` が空・欠落なら `surface_paths_missing` (面名が subject) を返す (fail-close)。

変更 path が、ある面の `surfacePaths` の要素、またはその面のシナリオの `defenseRef` に当たれば、その面の全シナリオを再実行したことを要求する。再実行の ID に欠けがあれば `scenario_rerun_missing` を、欠けたシナリオ ID とともに返す。面を触らない変更では何も要求しない。登録簿は面ごとの `surfacePaths` を `src/redteam/threat-scenario-registry.ts` に持つ。`.claude/hooks/work-guard.ts` や `src/feedback/review-verdict-custody.ts` のように defenseRef に挙がらない file も、面の `surfacePaths` に入れて覆う。

## 7. L7 の検証工程の欄 (`lintAttackVerificationSection`、AC-094 (c))

入力は L7 のテスト設計または template の本文。DAST・fuzz・ペネトレーションテスト (`pentest` を含む) の 3 つの語のそれぞれが、見出しまたは表の行に現れなければ、欠けた語を `attack_verification_item_missing` として返す。template は `product/parts/templates/test-design/L7-unit-test-design.md` に「第5章 攻撃検証」を足して満たす。Pack 側の template・工程の配布は consumer 側の Issue で扱い、本 Issue は本 repo の template までを範囲とする。

## 8. 公開関数・入力・結果

- `lintThreatScenarioMap(input) => { ok, findings }` (§3。oracle `CANDIDATE-U-REDTEAM-001`〜`005`、`021`、`028`)
- `attackRecordAdmissionDenial(input) => string | undefined` (§4。oracle `CANDIDATE-U-REDTEAM-006`〜`008`)
- `lintAttackRecord(record, ctx) => { ok, findings }` (§4。oracle `CANDIDATE-U-REDTEAM-009`〜`012`)
- `evaluateRedTeamReleaseGate(input) => { ok, reasons }` (§5。oracle `CANDIDATE-U-REDTEAM-013`〜`016`)
- `prRerunDenial(input) => { ok, missing, findings }` (§6。oracle `CANDIDATE-U-REDTEAM-017`)
- `lintAttackVerificationSection(text) => { ok, missing }` (§7。oracle `CANDIDATE-U-REDTEAM-018`〜`019`)
- `evaluateRedTeamRepoGate(input) => { ok, findings }` (§11。oracle `CANDIDATE-U-REDTEAM-022`〜`023`)

契約 (pre / post / invariant): pre = 入力は型どおり (型が崩れた入力は fail-close の理由つき拒否で受ける)。post = 同じ入力から同じ結果で、入力を変更しない。invariant = file・環境変数・時刻に触れない。CI での常時実行は `CANDIDATE-U-REDTEAM-020`。

## 9. CI での常時実行

シナリオの回帰 test (`dev/tests/redteam-scenarios.test.ts`) は、登録簿の各シナリオについて、既存の防御関数 (`evaluateAgentGuard`、`reviewerAdmissionDenial`、`evaluateMergeGate` など) に合成の入力を渡し、拒否されることを確かめる。通常の Vitest の test なので、CI の harness-check が毎回実行する。

## 10. 段階と未決

段階 1 (本書): 契約の凍結。段階 2: `src/redteam/` と回帰 test。段階 3: 製品側への配布 (consumer の Issue)。記録の保管の場所は §11 のとおり `.ut-tdd/audit/redteam/` に置く。未決は無い。

## 11. 実際の merge 経路への接続 (`evaluateRedTeamRepoGate`、AC-092 (c)(d)(e) / AC-094 (a))

§3〜§6 の判定は、実際の PR の経路から呼ばれなければ gate にならない。`evaluateRedTeamRepoGate({ git, baseRef, records, resolutions, baseline })` は、repo の実体の読み取りを `git` port (`diffNames(from, to)`・`resolveCommit(ref)`・`pathExists(path)`) に閉じ込め、§3〜§6 の純粋関数を順に呼んで `findings` を合算する。`ut-tdd github guard` (CI の harness-check が全 PR で実行する) の結果へ合算し、1 件でも finding があれば guard を失敗させる。

- 登録簿と baseline の検査 (§3): `trustedBaseline` は PR の **base 側** の `dev/docs/governance/redteam-baseline.json` を `git show` で読む。base にこの file も登録簿も無い (本機構の導入 PR) ときだけ、作業 tree の file を使う。base に登録簿があって baseline が無い、または読めないときは `baseline_missing`。
- 再編で動いた回帰 test (#2868): `movedTests` に baseline の path (旧) → 移動先 (新) を入れるのは、次のすべてを満たす組だけである。(1) 新は、移動表による旧の写し (`placedAuthoringSourcePath(旧)`)。(2) 旧は head に無く、新は base に無い。(3) 両側の中身を比較の形にそろえると完全に一致する。比較の形は、相対参照 (`./`・`../` で始まる語) をその file の場所から repo の path に解決し、続けて path の語を移動表で写したものである。git の類似度は使わない。差が移動による path の書き換えだけのときに限るので、test の削除、空にした移動、assertion の stub 化、skip 化、一部の削除、参照先の差し替え、別の置き場への移動、旧 path が残る複製は、これまでどおり `regression_test_removed` になる。移動先の file が作業 tree に無ければ `regression_test_missing` である。同じ PR で test の中身も変える場合は対応にしないので、移動と内容の変更は別の PR に分ける。読み取りは既存の port の `showAtRef` を使う。§6 の再実行の要求は変えない (防御の file の変更が path の文字列の書き換えだけでも、その面の再実行が要る)。
- 成功の記録は追記だけ (削除・改変の禁止): base の `.ut-tdd/audit/redteam/records/` も同じ port で読み、base にある `outcome = succeeded` の記録は、(`scenarioId`, `targetRevision`) の同じ組が head にも `succeeded` で残らなければならない (file 名の変更は問わず、内容の組で照合する)。残らなければ、有効な resolution の有無にかかわらず `record_removed` (subject は `<scenarioId>@<targetRevision>`) とする。記録の file の削除、`blocked` への書き換え、revision の書き換えのいずれも同じ。解決済みの成功も履歴として残す。base の記録 dir を読めない (git の失敗)、または base の記録 file の JSON が不正なときは、`base_record_unreadable` (fail-close)。base に記録 dir が無ければ記録は 0 件として扱う。
- 記録の検査 (§4・§5): 記録は `.ut-tdd/audit/redteam/records/*.json`、resolution は `.ut-tdd/audit/redteam/resolutions.json`。読めない・JSON として不正・型が崩れた file は `record_file_invalid` (file 名が subject) とし、握りつぶさない。`highImpactProduct` は本 repo では偽。
- PR の再実行の検査 (§6): `changedPaths` は `diffNames(base, HEAD)`。あるシナリオを「再実行済み」とするのは、そのシナリオの受理できる記録が、解決できる commit R を `targetRevision` に持ち、かつ `diffNames(R, HEAD)` が `.ut-tdd/audit/redteam/` の外でそのシナリオの面の `surfacePaths` に当たらないときだけである (攻撃の後に防御を変えたら再実行にならない)。
- git の呼び出しが失敗したときは、例外を投げず `repo_gate_unavailable` を返して失敗にする (fail-close)。

**適用範囲 (§11 の改訂)**: 117 行目のとおり製品側 (consumer) への配布は別 Issue であり、consumer の project はまだ本機構を導入していない。したがって `ut-tdd github guard` への合算は、harness の source repository (`package.json` の `utTdd.artifactProfile` が `source`。`isHarnessSourceCheckout`) でだけ行う。それ以外の repo では gate を評価せず、guard の出力に `redteam: { ok: true, status: "not_applicable", reason }` を加える。not_applicable になるのは redteam の gate だけで、既存の guard の失敗は consumer でも保たれる (guard 自体が失敗なら exit は非 0。exit 0 になるのは guard 自体が成功のときに限る)。判定は「登録簿の file があるか」では行わない (source repo で登録簿だけを消し baseline を残しても gate は評価され、失敗する)。oracle は `CANDIDATE-U-REDTEAM-024` (consumer は not_applicable)・`CANDIDATE-U-REDTEAM-025` (source repo で登録簿と baseline を消しても失敗)・`CANDIDATE-U-REDTEAM-026` (consumer で既存 guard が失敗すれば exit は非 0、redteam は not_applicable)・`CANDIDATE-U-REDTEAM-027` (source repo で baseline を残し登録簿だけを消しても gate が評価されて失敗)。
