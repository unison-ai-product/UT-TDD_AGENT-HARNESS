---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_ci_job_split
pair_artifact: docs/test-design/harness/L7-ci-job-split-test-design.md
parent_doc: docs/design/harness/L5-detailed-design/internal-processing.md
issue: 1981
revised_issue: 2072
created: 2026-11-25
---

> **L6 contract marker**: 本書は CI workflow の構造の契約であり、新しい実装関数を持たない。判定は、workflow YAML から取り出した実行計画 `extractExecutionPlan(workflow, lane, event) => CheckEntry[]` と、固定した manifest `tests/fixtures/ci/harness-check-contract.json` の比較で行う。pre: workflow は `.github/workflows/harness-check.yml`。post: 計画が manifest と集合で一致する (欠落・重複・条件の反転・環境の差はすべて不一致)。oracle は `docs/test-design/harness/L7-ci-job-split-test-design.md` の `U-CISPLIT-001`〜`012` が固定する。新しい管理機構は足さない (ADR-001 決定 4)。
>
> **改訂 (2026-11-30、#2072、UTV4-FR-064 / AC-077)**: §9 以降で、単位の選択実行の契約を足す。足す関数は 2 つで、`deriveUnitSelection` (影響導出、§11) と `admitUnitRun` (単位の結果の受け入れ、§13) である。どちらも純関数であり、入出力は §11・§13 が定める。選択は shadow mode (選択案を計算して記録するだけで、実行する単位は常に全単位) であり、実際に単位を省く有効化は後の版である (§14)。軽量単位の失敗で重い単位を止める規則 (§10.1) も足す。oracle は `CANDIDATE-U-CISPLIT-013`〜`023` (正式 ID への昇格は Red PR)。

# harness-check の Linux job を責務ごとに分ける - 機能設計 (Issue #1981)

## 1. 目的と範囲

`.github/workflows/harness-check.yml` の job `harness-check-linux` は、19 個の step を 1 つの job に持つ。PR の作法、静的検査、統治、回帰が 1 本の列に並び、vitest (約 461 秒) が終わるまで他の検査の結果が見えない。1 つの種類の失敗が出ても、job 名からは何が落ちたか分からない。

この Issue の効果は速さではない。実測 (control、2026-11-25、main の成功 run 5 本の中央値) では、律速は Windows の shard 3/3 (772 秒) であり、Linux を分けても全体の所要時間は変わらない。効果は次の 2 つである。

- vitest 以外の検査 (約 45 秒ぶん) の結果が、回帰の 8〜12 分を待たずに 1 分ほどで出る。
- 失敗が責務ごとの job 名で分かり、1 回の run で複数の種類の失敗が同時に見える。

範囲外 (§8) を除き、本書は job の分け方と、分けても検査の集合が変わらないことの確かめ方だけを定める。

既存の設計文書に、CI workflow の job 構造を持つものは無い (実測: `docs/design/` の `harness-check` を含む文書を確認した。`github-ci-node-version-file.md` は Node の版の参照だけを、`L7-windows-ci-single-snapshot-test-design.md` は Windows の回帰の 1 回実行だけを持つ)。そのため本書を新設する。

## 2. 分けた後の job

| job ID | 責務 | 実行する lane |
|---|---|---|
| `classify` | 変更ファイルを分類し lane を 1 回だけ決める。lane 証跡 (linux 脚) を書く | 常に実行 |
| `harness-check-pr-discipline` | PR の作法 (oracle baseline ratchet、branch-type guard、design-protection、privacy scan) | 常に実行 |
| `harness-check-static` | 静的検査 (typecheck、lint、doc lane checks、doc lane source doctor、audit quality) | 常に実行 (step 単位で lane を見る) |
| `harness-check-linux` | Linux の回帰 (db rebuild、doctor、vitest 全回帰、job summary) | 常に実行 (step 単位で lane を見る。doc lane でも skip しない) |
| `harness-check-windows` | Windows の回帰。**変更しない** | 常に実行 (step 単位で lane を見る) |
| `node-generation-linux` / `node-generation-windows` | Node generation。**変更しない** | 常に実行 |
| `harness-check` | 集約。必須 check 名は変えない (§5) | 常に実行 (`if: always()`) |

`harness-check-linux` の名前は回帰 job が引き継ぐ。名前を残す理由は、`src/lint/github-ci-policy.ts` の `HARNESS_LEGS` と aggregate の期待が、この名前を既に参照しているためである。

Linux の job は `classify` / `harness-check-pr-discipline` / `harness-check-static` / `harness-check-linux` の 4 つである。「統治」を独立の job にしない (#1981 の決定。`doctor` が回帰の job に残るため、統治の job に入る検査が無くなる)。`classify` 以外の 3 つは、すべて `needs: [classify]` を持つ。互いには `needs` を持たず、並列に走る。

要件 UTV4-FR-064 の「単位」は、本書では `harness-check-pr-discipline`・`harness-check-static`・`harness-check-linux`・`harness-check-windows`・`node-generation-linux`・`node-generation-windows` の 6 つの job を指す。`classify` は単位を選ぶ前段、`harness-check` は単位の結果を束ねる集約であり、どちらも単位ではない (受入 UTV4-AC-077 の (f) は §5 の集約が受ける)。

## 3. 現行 step から job への対応

現行の `harness-check-linux` の step は 19 個である。次の表は各 step を **ちょうど 1 回** 配置する (準備の 3 step だけは、方針により各 job に複製し、まとめない。§8)。`if` 欄は現行 YAML の値を原文のまま写している。`-` は `if` が無いことを表す。

| # | 現行の step 名 | 現行の `if` | 配置先 |
|---|---|---|---|
| 1 | `checkout` | - | 全 Linux job に複製 |
| 2 | `setup node (harness 実行系の正式 runtime、PLAN-L7-462 step 2)` | - | 全 Linux job に複製 |
| 3 | `install deps (frozen)` | - | 全 Linux job に複製 |
| 4 | `oracle baseline ratchet (required on every PR)` | `${{ github.event_name == 'pull_request' }}` | `harness-check-pr-discipline` |
| 5 | `classify changed files (doc lane vs full, fail-close)` | - | `classify` |
| 6 | `write harness lane evidence` | - | `classify` (§4.3) |
| 7 | `upload harness lane evidence` | - | `classify` (§4.3) |
| 8 | `branch-type guard (commitlint / poc / hotfix)` | - | `harness-check-pr-discipline` |
| 9 | `design-protection (実装 PR の設計書書き換え拒否、fail-close)` | `${{ github.event_name == 'pull_request' }}` | `harness-check-pr-discipline` |
| 10 | `privacy scan (email の形、fail-close)` | - | `harness-check-pr-discipline` (#1981 の決定。PR の内容が規則に合うかの検査で、ratchet・branch-type・design-protection と同じ性質) |
| 11 | `typecheck (tsc --noEmit)` | `${{ steps.classify.outputs.lane == 'full' }}` | `harness-check-static` |
| 12 | `db rebuild (deterministic projection)` | `${{ steps.classify.outputs.lane == 'full' }}` | `harness-check-linux` |
| 13 | `doctor (governance hard gates)` | `${{ steps.classify.outputs.lane == 'full' }}` | `harness-check-linux` (#1981 の決定) |
| 14 | `test — 全回帰 (vitest run)` | `${{ steps.classify.outputs.lane == 'full' }}` | `harness-check-linux` |
| 15 | `doc lane checks (readability / rule-drift)` | `${{ steps.classify.outputs.lane == 'doc' }}` | `harness-check-static` |
| 16 | `doc lane source doctor` | `${{ steps.classify.outputs.lane == 'doc' }}` | `harness-check-static` |
| 17 | `lint (biome)` | - | `harness-check-static` |
| 18 | `audit quality (gate findings)` | `${{ steps.classify.outputs.lane == 'full' }}` | `harness-check-static` |
| 19 | `job summary (UT-TDD projection)` | `${{ always() }}` | `harness-check-linux` (#1981 の決定。doc lane でも job を skip しない) |

分けた後の `if` の書き換えは次のとおりである。lane の参照は `steps.classify.outputs.lane` から `needs.classify.outputs.lane` へ変わる。意味は変えない。`github.event_name == 'pull_request'` と `always()` は変えない。`harness-check-linux` の job 自体は lane で skip しない (doc lane でも実行する)。full 専用の step (12〜14) は、現行と同じ step の `if` で飛ばす。`job summary` は `if: always()` のまま doc lane でも走る。job ごと skip すると、走る検査の集合が変わるためである (#1981 の決定)。step の `if` の意味は manifest が比べる (§6)。

**3.1 step 間のファイルと状態の受け渡し (現行 YAML から洗い出した)**

| 生産する step | 消費する step | 受け渡しの中身 | 扱い |
|---|---|---|---|
| 13 `doctor` | 14 `test` | `${{ runner.temp }}/ut-tdd-doctor-result.json` (`UT_TDD_DOCTOR_RESULT_FILE`)。vitest の fence が doctor を二重実行せず消費する (PLAN-L7-461)。消費は宣言済みの surface が完全一致のときだけで、一致しなければ vitest が従来どおり自走する | 同じ job (`harness-check-linux`) に置く (#1981 の決定) |
| 12 `db rebuild` | 13 `doctor`、14 `test`、19 `job summary` | `.ut-tdd/harness.db` の projection。`job summary` は `openHarnessDb` で読む (`src/github/job-summary.ts`) | 同じ job に置く |
| 5 `classify` | 6、11〜16、18 | step output `lane` | job の outputs へ出し、`needs` で配る (§4) |
| 6 `write harness lane evidence` | 7 `upload harness lane evidence` | `${{ runner.temp }}/lane-evidence.json` と step output `leg` | 同じ job (`classify`) に置く |
| 8 `branch-type guard` | (同じ step 内) | `.ut-tdd-pr-body.txt` | step 内で完結する。分離の影響なし |

`audit quality` (18) は `src/audit/quality.ts` がファイルだけを読むので、`db rebuild` に依らない (実測)。そのため `harness-check-static` に置ける。

## 4. lane の値

### 4.1 決め方

`classify` job は、現行の step 5 と同じコマンド (`node src/cli.ts github classify-changes ... --github-output "$GITHUB_OUTPUT"`) を 1 回だけ実行し、step output `lane` を **job の outputs** `lane` として出す。

他の Linux job は `needs: [classify]` を持ち、`needs.classify.outputs.lane` を読む。各 job が自分で分類し直さない。

### 4.2 読み方 (fail-close)

lane の値は `full` と `doc` の 2 値だけである。次の場合は、暗黙に `full` へも `doc` へも読み替えない。

- `classify` が `success` でない (`failure` / `cancelled` / `skipped`)。
- `lane` が空である。
- `lane` が `full` でも `doc` でもない。

この 3 つは、job の `if` では「どちらでもない」として扱い、**集約 job で必ず失敗させる** (§5)。個々の job の `if` は `== 'full'` と `== 'doc'` の等値比較だけを使い、`!= 'doc'` のような否定で `full` を導かない (導くと、空や未知の値が `full` に読み替わる)。

### 4.3 lane 証跡

step 6 と 7 (lane 証跡の書き出しと upload) は `lane` の値を使うので、`classify` job に置く。artifact 名 `harness-lane-linux-attempt-<run_attempt>` と中身 (`leg: linux`) は変えない。集約 job の `scripts/windows-ci-shard-aggregate.mjs` は `REQUIRED_LEGS` に `linux` を要求し、`harness-lane-<leg>-attempt-<N>` の形の artifact を読むので、名前と leg が変わらなければ集約側の admission は変えずに済む (実測: 同 script と `src/lint/windows-ci-shard-admission.ts` の `LANE_LEGS`)。

Windows の回帰 job は現状のまま、自分で `classify` する (job 間で output を共有しない現行方針を変えない)。Windows を `needs.classify` へ寄せるかどうかは本書の範囲外であり、決めない (#1981 の決定: 変えない。非目標)。

## 5. 集約 job の判定

集約 job `harness-check` は、必須 status check の名前 `harness-check` のまま変えない。branch protection は変更しない。`if: always()` を保ち、`needs` に `classify` と、§2 の全 job を持つ。

判定は次の 3 段で、すべてを満たしたときだけ成功する。1 つでも外れたら失敗する。

1. `needs.classify.result` が `success` で、`needs.classify.outputs.lane` が `full` か `doc` のどちらかである (§4.2)。
2. lane に対応する §5.1 の表のとおり、**各 job の `result` が期待値と完全に一致する**。「`success` か `skipped` なら通す」という緩い判定にしない。期待は全 job が `success` だけであり、`skipped` を期待値に持たない。どの job でも `skipped` を見たら失敗する (§5.1)。
3. `failure` と `cancelled` は、期待が何であっても失敗とする。

現行の集約 job の後続 step (`admit exact Node generation run`、Windows の lane 証跡と shard 証跡の admission) は変えない。

**5.1 lane ごとの期待結果**

| job | lane = `full` | lane = `doc` |
|---|---|---|
| `classify` | `success` | `success` |
| `harness-check-pr-discipline` | `success` | `success` |
| `harness-check-static` | `success` | `success` |
| `harness-check-linux` (回帰) | `success` | `success` |
| `harness-check-windows` (3 shard の matrix 全体) | `success` | `success` |
| `node-generation-linux` | `success` | `success` |
| `node-generation-windows` | `success` | `success` |

どちらの lane でも期待は全 job が `success` である (#1981 の決定)。doc lane でも、`harness-check-static` と `harness-check-linux` は job として実行され、full 専用の step (typecheck、audit quality、db rebuild、doctor、vitest) だけが step の `if` で skip される。`job summary` は `if: always()` で doc lane でも走る。集約は `skipped` を期待値に持たず、どの job でも `skipped` を見たら失敗にする。

## 6. 検査の契約 manifest

分けても「何を検査するか」が変わらないことを、機械で確かめる。確かめる対象は、job の置き場ではなく、**lane と event ごとに実行される検査の集合** である。

### 6.1 置き場と固定の仕方

- 置き場: `tests/fixtures/ci/harness-check-contract.json` (1 ファイル)。
- 固定の元: **分割前の** `harness-check.yml` (本書の起草時点の main `21bbe1643`、485 行)。Red PR で、現行 YAML から取り出した計画と manifest が一致することをテストで示してから (現行で緑)、分割後の構造を求めるテストを足す。
- manifest を **分割後の YAML から生成しない**。生成すると、欠落も重複も manifest に取り込まれ、比べる意味が無くなる。manifest の更新は、検査を意図して足す・外す PR で、設計文書の改訂と一緒に人が書く。

### 6.2 形

manifest は、検査 1 件を 1 つのエントリとする配列を、`lane` (`full` / `doc`) と `event` (`pull_request` / `push`) の組ごとに持つ。エントリの欄は次の 6 つである。

| 欄 | 内容 |
|---|---|
| `check_id` | 検査の識別子。小文字 ASCII の kebab-case。現行の step 名から 1 対 1 に付ける (例: `oracle-baseline-ratchet`、`doctor-full`、`vitest-full`) |
| `command` | 実行するコマンドと引数。`run` の本文 (複数行はそのまま)、または `uses` と `with` |
| `condition` | その lane・event で実行されるかどうか。step の `if` と job の `if` を、lane と event を代入して評価した結果 (実行する / しない) |
| `env` | step の `env` のキーと値の式 (`${{ ... }}` は式のまま) |
| `shell` | 明示された shell。無ければ空 |
| `continue_on_error` | step の `continue-on-error` の値。YAML に無ければ `false`。現行の `harness-check.yml` には `continue-on-error` を持つ step が 1 つも無い (実測: `grep` で 0 件) ので、固定する値は全エントリで `false` である |

準備の 3 step (`checkout`、`setup node`、`install deps`) は manifest に入れない (§8)。

### 6.3 比較

テストは、分割後の workflow から、lane と event の組ごとに「実行される step」を取り出す。取り出しは job の `if` と step の `if` を評価し、`needs` で渡る lane の値を代入する。取り出した計画を、manifest の同じ組と **集合として** 比べる。

- manifest にあって計画に無い検査 (欠落) は不一致である。
- 計画にあって manifest に無い検査は不一致である。
- 同じ `check_id` が計画に 2 回以上現れる (重複) は不一致である。
- `check_id` が同じでも、`command`・`condition`・`env`・`shell`・`continue_on_error` のどれかが違えば不一致である。lint などが失敗しても job を成功させる `continue-on-error: true` の追加は、検査を弱める変更なので、この欄で不一致になる。
- job の `continue-on-error`: 分割後の workflow のどの job も、`continue-on-error` を持たないか `false` でなければならない (job の `continue-on-error: true` は、step が失敗しても job を成功させる)。manifest を比べるテストが、同じ parse 結果の job のキーを読んで確かめる。集約 job の `result` の照合 (§5) だけでは、job 内で失敗が隠されるので防げない。
- 実行される job の置き場 (どの job に属すか) は比べない。置き場は §3 の表と §5.1 の表で別に確かめる。

## 7. 既存の参照の追従 (Green PR で扱う)

次の既存の参照は、分割で `harness-check-linux` の step の列が変わるため、Green PR で同時に追従させる。本書では中身を変えない。

- `src/lint/github-ci-policy.ts` の `RUNTIME_STEP_MANIFESTS["harness-check-linux"]`、`LANE_SKIPPABLE_FULL_ONLY_STEP_MATCHERS`、`checkLaneSkipSafety` が持つ、`harness-check-linux` の step の完全一致と lane の skip の許可表。新しい job 構成に合わせて、job ごとの期待 step へ分ける。
- `tests/design-protection-repository-contract.test.ts` と `tests/github-ci-node-version-file.test.ts` が `jobs["harness-check-linux"].steps` を直接読む箇所。step の置き場が変わる。
- `harness-check.yml` の冒頭コメント (lane の allowlist の記述) は `tests/change-lane.test.ts` が parse して `DOC_LANE_PREFIXES` と照合する。コメントの該当部分は、分割後も残す。

どの参照をどう直すかの詳細は、Red PR と Green PR で決める。この項は、見落としを防ぐための一覧である。

## 8. 範囲外

- 検査の追加・削除・弱体化はしない。検査の集合は分割の前後で同じである (§6 が確かめる)。
- 準備の step (`checkout`、`setup node`、`npm ci`) を 1 か所にまとめない。composite action や reusable workflow は使わない (advisor 相談の採用結果。準備は 1 job あたり約 7 秒で、まとめても得が小さい。reusable workflow は job の境界・権限・outputs まで変える)。分割後は各 Linux job が同じ 3 step を持つ。
- Windows の shard の偏り (shard 3/3 が 1/3・2/3 より約 2〜3 分長い) の解消と、timeout の設定は #1673 と #1956 が持つ。
- oracle baseline ratchet の shell (約 90 行) を `scripts/` の薄い入口へ出す整理は、#1981 の別 PR で行う。整理の PR は、manifest の `command` の記述を同じ PR で更新して比較を通す。
- branch protection の設定変更。必須 check 名は `harness-check` のままである。
- 実装 (job の分割) は Green PR で行う。本書は契約だけである。
- 選択の有効化 (実際に単位を省く変更) は §14。

## 9. 受入 UTV4-AC-077 (a)〜(j) の置き場 (#2072)

要件 UTV4-FR-064 の受入 UTV4-AC-077 の 10 条件を、本書の節と oracle に 1 対 1 で置く。(f) は #1981 で凍結済みで、変更しない。

| AC-077 | 条件の要旨 | 期待 | 置き場 | oracle |
|---|---|---|---|---|
| (a) | 差分から影響するテストと AT を出す | 影響しないと判断した根拠も出る。グラフは HEAD から計算し直す | §11 | `CANDIDATE-U-CISPLIT-014` |
| (b) | 宣言されていない依存がある | 影響ありとして扱う | §11.3 | `CANDIDATE-U-CISPLIT-015` |
| (c) | 全回帰との一致を示さずに検査を省く | deny する | §12、§13 | `CANDIDATE-U-CISPLIT-016` |
| (d) | stable へ昇格する | 全受入が走る | §11.4 | `CANDIDATE-U-CISPLIT-017` |
| (e) | 一致が示された後、文書だけの変更で、関係しない単位が回る | 回らない | §11.5 | `CANDIDATE-U-CISPLIT-018` |
| (f) | 単位を選べない変更が、一部の単位だけで merge できる | 全単位を要求する | §5 (既存) | `U-CISPLIT-006` |
| (g) | main への merge 後、またはリリースの前に、一部の単位だけを回す | 全単位が回る。一部だけなら deny する | §10、§13 | `CANDIDATE-U-CISPLIT-019` |
| (h) | 別 HEAD の単位結果で merge 判定をする | deny する | §13 | `CANDIDATE-U-CISPLIT-020` |
| (i) | 単位に分けた後のテストの件数が、分ける前より少ない | fail-close する | §13 | `CANDIDATE-U-CISPLIT-021` |
| (j) | 一致が示され、単位を選べる PR で、影響ありと導いた単位を回さずに merge しようとする | merge gate が deny する | §13 | `CANDIDATE-U-CISPLIT-022` |

加えて、`CANDIDATE-U-CISPLIT-013` が §10.1 の fail-fast (軽量単位の失敗で重い単位を止める) を、`CANDIDATE-U-CISPLIT-023` が §14 の shadow mode の不変条件を固定する。

canary.13 の出口と、後の版に残す項目は §14 の表が定める。

既存の仕組みとの分担 (複製しない): 結果の exact HEAD への束縛 (run・attempt・HEAD の不一致は `attempt_binding_mismatch`) と shard の集合の等価性は、`docs/design/harness/L6-function-design/function-spec.md` の Windows shard の決定と `src/lint/windows-ci-shard-admission.ts`、`src/github/windows-ci-shard-partition.ts` が持つ。本書は、この規則を Windows の 3 shard から 6 単位の全体へ広げる (§13)。

## 10. fail-fast の読みと、event ごとの全単位

### 10.1 fail-fast: 軽量単位の失敗で重い単位を止める (要件原文との差の扱い)

要件 FR-064 の本文は「CI は検査ごとに独立した単位へ並列分割し、fail-fast を入れて、省略せずに短くする」である。出自の #729 の AC (PO 指示 2026-09-28「軽いので落ちたら即戻す」) は、「軽量 check の失敗が約 1〜2 分で PR に返る」と「軽量 check 失敗時に重い脚が起動しない (または即 cancel される)」である。一方、`harness-check-windows` の `strategy` は `fail-fast: false` で、これを `docs/design/harness/L6-function-design/function-spec.md` の決定 4 (1 回の run で全 shard の失敗を集める)、`tests/windows-ci-shard-red.test.ts`、`src/lint/github-ci-windows-shard.ts` が固定している。#1981 は「1 回の run で複数の種類の失敗が同時に見える」ことを目的に置いた。

PO の決定 (2026-12-01、#530 に記録) に従い、次の折衷とする。

**契約 (観測できる挙動。方式は縛らない)**

1. `pull_request` で、軽量単位 (`harness-check-pr-discipline`、`harness-check-static`) の 2 つがともに結果を出し (`t_f`)、そのどちらかが `failure` のとき、重い単位 (`harness-check-linux`、`harness-check-windows`、`node-generation-linux`、`node-generation-windows`) を、`t_f` の時点の状態で次のとおり扱う。(i) 既に完了した単位は、その結果 (`success` でも `failure` でも) を変えない。cancel は完了済みの結果を書き換えられない。集約は、軽量単位の `failure` で失敗する。(ii) 実行中の単位は、`success` で終わらない (`cancelled` になる)。(iii) 未起動の単位は起動しない (`needs` で待たせる方式のとき)。軽量単位 2 つの結果が出そろうのを待つので、軽量単位どうしの失敗は両方見え、待ちは遅いほうの軽量単位の所要時間 (#729 の AC の「約 1〜2 分」) を超えない。軽量単位の一方が先に `failure` でも、他方が終わるまで重い単位は止めない。
2. そのとき集約 `harness-check` は失敗する (`cancelled` は §5 で既に失敗である)。集約の summary には「軽量単位の失敗による cancel」と出し、重い単位自身の flaky と読み間違えない。
3. 軽量単位が全部 `success` の run では、全単位が走る。cancel は、失敗が確定した run だけで起きる。`success` になる run で検査を省くことは無い (「省略せずに」)。
4. `pull_request` 以外の event (`push` to `main` など) では、止めない (§10.2、AC-077 (g))。
5. `harness-check-windows` の matrix の中の shard は、互いに打ち切らない。`strategy.fail-fast: false` と `matrix.shard` は変えない。

**既存の決定の改訂**

- function-spec の決定 4 は「shard の失敗は互いを打ち切らない。ただし軽量単位が失敗した run では、重い単位全体を止める (例外)」へ改訂する。shard どうしの規則は変わらない。
- #1981 の「1 回の run で複数の種類の失敗が見える」は、軽量単位が失敗した run に限って狭まる。この狭まりは、#729 の AC (PO 指示) による例外であり、検査の集合 (どの検査があるか、§6) は変わらない。軽量単位が直った次の run で、重い単位の失敗が見える。
- `fail-fast: false` を維持するので、`tests/windows-ci-shard-red.test.ts` の期待と `src/lint/github-ci-windows-shard.ts` の `strategy` の照合は変わらない見込みである (advisor の指摘。Green で実測する)。足すのは、契約 1〜4 を確かめる検査である (`CANDIDATE-U-CISPLIT-013`)。test の期待は test-design (L7) を先に改訂し (本書の pair)、Red で先に書く。

**方式は Green で決める (契約は縛らない)**

advisor (claude-fable-5-2) の推奨は、軽量単位 2 つを待つ gate job (`needs` と `if: always()`) を並走させ、どちらかが `failure` のとき run を cancel する方式である (緑の run が約 1 分も遅れない)。`needs` で重い単位を軽量単位の後ろに直列に置く方式は、宣言的だが毎回の run が約 1 分延びる。gate job の方式は `actions: write` の権限が要り、job 単位でなく run 単位で止まる。権限の追加は権限変更なので、Green の PR で記録して決める。方式の最終確定は実装方式の判断として別に相談する。

AC-077 の (a)〜(j) に fail-fast の項は無い。要件本文の「fail-fast」の文言を、この契約に合わせて明確にする改訂は、要件側の follow-up とする (本 PR では要件を書き換えない)。

### 10.2 event ごとの全単位

lane の判定 (`doc` / `full`、§4) は、`pull_request` の event にだけ適用する。それ以外の event (`push` to `main`、`workflow_dispatch`、`schedule`、merge queue) は、diff の範囲に依らず lane を `full` に固定し、全単位を回す。

現状 (実測) は、`push` でも `before...sha` の diff で lane を決める (`src/github/change-lane.ts` の `resolveChangeDiffRange`)。このため、文書だけの変更を main へ merge すると、main の run が doc lane になり得る。これは AC-077 の (g) (main への merge 後は全単位) と食い違う。食い違いは、選択実行とは独立の既存挙動であり、本節で固定する。代償は、文書だけの merge でも main では全単位が回ることである。main への push では §10.1 の cancel もしない (merge 後の証跡は、全部の失敗が見えるほうが価値がある)。

リリースの前は、リリース対象の exact HEAD について、全単位を実行した run の結果だけを使う (§13 の `admitUnitRun` が、`purpose = release` で一部だけの run を deny する)。

## 11. 影響導出 `deriveUnitSelection`

### 11.1 入出力

```
deriveUnitSelection(input) => UnitSelection
input = {
  changedFiles: string[],            // 変更 path (正規化済み)
  head_tree: string,                 // 判定対象の HEAD の tree の ID (git の tree object ID)
  graph: ImpactGraph,                // §11.2。呼び出しごとに head_tree から計算する。graph.built_from を持つ
  purpose: "pr" | "main-push" | "release" | "stable-promotion",
  equivalence: EquivalenceEvidence | null,  // §12。null は「一致が示されていない」
  enabled: boolean                   // 選択の有効化 (§14)。workflow は常に false を渡す
}
UnitSelection = {
  graph_status: "ok" | "tree_mismatch",   // §11.2。graph が input.head_tree から作ったものでなければ tree_mismatch
  proposed_units: Unit[],            // 影響ありと導いた単位 (選択案)
  impacted_tests: string[],          // 影響ありと導いたテストファイルの path
  impacted_ats: string[],            // 影響ありと導いた AT の ID (§11.1 の AT の定義)
  not_impacted: { id: string, kind: "test" | "at", basis: string }[],  // 影響しないと判断したテスト・AT と根拠
  excluded: { unit: Unit, basis: string }[],    // 影響しないと判断した単位と、その根拠
  reasons: { unit: Unit, because: string[] }[], // 影響ありの単位の根拠 (どの path から導いたか)
  applied_units: Unit[]              // 実際に回す単位
}
Unit = §2 の 6 単位の job ID
```

- `proposed_units` と `excluded` は、全 6 単位を重複なく分ける。`impacted_tests` と `not_impacted` (kind = test) は、HEAD のテストファイル全体 (`vitest list` の列挙) を重複なく分ける。`impacted_ats` と `not_impacted` (kind = at) は、AT 全体を重複なく分ける。
- AT とは、`docs/test-design/harness/L12-*.md` が宣言する `AT-` で始まる ID である。AT の一覧 (全 AT) は、HEAD のそのファイル群から求める。
- `applied_units` は、`purpose` が `pr` で、`enabled` が `true` で、`equivalence` が有効 (§12) のときだけ `proposed_units` に等しい。それ以外はすべて全 6 単位である。
- `classify` と `harness-check` (集約) は単位ではないので、`applied_units` に入れない (常に実行する、§2)。

### 11.2 グラフ (HEAD から毎回、DB を使わない)

グラフは、tracked file だけから決定的に組む。`harness.db` (CI には無い) を読まない。変更ファイルの path から、影響を受けるテストファイル (import の依存、`docs/design` と `docs/test-design` の pair、テストが読む fixture)、そこから単位 (§2) への対応を引く。

- 呼び出しのたびに HEAD の tree から計算し直す。保存したグラフ・過去の run のグラフを読まない (AC-077 (a) の「グラフは HEAD から計算し直す」)。
- 照合: `graph.built_from` が `head_tree` と一致しないとき (別 HEAD で作った保存グラフ)、`graph_status = tree_mismatch` とし、グラフを使わず `proposed_units` を全 6 単位、`impacted_tests` を全テスト、`impacted_ats` を全 AT にする。CI は、`tree_mismatch` を失敗として記録する。
- 入力 (tree) が同じなら出力は同じ (決定的)。
- 既存の `src/graph/loader.ts` は読めない・parse できない場合に空集合へ倒す (fail-open) が、本関数では逆にする。読めない・解釈できない参照は「宣言されていない依存」として扱う (§11.3)。

### 11.3 宣言されていない依存と、必ず全単位になる変更 (fail-close)

次はすべて、影響ありとして扱い、全 6 単位を `proposed_units` にする。

- グラフにどの単位との対応も無い path (宣言されていない依存、AC-077 (b))。
- 読めない・解釈できない参照を含む path。
- `.github/` の下、選択ロジック自身 (`deriveUnitSelection` と `admitUnitRun` の置き場)、`package.json`、lockfile、`tsconfig`・lint・vitest の設定、`scripts/`、`tests/fixtures/ci/` の変更。
- 変更ファイルが 0 件、または path を解決できない場合。

単調性: 変更ファイルを足しても、`proposed_units` は縮まない。

### 11.4 stable への昇格

`purpose` が `stable-promotion` (と `main-push`、`release`) のときは、`proposed_units` を全 6 単位とし、`impacted_ats` を全 AT にする。差分による省略が、security など重い受入を飛ばす穴にならない (AC-077 (d))。

「全受入が走る」は、全 AT の一覧と実行の対応で判定する。`admitUnitRun` (§13) は、`expect.expected_ats` (HEAD の全 AT) の各 ID が `run.executed_ats` (実行した AT の記録) にあることを求め、1 件でも欠けたら `acceptance_not_run` で deny する。単位を全 6 つ返すだけでは、この判定を通らない。

### 11.5 文書だけの変更 (一致が示された後)

一致が示され (§12)、選択が有効 (§14) で、`purpose` が `pr` のとき、グラフが「どの単位のテストも読まない」と宣言している文書だけの変更では、関係しない単位は `applied_units` に入らない (AC-077 (e))。

どの文書がどの単位に読まれるかは、グラフが決める。現行の doc lane (`src/shared/change-lane.ts` の `DOC_LANE_PREFIXES` の 4 prefix の `*.md`) は、この「読まれない文書」の最初の集合である。`docs/design/` と `docs/test-design/` は、pair-freeze や doc-split の検査が読むため、読まれる文書であり、doc lane にしない。

実測 (設計の入力): 2026-11-30 の PR #2050 は `docs/design/harness/L6-function-design/unused-export-lint.md` と `docs/test-design/harness/L7-unused-export-lint-test-design.md` だけを変えて `lane = full` になった。この判定は fail-close どおりで、誤りではない。windows 3/3 で `tests/doc-split-integration.test.ts` の `beforeAll` が 60 秒で時間切れになったのは、選択の誤りではなく、Windows の準備 hook が時間切れになる既存の問題 (#1809、#1956) である。本書は、この flaky を隠すために doc lane の prefix を広げない。なお、全単位が回る限り、この種の flaky は選択案の外では起きない。選択を有効にした後に、選択の外の単位で flaky が落ちた場合は、見逃しとして数える (§12.2)。

## 12. 全回帰との一致の証跡

「一致」とは、選択案 (`proposed_units`) が、全単位を回した結果と同じ判定を出すことを、実際の run で示したものである。

### 12.1 記録 (shadow mode で run ごとに 1 件)

```
EquivalenceRecord = {
  head_sha, run_id, run_attempt,
  rule_digest,                       // §12.2
  proposed_units: Unit[],
  results: { unit, result: "success" | "failure" | "cancelled" | "skipped" }[],  // 全 6 単位の実際の結果
  denominators: { unit, test_files: number, test_cases: number }[]               // §13 の (i)
}
```

- 各記録は `head_sha` と `run_id` / `run_attempt` に束縛する (既存の `attempt_binding_mismatch` と同じ規則)。
- 記録は、選択案を計算して書くだけであり、単位を省かない (shadow mode、§14)。

### 12.2 有効性と合格条件

証跡の有効性は、HEAD ではなく **選択ルールの digest** に束縛する。`rule_digest` は、選択関数、グラフの対応表、workflow の job 構成の内容から求める。commit のたびに証跡が失効すると、分母が増えないためである。ルールを変えると digest が変わり、古い記録は無効になる。

`EquivalenceEvidence` は、現行の `rule_digest` に一致する記録の集合である。次をすべて満たすときだけ有効とする。

- **見逃しが 0**: 失敗した (`failure`) 単位が、すべてその run の `proposed_units` に入っていた。選択案の外で単位が落ちた場合は、見逃し (miss) として数える。flaky であっても、手で除外しない (除外の入力を持たない)。
- **失敗した run を別に数える**: 緑の run は弱い証拠である。合格には、記録の数 (`min_runs`) と、失敗を含む run の数 (`min_failed_runs`) の両方が、閾値以上であることを求める。
- 閾値が未設定のときは無効とする (fail-close)。閾値の値は本書では決めない。有効化の Issue (§14) が、実測に基づいて決める。

## 13. 単位の結果の受け入れ `admitUnitRun`

```
admitUnitRun(run, expect) => { ok: true } | { ok: false, reason, affected: string[] }
run = { head_sha, run_id, run_attempt, event, purpose, selection: UnitSelection,
        equivalence: EquivalenceEvidence | null,
        results: { unit, result, head_sha, run_id, run_attempt }[],
        executed: { unit, env, lane, files: { path, cases }[] }[],   // vitest の JSON 報告から求めた、実際に実行したテスト
        executed_ats: string[] }
expect = { head_sha, run_id, run_attempt,   // 現在の run と attempt。全単位の結果と run をこれに照合する
           expected: { unit, env, lane, files: { path, cases }[] }[],  // 単位・環境・lane ごとの、分割前から決まっている期待
           expected_ats: string[] }                                    // HEAD の全 AT
```

集約 job (§5) の step が呼ぶ。`ok: false` のときは、集約 job を失敗させる。集約 `harness-check` は必須 check なので、merge gate (`ut-tdd pr merge`、`docs/design/harness/L6-function-design/merge-gate-check-run-selection.md`) は、この結果を既存の経路で受けて deny する。merge gate に新しい判定を足さない。

拒否の理由 (`reason`) は次のとおりである。判定の順序は上から。

| reason | 条件 | AC-077 |
|---|---|---|
| `unit_head_mismatch` | 次のどれかを満たす。`run.head_sha`・`run.run_id`・`run.run_attempt` が `expect` と違う。いずれかの単位の結果の `head_sha`・`run_id`・`run_attempt` が `expect` と違う (別 HEAD・別 run・別 attempt の結果を混ぜた。全 6 単位がそろって旧 attempt のものである場合を含む)。単位の結果どうしが違う | (h) |
| `partial_units_on_full_required` | `event` が `pull_request` 以外、または `purpose` が `main-push` / `release` / `stable-promotion` で、`applied_units` が全 6 単位でない | (g) |
| `omitted_without_equivalence` | `applied_units` が全 6 単位でないのに、`equivalence` が無効 (§12.2) | (c) |
| `affected_unit_not_run` | `proposed_units` に入っている単位の `result` が `skipped` か欠落している (影響ありと導いたのに回していない)。`failure` と `cancelled` は §5 が受ける | (j) |
| `acceptance_not_run` | `purpose` が `main-push` / `release` / `stable-promotion` で、`expect.expected_ats` の ID が `run.executed_ats` に 1 件でもない | (d) |
| `denominator_shrunk` | (単位, 環境, lane) の組ごとに、`expected` のテストファイルが `executed` に全部あり、各ファイルの `cases` が `expected` 以上であることを満たさない。`executed` が欠けている・読めない場合も同じ | (i) |

- (f) の「単位を選べない変更は全単位を要求する」は、§5 の判定が既に受けている。`admitUnitRun` は §5 の判定を置き換えない。
- 件数の判定は、組ごとの比較であり、全単位の合計ではない (合計は、Linux と Windows の重複実行で、一方の欠けを隠す)。組は、検査を実際に担当する単位で決める (§3 の配置)。`expected` は、分割前から決まっている規則から作り、分割後の workflow から生成しない (§6.1 の manifest と同じ規律)。
- 担当ごとの期待 (`files` が空の組は、その lane で何も実行しないことが期待である。実行記録が無くてよい)。

| 単位 | 環境 | lane = `full` の期待 | lane = `doc` の期待 |
|---|---|---|---|
| `harness-check-linux` (回帰) | linux | HEAD の全テスト (`vitest list`) | 空 (vitest 全回帰の step を省く、§5.1) |
| `harness-check-static` | linux | 空 (vitest を実行しない) | `test:doc-lane` のファイル (§3 の step 15) |
| `harness-check-windows` | windows | 全テストから `test:windows` の除外 (`--exclude`) を引いた集合 (3 shard の和、`windows-ci-shard-partition` の等価性と同じ) | 空 (source doctor だけ) |
| `harness-check-pr-discipline`、`node-generation-*` | - | 空 (vitest を実行しない) | 空 |

  doc lane の正常な run は、`harness-check-static` に `test:doc-lane` の記録があり、回帰の組が空であるので、通る。回帰の組に `test:doc-lane` の実行を要求しない (検査の重複と配置違反になる)。full lane で期待が空でない組の記録が欠けたら `denominator_shrunk` になり、期待が空の組で何かが実行されていても、このゲートの拒否の対象にしない (件数の不足だけを見る)。

## 14. shadow mode と、canary.13 の出口の段階分け

PO の決定 (2026-12-01、#530 に記録、案 B) に従い、UTV4-AC-077 の合格を次の 2 段に分ける。

| 段 | 内容 |
|---|---|
| canary.13 の出口 | 影響導出と選択案の記録 (shadow mode、§11・§12.1)。`pull_request` 以外は全単位 (§10.2)。軽量単位の失敗で重い単位を止める (§10.1)。結果の受け入れ (§13)。AC-077 は (a)(b)(c)(d)(f)(g)(h)(i)(j) を、純関数 (`deriveUnitSelection`、`admitUnitRun`) の fixture と、実 workflow の構造の検査で判定して通す |
| 後の版 (選択の有効化) | 選択を有効にして単位を実際に省くこと。AC-077 のうち、(e) の実 workflow での成立 (一致が示された後、文書だけの変更で関係しない単位が実際に回らない)。§12.2 の一致の証跡の有効性の成立 (閾値の決定、蓄積先、実 run で `min_runs` と `min_failed_runs` を満たすこと)。それに依る (c) と (j) の、選択が有効な実 workflow での適用 |

(e) と、一致の証跡に依る部分は、canary.13 の出口に含めない。canary.13 の時点では、(e) は fixture (一致が有効、`enabled = true`) の純関数の判定 (`CANDIDATE-U-CISPLIT-018`) までを通す。

shadow mode の内容:

- `deriveUnitSelection` は、選択案と除外の根拠を計算し、`EquivalenceRecord` に書く。`enabled` は workflow から常に `false` で渡され、実行する単位は常に全 6 単位である。
- `enabled = true` を workflow に書く変更は、検査を弱める変更であり、本書の範囲外とする。後の版の Issue で、閾値 (§12.2) を実測に基づいて決め、本書と L7 を改訂し、非著者の review を通してから行う。
- `CANDIDATE-U-CISPLIT-023` が、workflow が `enabled` に `true` を渡さないこと、記録が書かれること、`rule_digest` が束縛されることを固定する。
- 記録の蓄積先 (run をまたいで `min_runs` を数える置き場) は、本書では決めない。後の版の Issue が決める。canary.13 の出口は、記録が run ごとに書かれることまでである。

## 15. 既存の参照の追従 (Green PR で扱う)

§10.2 の変更 (`pull_request` 以外は lane を `full` に固定) で、次を同じ Green PR で追従させる。本書では中身を変えない。

- `src/github/change-lane.ts` の `push` の分岐と、`tests/change-lane.test.ts` の `push` の diff 範囲を解決するケース (lane の判定の対象を `pull_request` に限る)。
- `harness-check-windows` の `classify` step (独立に分類する、§4.3)。`push` では `full` を返すようにする。
- §6 の manifest の組 (`doc` × `push`)。この組は到達しなくなる。manifest から外すか、`full` × `push` と同じ扱いにするかは、Green の前に決める (`U-CISPLIT-001` の 4 組の定義に影響する)。
- `harness-check.yml` の冒頭コメントの lane の記述 (`tests/change-lane.test.ts` が parse する部分は残す)。
- `docs/design/harness/L6-function-design/function-spec.md` の決定 4 (shard の失敗を打ち切らない) を、§10.1 の例外つきへ改訂する。`tests/windows-ci-shard-red.test.ts` と `src/lint/github-ci-windows-shard.ts` は、`strategy.fail-fast: false` を維持するので変わらない見込みである。Green で何を assert しているか実測し、変わるなら test-design (L7) を先に改訂して Red で先に書く。
- §10.1 の方式 (gate job か `needs` か) は Green で決める。gate job を採るときは `actions: write` の権限の追加を記録し、`src/lint/github-ci-policy.ts` の job 形状・権限の照合を同じ PR で追従させる。
- #1981 の目的の記述 (「1 回の run で複数の種類の失敗が見える」) に、§10.1 の例外を併記する。
