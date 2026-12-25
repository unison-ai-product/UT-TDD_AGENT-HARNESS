---
title: "consumer runtime 版上げ 受入テスト設計"
layer: L12
executed_at_layer: L12
artifact_type: test_design
status: draft
issue: 2023
---

# consumer runtime 版上げ 受入テスト設計 (Issue #2023)

## 1. 位置付けと境界 (#2023 の canary.10 公開前契約と #2163)

本書は公開済み `v0.2.0-canary.7` を使う consumer を、clone を作り直さずに
`v0.2.0-canary.10` 候補へ上げるリハーサルと受入条件を定義する。#2023 の公開前チェックと、
control が指定した canary.10 公開の事前条件 (Issue #2023 comments 7211001422,
7211033742) を一つずつ判定できる証跡に結ぶ。

これは新規導入用の `AT-DIST-002` / `AT-DIST-003` を置き換えない。版上げの実装契約は
`dev/docs/design/harness/L6-function-design/consumer-runtime-update.md`、単体・統合 oracle は
`dev/docs/test-design/harness/L7-unit/L7-consumer-runtime-update-test-design.md` が所有する。本書は
実 consumer での版上げ受入を扱う。§2〜§5 は当時の canary.10 公開前契約を記録し、公開後の E4 は §6 で定める。本書は AT-DIST-003 や
`dev/docs/test-design/harness/L12-acceptance/L12-pack-internal-canary-test-design.md` を改訂しない。

隔離 fixture は PR #2026 の `dev/tests/fixtures/rehearse-upgrade-canary-fixture.mjs` で定義される
(PR head `ee7ce989d14b96412b140f84cda53ef1635d5153`)。受入実行の fixture source revision / 計測対象は
同 PR の merge commit `64e4f9657b5aba565d2e85f2a303e2d99e354c6a` とする。fixture は main consumer に
canary.7 を導入し、linked
worktree を複数作り、1 本に canary.7 runtime、別の 1 本に runtime 無し、tracked dirty file を用意する。
canary.10 候補の版切替と手動 pointer rollback は、この fixture で §3 の手順に沿って確認する。

## 2. リハーサルの前提と開始条件

- 対象は `C:\dev` 配下に新規作成する disposable な repository とする。
- canary.7 の 5 asset (`.tar.gz`、`.tar.gz.sha256`、`.ut-tdd.mjs`、
  `.consumer-runtime.json`、`.consumer.sha256`) を同じ公開 tag のものとして受け取り、
  §4.1 / §6 の blob と SHA-256 検証が PASS であること。fixture script は公開 Release API の
  5 asset SHA-256 を照合する。CLI の外部 anchor は `.consumer.sha256` asset 自体の digest
  (`sha256:bb00b13e38d5ac978f8e65e8091fa578aa1de4a3e981f67032c79bd54e8cd019`) であり、runtime JSON の内部 attestation digest
  (`sha256:ae63ec343665166a672609f43cf6e0c659afa862082b90bfae7e4052f954cf93`) と混同しない。
  外部 anchor は公開記録から別途固定し、asset 内の値だけを信頼根にしない。
- **本書の `doctor` の意味** (2026-11-27 control 決定、#2023): 本書の手順と合格条件で「`doctor` が成功」と書くときは、consumer の導入・起動判定である `doctor --setup-smoke` が exit 0 (`checked=23, failed=0`) になることを指す (`docs/reference/setup-guide.md` §2 と同じ判定)。フラグなしの `doctor` は consumer の設計文書全体を検査するため、導入直後の consumer では赤になり得る。フラグなしの `doctor` は合格条件にしない。ただし、切替の前後と手動 rollback の後にそれぞれ `--json` で実行し、exit code と JSON の全文を参考の証跡として残す。フラグなしの `doctor` は、退行の oracle に**しない**。理由は 2 つある。(1) 版が変わると doctor の検査の集合そのものが設計どおりに変わるため、版をまたいだ比較では退行と仕様変更を区別できない。(2) 現行の `doctor --json` は検査ごとの詳細を集約・省略して出す (src/doctor/result.ts、src/doctor/db-projection.ts の先頭 8 件への制限など) ため、個別の違反を比べられない (#2034 r2 の実証)。版上げの退行は、`doctor --setup-smoke`、`status`、AT-001 の guard hook の正常系と拒否系、runtime identity と launcher の bytes の照合で判定する。フラグなしの doctor で個別の違反を比べられるようにするのは #2035 で扱う。
- main root は canary.7 runtime で `status` と `doctor` が成功すること。fixture は実際の
  `git worktree add` で linked worktree を作る。runtime 有り worktree は `--worktree` を持たない
  canary.7 の公開 launcher を使い、fixture 初期化に限って linked cwd から旧
  `setup --solo --consumer-runtime-release` 経路を通す。canary.10 での #2018 拒否は別途試験する。
  runtime 無し worktree には `.ut-tdd/`、launcher、active pointer を作らない。
- main runtime の launcher、`active.json`、active bundle は byte 単位で別の evidence directory
  に保存され、その SHA-256 と pointer が指す bundle の内容一覧を記録すること。
- runtime 有り worktree の tracked sentinel は実際に変更され、`git status --short` に変更として
  表示されること。sentinel はリハーサル中に checkout/reset で破棄しない。
- AT-CANARY-UPGRADE-006 の runtime 無し worktree 拒否確認は、AT-CANARY-UPGRADE-004 が同じ
  worktree に canary.10 を導入する前に行い、拒否後に runtime が無いままである証跡を取る。
- canary.10 候補の公開の前提条件 (公開の手順は runbook の所管): 公開対象 source commit の `harness-check` が green、#930
  と #2018 の Green が非著者 closing review PASS 後に merge 済み、AT-CANARY-UPGRADE-001〜006 が
  全て PASS、runbook §4.1 blob 照合と §6 SHA-256 が一致していること。ひとつでも欠ける場合は公開しない。

## 3. 受入テスト

| AT ID | 対象 | 手順 | 合格条件と必須証跡 | 機械検証 |
|---|---|---|---|---|
| `AT-CANARY-UPGRADE-005` | CLI の非対話実行による、切替をまたぐ session の受入 (PO の手操作なし) | (1) `claude -p` で拡張が同梱する本体 (`anthropic.claude-code-<版>\resources\native-binary\claude.exe`) を直接起動し (`CLAUDE_CODE_ENTRYPOINT` は CLI 起動のまま、拡張は使わない)、disposable consumer の `.claude/settings.json` を読ませて、main 切替前に開始した session で `Edit` と `Agent` を使い、各 `PreToolUse` を発火させる (2) session ID を固定して版を切り替え、切替後に `claude -p --resume <session ID>` で同じ session に対し同じ tool use (`Edit` の許可系と拒否系、`Agent` の許可系と拒否系) を行い、`Stop` の hook (`claude-memory-wake`、timeout 930 秒) の待ちで終了しないため、最後の tool result を受けた時点で打ち切る上限を置く (打ち切りは合否に含めない、`CANDIDATE-U-HFACC-010`) | 切替をまたぐ session は `--resume` の前後で同一 session ID。全 tool use で期待どおりの hook 判定 (許可 / 拒否と文言) が返り、各回の終了後に `test ! -e .git/index.lock` が成り立つ。操作記録 (claude.exe の絶対 path と版、argv、`CLAUDE_CODE_ENTRYPOINT`、session JSONL) に session ID、許可 / 拒否、exit / message、launcher SHA-256、active bundle の `release_id` / `compiled_esm_digest` を残す。許可系・拒否系のいずれかが欠ける、`index.lock` が残る、実機の拡張に頼って判定した場合は FAIL。実 CLI での実行は `UT_TDD_REAL_CLAUDE=1` の手元 gate で行う (#2107)。cold 1 回 → warm 2 回の計測は末尾の `## 未検証の確認` に置く | `CANDIDATE-U-HFACC-008`、`dev/tests/human-free-acceptance-cli-red.test.ts` |
| `AT-CANARY-UPGRADE-005B` | hook を登録どおりの timeout で直接起動する検査 (CLI で再現できない cold の timeout の補完、#1909) | `node dev/scripts/at-canary-upgrade-005b.mjs --consumer <dir> --host <claude.exe>` で、consumer の `.claude/settings.json` に登録された `work-guard` と `agent-guard` の command を、登録どおりの argv・env・timeout (値は変えない) で起動する (通常試行と、時間切れを必ず起こす試行の条件は表の後の「005B の試行の条件」による) | 通常試行は全件で判定が返る (fail-close の拒否を含む)。時間切れ試行は、登録 timeout を実際に超えたこと (経過時間 > 登録 timeout) を記録で示したうえで、host と同じ終了処理の後に、(a) 判定が block (拒否) で message が記録されている、(b) 子 process が終了している (pid の不在を確認)、(c) `.git/index.lock` その他の lock が残らない (`test ! -e .git/index.lock`)、の全てを満たす。時間切れが起きなかった試行 (登録 timeout 内に終了した) は、block と lock 非残留が未検査のため FAIL (未検査) とし、PASS に数えない。時間切れ試行が `work-guard` と `agent-guard` のいずれかで欠ける場合も FAIL。登録 command と timeout の値、argv、遅延注入の方法、各回の開始・終了時刻と所要時間、終了処理の方法、exit / message、子 process の有無、lock の有無を保存する。終了後に lock が残る場合は FAIL (版を直す対象)。 | `dev/tests/at-canary-upgrade-005b.test.ts`、`node dev/scripts/at-canary-upgrade-005b.mjs` |

### 005B の試行の条件

consumer の `.claude/settings.json` に登録された `PreToolUse` の `Edit|Write|MultiEdit` の `work-guard` と `Agent|Task` の `agent-guard` の command を、登録どおりの argv・env・timeout (値は変えない) で子 process として起動する。cold 条件 (cache なし) 1 回と warm 条件 2 回の各回で、`Edit` の許可 / 拒否と `Agent` の許可 / 拒否の tool use の値を与え、判定を確かめる (通常試行)。これに加えて、**時間切れを必ず起こす試行を `work-guard` と `agent-guard` の各 1 回以上必須とする**。登録 timeout の値は変えず、guard の処理を待たせる fixture または遅延注入 (例: guard が読む stdin の値・lock・外部 command の待ちを consumer 側の disposable な fixture で人工的に遅らせる) により、処理が登録 timeout を超えるようにする。方法は CLI から無人で実行できるものに限る。時間切れの時点で host と同じ終了処理 (host が使う signal / process 終了の方法) を行い、その後の判定と子 process の状態と lock の有無を検査する。

`AT-CANARY-UPGRADE-001`〜`004` と `006` は、canary.10 の公開前に control が disposable consumer で実行した受入であり、無人で再実行できる機械検証 (test・CI job) が repo に無いため、末尾の `## 未検証の確認` に置く (#2149)。

## 4. 判定と証跡

AT-CANARY-UPGRADE-001〜006 (005B を 005 の一部として含む) は公開前に全件 PASS 必須である (001〜004 と 006 の手順と合格条件は末尾の `## 未検証の確認` にある)。それらの結果と公開の前提条件の集約は、受入ではなく公開の手順の所管であり、下の「公開の前提条件の照合」に記す (L6 `human-free-acceptance.md` §7.2)。005 と 005B はいずれも PO の手操作を要さず、control または worker が公開前に実行する。特に 001 と 002 は、canary.7
launcher が新 bundle を起動すること、および `active.json` の手動復元で旧版が起動することを
別々に証明する。unit / integration tests の PASS や AT-DIST-003 の新規 install 証跡を、これらの
実 consumer 受入の代わりにしない。

証跡には consumer root、worktree path、candidate source SHA、canary tag、anchor、5 asset SHA、
実行した command と exit code、pointer / launcher / bundle inventory digest、dirty sentinel の
path と git status、Claude session の状態、判定者を含める。secret、provider credentials、個人
情報は記録しない。全行 PASS と事前条件の充足を確認してから control が runbook の公開操作を行う。

### 公開の前提条件の照合 (旧 `AT-CANARY-UPGRADE-007`)

公開対象 source SHA の `harness-check`、#930 / #2018 の merge SHA と非著者 closing review、AT-CANARY-UPGRADE-001〜006 の結果、runbook §4.1 の C1 blob 照合、§6 の 5 asset SHA-256 を照合する。全項目が対象 canary.10 候補の exact SHA / asset に結びついて PASS であること。check run URL、merge / review evidence、AT evidence、blob SHA、5 asset SHA と外部 anchor を公開判断 packet に記録する。欠落・別 SHA・再利用した古い canary の証跡は FAIL。この照合は受入ではなく、公開の手順 (runbook) の一部として control が行う。

## 5. AT-CANARY-UPGRADE-005 の改訂 (2026-11-30)

PO の指示 (2026-11-30、Issue #2023) により、`AT-CANARY-UPGRADE-005` を「人が VS Code で Claude を操作する」受入から、CLI (`claude.exe -p`) の非対話実行へ置き換えた。根拠は Issue #2023 の control の記録 (comment 7271756679): 拡張と CLI は同じ本体が同じ `.claude/settings.json` を読むため、`Edit` の許可 / 拒否、`Agent` の許可 / 拒否の判定と文言が一致することを 2026-11-30 に実測した (拡張の実機結果は comment 7270853266)。改訂は UTV4-FR-085 (`dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md`) に従う。

VS Code 前提の項目は次のとおり扱う。

| 旧項目 | 扱い |
|---|---|
| 切替をまたぐ session の同一 ID | CLI の `--resume <session ID>` で検査する (§6 の起動 1 と 2)。同等性は session ID と hook 判定の継続で見る |
| 同じ extension host で cold → warm を順に完了 | 切替後の process は cold 1 回と warm 2 回を直列に起動する (§6 の起動 2〜4)。host の同一性ではなく、時刻が重ならないこと、各回の終了後に lock が残らないことで見る |
| VS Code の完全終了と新しい起動 | process の終了と新規起動で置き換える。cold は hook cache・生成物を削除した状態から始める |
| host identity の記録 | claude.exe の絶対 path と版、argv、`CLAUDE_CODE_ENTRYPOINT` の記録で置き換える |
| cold の hook timeout (拡張の最初の `Edit` で 5 秒の timeout、`.git/index.lock` が残った実測、#1909) | CLI の 1 回の実行では再現しなかったため、005 では検出を保証しない。005B (登録どおりの timeout での直接起動) で補う |

**未検証 (CLI では確かめられないもの)**: 新しい folder の信頼確認と、最初の prompt を送るまで session が始まらない拡張固有の起動順は CLI に存在しないため、本書の受入対象にしない。拡張の起動経路に固有の cold の timeout が CLI で再現するかは未検証であり、005B の結果だけで拡張側の挙動を保証したとは主張しない。L7 `AT-835-008` の候補は拡張からの起動を条件にしており、本書の 005 はそれを置き換えず、cold 1 回 → warm 2 回の順序だけを参照する。

## 6. 公開後の E4 (2026-12-02、Issue #2163)

**旧版の選定条件**　登録済みの work-guard と agent-guard がともに E4 証跡を記録できる最初の公開版を、公開記録から特定する。起動 1 の旧版には、その最初の対応公開版より後に公開された対応版を使う。更新先はさらに後の対応公開版とする。run の証跡に、最初の対応公開版・選んだ旧版・更新先の各 exact tag と、それぞれを特定した公開記録を残す。この条件を満たす組が存在しない間は、理由を添えて E4 を「未実施」と記録し、provider 起動数を 0 とする。[control の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7337100456)

[control の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7332878535) により、E4 は公開完了後に行う Windows の独立した solo run とする。control が独立に指定した公開済みの exact tag と canonical source comment URL、および独立に供給された公開記録の写しを受け取り、正式 Release 本文の公開記録へのポインタが指定 URL と一致することを確かめる。[公開記録の照合契約](L12-pack-internal-canary-test-design.md) に従って tag、Release URL、Pack C1/C2、5 asset の実際の bytes と SHA-256、manifest、外部 consumer anchor を照合し、欠落・不一致なら導入前に停止する。公開前の 005B は独立した検査であり、4 起動の上限を維持する。

拡張同梱の `claude.exe` を Windows の disposable consumer で `-p` と `--max-turns 2` を指定して直接起動し、consumer の `.claude/settings.json` を読ませる。[L6 の起動予算](../../../design/harness/L6-function-design/hosted-pack-release-acceptance.md) に従い、各起動直前に run・OS ごとの通算枠を予約する。再試行前の使用数を確認できない場合や 5 回目の要求は起動前に拒否する。次の順で、前の process が終了してから次を起動する。

| 起動 | 対象と操作 |
|---|---|
| 1 | 旧版の main root で session を開始し、session ID を記録する。 |
| 2 | main root を公開対象版に切り替える。consumer の hook cache と生成物を cold 条件にし、起動 1 の ID で `--resume` する。同一 session の再開と cold 計測をこの 1 起動で行う。 |
| 3 | 更新後の runtime で warm 1 を行う。 |
| 4 | 更新後の runtime で warm 2 を行う。 |

各起動の直前に、runner は当該 run・OS・phase 専用の証跡ディレクトリを準備し、起動する host に `UT_TDD_E4_HOOK_EVIDENCE_DIR` を渡す。終了後、その起動で登録済み guard 自身が書いた完了記録を読み、実 session の tool use と result に tool ID で対応付ける。4 起動の各回で、4 操作の guard、判定・拒否文言、実 exit、開始・終了と所要時間を照合する。欠落、重複、未完了、別の run・phase・tool ID の記録は未達とし、取得済みの証跡と理由を残す。[L6 の guard 観測契約](../../../design/harness/L6-function-design/human-free-acceptance.md)・[L7 の回帰条件](../L7-unit/L7-human-free-acceptance-test-design.md)

旧版の起動を含む各回で、`Edit` の許可 (clean な file) と拒否 (別 lane の uncommitted file)、`Agent` の許可 (allowlist 内の type) と拒否 (allowlist 外の type) を実際の tool use と結果で照合する。各回の終了後に `.git/index.lock` が無いことを確認する。4 判定のいずれかが不足した場合、session ID が一致しない場合、起動が重複した場合、lock が残った場合は未達とする。2 turns で成立しない場合は取得できた証跡と不足した判定を control に返す。turn 上限は維持し、再試行でも通算起動数を戻さない。

4 起動それぞれの 4 判定、計 16 件の結果と拒否の文言を証跡として残す。各回で必要な結果を取得後、`Stop` hook の待ちで終了しなければ §3 の AT-CANARY-UPGRADE-005 と同じ終了待ちの上限でその process を打ち切り、自然終了を未検証として記録する。打ち切り後も process の終了と lock の不在を確認してから次の起動に進む。結果取得前の timeout は未達とする。

runner は 1 コマンドで実行する。証跡 JSON に run・OS・phase ごとの予約番号、実際に起動した `claude.exe` の絶対 path と版、argv、`CLAUDE_CODE_ENTRYPOINT`、session ID、終了後の lock 検査結果を残す。実 session JSONL の tool use と対応する tool result を各 hook の判定、文言、exit code と照合する。起動ごとの開始・終了時刻と各 hook 自体の開始・終了および所要時間を記録する。JSONL の tool use 時刻だけでは hook の所要時間を確定できない。launcher の SHA-256 と active bundle の `release_id`、`compiled_esm_digest`、実際の compiled bytes の SHA-256 を照合し、起動 1 は旧版、起動 2〜4 は指定した公開版であることを確認する。secret、provider credentials、個人情報は証跡に含めない。

実 host が返した判定・文言と上記の必須証跡がすべてそろい、同一 run の条件を満たしたときだけ exit 0 とする。失敗・証跡欠落・未実施は非ゼロで、取得済みの結果と未達理由を残す。fixture による検証は runner の回帰検査として記録する。公開版の E4 完了には実 host の証跡を要する。

## 未検証の確認

- `AT-CANARY-UPGRADE-001` (対象: canary.7 launcher の canary.10 bundle 互換。canary.10 の公開時の確認で、以後の版上げは launcher を置き換える (`consumer-runtime-update.md` §9.1)) 手順: canary.10 候補を main root で正式な版上げ経路から導入する。canary.7 から保存した launcher をそのまま使い、`status`、`doctor`、Claude / Codex の guard hook 2 本を確認する。切替前後の `.claude/settings.json` を隔離した証跡に保存する。 合格条件と必須証跡: 全 command が期待する success / hook 判定で終了し、launcher の bytes は切替前と同一。設定差分は L6 §3.2 の2件に限る。実行 command、exit code、runtime identity、launcher と設定の SHA-256、hook の正常系・拒否系結果を保存。launcher の置換や source checkout への fallback があれば FAIL。 未検証: 無人で再実行できる repo 内の test・CI job が無い。canary.10 の公開前の実行記録は #2023 にある (機械検証への置き換えは #2149)。
- `AT-CANARY-UPGRADE-002` (対象: 旧版保持と手動 rollback) 手順: 切替前後で旧 active bundle の全 file bytes / digest を比較する。切替後の disposable consumer で、保存した canary.7 の `active.json` と移行前の `.claude/settings.json` を復元し、canary.7 launcher から `status` と `doctor` を起動する。候補側に戻す場合は候補側の pointer と設定を対で復元する。 合格条件と必須証跡: 旧 bundle が欠落・変更なく残り、復元した pointer と設定の bytes は保存した canary.7 と一致し、旧版 `status` / `doctor` が成功する。復元前後の pointer と設定の bytes、bundle file inventory + SHA-256、command 出力を保存。pointer の部分書換え・旧 bundle の再生成は FAIL。 未検証: 無人で再実行できる repo 内の test・CI job が無い。canary.10 の公開前の実行記録は #2023 にある (機械検証への置き換えは #2149)。
- `AT-CANARY-UPGRADE-003` (対象: すでに canary.7 runtime がある linked worktree と tracked dirty sentinel) 手順: main の版上げ前後で runtime 有り worktree の runtime tree / pointer と `fixture/dirty-sentinel.txt` の bytes / SHA-256 / `git status --short` を採取し、その worktree から launcher を起動する。 合格条件と必須証跡: worktree runtime tree / pointer と dirty sentinel の bytes が切替前後で byte 同一で、sentinel は切替後も tracked modification として残り、canary.7 `status` が起動する。main と worktree は root-bound manifest / history が異なり得るため bundle tree 全体の一致は要求せず、`release_id`・`artifact_set_digest`・`compiled_esm_digest` と compiled `ut-tdd.mjs` bytes で同じ版と判定する。各 root の pointer / launcher / bundle の独立した前後 SHA-256 snapshot を保存する。 未検証: 無人で再実行できる repo 内の test・CI job が無い。canary.10 の公開前の実行記録は #2023 にある (機械検証への置き換えは #2149)。
- `AT-CANARY-UPGRADE-004` (対象: runtime 無し worktree と runtime 再導入経路) 手順: runtime 無しの linked worktree で launcher / active pointer が存在しないことを確認し、切替後に main launcher から `setup --worktree <path>` を行う。次に AT-003 の切替前後 evidence を保存してから、同じ fixture の runtime-old worktree の `.ut-tdd/` を別途退避し、そこにも main launcher から `setup --worktree <path>` を行う。旧 pointer / bundle を新 root へコピーしない。 合格条件と必須証跡: 両経路で main の pin に一致する canary.10 runtime が入り、`status` と guard hook が成功する。削除・再導入の対象は専用 disposable worktree のみ。worktree の release identity、launcher / pointer SHA-256、status / hook 結果を保存。異版を残したままの更新・main 以外からの Release 取得は FAIL。 未検証: 無人で再実行できる repo 内の test・CI job が無い。canary.10 の公開前の実行記録は #2023 にある (機械検証への置き換えは #2149)。
- `AT-CANARY-UPGRADE-006` (対象: consumer 独自 script と #2018 入口拒否) 手順: disposable consumer の独自 script に `node <candidate-assets>/v0.2.0-canary.10.ut-tdd.mjs setup --solo --consumer-runtime-release <candidate-assets> --expected-consumer-digest <anchor>` を設定する。版付き Release asset は絶対 path で直接起動し、runtime-old と、AT-004 の setup 前の runtime-absent の各 cwd で script を実行する。 合格条件と必須証跡: 両 linked cwd で `worktree_entry_options_invalid`、exit 1 が返り、前後の main / worktree runtime tree と runtime-absent の runtime 無し状態が一致する。script と Release asset の SHA-256、cwd、実 command、前後の tree digest、出力と exit code を記録する。旧入口を使っている運用向けに、release note に `setup --worktree <path>` への置換を記載する。 未検証: 無人で再実行できる repo 内の test・CI job が無い。canary.10 の公開前の実行記録は #2023 にある (機械検証への置き換えは #2149)。
- `AT-CANARY-UPGRADE-005` の (3) 計測: 切替後に新しい process で AT-835-008 ([L7-session-start-order-test-design.md](../L7-unit/L7-session-start-order-test-design.md)) と同じ順で cold 1 回 → warm 2 回を直列に起動し (各回は前の process の終了を待ち、時刻を重ねない。cold は consumer の hook cache・`.ut-tdd/` の生成物を削除した状態から始める)、各回で `Edit` と `Agent` の許可系・拒否系を確かめ、時刻が重ならず、各回の終了後に lock が残らないこと。所要時間は hook 単体の開始・終了を使い、JSONL の tool use 時刻だけで代えない。未検証: 実 CLI の計測を無人で再実行する test が repo に無い (#2149、実 CLI の手元 gate は #2107、公開後 E4 は #2163)。
