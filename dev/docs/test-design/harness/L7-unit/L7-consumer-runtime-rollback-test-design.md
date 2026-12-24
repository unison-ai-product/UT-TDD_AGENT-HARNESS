---
title: "L7 consumer runtime rollback test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-runtime-rollback.md
parent_doc: dev/docs/design/harness/L6-function-design/consumer-runtime-rollback.md
status: confirmed
updated: 2026-12-04
issue: 481
---

# consumer runtime の rollback 経路 テスト設計 (issue #481、UTV4-AC-083 (e) / UTV4-AC-095 (e))

改訂履歴:

- 2026-12-04 初版 (#481)。理由: 対の L6 `consumer-runtime-rollback.md` の初版と同時に、rollback の CLI・戻し方・記録の版の検査・失敗の扱いの oracle を固定するため。
- 2026-12-04 r3 (#481、PR #2255 r2 の [P1])。理由: 019 が完成済みの文字列の注入だけで、現在の Node の identity の組み立ての誤り (`process.versions.node` と `process.version` の取り違え) を検出できなかった。019 に、実際の port で identity を作り、既存の setup の経路で作った identity と一致することを見る (e)(f) を足した。
- 2026-12-04 r2 (#481、PR #2255 r1 の [P1])。理由: 既存の `verifyNodeGeneration` が現在の Node と照合すると誤って書いていた。L6 §6 手順 4b に新設した現在の Node との照合の oracle `CANDIDATE-U-RTRB-019` を足した。

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/consumer-runtime-rollback.md` (未実装の目標契約)。本書はその §3 決定、§4 CLI、§5 戻せる generation と保持、§6 rollback の流れ、§7 記録の版の検査との関係、§8 退避、§9 失敗と indeterminate、§10.1 の setup 経路の前提を検証する oracle を定義する。

- 判定関数 `startRollback` の中身は `L7-record-schema-compat-test-design.md` の `U-RECSCHEMA-*` が、`buildRollbackGateInput` の入力の組み立ては `L7-record-schema-update-gate-test-design.md` (PR #2242、head `3213bb9734caac7386a34bcb2a9033574901a53e`) の `CANDIDATE-U-RSUPG-*` が持つ。本書は重ねず、rollback の経路がそれを**呼ぶ順序と結果の扱い**だけを見る。
- pointer の公開の原子性・EPERM の非再試行は `L7-consumer-runtime-update-test-design.md` の `U-RTUPD-003`・`010`・`011` が持つ。本書は、rollback が同じ port 列を通ることだけを見る。
- 候補 ID `CANDIDATE-U-RTRB-001`〜`019` を宣言する。oracle ファミリ ID `U-RTRB` は `git grep RTRB` で未使用を確認した (2026-12-04、`17c1be22b`)。正式 ID への昇格は契約 → Red (`it.fails`) → 昇格 PR で 1:1 に行う。Red の test は `dev/tests/consumer-runtime-rollback-red.test.ts` に置く。共有の `L7-unit-test-design.md` への索引行は昇格 PR で足す。

## 2. fixture の共通の約束

- `consumer-runtime-update` の既存の fixture (`dev/tests/support/consumer-runtime-update-fixture.ts`) と同じく、使い捨ての git repo を consumer root にし、版 A・版 B・版 C の 3 つの Release directory (テスト用に生成した小さな asset と anchor digest) を作る。実 repo・実 `.git`・実ネットワークは使わない。
- **基本の状態 S**: 版 A を install し、版 B へ setup で版上げした状態。active は版 B、history は `install(A)`・`update(B)` の 2 record、`bundles/` に A と B の bundle がある。
- 「版が同じ/違う」は bundle の `ut-tdd.mjs` の bytes か receipt で判定する (`active.json` の `bundle_digest` は導入先の path を含むので使わない、`consumer-runtime-update.md` §9.1)。
- 「tree が byte 同一」は、consumer root の全 file の相対 path・bytes・mode を実行の前後で比べる (`.ut-tdd/runtime/` を含む。lock の file は lock を外した後に比べるので、比較の対象に残らない)。
- 記録の版の検査を効かせる oracle (009〜012) は、実行中の登録簿と `RECORD_ROOTS` と各 generation の snapshot を test から注入する (実 repo の登録簿は family が 0 件なので使わない)。登録簿と記録のリテラルは `L7-record-schema-update-gate-test-design.md` §2 の **登録簿 N / O** と同じ値を、被検関数から作らずに書く。
- 障害の注入は、`installConsumerNodeRuntimeOnFilesystem` の既存の fault 注入点 (`sealActivationBundle`・`atomicRenameActivePointerCAS` など) と、`node:fs` の spy を使う。

## 3. L6 との対応

| L6 の節 | 決定・契約 | oracle |
| --- | --- | --- |
| §3 戻し方 | 旧 bundle へ付け替えず、同じ generation identity の新しい bundle を `operation_kind = "rollback"` で作る | 001、002、003 |
| §3 実行してよい場所 | main root だけ。worktree は `consumer_runtime_update_unsupported` | 007 |
| §3 `operation_id` / already-active | `packrb-…`、`attempt = 1`、決定的。戻り先が active なら何も書かない | 004、005 |
| §3 保持 generation への戻しの担い手 | 保持 bundle からの戻しは rollback 経路だけ。setup の再実行は Release からの再実体化 | 016 |
| §4.1 `update history` | 読むだけ。戻せる先と理由を出す | 006 |
| §4.2 `update rollback` / `--dry-run` / 終了コード | dry-run は判定だけ、書き込み 0。終了コード 0 / 1 / 2 / 3 | 008、009、015 |
| §5 戻せる generation、源の bundle | history にあり、無傷な bundle があり、active と違う。源は新しい順で最初に無傷な bundle | 013、014 |
| §6・§7 記録の版の検査 | staging の前に `startRollback` を呼び、拒否なら tree 不変。現在・戻り先の snapshot の invalid は拒否 | 009、010、011 |
| §3・§8 退避 | `restorable` が空でなければ拒否 (`rollback-restore-unimplemented`)。壊れた manifest は `record-backups-invalid` | 012、018 |
| §6 手順 4b 現在の Node との照合 | 戻り先の Node と現在の Node が違えば staging の前に拒否、tree 不変 | 019 |
| §9 失敗と indeterminate | rename の前の失敗は tree 不変、後の失敗は indeterminate、中断後の再実行は収束する | 015、017 |

## 4. 候補の oracle

| ID | 対象 | 入力・期待・反例 |
| --- | --- | --- |
| `CANDIDATE-U-RTRB-001` | 成功の rollback | 入力: 状態 S で `ut-tdd update rollback --to <A の generation_id>`。期待: exit 0、`status = "rolled-back"`。active な bundle の `ut-tdd.mjs` の bytes が版 A のものと同一。active な bundle の path は、A の install の bundle の path とも B の bundle の path とも違う (新しい bundle)。A と B の旧 bundle の全 file は byte 同一で残る。`ut-tdd status` が版 A で動く。反例: pointer が A の install の bundle の directory を直接指す、旧 bundle の file が変わる・消える |
| `CANDIDATE-U-RTRB-002` | history は append-only の鎖を保つ | 入力: 001 の後の active な bundle の `history.jsonl`。期待: record が 3 件 (`install`・`update`・`rollback`)、3 件目の `history_sequence = 2`、`prior_bundle_digest` が B の bundle の digest、`prior_history_tip_digest` が B の history の tip、`generation_identity_digest` が A の install の record と同じ、`identity_digest` は違う。先頭の 2 件は B の bundle の history と byte 同一。launcher が起動時の history の検査を通す。反例: record が 1 件 (A の bundle の history のまま)、tip が巻き戻る、`operation_kind` が `update` |
| `CANDIDATE-U-RTRB-003` | rollback の後に版上げできる | 入力: 001 の後、版 C の Release で setup を流す。期待: exit 0、history が 4 件で鎖が続く (`assertPriorSnapshot` が rollback の bundle を prior として通す)。反例: rollback の bundle が prior として拒否される、history が分岐する |
| `CANDIDATE-U-RTRB-004` | `operation_id` は決定的 | 入力: 状態 S を 2 つ独立に作り、それぞれで A への rollback を計画する (`--dry-run --json`)。期待: どちらの `operation_id` も `packrb-` + sha256(`"rollback"` NUL A の `generation_id` NUL B の history tip の digest) の先頭 24 桁 (テストで独立に計算した値) と一致する。001 で作られた bundle の identity は `attempt = 1`、`operation_id` は A の install の `packrt-…` と違う。反例: 乱数の ID、`packrt-` の流用、attempt が 1 以外 |
| `CANDIDATE-U-RTRB-005` | 戻り先がすでに active | 入力: (a) 001 の後、同じ `--to A` を再実行する。(b) 状態 S で `--to <B の generation_id>`。期待: どちらも `already-active` で exit 0。tree が byte 同一 (history の record も bundle も増えない)。反例: 2 つ目の rollback の record が足される、新しい bundle が作られる |
| `CANDIDATE-U-RTRB-006` | `update history` は読むだけ | 入力: 状態 S と、001 の後の状態で `ut-tdd update history --json`。期待: schema `ut-tdd.update-history.v1`。S では `rollback_targets` が A だけ (B は `active`)。001 の後では `rollback_targets` が B だけで、A の 2 つの bundle は A が active なので出ない。tree が byte 同一 (lock の file も作らない)。active な bundle の history を 1 byte 壊すと `consumer_runtime_identity_mismatch` で非 0。反例: 書き込みがある、壊れた history で一覧を出す |
| `CANDIDATE-U-RTRB-007` | worktree からの rollback は拒否 | 入力: 状態 S の consumer に linked worktree を作り、その worktree を cwd にして `update rollback --to A` と `update rollback --to A --dry-run`。期待: どちらも入口で `consumer_runtime_update_unsupported`、exit 1。main と worktree の tree が byte 同一。反例: main の pointer が変わる、worktree に `.ut-tdd/runtime/` ができる、dry-run だけ通る |
| `CANDIDATE-U-RTRB-008` | 引数の誤り | 入力: `update rollback` (`--to` なし)、`--to ""`。期待: usage エラーで exit 2、consumer の file を 1 つも読まない (`node:fs` の spy で `.ut-tdd/` の下への read が 0 回)。反例: exit 1 や 0、既定の戻り先を選ぶ |
| `CANDIDATE-U-RTRB-009` | dry-run は判定だけ | 入力: 状態 S に、注入した登録簿で (a) 通る記録、(b) 戻り先で読めない記録 (登録簿 O で読めない版 3 の `v3.json`) を置き、`--to A --dry-run --json`。期待: (a) exit 0、結果に `record_schema.allow = true`。(b) exit 1、`record_schema.allow = false`、`blocked` に `v3.json`、`unrollbackable` に `review-verdict` の `[3]`。(a)(b) とも、tree が byte 同一で、`staging/` も新しい bundle も作られない。反例: dry-run で bundle が作られる、(b) が exit 0 |
| `CANDIDATE-U-RTRB-010` | 記録の版の拒否は staging の前 | 入力: 009 (b) と同じ状態で `--dry-run` なしの `--to A`。`createPrivateStaging` に spy を置く。期待: `consumer_runtime_record_schema_incompatible` で exit 1。stderr と結果に `RollbackDecision` の `blocked`・`unrollbackable`・`readable`・`restorable` が載る。`startRollback` の `gate.proceed` は 0 回、`createPrivateStaging` も 0 回。tree が byte 同一。反例: 拒否の後に staging の directory が残る、findings を落とす、`startUpgrade` を呼ぶ |
| `CANDIDATE-U-RTRB-011` | snapshot が壊れていれば拒否 | 入力: 状態 S で、(a) 戻り先 (A) の snapshot を壊す (parse できない JSON)、(b) 現在 (B) の snapshot を壊す、(c) A の snapshot が無い (配線より前の版)。期待: (a)(b) は `consumer_runtime_record_schema_incompatible` (`record-schema-snapshot-invalid`、subject はそれぞれの snapshot の path) で exit 1、`startRollback` は呼ばれず、tree が byte 同一。(c) は A を空の登録簿とみなして判定し、B の snapshot の `record_roots` の下の記録が列挙に入る (B の置き場に版 3 の記録があれば `family-absent-in-target` で拒否)。反例: (b) を「宣言なし」として通す、(c) を fail-close にする |
| `CANDIDATE-U-RTRB-012` | 退避からの復元は本 slice では拒否 | 入力: 状態 S に、戻り先で読めない記録 `v3.json` と、その `record_path` の退避 (版 2、sha256 一致) を `record-backups/<op>/manifest.json` で置く (`startRollback` が `allow = true`、`restorable = [v3.json]` を返す状態)。期待: `consumer_runtime_record_schema_incompatible`、finding `rollback-restore-unimplemented`、exit 1。tree が byte 同一 (記録も退避も変わらない)。比較: 退避の file を 1 byte 変えると `intact = false` になり、`blocked` の `backup-not-intact` で拒否される。反例: 記録を退避で上書きする、`allow = true` だからと切り替える |
| `CANDIDATE-U-RTRB-013` | 戻せない戻り先 | 入力: 状態 S で、(a) `--to` に history に無い `generation_id`、(b) A の bundle を消す、(c) A の bundle の `ut-tdd.mjs` を 1 byte 変える、(d) A の bundle を runtime_root の外を指す symlink に替える。期待: いずれも `consumer_runtime_rollback_target_unavailable` (`reason`: (a) `not-in-history`、(b) `not-retained`、(c)(d) `bundle-not-intact`) で exit 1、tree が byte 同一。`update history` も (b)〜(d) で A を `rollback_targets` に出さない。反例: 壊れた bundle の bytes で新しい bundle を作る、別の符号 |
| `CANDIDATE-U-RTRB-014` | 源の bundle の選び方と再照合 | 入力: (a) 001 の後に版 B へ rollback し、さらに A へ rollback する (A の無傷な bundle が 2 つ、A の install のものと 1 回目の rollback のもの)。(b) 計画の後、適用の前 (hook) に源の bundle の `ut-tdd.mjs` を差し替える。期待: (a) 源は history の新しい順で最初に無傷な bundle (1 回目の rollback の bundle) で、`prior_identity` にその bundle の manifest の identity を渡す (`exactTargetRecords` で当たる)。新しい rollback の bundle の `ut-tdd.mjs` は A の bytes。(b) `consumer_runtime_rollback_target_unavailable` (`bundle-not-intact`) で exit 1、tree が byte 同一。反例: 古い源を選ぶ、計画の時点の照合だけで差し替えを通す |
| `CANDIDATE-U-RTRB-015` | rename の前と後の失敗 | 入力: 001 と同じ rollback で、(a) `atomicRenameActivePointerCAS` (rename の前) に失敗を注入、(b) rename の後の `verifyActiveBundle` に失敗を注入、(c) (a) に加えて新 bundle の片付けに失敗を注入。期待: (a) 既存の符号で exit 1、pointer の bytes と mode が B のまま、新 bundle の残骸なし、tree が byte 同一。(b) `consumer_runtime_indeterminate` で exit 3、成功を装わず、B への自動の巻き戻しを試みない。(c) `consumer_runtime_indeterminate` で exit 3、残骸を隠さない。いずれも A と B の旧 bundle は byte 同一。反例: (b)(c) が exit 0 や 1、旧 bundle が変わる |
| `CANDIDATE-U-RTRB-016` | setup の再実行は保持 bundle を使わない (L6 §10.1) | 入力: 状態 S から版 C へ setup で版上げした後、版 B の Release で setup を流す。`sealActivationBundle` と `node:fs` の read に spy を置く。期待: exit 0 で active な bundle の `ut-tdd.mjs` が版 B の bytes。新しい bundle の `bundle_path` は、B の初回の bundle の `bundle_path` と違い、`sealActivationBundle` は `consumer_runtime_indeterminate` を投げない。新しい history record の `operation_kind` は `update`。B の初回の bundle の file は read されない (bytes は Release から取る)。反例: B の初回の bundle の path と衝突して indeterminate になる (このときは L6 §10.1 のとおり setup 経路の側を直す)、保持 bundle を源に使う、`operation_kind` が `rollback` |
| `CANDIDATE-U-RTRB-017` | 中断後の再実行は収束する | 入力: (a) 001 の rollback を `sealActivationBundle` の前で止め (プロセスを終える相当の例外)、同じ `--to A` を再実行する。(b) rename の後、reconcile の前で止め、同じ `--to A` を再実行する。期待: (a) 同じ `operation_id` で計画からやり直して exit 0、history の rollback の record は 1 件。(b) `already-active` で exit 0、history の rollback の record は 1 件。(c) 補足: 前回の片付けに失敗して同じ `bundle_path` に残骸があるときは、`consumer_runtime_indeterminate` で止まり、残骸を上書きしない。反例: rollback の record が 2 件、残骸を上書きして成功する |
| `CANDIDATE-U-RTRB-018` | 退避の manifest の読み取り | 入力: `readRecordBackups` に注入した `fs` で、(a) `record-backups/` が無い、(b) 正しい manifest 2 つ、(c) parse できない manifest、(d) `backup_path` に `..` の segment、(e) `backup_path` の file が無い。期待: (a) `backups = []`。(b) 全 entry が `Backup` の形で、`intact` は sha256 の再計算の一致で決まる。(c)(d) は findings `record-backups-invalid` (rollback では `startRollback` を呼ばずに拒否)。(e) その entry の `intact = false` (manifest 全体は通す)。反例: 壊れた manifest を「退避なし」として通す、manifest の `sha256` を照合せずに `intact = true` にする |
| `CANDIDATE-U-RTRB-019` | 現在の Node との照合 (L6 §6 手順 4b) | 入力: 状態 S で A へ rollback する。`readCurrentNodeIdentity` を注入し、(a) A の identity の `node_executable_identity` と同じ値、(b) 版だけ違う値、(c) 版は同じで sha256 だけ違う値 (A を入れた後に Node の実行物を入れ替えて B を入れ、A へ戻す場面の相当)、(d) 実行物を読めず例外を投げる port、を返す。`createPrivateStaging` と `verifyNodeGeneration` に spy を置く。期待: (a) は 001 と同じく exit 0。(b)(c)(d) は `consumer_runtime_rollback_node_mismatch` で exit 1、結果に `expected` (A の値) と `actual` (注入した値。(d) は無し) が載る。(b)〜(d) では `createPrivateStaging` が 0 回、tree が byte 同一。`--dry-run` でも (b)〜(d) は同じ符号で exit 1。比較 (反例の固定): 照合を外して既存の `verifyNodeGeneration` だけに頼る実装は、(c) で exit 0 になり旧 receipt の bundle を公開するので、この oracle に落ちる。(e) **実際の port** (注入しない `readCurrentNodeIdentity`) を、テストを動かしている Node で呼ぶ。期待: 返り値が、テストが独立に組み立てた `"node-" + process.version + "|sha256:" + sha256 の 16 進小文字 (realpathSync(process.execPath) の bytes)` と完全に一致し、`node-v` で始まり、`/^node-v[^|]+|sha256:[a-f0-9]{64}$/` に合う。(f) 状態 S を、テストを動かしている Node の実行物から既存の node bootstrap の receipt の生成 (`src/runtime/node-bootstrap.ts`) と setup の identity の組み立て (`consumer-runtime-install.ts:389`) を通して作り (A の `node_executable_identity` が実在の形の値になる)、実際の port のまま A へ rollback する。期待: 照合を通り exit 0 (001 と同じ結果)。反例: (c) を通す、照合を staging の後に行う、port の例外を握りつぶして通す、port が `process.versions.node` を使い (e) で `node-24.22.3|…` を返す・(f) で `consumer_runtime_rollback_node_mismatch` になる、sha256 に `sha256:` の接頭辞を二重に付ける・大文字にする |

## 5. 実測と前提

- `operation_kind = "rollback"` の検査 (`prior_identity` が history にあること、`prior_attestation`) は実装済み (`src/setup/consumer-node-runtime.ts:262-286`、既存の `CANDIDATE-U-PACKNODE-012/014` が「入れたことの無い generation への rollback」を拒否する)。002・014 はその検査を CLI の経路から通すことを見る。
- launcher が、源の bundle から写した `node-bootstrap-receipt.json` を新しい `operation_id` の identity で通すかは、静的には通る見込み (launcher は generation identity の digest を取るときに `operation_id` と `attempt` を除く、`src/setup/consumer-node-runtime.ts:676`) だが未実測である。001 の「`ut-tdd status` が版 A で動く」がこれを固定する。
- 019 は注入した port で固定する。consumer が普段 receipt と同じ Node の実行物で動いているか (L6 §11 Q2 (a)) は未実測であり、Red の段で公開済みの canary の consumer で最初に確かめる。
- 016 の「`bundle_path` が衝突しない」は L6 §10.1 の静的な読みであり、未実測である。Red の段で最初に確かめる。
- 登録簿の family が 0 件の間、009〜012 の記録の版の拒否は注入した登録簿でだけ起きる。実機で rollback が記録の版で止まることは、最初の family の登録の後に確かめる (L6 §7)。
- AC-083 (e) の実機の受入 (canary.15 の consumer を工程 ④ の版へ上げ、`update rollback` で戻す) は本書ではなく `L12-consumer-runtime-upgrade-acceptance-test-design.md` に行を足して行う。本書の oracle は runtime の bytes を戻す部分だけを固定する (L6 §11 Q1)。
