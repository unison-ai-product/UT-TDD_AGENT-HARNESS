---
title: "L7 consumer runtime 版上げ テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-runtime-update.md
status: confirmed
updated: 2026-12-07
issue: 930
---

# consumer runtime の版上げ テスト設計 (issue #930)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/consumer-runtime-update.md` の §3 版上げの流れと canary.7 Claude guard の移行、§4 切り替えと失敗、§5 旧 generation の保持、§6 worktree の扱い、§9 採択した決定である。oracle ID は `U-RTUPD-001`〜`014` として本書で一意に宣言する。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` と `function-spec.md` には触れない。それらへの追記は #2016 (#1970 の契約) の merge 後に別 PR で出す。

凍結済みの `U-PACKRT-010` (`dev/tests/pack-consumer-runtime-release.test.ts`) は Red PR では既存テストと citation を保持する。新しい `U-RTUPD-*` の Red tests は `dev/tests/consumer-runtime-update-red.test.ts` に置く。正式昇格では旧 test block を削除し、同 file の worktree rejection test 005 を `U-RTUPD-005` と `U-PACKRT-010` の両方で citation される formal test にする。`dev/tests/pack-consumer-runtime-release.test.ts` の旧 test block と row 66 の path 更新、Red file の label 更新を一つの昇格差分に含める。`dev/tests/consumer-worktree-setup-red.test.ts:470` (`U-CWTRT-005`) は改めず、004 と 006 がその維持を補う。

## 2. fixture

- 一時ディレクトリに git repo を作る。worktree の oracle では `git worktree add` で linked worktree を作る。実 repo・実 `.git`・実ネットワークは使わない。
- 版 A と版 B の 2 つの Release directory を、テスト用に生成した小さな asset と anchor digest で作り、既存の導入経路で版 A を入れてから版 B を流す。remote 取得はしない (#481)。
- 障害注入は、rename の前の失敗には既存の fault 注入点 (`atomicRenameActivePointerCAS`、`src/setup/consumer-node-runtime.ts:1203`。実 rename の前に呼ばれる) と、bundle 実体化の途中の失敗を使う。**実 rename の失敗**は、fault 注入点ではなく実 rename の呼び出し (`renameSync(pointerTemp, pointerPath)`、同 `:1204`) に差し込む。テストは `node:fs` の `renameSync` を spy で包み、移動先が `active.json` の path である呼び出しだけを、実行前に数えて `EPERM` を投げる (他の path の rename は素通しにする)。fault 注入点は rename の前なので、そこで投げても rename は 0 回になり、rename の失敗や試行回数の oracle には使えない。Windows の実 OS の再現は L6 §10 の実測 3 に分ける。
- 書き込みの観測は、`node:fs` の `writeFileSync`・`renameSync`・`truncateSync`・`openSync`・`appendFileSync` を spy で包み、`active.json` の path (と rename の移動先) に向く呼び出しを順に記録して行う。reader の割り込みは、`renameSync` の呼び出しの前後に挟む hook で `active.json` を読み、結果を記録する。
- 「版が同じ/違う」は、bundle の `ut-tdd.mjs` の bytes か receipt で判定する (`active.json` の `bundle_digest` は導入先の path を含むので使わない)。
- 「tree 同一」は、`.ut-tdd/` 配下と consumer root の全 file の相対 path・mode・sha256 の一覧の完全一致で判定する。

## 3. 候補の oracle

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `U-RTUPD-001` | 成功の切り替えと旧 bundle の保持 | 入力: main root に版 A が有効。版 B の Release と外部 anchor で `setup --solo --consumer-runtime-release` を再実行する。期待: exit 0。`active.json` が版 B の generation の bundle を指す。版 A の bundle・receipt・identity の全 file が、実行前と byte 同一のまま残る。`ut-tdd status` が版 B で動く。反例: 版 A の bundle の file が 1 つ変わる、消える、pointer が版 A のまま |
| `U-RTUPD-002` | pointer 切り替え前の失敗は旧版のまま | 入力: 版 A が有効。(a) 版 B の digest を 1 byte 変える、(b) anchor を誤る、(c) 新 bundle の実体化の途中で失敗を注入する、(d) pointer の rename の直前 (`atomicRenameActivePointerCAS`) で失敗を注入する。期待: いずれも非 0 で、`active.json` の bytes と mode が実行前と同一。consumer tree が実行前と同一 (書きかけの新 bundle が残らない)。(a)(b) は既存の検証失敗の符号で、新しい符号は出ない。反例: pointer が版 B を指す、新 bundle の残骸が残る、tree に差がある |
| `U-RTUPD-003` | EPERM は自動で再試行しない | 入力: `renameSync(pointerTemp, active.json)` の呼び出し (fault 注入点ではない) に `EPERM` を投げる spy を差し込み、`active.json` を移動先とする rename の呼び出し回数を数える。期待: その rename は **ちょうど 1 回**だけ試され、再試行しない (rename の内部の再試行・待機後の再実行も 1 回を超えて数えるので検出できる)。rename の前の失敗として、旧 pointer の bytes と mode が保たれ、一時ファイル (`.active-*.tmp`) が残らず、非 0 で返る。pointer の mode の復元 (`chmod`) が失敗する場合と、rename の後の失敗 (fsync の失敗) を注入した場合は `consumer_runtime_indeterminate` で fail-close し、成功を装わず、旧版への巻き戻しを試みない。反例: rename が 2 回以上、rename の呼び出しが 0 回 (注入が rename より前で投げている)、成功の偽装、indeterminate でなく通常の失敗として返る |
| `U-RTUPD-004` | 同じ `release_id` で artifact が違うものは拒否 | 入力: 版 A が有効。同じ `release_id` で `artifact_set_digest` または compiled ESM の digest が異なる Release (anchor は正しい) を流す。期待: `generation_receipt_mismatch` 系の既存の検証失敗の符号で非 0。新しい `release_id` を求める。consumer が `generation_id` を採番し直して通さない。pointer と tree が実行前と同一。反例: 通る、新しい `generation_id` が作られる |
| `U-RTUPD-005` | worktree の拒否は維持する | 入力: main が版 A から版 B へ切り替わった後、版 A が入っている linked worktree へ `setup --worktree <path>` を流す。期待: `consumer_runtime_update_unsupported` で非 0。worktree の tree と main の pointer、共有キャッシュが実行前と同一。さらに、linked worktree を cwd にして `setup --solo --consumer-runtime-release` を流すと、worktree に runtime が有っても無くても、入口で main root か否かを判定して拒否する (#2018 の修正後の挙動)。worktree に `.ut-tdd/runtime/` が作られない。反例: worktree の pointer が版 B へ変わる、main root でない cwd で導入・版上げが成功する、worktree に独立した active.json ができる |
| `U-RTUPD-006` | main と版が合わない worktree は旧版のまま動く | 入力: main が版 A、worktree が版 A の状態から、main を版 B へ切り替える。期待: worktree の `.ut-tdd/runtime/` の全 file が不変。worktree の launcher が旧版 A の bundle で起動し、`status` が版 A を示す。共有キャッシュの版 A の既存 generation が消えない。main の切り替えが worktree の pointer に触れない。反例: worktree の起動が失敗する、worktree の pointer が書き換わる、キャッシュの版 A が消える |
| `U-RTUPD-007` | `operation_id` は決定的で、旧との連続性が束縛される | 入力: 版 A から版 B へ切り替える。期待: 版 B の `operation_id` が `packrt-` + `hash(tag + NUL + generation_id)` の先頭 24 桁と一致し、同じ入力で 2 回生成しても同じ値になる (ランダム採番でない)。版 A の `operation_id` を流用しない。新 history record の `prior_bundle_digest` が版 A の bundle の digest、`prior_history_tip_digest` が版 A の history tip の digest、`history_sequence` が版 A の次の値である。反例: 乱数の ID、旧 ID の流用、連続性の欠落 |
| `U-RTUPD-008` | 互換でない launcher は切り替えの前に拒否 | 入力: 版 B の bundle が、7 ファイルの集合を変える、または launcher が検査する history の形式を変える Release を流す。(補足: launcher 出力 (`renderConsumerNodeWrapper`) が、旧 launcher で検証できない pointer・receipt・history の形を要求する場合も同じ。) 期待: 切り替えの前に、既存の検証失敗の符号で非 0。新しい符号は出ない。pointer と tree が実行前と同一。ファイル集合と history の形式が不変の Release (canary.8 から canary.9 の相当) では通り、launcher を書き換えず据え置く。反例: 切り替え後に旧 launcher の起動が失敗する、launcher を書き換える |
| `U-RTUPD-009` | 同じ版の再実行は idempotent | 入力: 版 B へ切り替えた後、同じ版 B の Release で再実行する。期待: `already-installed` で exit 0。新しい history record を足さない。移行対象の旧 guard がない fixture では tree が不変。反例: 版が重複して実体化される |
| `U-RTUPD-010` | active pointer の公開は原子的 (L6 §3.4) | 入力: 版 A から版 B へ切り替える間、(1) `active.json` の path に向く書き込み系の呼び出し (`writeFileSync`・`truncateSync`・`openSync` の書き込み flag・`appendFileSync`) を記録する。(2) 実 rename の前後 (hook) と、一時ファイルの書き込みの途中で、別の reader が `active.json` を繰り返し読む。期待: `active.json` への直接の書き込み・truncate は **0 回**。新しい pointer の内容は同じ directory の一時ファイルに書かれ、`active.json` を移動先とする rename が **ちょうど 1 回**で公開する。reader が観測した全ての内容は、完全な旧 pointer か完全な新 pointer のどちらかで、`JSON.parse` と pointer の schema を通る。反例: `active.json` を truncate してから分割して書く実装 (途中の空・不正 JSON が reader に見える、直接の書き込みが 1 回以上)、一時ファイルを経ずに上書きする実装、rename が 2 回以上、同じ directory でない一時ファイル |
| `U-RTUPD-011` | rename の失敗と新 bundle の片付けの失敗は indeterminate (L6 §4) | 入力: `active.json` を移動先とする rename に `EPERM` を投げ、さらに新 generation の bundle の片付け (`rmSync` の bundle への呼び出し) にも失敗を注入する。期待: `consumer_runtime_indeterminate` で fail-close し、非 0。成功を装わない。旧 `active.json` の bytes と mode は実行前と同一のまま (旧 pointer は無傷)。旧 bundle は byte 同一。片付けに失敗した新 bundle の残骸は隠さず残り、それを理由に pointer を新版へ進めない。比較として、rename だけが失敗し片付けが成功する場合は 002 の失敗 (通常の非 0、新 bundle の残骸なし、tree 同一) になる。反例: 通常のエラー符号で返し残骸を残す実装、片付けの失敗を握りつぶして成功または通常の失敗にする実装、旧 pointer が変わる |
| `U-RTUPD-015` | main の launcher が無いときは公開前に拒否 | 入力: main root の `.ut-tdd/bin/ut-tdd.mjs` を消した状態で、版 B の Release を流す。期待: 公開前に、既存の符号 `consumer_runtime_setup_snapshot:launcher` で非 0。pointer の bytes と tree が実行前と同一。`consumer_runtime_update_unsupported` (worktree の別版専用) は出ない。反例: 版を切り替える、worktree 専用の符号を返す |
| `U-RTUPD-016` | UTF-8/BOM と NUL byte 拒否 | 入力: BOM 付き・なし UTF-8 の両設定に日本語と既存 event を含める。期待: BOM は解析時に除去し、書き込む場合は launcher の有無によらず BOM なし UTF-8 にする。別 fixture で invalid UTF-8 bytes と、strict UTF-8 decoder が受理する NUL byte (`0x00`) を各々片方の設定へ注入する。前者は `invalid UTF-8`、後者は `NUL byte is not allowed` と path を示して非 0。両設定・runtime tree は byte 同一で、JSON parse error 扱いに丸めない。 |
| `U-RTUPD-017` | update / already-installed の拒否と例外形 | 入力: canary.7 hook 移行を伴う版上げ・同版再実行で一方の preflight を失敗させる。期待: preflight 失敗は `status` success payload を返さず Promise を reject し、Error message は `<relative path>: <fixed reason>` を含む。版上げでは publish 前なので pointer と全 file が不変。同版再実行でも `already-installed` を返さず reject し、pointer / bundle / history は不変。比較として publish 後の migration failure は `consumer_runtime_indeterminate:post_publish=` (同版 replay は `consumer_runtime_indeterminate:settings_migration=`) で reject し、成功 status を返さない。CLI は非 0 とする。 |
| `U-RTUPD-018` | JSON parse error の秘密本文非露出 | 入力: 不正 JSON に明確な偽物 secret marker を含める。期待: 診断は path と取得可能なら行・列に限定され、marker や例外本文を含まない。 |
| `U-RTUPD-019` | root / hooks / 全 event の schema 検証 | 入力: root に array/null、`hooks` に array/string、template に無い独自 event key に object/string を個別に与える。期待: root は `expected JSON object`、hooks は `hooks must be an object`、event 値は `hooks event value must be an array` と path を示して非 0、設定 file は不変。未知 event も検証対象に含む。 |
| `U-RTUPD-020` | 両設定の検査順・file type・書込対象 | 入力: 片方を directory、symlink、read error、または変更予定の read-only file にし、他方には有効な hook 追記を必要とする状態にする。期待: 両方を検査してから書き始め、いずれかの失敗時は runtime publish をせず両設定と tree を不変にする。symlink と directory は書込不要でも拒否する。変更不要で有効な通常 file は read-only でも許容し、実際に bytes が変わる対象だけ書込可否を要求する。両 file 不在と `hooks` 無しの正常 object は許容し、新規生成対象は親 directory の書込可否を検査する。BOM 除去が必要なら既存 hook file も write target。dry-run は検査のみで一切書き込まない。 |

### #2038 の追加 oracle

公開 canary.7 の設定を元に、main root の版 A から版 B へ切り替える既存 fixture に設定を加える。

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `U-RTUPD-012` | 正規の旧 guard 登録の移行 | 公開 canary.7 が生成した設定の stock 2件を持つ main を版上げすると、現行の bootstrap と `onFailure: "block"` に切り替わる。runtime がない cwd で生成引数を Node に渡すと exit 2 になる。対象の matcher object (guard の2つと、canary.7 の記録 hook の2つ。記録 hook の移行は [L7 recording-hook-timeout-upgrade-migration](L7-recording-hook-timeout-upgrade-migration-test-design.md) の `CANDIDATE-U-RECHOOKMIG-011` が固定する) を除く全 bytes は fixture と一致する。launcher の bytes は版上げの前後で一致する。反例は古い直接起動が残る、利用者設定が再整形される、runtime 不在でも処理を止められない。 |
| `U-RTUPD-013` | 同版再実行による回復と冪等性 | 現行版が有効で対象の旧設定が残る main で、同じ Release の setup を流すと `already-installed` で設定だけを移行する。bundle・pointer・history は byte 同一。移行済みで BOM なし、または harness の hook はあるが移行対象がない BOM なし設定は再実行で書き込まない。既存 hook 設定に BOM がある場合は BOM 除去を1回だけ書き込み、次の再実行では書き込まない。harness の hook が 1 つも無い設定には利用者の hook を残して harness の hook を1回だけ追記し、次の再実行では書き込まない (L6 §3.3)。反例は設定が移行できない、history が増える、BOM なしの移行済み設定が再保存される。 |
| `U-RTUPD-014` | 設定の置換と切替後の失敗 | 版上げ中に設定を移動先とする rename へ失敗を注入する。設定への直接書き込みは0回。設定は元の bytes と mode のままで、一時ファイルを片付ける。active pointer は版 B を指し、`consumer_runtime_indeterminate` で非0を返す。同版再実行でも設定の置換に失敗すれば同じ符号となる。障害を除き版 B を再実行すると `013` の結果になる。pointer の公開前に失敗する `002` では設定を含む tree 全体が元のまま。 |

### 中断・破損からの復旧の oracle (L6 §4.1)

テストは `dev/tests/directory-lock.test.ts` (001・002)、`dev/tests/consumer-runtime-recovery.test.ts` (003〜008) と `dev/tests/consumer-setup-concurrency.test.ts` (009・010) に置く。

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `CANDIDATE-U-RTRECOV-001` | 死んだ持ち主の lock の引き継ぎ | 入力: 終了した pid の記録が 1 件、または引き継いだ側も終了して 2 件ある lock。期待: 取得でき、取得中は 2 本目を拒否し、解放で directory が消える。反例: 1 回しか引き継げない |
| `CANDIDATE-U-RTRECOV-002` | 確かめられない lock を残す | 入力: 生きた pid、別の host、壊れた記録、記録の無い lock。期待: busy で拒否し、lock の中身は不変。記録が無いときは確認と削除の案内を出す。反例: 記録の無い lock を奪う |
| `CANDIDATE-U-RTRECOV-003` | 中断した版上げの再実行 | 入力: 死んだ持ち主の lock、書きかけの staging、pointer の一時ファイル、書き込み可能な `active.json`。期待: 同じ Release の再実行が成功し、残骸が無く、history は 2 件。反例: 残骸で `consumer_runtime_permission` になる |
| `CANDIDATE-U-RTRECOV-004` | 取れない lock では何も変えない | 入力: 生きた持ち主、または記録の無い lock。期待: `consumer_runtime_lock_busy` に path が入り、tree は実行前と同一。反例: 復元処理が持ち主の書き込みを消す |
| `CANDIDATE-U-RTRECOV-005` | 移動した導入先の作り直し | 入力: 導入後に directory を改名し、同じ Release を流す。期待: 成功し、新しい attempt の bundle と sequence 0 の history になり、旧 bundle は byte 同一。2 回目は `already-installed`。反例: 元の path へ書く |
| `CANDIDATE-U-RTRECOV-006` | 複製先の作り直し | 入力: 導入済みの directory を複製し、複製先で流す。期待: 複製先だけが変わり、元の tree は不変 |
| `CANDIDATE-U-RTRECOV-007` | 確かめられない runtime は作り直さない | 入力: manifest が読めない、または別の product。期待: 従来の符号で拒否し、tree は不変 |
| `CANDIDATE-U-RTRECOV-008` | 記録の版の検査を通す | 入力: 置き換えられる世代の snapshot を壊してから移動する。期待: 記録の版の不整合で拒否し、tree は不変。反例: 世代を不明として検査を素通りする |
| `CANDIDATE-U-RTRECOV-009` | 並んだ setup の後の側は何も消さない | 入力: 後の setup が復元用の写しを取った後、lock を取る前に、別の setup が同じ導入先で完了する。後の setup は (1) pointer の照合、(2) lock を取る前の検証、(3) 照合の後の lock の解放、で失敗する。期待: (1)(2) は `consumer_runtime_identity_mismatch`、(3) は `consumer_runtime_indeterminate` で終わり、どれも先の setup が書いた `active.json`、launcher、`AGENTS.md` が残る。反例: 古い写しへ戻して file を消す |
| `CANDIDATE-U-RTRECOV-010` | 初回導入での hook の移行 | 入力: canary.7 が生成した `.claude/settings.json` と `.codex/hooks.json` を持ち、runtime の無い導入先で setup を 1 回流す。期待: 両 file の記録 hook の timeout が現行の予算になり、`written` に両 file が 1 回ずつ並び、`doctor --setup-smoke` が通る。`--setup-smoke` は timeout を見ないので、値を直接比べる。反例: 2 回目の setup まで赤のまま、記録 hook の移行だけが抜ける |
| `CANDIDATE-U-RTRECOV-011` | 遅れた setup は残した旧 bundle を消さない | 入力: 版 A の初回導入の setup が写しを取った後、別の setup が版 A の導入と版 B への版上げを終える。期待: 遅れた setup は `consumer_runtime_identity_mismatch` で終わり、`active.json` は版 B のまま、版 A の旧 bundle は byte 同一で残る。反例: 残骸の片付けが旧 bundle を消す |
| `CANDIDATE-U-RTRECOV-012` | 初回導入での移行の失敗と再実行 | 入力: `010` の導入先で、`.claude/settings.json` を移動先とする rename に `EPERM` を投げる。期待: `consumer_runtime_indeterminate` で終わり、設定は元の bytes、active pointer は公開済みのまま。障害を除いた同じ Release の再実行は `already-installed` で移行を完了する |

## 4. 実測の結果と前提

- 旧 launcher の互換 (L6 §10 の実測 2) は完了した。canary.8 と canary.9 で launcher は byte 同一であり、008 の互換は「bundle のファイル集合 (7 ファイル) と、launcher が検査する history の field の形式を変えないこと」で判定する。sha256 `3b1c3d67…` (11310 bytes) は観測であり、oracle の定数にしない。
- linked worktree を cwd にした導入は拒否されず、main と違う版が入ることを確認した (L6 §10.1、#2018)。**#2018 の修正は #930 の Green の前提**であり、005 と 006 はその修正後の挙動と整合する。
- Windows の実 EPERM は再現していない。003 の Windows の oracle (fault 注入の `EPERM`) で契約を固定する。
- 版の同一性は、`active.json` の `bundle_digest` (導入先の path を含む) ではなく、bundle の `ut-tdd.mjs` の bytes か receipt で見る。

## 5. Red の順序

契約 PR (本書と対の L6) → Red (`it.fails`、001〜011) → 昇格 (本書の正式宣言と Red の test-label citation を同じ src-free PR で formal ID に揃える) → Green (最小実装) → Refactor の順で入れる。Red PR は `dev/tests/pack-consumer-runtime-release.test.ts` の既存 `U-PACKRT-010` を維持し、`dev/tests/consumer-runtime-update-red.test.ts` に新しい `U-RTUPD-*` tests を追加する。正式昇格は、同 file の test 005 の label に `U-RTUPD-005` と `U-PACKRT-010` を併記し、`dev/tests/pack-consumer-runtime-release.test.ts` の旧 `U-PACKRT-010` block を削除して row 66 を新 test file へ再リンクする一つの src-free 差分にする。#2023 の control 指示により、本書の正式宣言と `CANDIDATE-U-PACKRT-010` の契約修正を #2016 後の共有 `function-spec.md` / L7 unit-test index より先に用意する。昇格時の `oracle-test-trace` は test-label citation の正式 ID 化まで Green と見なさない。
