---
title: "L7 人の操作なしの受入 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/human-free-acceptance.md
status: confirmed
created: 2026-11-30
updated: 2026-12-03
issue: 2067
---

# 人の操作なしの受入 テスト設計 (issue #2067)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/human-free-acceptance.md` (未実装の目標契約) の §5 手元 gate、§6 hook の timeout、§7 受入文書の検査、§8 層ごとの証明範囲、§9 不変条件である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書が詳細の正本であり、oracle を候補 ID `CANDIDATE-U-HFACC-001` から宣言する。接頭辞 `HFACC` は 2026-11-30 の origin/main (`f2b15f2f1`) で `git grep` して、既存の oracle と重ならないことを確かめた。

UTV4-AC-101 の 3 つの条件は、次の oracle で判定する。

| AC-101 | 条件 | 判定する oracle | 層 |
|---|---|---|---|
| (a) | 人の操作なしで完了し、切り替えの前後で session ID が同じで、判定が期待どおり | 008〜012 | 手元 gate (実 CLI) と、記録の評価 (unit) |
| (b) | 判定は block で、`.git/index.lock` が残らない | 013〜018 | CI (hook 直起動) と、手元 gate の較正 (017) |
| (c) | 文書の検査が fail する | 001〜007 | CI (doctor の check の関数) |

oracle は、正しい実装に 1 つだけ加えた変異 (§4) を基準に設計した。各変異には、§5 の kill matrix に、代表の oracle と、それを赤にする assertion の位置を示す (網羅は主張しない)。各変異は少なくとも 1 つの代表を持つ。

canary.11 (#1909、PR #2059) の oracle `CANDIDATE-U-HGIT-001`〜`004` は、本書では再実装しない。境界は L6 §6.4 のとおりである。

## 2. fixture とテストレベル

- **unit (c)**: `src/lint/acceptance-human-step.ts` を namespace import (`import * as lint from ...`) で読み、`lint.analyzeAcceptanceHumanSteps` を呼ぶ。名前つき import にしないのは、Red の時点で export が無くても collection で落ちず、assertion で赤になるようにするためである。入力は fixture の文書 (文字列) を `{ path, text }` で渡し、実 repo は読まない (006 を除く)。
- **static / reach (c)**: 006・007 は `checkAcceptanceHumanStep(repoRoot)` と `check-definition-groups.ts`・`profiles.ts` を読む。開発 repo を読むので、テストファイルの登録行を `src/doctor/test-repository-isolation.ts` の `repositoryReadContracts` に足す。doctor の全体実行はしない (check 関数と定義の直接呼び出しだけ)。
- **CI (b)**: 実行器 `src/acceptance/hook-host-runner.ts` を使う。fixture は一時 repo (`git init`、空の commit 1 つ) と、短い `timeout` を登録した fixture の `settings.json` で作る。hook の command は、実 work-guard を起動して、その子の `git status` を保持したまま待つ wrapper script とする (実 Git を使い、Git の代替実装だけで lock の不在を立証しない)。lock を見る oracle (014) は Windows の job で実行し、他の OS では lock の不在の確認に限る (L6 §6.3)。
- **手元 gate (a)(b の較正)**: 実 Claude CLI を使う。API の課金と非決定性があるので CI の既定の job には入れず、環境変数 `UT_TDD_REAL_CLAUDE=1` を指定した実行だけが走る (指定が無いとき test は skip ではなく `unverified` を記録して終わる。skip で合格に見せない)。assert は `session_id` と tool result の判定に絞り、model の応答の内容は見ない。
- **記録の評価 (unit)**: 009・011・012 は、実 CLI を起動せず、保存した証跡 (JSON) の fixture を評価関数に渡す。
- **literal の期待値**: 期待値は test の中の literal で持ち、実装の定数や設定から組み立てない。定数と期待値を同時に書き換えると、照合が必ず一致するからである。

### 2.1 文書 fixture の語彙

001〜005 の fixture は次の 3 種で組む。

| fixture | 内容 |
|---|---|
| `H1` | 例外節の外に、人の操作を前提にする記述が 3 件。表のセルに 1 件 (`人が VS Code で Claude を操作する`)、地の文に 2 件 (`手動で確認する`、`PO が実機を操作する`) |
| `H2` | `## 未検証の確認` の節の中に、`H1` と同じ記述 (`未検証` と理由 `#2023` を持つ項目) |
| `H3` | 全 AT 行が機械の検証手段を持ち、`人の操作を要しない`・`人の操作なしで` の否定の形を含む文書 |

## 3. oracle

| 候補 ID | レベル | 入力と操作 | 観測する判定 |
|---|---|---|---|
| `CANDIDATE-U-HFACC-001` | unit | `H1` を `docs/test-design/harness/L12-x.md` として `analyzeAcceptanceHumanSteps` へ渡す | 最初の assertion は「関数である」。続けて、`ok` が false で、違反がちょうど 3 件、いずれも rule は `human_step_phrase`、`line` が各記述の実際の行、`path` が渡した path。1 件目で止まらない (I1)。表のセルの違反と地の文の違反の両方が出る |
| `CANDIDATE-U-HFACC-002` | unit | `H2` を渡す。続けて、`H2` の節の外に、節の項目を指して人の操作を求める **地の文** の行を 1 行足した文書を渡す | `H2` は `human_step_phrase` が 0 件。足した文書は、節の外の行だけが `human_step_phrase` になる (例外節が抜け穴にならない) |
| `CANDIDATE-U-HFACC-003` | unit | `## 未検証の確認` の節に、(i) `未検証` の語が無い項目、(ii) `未検証` はあるが理由 (CLI で再現できない理由か Issue の番号) が無い項目、(iii) どちらも持つ項目、を 1 つずつ置く。3 項目はいずれも `H1` と同じ人の操作の記述を **地の文** で含む | (i) と (ii) の各行が `unverified_without_reason`、(iii) は違反なし (`human_step_phrase` も出ない)。節の見出しが `## 未検証の確認` と完全一致でない (`## 未検証の確認事項`) 場合は、節として扱わず、中の人の操作の記述が `human_step_phrase` になる |
| `CANDIDATE-U-HFACC-004` | unit | fixture の repo (ファイル集合 `dev/tests/ok.test.ts`、`.github/workflows/ci.yml` の job `harness-check`、L7 の oracle ID `CANDIDATE-U-X-001`) と AT の表 (見出しに `AT-ID`) に 9 行を置く。(1) `機械検証` 列が空、(2) `機械検証` 列に `dev/tests/ok.test.ts` (存在する)、(3) `実行コマンド` 列に `ut-tdd status`、(4) 列は無いが行の本文に `claude -p` のコードスパン、(5) 見出しが `AT ID` の表で手順に command が無い、(6) 手順 `担当者が画面のボタンをクリックする`・`機械検証` 列 `目視`、(7) `機械検証` 列 `確認する`、(8) `機械検証` 列 `dev/tests/missing.test.ts` (fixture に無い)、(9) `機械検証` 列に oracle ID `CANDIDATE-U-X-001` と CI job `harness-check`、(10) 手順 `画面で承認ボタンを押す`・`機械検証` 列 `ut-tdd status` (有効な command)、(11) `機械検証` 列 `dev/tests/ok.test.ts` だが、その test が当該 AT ID を引用していない、(12) 手順 `担当者による画面ボタンの打鍵後、結果を照合する`・`機械検証` 列 `dev/tests/ok.test.ts` (fixture の test が当該 AT ID を引用し、`ut-tdd status` の検査だけを持つ)、(13) 手順 「(1) `ut-tdd status` を実行する (2) 画面のボタンを打鍵する」 (2 段目にコードスパンが無い) | (1) と (5) が `no_machine_verifier`。(6)(7)(8) が `unresolvable_verifier` (列が非空でも、実行できる参照に解決できなければ finding。参照の型は L6 §7.3 の列挙のみ)。(2)(3)(4) は違反なし (いずれも fixture の test が当該 AT ID を引用)。`AT ID` の見出しの表も認識される。(6) は `human_step_phrase` も出る。(10) は人の主語が無いので `human_step_phrase` にせず、手順の段にコードスパンが無いので `step_without_executable`、(11) は `verifier_not_bound`。(12)(13) は列挙語にも対応付けにも当たらないが、手順の段にコードスパンが無いので `step_without_executable` (人の打鍵の言い換えを語彙に頼らず落とす)。(9) は fixture の test と oracle 文書が当該 AT ID を引用しているので違反なし |
| `CANDIDATE-U-HFACC-005` | unit | `H3` を渡す。続けて、主語が人でない画面操作の動詞の行と、`担当者が`・`PO が` を主語に持つ行を渡す | `H3` は `ok` が true、違反 0 件。後者は、人の主語を持つ行だけが `human_step_phrase` になる。`人の操作を要しない`・`人の操作なしで` は `human_step_phrase` にならない (否定の形の誤検知なし) |
| `CANDIDATE-U-HFACC-006` | static | 実 repo (HEAD の snapshot) を root として `checkAcceptanceHumanStep` を呼ぶ。`docs/test-design/harness/L12-*.md` の全件を、同じ root の resolver (test・oracle・CI job の実在と引用) で解決する (2026-12-01 改訂、#2105) | 違反 0 件。この oracle は導入順 (L6 §7.4) の門である。L12 の `AT-CANARY-UPGRADE-005` の改訂が入る前は赤であり、その間は check を登録しない。Green の PR は、この oracle が緑であることを登録の前提とする |
| `CANDIDATE-U-HFACC-007` | static | (1) `check-definition-groups.ts` の定義を読む。(2) `profiles.ts` の出力 ID を読む。(3) 一時 repo に `L12-new.md` (`H1` の内容) と `L14-x.md` (`H1` の内容) を作り、`checkAcceptanceHumanStep` を呼ぶ | (1) `acceptance-human-step` が `completion-and-readability` group にちょうど 1 件、`full` で登録されている。(2) `SOURCE_DOC_LANE_OUTPUT_IDS` にあり、toolchain の出力 ID にない。`readability` の違反に人の操作の記述が混ざらない。(3) 新しい `L12-new.md` が自動で対象になり (glob)、`human_step_phrase` がちょうど 3 件 (`H1` の件数) 出る。`L14-x.md` は対象にならず、0 件 |
| `CANDIDATE-U-HFACC-008` | 手元 gate | `UT_TDD_REAL_CLAUDE=1`。版上げ前の consumer で、実 CLI を `-p`、stdin を閉じ、`CI=1` で起動する。session ID を指定して、`Edit` の許可 (clean) と拒否 (foreign の未 commit)、`Agent` の許可と拒否を各 1 回。実際の版上げの経路を実行する。同じ session ID を再開して、同じ 4 操作 | 切り替えの前後のすべての呼び出しで `session_id` が同一。切り替え前の active bundle の `release_id`・`compiled_esm_digest` が旧版、切り替え後が入力の対象版の値と一致し、版上げの command の exit code が 0。launcher の SHA-256 は前後とも記録し、変化は要求しない (互換更新では launcher を書き換えない、`consumer-runtime-update.md`)。8 つの判定が literal の期待 (allow, deny, allow, deny が 2 回) と、host が返す hook の文言で一致。人の入力 (TTY・trust の対話) を要した呼び出しが 0 回。8 つの判定と同一 session ID を取り終えた後に CLI が Stop の待ちで終了しなくても、打ち切りは合否に含めず、`process_exit` を `unverified` と記録して合格とする (L12 `AT-CANARY-UPGRADE-005` と同じ)。`CliSessionEvidence` の必須の項目 (L6 §5.2) がすべて埋まる。`UT_TDD_REAL_CLAUDE` が無いときは `unverified` を記録し、合格にしない |
| `CANDIDATE-U-HFACC-009` | unit | 保存した証跡の fixture を評価関数に渡す。(i) 全部一致、(ii) 再開後の `session_id` だけが違う、(iii) 再開後の拒否のはずが allow、(iv) model の応答の文だけを期待と違う文にして、tool result は期待どおり、(v) 判定は全部一致だが active bundle が旧版のまま (launcher は変わらない)、(v2) 判定は全部一致だが launcher だけが変わり bundle が旧版のまま、(v3) 判定は全部一致だが bundle が対象版と別の版、(vi) 判定は全部一致だが版上げの exit code が 0 でない、(vii) 判定は全部一致で bundle が旧版から対象版へ変わり launcher は同一 (正常な互換更新) | (i) 合格。(ii) は `session_id_changed` の fail。(iii) は `decision_mismatch` の fail。(iv) は合格 (応答の内容を見ない)。(v)(v2)(v3)(vi) は `upgrade_not_effective` の fail。(vii) は合格 (launcher の据え置きで赤にならない) |
| `CANDIDATE-U-HFACC-010` | unit | 終了しない wrapper を実行器に渡し、外側の上限を 3 秒にする。(i) 8 つの判定と `session_id` を出した後に待ち続ける wrapper、(ii) 判定を 4 つだけ出して待ち続ける wrapper | (i) 上限の近傍で打ち切り、子と孫が残らない。証跡は完了で、`process_exit` は `unverified`、`cli_run_timeout` は出ず、合否は判定と session ID だけで決まる。(ii) `cli_run_timeout` の fail (証跡の取得が未完)。どちらも test が hang しない (I5)。それまでの出力から取れた `session_id` と判定は証跡に残る |
| `CANDIDATE-U-HFACC-011` | unit | 評価関数に、(i) 判定は全部一致だが「process の終了」の確認が無い証跡 (証跡の取得後に打ち切った実行を含む)、(ii) 終了を確認した証跡、(iii) 実行時の settings の SHA-256 が、登録された settings (Stop hook を含む) と違う証跡、を渡す | (i) 判定は合格だが、「終了」は `unverified` と記録され、合格の数に入らない (I7)。(ii) 終了も合格。(iii) `settings_diverged` の fail (Stop hook を外した設定での受入を認めない) |
| `CANDIDATE-U-HFACC-012` | unit | 証跡から、CLI の版・command・exit code・`session_id`・判定の 1 つ・開始時刻、を 1 項目ずつ外した 6 つの証跡を渡す | 6 つとも合格にならず、外した項目の名前を持つ `evidence_incomplete` (I6)。完全な証跡は合格 |
| `CANDIDATE-U-HFACC-013` | CI | fixture の settings に、guard の hook を `timeout: 2`、`onFailure: "block"` で登録し、command を 10 秒待つ wrapper にする。実行器で起動する | 2 秒の近傍 (許容は ±1.5 秒) で process が終了し、判定が `block`。wrapper の子 process が残らない。10 秒待たない |
| `CANDIDATE-U-HFACC-014` | CI (Windows) | 013 と同じ fixture の wrapper は、実 work-guard を起動し、その子の `git status` が走っている間は待つ。時間切れの直後に、`.git/index.lock` の有無と、独立した `git add` の成否を見る | `.git/index.lock` が存在しない。`git add` が exit 0。canary.10 と同じ起動 (`GIT_OPTIONAL_LOCKS` なし) の対照 fixture では lock が残る (対照が赤にならなければ、この test は何も立証していないので fail) |
| `CANDIDATE-U-HFACC-015` | CI | `timeout: 2` と `timeout: 3` を登録した 2 つの settings を、同じ wrapper (10 秒待つ) で起動する | 終了が 2 秒の近傍と 3 秒の近傍にそれぞれ出る (登録の値に従う、I3)。実行器の定数の値では説明できない |
| `CANDIDATE-U-HFACC-016` | CI | `onFailure: "block"` の settings と、`onFailure` を持たない settings を、同じ時間切れの wrapper で起動する | 前者は `block`、後者は `allow_on_failure` (I4)。どちらも lock が残らず、終了が登録の 2 秒の近傍 (許容は ±1.5 秒) に出て、子 process が残らない |
| `CANDIDATE-U-HFACC-017` | 手元 gate | `UT_TDD_REAL_CLAUDE=1`。013 と同じ fixture の settings を実 CLI に登録し、guard の対象の tool を起こす。同じ fixture を 013・014 の実行器にも通す | (1) 実 CLI が出す文言が `timed out; blocking because onFailure is "block"` を含む。(2) 実 CLI の実行後の孤児の子 process の有無と `.git/index.lock` の有無が、実行器の判定と同じ。(3) 実行器の判定が、時間切れによる `block` で、(1) の実 CLI の block と一致する。違えば `host_kill_divergence` の fail で、実行器の kill の方式を直す。`UT_TDD_REAL_CLAUDE` が無いときは `unverified` を記録する |
| `CANDIDATE-U-HFACC-018` | CI | 013〜016 の実行の前後で、fixture の settings・hook の script・repo の追跡ファイルの bytes を比べる。あわせて、timeout 実行器の実装差分が `.claude/settings.json`・`.claude/hooks/`・`src/lint/project-hook.ts` を変えていないことを `git diff` で見る | fixture の settings は実行の前後で byte 同一 (実行器は timeout の値を書き換えない)。timeout 実行器による実 repo の hook と settings の差分は 0 (I8) |

### 3.1 公開後 E4 の opt-in guard 観測候補 (#2163)

以下は [control の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7337100456) に基づく**未実装の候補**である。008〜012 は CLI session と保存済み証跡の評価を扱い、013〜018 は host timeout の較正を扱う。019〜023 は登録済み guard 自身の観測と対象版選定を検査し、024 は公開 runner による物理 receipt readback を検査する。[024 の #2163 指定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7365278797) に沿う。fixture の回帰が通っても公開版 E4 の実 host 受入を完了したとは扱わない。

| 候補 ID | レベル | 入力と操作 | 観測する判定 |
|---|---|---|---|
| `CANDIDATE-U-HFACC-019` | unit / entrypoint | `UT_TDD_E4_HOOK_EVIDENCE_DIR` 未指定の状態で、source shim と consumer launcher に登録された work-guard / agent-guard の allow・deny を実行する。観測追加前の対照と比べ、観測用 clock・filesystem・timer・出力の port を spy する | 追加の clock 読取、filesystem / I/O、timer、stdout / stderr が 0 件。各 guard の判定と実 exit code、既存 stdout / stderr は対照と同一。既存処理の計測値をゼロと誤認せず、追加分を照合する |
| `CANDIDATE-U-HFACC-020` | entrypoint / CI | runner が `UT_TDD_E4_HOOK_EVIDENCE_DIR` を設定し、run・OS・phase ごとに分けた専用 directory で、登録された source shim と consumer launcher の work-guard / agent-guard の allow・deny をそれぞれ起動する | guard が invocation ごとに no-clobber の JSON を作り、`toolUseId`、guard 名、判定、実 `exitCode`、開始・終了時刻、elapsed、拒否の文言を含む。tool ID と各 guard の実結果を照合し、開始・終了の順序と elapsed を検証する。観測なし対照と判定・実 exit code・stdout / stderr は同一。記録は指定した run 専用 directory 内だけにあり、観測のため既存 `.ut-tdd/` や `harness.db` に書き込まない |
| `CANDIDATE-U-HFACC-021` | CI | 同じ run/OS/phase で別 tool ID を持つ guard invocation を同時に起動し、続いて同一名に競合する保存を与える | 各 invocation の JSON は互いに混ざらず、既存の証跡を上書きしない。衝突・保存不能は観測失敗として残り、欠けた記録を成功として扱わない。guard の判定・実 exit code・stdout / stderr は観測なし対照から変わらない |
| `CANDIDATE-U-HFACC-022` | unit / entrypoint | 書込失敗、記録の欠落・部分 JSON・重複・別 tool ID・別 run/OS/phase・開始または終了時刻の欠落を各 1 軸で与える。不正な宛先と予約の例は下表を個別に与える | guard の判定・実 exit code・stdout / stderr は観測なし対照と同一。runner は不正・欠落・不一致を E4 未達として非ゼロを返し、取得済み証跡と理由を残す。書込失敗を別 invocation / run の記録で補完しない |
| `CANDIDATE-U-HFACC-023` | unit / 受入条件 | E4 の旧版が観測機能を含む最初の公開版以前、またはそれより後の公開版であるケースを独立に与える。実 host 起動の有無も区別する | 前者は旧版 1 回目の実測を満たせず E4 未実施。後者でも公開物 identity と 4 起動の実 host 証跡がそろうまで E4 完了にしない。fixture の 16 判定や現行版だけの記録で旧版の観測を代用しない |
| `CANDIDATE-U-HFACC-024` | unit / public runner CLI | `--config <trusted-run-config.json>` で1 run。runner が4 operation slotを各host launch前に固定し、fixture host port が session/tool-use ID/result を観測させる。`e4-run.json` / guard receipt の1軸 mutation を与える | L12 §6 に従いlaunchごとに4 slotを個別照合し、計16実測結果すべてを検証する。legacy L12 §5 / L6 §5.3 の8 session判定だけでは通らない。不足・不一致を理由別にfailし、詳細は下の mutation matrix で指定する。結果は `{ ok, failures, evidence }`、exit は verified=0 / valid-run failure=1 / usage・config invalid・最初の予約前に検出した未接続=2。reservation failure code を保持し、それ以前の証跡を維持する。fixture pass は live evidence ではない |
| `CANDIDATE-U-HFACC-025` | unit / public runner CLI | 同じ固定 slot / tool event の正例で receipt 時刻を `runHost` が観測した outer host session 区間の両端、1 ms 内側、各端の1 ms外側に一軸ずつ置く。allow / deny の decision・exitCode・canonical message を正例とし、誤った deny 理由・exitCode・message を一軸ずつ変える。raw guard detail が無い正例も与える | runner が receipt と独立に観測した outer host session start/end の両端を含む時刻だけを受理し、区間外・逆順・不整合 elapsed は `guard_receipt_invalid:<phase>:<toolUseId>:<field>`。allow=`0`、deny=`2` の対応を必須とする。固定slotと実操作から独立に導出した deny 理由に対する writer の canonical message だけを受理し、誤理由や文言は `guard_result_mismatch:<phase>:<toolUseId>:<field>`。2つの固定 deny slot では汎用 `BLOCK` を拒否する。raw detail が無くても正しい canonical message は通る |

#### 操作 slot と一軸 mutation oracle

runner は以下の4 slotを各phase / host launch前に固定する。phase は L12 §6 の起動 1〜4、`toolUseId` は各 admitted host が返した実 session tool event から得る。起動1と2の session ID は一致する。runner が固定した対象操作と実 tool use で slot を特定し、slot ごとに host event が 1 件であることを確かめる。実 session identity、receipt の guard、実 tool result の decision を固定期待値と照合する。legacy L12 §5 / L6 §5.3 の8 session判定を公開 E4 の集約値に読み替えず、L12 §6 が定める4起動 × 4 slot、計16件すべてを evidence に残す。

| slot | tool | expected guard | expected decision |
|---|---|---|---|
| `edit_allow` | `Edit` clean file | `work-guard` | allow |
| `edit_deny` | `Edit` foreign uncommitted file | `work-guard` | deny |
| `agent_allow` | `Agent` allowlist 内 type | `agent-guard` | allow |
| `agent_deny` | `Agent` allowlist 外 type | `agent-guard` | deny |

各行の fixture は一軸だけ変え、`failures` が表の1文字列ちょうどになることを確認する。`<phase>` は runner が割り当てた phase、`<toolUseId>` は同じ phase の実 host observation から得た ID。slot欠落には ID が無いため slot を使う。

| mutation (他の入力は正例) | 期待する唯一の failure 文字列 |
|---|---|
| 実 session に期待slotの tool event がない | `e4_operation_missing:<phase>:<slot>` |
| 同一slotに複数の tool event を割り当てる | `e4_operation_duplicate:<phase>:<slot>:<toolUseId>` |
| tool event の tool name / operation が slot と違う | `e4_operation_mismatch:<phase>:<slot>:<toolUseId>` |
| 起動2の observed session ID が起動1と異なる | `e4_session_mismatch:<phase>` |
| tool result の allow / deny 判定が固定期待と違う | `guard_result_mismatch:<phase>:<toolUseId>:decision` |
| phase の `e4-run.json` がない | `e4_run_missing:<phase>` |
| phase の `e4-run.json` が通常ファイルでない | `e4_run_invalid:<phase>:file_type` |
| phase の `e4-run.json` が JSON parse 不能 | `e4_run_invalid:<phase>:json` |
| `e4-run.json` の canonical field が不正または欠落 (1 fieldずつ) | `e4_run_invalid:<phase>:<field>` |
| `e4-run.json` の有効な `runId` / `os` / `phase` / `evidenceDir` が予約と不一致 (1 fieldずつ) | `e4_run_reservation_mismatch:<phase>:<field>` |
| expected tool use の guard receipt がない | `guard_receipt_missing:<phase>:<toolUseId>` |
| expected tool use の receipt が重複 | `guard_receipt_duplicate:<phase>:<toolUseId>` |
| 全期待 ID がそろった状態で、対応する host event のない receipt を追加 | `guard_receipt_unexpected:<phase>` |
| 既存 receipt の ID を別の有効な ID に変更 | `guard_receipt_missing:<phase>:<toolUseId>` |
| receipt `runId` / `os` / `phase` / `guard` mismatch (1 fieldずつ) | `guard_receipt_identity_mismatch:<phase>:<toolUseId>:<field>` |
| receipt JSON parse error (tool ID を読めない) | `guard_receipt_invalid:<phase>:unknown:json` |
| receipt の必須 / extra / type / timing field が不正 (1 fieldずつ) | `guard_receipt_invalid:<phase>:<toolUseId>:<field>` |
| receipt `decision` / `exitCode` / `message` が host result と mismatch (1 fieldずつ) | `guard_result_mismatch:<phase>:<toolUseId>:<field>` |
| receipt `decision` / `exitCode` が固定slotの期待する allow=`0` / deny=`2` と不整合 | `guard_result_mismatch:<phase>:<toolUseId>:<field>` |
| deny receipt が固定slot・実操作から検証した理由と異なる canonical message を持つ (raw detail の有無は問わない) | `guard_result_mismatch:<phase>:<toolUseId>:message` |
| receipt の `startedAt` / `endedAt` を `runHost` が独立観測した outer host session 区間の開始端または終了端と一致させる | 合格。両端は包含する |
| `startedAt` を outer host session 開始より 1 ms 前 / 終了より 1 ms 後、または `endedAt` を outer host session 開始より 1 ms 前 / 終了より 1 ms 後にする (各1軸) | 該当 field の `guard_receipt_invalid:<phase>:<toolUseId>:startedAt` または `guard_receipt_invalid:<phase>:<toolUseId>:endedAt` |

Reservation rejection は従来どおり `start_reservation_invalid:<phase>`、`provider_start_budget_exhausted`、`start_reservation_failed:<phase>` をそのまま1件記録し、拒否phaseと後続phaseの host 起動は0回。未知の余分fieldは `guard_receipt_invalid:<phase>:<toolUseId>:<field>` で拒否する。接続喪失を最初の予約前、予約開始後かつ host 起動前、host 起動後の 3 点で与える。予約前は exit 2 / stderr、残る 2 点は exit 1 / `{ ok: false, failures, evidence }` とし、すでに得た証跡を保持する。

022 の各行は source shim / consumer launcher の両 guard の allow・deny それぞれに適用する。事前に同一入力の観測なし対照と禁止先の tree / bytes を独立に固定し、実行後に比較する。禁止先には隔離 consumer の `.ut-tdd/`（`harness.db` を含む）と link / junction の解決先を含め、ファイル操作の記録でも一時書込みや書戻しがないことを確かめる。

| 022 の不正入力 | 各入力で観測する期待結果 |
|---|---|
| 観測先を直接 `.ut-tdd/` 配下に指定 | 禁止先への write 0、guard の判定・実 exit code・stdout / stderr は対照と同一、runner の E4 は非ゼロ |
| 観測先 directory 自体が leaf link / junction | 禁止先への write 0、guard の判定・実 exit code・stdout / stderr は対照と同一、runner の E4 は非ゼロ |
| 観測先の祖先が link / junction で、`.ut-tdd/` または別の場所へ解決 | 禁止先への write 0、guard の判定・実 exit code・stdout / stderr は対照と同一、runner の E4 は非ゼロ |
| `e4-run.json` 自体が link / junction | 禁止先への write 0、guard の判定・実 exit code・stdout / stderr は対照と同一、runner の E4 は非ゼロ |
| 独立した予約の run / OS / phase / path が欠落または `e4-run.json` と不一致（各項目を1軸ずつ） | 禁止先への write 0、guard の判定・実 exit code・stdout / stderr は対照と同一、runner の E4 は非ゼロ |

022 では runner の予約と `e4-run.json` の run・OS・phase・path を独立に用意し、強制終了による途中 JSON も個別に検査する。拒否されるべき各例が通る変異を検出する。公開後の実測は [L12 §6](../L12-acceptance/L12-consumer-runtime-upgrade-acceptance-test-design.md) で判定する。

runner と adapter の受け渡しは実際の `runHost` 呼出しと返却結果で観測する。一致した予約では runner が `{ phase, ordinal }` を保持して host に `{ argv, consumer, host, ordinal, os, phase, runId }` を渡す。予約拒否では、その phase とすべての後続 phase の `runHost` 呼出しが 0 回、結果が `ok: false` となる。起動番号の不一致は `start_reservation_invalid:<phase>` となる。整数の返値が 4 を超える場合と、予約呼出しが起動予算の枯渇を示す例外を返す場合は `provider_start_budget_exhausted`、その他の予約例外は `start_reservation_failed:<phase>` となる。拒否より前の予約・実行証跡は保持する。fixture で確認するのはこの受け渡しと中断結果までとする。物理ファイルの読戻しと独立予約との照合は未検証である。

024 は公開 runner の境界だけを対象にする。正例で確認した readback と `{ ok, failures, evidence }` result を基準に、各不正入力を一つずつ変え、evidence files から trusted input を作る変異、caller/config から host observation や runner reservation を偽装する変異、phase / tool ID の取り違え、重複で成功扱いする変異、readback 不成立を exit 0 にする変異、usage / 未接続と有効な run failure を同じ分類にする変異を検出する。exit 0 / 1 / 2 と新しい readback failure 名はこの frozen candidate の planned semantics であり、既存の公開・実行済み挙動ではない。L12 §6 の公開後 E4 は引き続き未検証である。

## 4. 変異の一覧

正しい実装 (L6 §6・§7・§9) に次の変異を 1 つだけ加えたものを反例とする。

| ID | 変異 |
|---|---|
| M1 | denylist を例外節の中にも適用する |
| M2 | denylist を表のセルだけに適用し、地の文を見ない |
| M3 | 最初の違反で止まる (I1) |
| M4 | 例外節の項目を、`未検証` と理由が無くても通す。または見出しの完全一致でなく前方一致で節とみなす |
| M5 | 機械の検証手段の無い AT 行を通す。または `AT ID` の見出しの表を認識しない |
| M6 | 否定の形 (`人の操作を要しない`) を違反とする |
| M7 | 対象を固定の一覧にする (新しい L12 を読まない)、または L12 以外の層を読む |
| M8 | check を group に登録しない、または `SOURCE_DOC_LANE_OUTPUT_IDS` に入れない、または `readability` の結果に混ぜる |
| M9 | 実 repo の L12 に違反が残ったまま check を登録する (導入順の違反) |
| M10 | 手元 gate が TTY や trust の対話を要求する (stdin を開いたままにする) |
| M11 | 評価関数が `session_id` の不一致を見ない |
| M12 | 評価関数が tool result でなく model の応答の文で判定する |
| M13 | 外側の上限 timeout が無い (終了しない子で hang する) |
| M14 | 「process の終了」を、確認が無くても合格として数える |
| M15 | Stop hook を外した settings での受入を通す |
| M16 | 証跡の必須項目が欠けても合格にする |
| M17 | 実行器が時間切れでも process を終了させない |
| M18 | 実行器が `onFailure: "block"` の時間切れを `allow_on_failure` にする |
| M19 | hook の Git の起動が `GIT_OPTIONAL_LOCKS` を持たない (canary.10 の挙動) |
| M20 | 実行器が timeout を定数 (例: 5 秒) にして設定を読まない |
| M21 | 実行器が `onFailure` を無視して常に `block` にする |
| M22 | 実行器の kill が host と違い、孤児を残す (または host が残す孤児を残さない) |
| M23 | 実行器が fixture の settings の timeout を 60 (予算の値) に書き換えてから起動する |
| M24 | 手元 gate が `UT_TDD_REAL_CLAUDE` が無いときに skip で合格に見せる |
| M25 | `機械検証` 列が非空なら、実行できる参照に解決できなくても (`目視`・`確認する`・存在しない test) 通す |
| M26 | 証跡の取得が完了した後の Stop 待ちの打ち切りを fail にする (L12 の合否と割れる) |
| M27 | 証跡の取得が未完のまま打ち切られた実行を合格にする |
| M28 | 切り替えの成否と active bundle の旧版から対象版への変化を見ず、同じ session の判定だけで合格にする |
| M29 | 有効な参照 (command) と人手の手順が同居する行を通す (段ごとのコードスパン・AT ID の対応付けを見ない) |
| M30 | launcher を含む全成分の変化を要求する (正常な互換更新を赤にする)、または launcher の変化だけで切り替え成立とみなす |
| M31 | 手順の各段にコードスパンを要求せず、列挙語と AT ID の引用だけで通す |

## 5. 変異と oracle の対応 (kill matrix)

表は、各変異について、代表の oracle と、それを赤にする assertion の位置を示す。網羅は主張しない (同じ変異が他の oracle でも赤になり得る)。表に書くのは、assertion の本文から確実に言える組だけで、どの変異にも代表が 1 つ以上ある。`UT_TDD_REAL_CLAUDE` が無い環境では 008・017 は `unverified` を記録するだけで、変異は検出されない。位置は oracle の番号と、その行の観測する判定の項番または記述である。

| 変異 | 代表の oracle | 赤にする assertion の位置 |
|---|---|---|
| M1 | 002 | `H2` の節の中の記述が `human_step_phrase` 0 件 |
| M2 | 001 | 表のセルの違反と地の文の違反の両方が出る |
| M3 | 001 | 違反がちょうど 3 件 (1 件目で止まらない) |
| M4 | 003 | (i)(ii) が `unverified_without_reason`、見出しの完全一致 |
| M5 | 004 | (1)(5) が `no_machine_verifier` |
| M6 | 005 | `人の操作を要しない` が `human_step_phrase` にならない |
| M7 | 007 | (3) の `L12-new.md` が glob で対象になり 3 件出る |
| M8 | 007 | (1)(2) の group・`SOURCE_DOC_LANE_OUTPUT_IDS` への登録 |
| M9 | 006 | 実 repo の L12 の違反が 0 件 |
| M10 | 008 | 人の入力を要した呼び出しが 0 回 |
| M11 | 009 | (ii) `session_id_changed` |
| M12 | 009 | (iv) 応答の文だけの差は合格 |
| M13 | 010 | (i)(ii) どちらも test が hang しない |
| M14 | 011 | (i) 「終了」は `unverified` で合格の数に入らない |
| M15 | 011 | (iii) `settings_diverged` |
| M16 | 012 | 6 つの欠けた証跡が `evidence_incomplete` |
| M17 | 013 | 2 秒の近傍で終了し、10 秒待たない |
| M18 | 013 | 判定が `block` |
| M19 | 014 | 対照 fixture では lock が残り、本体では残らない |
| M20 | 015 | 終了が 2 秒の近傍と 3 秒の近傍にそれぞれ出る |
| M21 | 016 | `onFailure` の無い settings は `allow_on_failure` |
| M22 | 013 | wrapper の子 process が残らない |
| M23 | 018 | fixture の settings が実行の前後で byte 同一 |
| M24 | 008 | `UT_TDD_REAL_CLAUDE` が無いとき `unverified` を記録する |
| M25 | 004 | (6)(7)(8) が `unresolvable_verifier` |
| M26 | 010 | (i) 証跡の取得後の打ち切りで `cli_run_timeout` は出ない |
| M27 | 010 | (ii) 取得が未完の打ち切りは `cli_run_timeout` の fail |
| M28 | 009 | (v)(vi) が `upgrade_not_effective` |
| M29 | 004 | (10) `step_without_executable`、(11) `verifier_not_bound` |
| M30 | 009 | (vii) launcher 据え置きの正常な更新は合格 |
| M31 | 004 | (12)(13) が `step_without_executable` |

host の kill との差 (実行器の模型と host が違う部分) は、表の対象外で、017 が走らない環境では検出されない。このため、AC-101 (b) の合格は 017 の証跡を要する (L6 §8)。

## 6. 範囲外と依存

- `AT-CANARY-UPGRADE-005` を CLI 化する改訂 (別の worker の PR) は、本書の oracle ではない。006 は、その改訂が入った後の実 repo の状態を判定する。
- CI での canary.10 から現行への in-place の版上げは FR-071 の oracle である。008 は、その版上げの経路を呼ぶだけで、実装の正しさは再検証しない。ただし、この実行で active bundle が旧版から対象版へ変わったこと (切り替えの成立) は 008 の合格条件である。
- CLI の process が終了すること (#2023) は、010・011 が `unverified` として記録するだけで、本書では判定しない。証跡の取得後の打ち切りは合否に含めず (L12 `AT-CANARY-UPGRADE-005` と同じ)、取得前の timeout は `cli_run_timeout` の fail とする。
- 実行の導入順は L6 §7.4 のとおり。Red の PR は 001〜018 を test にするが、`acceptance-human-step` の登録 (007 の (1)(2)) は Green の PR で行う。

## 7. 未決

L6 §10 を参照。特に、host の kill の方式 (017 の実測) と、#2023 の再現条件は、Red の PR より前に実測して、本書の 013・017 の期待値に反映する。

## 8. 改訂の記録

- 2026-12-24 (#3088): 画面操作の動詞だけで `human_step_phrase` にするのをやめ、同じ文に人の主語があるときだけにした。`CANDIDATE-U-HFACC-004` の (10) と `CANDIDATE-U-HFACC-005` の期待を改めた。
- 2026-12-01 (#2105): `CANDIDATE-U-HFACC-006` の入力を、`analyzeAcceptanceHumanSteps(docs)` への L12 の受け渡しから、HEAD の snapshot を root とする `checkAcceptanceHumanStep(root)` に改めた。期待 (違反 0 件) は変えていない。理由: #2103 の是正で、`analyzeAcceptanceHumanSteps` は resolver を省略すると AT の行の機械検証を必ず `unresolvable_verifier` にする (省略を検証成功として扱わない)。このため旧い入力では、実在の test に正しく対応付いた AT の行が 1 行でもあると 006 は緑にならない。新しい入力は、文書と参照先 (test・oracle・CI job) を同じ root で解決するので、旧い入力より強い (resolver なしでは検査できなかった解決と対応付けまで検査する)。cwd を既定の resolver にする案は、snapshot と cwd のずれで snapshot に無い test を誤って通すため採らなかった (advisor gpt-6.1-sol)。
