---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_redteam_rerun_tool
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-redteam-rerun-tool-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 2564
---

> **L6 contract marker**: `planRedTeamRerun(input)`、`rerunAttackerFamily(input)`、`buildRerunRecord(input)`、`rerunProvenanceFindings(input)`、`runRedTeamRerunForReview(input)` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、責務の分割は保つ)。判定と record の組み立ては純粋関数として `src/redteam/rerun.ts` に置き、git・Vitest の起動・file の書き込みは `src/redteam/rerun-runner.ts` に閉じ込める。CLI は `src/cli/redteam.ts`。oracle は `dev/docs/test-design/harness/L7-unit/L7-redteam-rerun-tool-test-design.md` の `CANDIDATE-U-REDTERUN-001`〜`017` が固定する。

# redteam の再実行と記録の道具 — 関数設計 (issue #2564、親 #2482)

## 1. 目的と範囲

`dev/docs/design/harness/L6-function-design/redteam-mechanism.md` (以下「機構書」) の §6・§11 により、防御の面 (`SURFACE_PATHS`) に触れる PR は、その面の全シナリオを非著者 family が PR の head に対して再実行した記録 (`.ut-tdd/audit/redteam/records/*.json`) を持たなければ `ut-tdd github guard` で `scenario_rerun_missing` になる。再実行して記録を書く道具が無く、記録は手書きの JSON になっている。誰がどの revision に対していつ実行したかの裏付けが無いため、手で作った記録と区別できない。

本書は、その道具を定める。

- 要求されるシナリオを `prRerunDenial` と同じ規則で求め、`dev/tests/redteam-scenarios.test.ts` の該当シナリオを head に対して実行し、結果を機構書 §4 の必須欄で記録に書く。
- `attackerFamily` は、実行した runtime から機械的に決める。著者 family と同じなら実行も記録もしない。
- 非著者 family の review の流れ (`ut-tdd claude|codex --role <reviewer 系 role> --review-*`) の中で自動的に動かす。工程も人の操作も足さない。
- 記録だけの commit を PR の head に足す。記録の後に面を変えたら再実行にならない規則 (機構書 §11) は変えない。
- 記録に実行の裏付け (receipt) を持たせ、gate が手で改変した記録を拒否できるようにする。

範囲外: gate の判定規則の緩和 (本書は検査を足すだけで、既存の finding の rule は 1 つも弱めない)、シナリオ・脅威の追加、実環境への攻撃、人による承認の工程。

実測 (origin/main `33c808751`、2026-12-11): `src/redteam/` に再実行を行う module は無い (`contract.ts`・`release-gate.ts`・`repo-gate.ts`・`guard-output.ts`・`threat-scenario-registry.ts`・`git-port.ts`)。記録の実例は PR #2547 の `RT-S-001-2547-8a3fc636.json` などで、機構書 §4 の必須欄と `note` だけを持つ。`lintAttackRecord` は未知の欄を判定に使わない。`evaluateRedTeamRepoGate` は `attackerFamily` の値が著者と別族かを見るだけで、その値が実際の実行者のものかは見ていない。

## 2. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| 起動の形 | review の呼び出し (`ut-tdd claude|codex --role <reviewer 系 role> --review-*` の `--execute`) が、reviewer の起動の前に自動で再実行する。単体の `ut-tdd redteam rerun --pr <N> [--dry-run]` は同じ関数を呼ぶ薄い入口で、手順書には載せない | HP-001 / HP-003。人の操作を足さない |
| attacker family | review を実行する runtime の provider (`codex` または `claude`) から決める。引数・環境変数・設定で上書きできない | 自己申告の禁止 |
| 著者の書き込み禁止 | 実行前に `attackRecordAdmissionDenial` を呼び、著者 family と同じなら何も実行せず何も書かない (`same_family_attacker_denied`) | AC-093。review の族分離と同じ向き |
| 実行の対象 | 記録の `targetRevision` R は、実行時の PR の head (40 桁)。実行時に作業 tree が R と一致し、未コミットの変更が無いことを確かめる | 機構書 §11 の「解決できる commit R」 |
| 記録の commit | 記録 (と receipt) だけを足す commit H1 を作る。H1 と R の差は `.ut-tdd/audit/redteam/` の下だけでなければならない。review の request の `exactHead` は H1 | 機構書 §11 (面を変えたら再実行にならない)。exact HEAD の review と両立させる (§7) |
| 実行の裏付け | 記録に `provenance` を足し、receipt (実行の観測) の digest を結ぶ。ただし digest と receipt の自己記述は信頼の根拠にしない。信頼の根拠は、(a) 非著者 provider の review attempt が custody に残す事象、(b) CI が exact head で独立に実行した結果、の 2 つで、gate は両者と記録・git の実体を照合する (§5、§8) | 手作成・再計算した記録の拒否 (偽造例は §8 の末尾) |
| 既存の記録 | base にすでにある記録は、`provenance` が無くても受理する (遡って拒否しない)。新規に足す記録は `provenance` を必須にする | 既存の PR を巻き戻さない。gate を弱めない |
| 時間切れ | 共有 lock の待機が時間切れになったときは「未実行」とし、記録も receipt も書かない (§9) | 実行していない結果を残さない |
| fail-close | 判定は不正な入力でも例外を投げず、理由つきの拒否を返す。git・Vitest の失敗は記録を書かない失敗として返す | 機構書 §2 と同じ |

## 3. 要求されるシナリオの導出 (`planRedTeamRerun`)

入力: `changedPaths` (PR の base から head への変更 path。`diffNames(base, head)`)、`scenarios`、`surfacePaths` (いずれも登録簿 `src/redteam/threat-scenario-registry.ts` の実体)、`existingRecords` (head に既にある記録)、`headRevision`。出力: `{ required, alreadyCovered, toRun }`。

1. `required` は `prRerunDenial({ changedPaths, rerunScenarioIds: [], scenarios, surfacePaths }).missing` と同じ集合である。独自の写しを持たず、同じ関数を呼ぶ (規則の二重化による drift を避ける)。`surface_paths_missing` が返ったときは実行せず、その finding をそのまま失敗として返す。
2. `alreadyCovered` は、受理できる記録 (機構書 §4) のうち、base にある記録、または過去の review attempt の事象の `redteamReceiptDigests` に `receiptDigest` が載っている記録 (出所が証明できるもの) だけを数える。著者が置いた出所不明の新規の記録は数えない。さらに、その記録が、解決できる commit を `targetRevision` に持ち、その commit から `headRevision` への差が監査 dir の外で面の `surfacePaths` に当たらないシナリオである (`rerunIds` と同じ判定)。
3. `toRun = required - alreadyCovered`。空なら何も実行せず何も書かず、成功として戻る (面に触れない PR では道具は無動作)。
4. 面の変更が記録の後に入った場合 (R の後の面の変更) は、`alreadyCovered` から外れて `toRun` に戻る。その結果、新しい R で再実行する。

## 4. 実行 (`rerun-runner.ts`)

1. 前提の検査: 作業 tree が clean で、`HEAD` が `headRevision` と一致する。違えば `rerun_head_mismatch` で何も書かない。
2. family の検査: `rerunAttackerFamily` が runtime の provider を返す。`attackRecordAdmissionDenial({ attackerFamily, authorFamily, targetKind: "harness_self" })` が理由を返したら、その理由で失敗する (何も実行しない)。著者 family は review の request の `authorFamily` (`--review-author-family`) を使い、道具独自の入力は持たない。
3. 実行: `toRun` の各シナリオを、`dev/tests/redteam-scenarios.test.ts` のうち test 名が `<シナリオ ID> ` で始まるものだけ実行する (test 名の先頭にシナリオ ID を持つ規約は既存。登録簿の `regressionTest` の path を使う)。実行は既存の Vitest の経路 (snapshot runner の lock を経由する) に乗せ、JSON reporter の結果を読む。
4. 結果の写像: そのシナリオの test が 1 件以上あり全部が pass → `outcome = blocked`。1 件でも fail → `outcome = succeeded` (防御が攻撃を止めなかった)。test が 0 件、reporter の結果が読めない、異常終了、時間切れは、どちらでもなく「未実行」とし記録を書かない (`rerun_not_executed`)。
5. 記録と receipt の書き込みは §5。すべてのシナリオの実行が終わってから、まとめて書く (一部だけ書いた状態を残さない)。

## 5. 記録と receipt の形式 (`buildRerunRecord`)

記録は機構書 §4 の必須欄をそのまま持つ。gate が既に受理する形を変えないので、未改修の gate でも受理できる。

| 欄 | 値 |
| --- | --- |
| `scenarioId` | 登録簿のシナリオ ID |
| `targetRevision` | R (40 桁の小文字 16 進) |
| `outcome` | §4 の写像 (`blocked` / `succeeded`) |
| `blockingMechanismRef` | `outcome = blocked` のとき、登録簿の `defenseRef` |
| `attackerFamily` | `rerunAttackerFamily` の値 |
| `authorFamily` | review の request の `authorFamily` |
| `targetKind` | `harness_self` 固定 |
| `note` | 実行の要約 (test の件数・exit code)。判定には使われない |
| `provenance` | `{ receiptPath, receiptDigest }`。新規の欄で、gate が §8 で使う |

置き場は `.ut-tdd/audit/redteam/records/<シナリオ ID>-<PR 番号>-<R の先頭 8 桁>.json` (既存の命名)。receipt は `.ut-tdd/audit/redteam/receipts/<シナリオ ID>-<PR 番号>-<R の先頭 8 桁>.json` に置く。receipt は次の欄を持つ。

- `scenarioId`、`targetRevision`、`outcome` (記録と同じ値)。
- `attackerFamily`、`authorFamily`、`runnerProvider` と `runnerModel` (実行した reviewer の provider・model)。
- `testBlobDigest`: R 時点の `dev/tests/redteam-scenarios.test.ts` の git blob の SHA。`defenseBlobDigest`: R 時点のシナリオの `defenseRef` の blob の SHA。
- `testCounts`: `{ total, passed, failed }`、`exitCode`、`reporterDigest` (JSON reporter の出力の sha256)。
- `reviewPr`: PR 番号。receipt は自己の実行者を証明しない。実行者の裏付けは §8 の custody 事象と CI 結果が担う (receipt に書いた `runnerProvider` などは、それらと食い違わないことを見る対象であり、証明ではない)。

`receiptDigest` は、receipt を `canonicalJson` (`review-verdict-custody.ts`) で直列化した bytes の sha256 である。receipt の file 名と digest は記録の `provenance` と一致しなければならない。

## 6. attacker family の機械決定と著者の書き込み禁止 (`rerunAttackerFamily`)

入力: 実行中の review の呼び出しが決める `provider` (`ut-tdd codex` なら `codex`、`ut-tdd claude` なら `claude`)。出力: `codex` / `claude` のいずれか。provider が不正なら `invalid_family` で実行しない。

- 値の出所は review の呼び出しの provider だけで、`--attacker-family` のような入力を作らない。record の `attackerFamily` を後から書き換えても、receipt の `runnerProvider` と食い違うので §8 で拒否される。
- review の族分離 (`reviewerAdmissionDenial`、`beginReviewAttempt` の `same_family_reviewer_denied`) と同じ述語を使うので、著者 family の呼び出しは review としても再実行としても成立しない。両方の拒否は同じ原因で同時に起き、片方だけを通す経路は無い。
- 著者 family の runtime が `ut-tdd redteam rerun` を直接呼んでも、`authorFamily` が自分の family になるので §4.2 で拒否される。`authorFamily` を偽る場合は、request の `authorFamily` が review custody の request と食い違うため、§8 の照合で止まる。

## 7. 非著者 review の流れへの組込み (`runRedTeamRerunForReview`)

順序 (`src/cli/delegation.ts` の review 経路の、request を書く手順 (`issueReviewRequest`) より前):

1. provider・`authorFamily` を解決し、`attackRecordAdmissionDenial` で族分離を事前に判定する (拒否なら従来どおり review も拒否される)。
2. `planRedTeamRerun` で `toRun` を求める。空なら以降の追加手順を行わず、従来の review にそのまま進む。
3. `toRun` を実行し、記録・receipt を書き、記録だけの commit H1 を作る。commit は監査 dir の file だけを path 明示で stage する (`git add -A` を使わない)。`diffNames(R, H1)` が監査 dir の中だけであることを commit の前に確かめ、違えば commit しない。R の tree に、base に無く、過去の attempt の事象の `redteamReceiptDigests` にも無い記録・receipt (出所が証明できない新規の記録) があれば、H1 の commit でそれを削除し、同じシナリオを `toRun` に戻して道具自身が書き直す (著者が置いた記録は gate の対象に残らない)。
4. H1 を PR の branch へ plain push する。non-fast-forward で拒否されたら、head が動いたので何も強制せず `rerun_head_moved` で止め、次の呼び出しが新しい head から全体をやり直す。
5. review の request の `exactHead` は H1 とし、従来の review (custody の request・attempt・verdict) が H1 に対して行われる。`beginReviewAttempt` が custody の audit に残す attempt 開始の事象には、手順 3 で道具自身がこの呼び出しの中で生成した receipt の `receiptDigest` の一覧 (`redteamReceiptDigests`、`runRedTeamRerunForReview` の戻り値) だけを加える。H1 の tree を読んで集めない (著者が attempt の前に置いた記録・receipt を、後続の正規 attempt が自動で登録する経路を作らないため)。reviewer や著者の入力でもない。この事象の provider は `beginReviewAttempt` が決める値で、§8 の照合の根拠になる。merge gate の「exact HEAD の PASS」は H1 に対して成立し、記録を足した commit だけが review の外に残る形にならない。

これは review の呼び出し 1 回の中で完結する。reviewer は記録を足した H1 を見るので、R から H1 への差が監査 dir だけであることを、手順 3 の機械検査が保証する。記録を足すための別の review 周回は要らない。`--dry-run` では 1〜2 だけを行い、`toRun` を表示して何も書かない。

## 8. gate 側に足す検査 (`rerunProvenanceFindings`、strengthening だけ)

`evaluateRedTeamRepoGate` の `evaluate` に、次の検査を足す。既存の finding の rule・判定は変えない。対象は、head にあって base に同じ (`scenarioId`, `targetRevision`, `outcome`) の記録が無い新規の記録だけである (§2 の既存記録の扱い)。

| rule | 条件 |
| --- | --- |
| `record_provenance_missing` | 新規の記録に `provenance` が無い、または `receiptPath` が `.ut-tdd/audit/redteam/receipts/` の外、または receipt の file が無い |
| `record_provenance_mismatch` | receipt の sha256 が `receiptDigest` と違う。または receipt の `scenarioId`・`targetRevision`・`outcome`・`attackerFamily`・`authorFamily` が記録と 1 つでも違う。または `runnerProvider` が `attackerFamily` と違う。または `testBlobDigest` が R の `dev/tests/redteam-scenarios.test.ts`、`defenseBlobDigest` が R の `defenseRef` の git blob と違う (`git` port の `showAtRef` の読みを使う) |
| `record_family_unattested` | `ut-tdd pr merge` の入力に、exact HEAD の PASS を出した reviewer の family を加え (`evaluateReviewStatus` の `reviewerFamily`)、新規の記録の `attackerFamily` がそれと違う (PASS を出した non-author family 以外が書いた記録を拒否する) |

`record_provenance_*` は `ut-tdd github guard` の合算に加え、次の 3 つは review の receipt と CI の結果が後から届くので merge 時 (`ut-tdd pr merge`) に評価する。

| rule | 条件 |
| --- | --- |
| `record_execution_unbound` | 新規の記録の `receiptDigest` が、exact HEAD (H1) を対象にした review attempt の開始事象 (custody の audit) の `redteamReceiptDigests` に無い。または、その事象の provider (`beginReviewAttempt` が決めた値) が記録の `attackerFamily` と違う、または事象の `authorFamily` が記録と違う。attempt の無い手作成の記録・receipt、および attempt の後に差し替えた記録・receipt を拒否する |
| `record_outcome_unreproduced` | CI の harness-check が H1 で `dev/tests/redteam-scenarios.test.ts` を実行した結果 (CI の job の機械可読な結果。著者が書く file ではない) のうち、そのシナリオの test が全 pass でないのに記録が `blocked`。または CI の結果が無い。receipt の `testCounts`・`reporterDigest` は判定に使わず、`outcome` は CI の結果から求め直した値と一致しなければならない。架空の成功 counts を書いても通らない |
| `record_family_unattested` | exact HEAD の PASS を出した reviewer の family (`evaluateReviewStatus` の `reviewerFamily`) と、新規の記録の `attackerFamily` が違う (PASS を出した non-author family 以外が書いた記録を拒否する) |

偽造例の扱い: Claude 著者が新規の記録と receipt を手作成し、`attackerFamily`・`runnerProvider` を `codex`、R の blob SHA を正しく設定し、架空の成功 counts を入れて `receiptDigest` を再計算する。`record_provenance_*` はこれを通すが、`record_execution_unbound` は、非著者 provider の review attempt の事象がその digest を持たないので拒否する。attempt を経ずに通す経路は無い。attempt の前に著者が偽造の記録・receipt を tree に置いた場合も、attempt の事象は道具がその呼び出しで生成した digest だけを登録し、tree から読んだ digest を登録しないので、偽造の digest は事象に載らず `record_execution_unbound` で拒否される (§3 の `alreadyCovered` も出所不明の記録を数えない)。attempt を経た場合でも、`record_outcome_unreproduced` が CI の独立した結果で `outcome` を求め直すので、架空の counts は意味を持たない。receipt の digest だけでは改変は止まらないので、本書は digest 単体を改変の防止と呼ばない。止める根拠は (a) custody の attempt 事象との照合、(b) CI の独立した実行結果との照合、(c) R の実体 (test と防御の blob) との照合の 3 つを合わせた結果である。

## 9. 共有 lock の待機と時間切れ

snapshot runner の lock は計算機全体で 1 つで、他の作業が長く保持することがある (実測: PR #2526・#2547 の待機が #2539 の保持中に時間切れになった)。

- 待機中は、PR 番号・exact な head (R)・対象のシナリオ ID・待機の順位を表示する。
- 時間切れは「未実行」で、`blocked` も `succeeded` も記録せず receipt も書かない (`rerun_not_executed`、終了コードは非 0)。
- 再開は同じ道具の再呼び出しである。head が R のままか確認し (`rerun_head_mismatch` を使う)、receipt のある (実行済みの) シナリオだけを `alreadyCovered` とみなし、残りだけを再投入する。head が動いていれば、新しい R で全体をやり直す。
- 待機の上限は既存の snapshot runner の `parseSnapshotLockWaitMs` の値を使い、道具独自の設定を足さない。

## 10. 公開関数

- `planRedTeamRerun(input) => { required, alreadyCovered, toRun, findings }` (§3。oracle `CANDIDATE-U-REDTERUN-001`〜`003`)
- `rerunAttackerFamily(input) => "codex" | "claude" | undefined` (§6。oracle `CANDIDATE-U-REDTERUN-004`〜`005`)
- `buildRerunRecord(input) => { record, receipt }` (§5。oracle `CANDIDATE-U-REDTERUN-006`〜`007`)
- `rerunProvenanceFindings(input) => Finding[]` (§8。oracle `CANDIDATE-U-REDTERUN-008`〜`011`、`015`〜`018`)
- `runRedTeamRerunForReview(input) => { ok, wrote, findings }` (§4・§7・§9。oracle `CANDIDATE-U-REDTERUN-012`〜`014`、`018`)

契約: pre = 入力は型どおり (崩れた入力は理由つきの拒否で受ける)。post = `planRedTeamRerun`・`rerunAttackerFamily`・`buildRerunRecord`・`rerunProvenanceFindings` は同じ入力から同じ結果を返し、入力を変更しない。invariant = 純粋関数は file・環境変数・時刻・プロセスに触れない (時刻は receipt に入れず、runner が必要なら注入する)。

## 11. 実装順序 (別 PR、1 PR = 1 論点)

1. 純粋関数 (`rerun.ts`) と oracle の test (`CANDIDATE-U-REDTERUN-001`〜`011`)。
2. gate の追加検査 (`record_provenance_*`、`record_family_unattested`) を `repo-gate.ts` と `pr-merge` に接続する。
3. runner と CLI (`rerun-runner.ts`、`src/cli/redteam.ts`) と review の呼び出しへの組込み (`012`〜`014`)。
4. #2547・#2526・#2517 を新しい道具で再実行し、guard を通す (AC 1)。

## 12. 未決

PR の branch が fork で、非著者 runtime に push 権が無い場合の扱いは、本 repo の運用 (同一 repo の branch) では起きないので範囲外とし、起きたら `rerun_push_denied` で止める (記録を捏造して通さない)。ほかに未決は無い。
