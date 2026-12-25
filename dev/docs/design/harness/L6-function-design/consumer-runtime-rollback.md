---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_consumer_runtime_rollback
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-runtime-rollback-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-04
issue: 481
---

> **L6 contract marker**: `listRollbackTargets(input, fs)`、`planConsumerRuntimeRollback(input, deps)`、`applyConsumerRuntimeRollback(plan, deps)`、`deriveRollbackOperationId(input)`、`readRecordBackups(input, fs)`、port `readCurrentNodeIdentity()` と CLI `ut-tdd update history` / `ut-tdd update rollback` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/setup/consumer-runtime-rollback.ts` (新設) と `src/cli.ts` の `update` コマンド群。pointer の切り替えは `consumer-node-runtime.ts` の `installConsumerNodeRuntime` の port 列をそのまま使い、記録の版の検査は `record-schema-update-gate.md` §7 の `buildRollbackGateInput` → `startRollback` だけを通す。oracle は `dev/docs/test-design/harness/L7-unit/L7-consumer-runtime-rollback-test-design.md` の候補 ID `CANDIDATE-U-RTRB-001`〜 が固定する。

# consumer runtime の rollback 経路 — 関数設計 (issue #481、UTV4-AC-083 (e) / UTV4-AC-095 (e))

改訂履歴:

- 2026-12-04 初版 (#481)。理由: canary.16 (期限 12/9) の出口に UTV4-AC-083 (e)「更新した consumer を前の版へ rollback する → 旧構成へ戻れる」が入っているのに、rollback の CLI・世代の保持・退避の置き場が未設計だった。PR #2242 (`record-schema-update-gate.md`) は rollback の入口の契約 (§7) だけを定め、CLI と退避の置き場を #481 の別 slice に残した。本書がその slice である。着手前に `ut-tdd advisor --decision design` (claude-fable-5-2) に D1〜D7 を掛け、指摘 4 点 (#930 文書との字面の矛盾、起動できない現行版からの脱出口、family 0 件での素通し、保持の単位) を本書に入れた。control からの追加入力 (setup の再実行で保持 generation へ戻れるか) は §3「保持 generation への戻しの担い手」と §10 で扱った。
- 2026-12-04 r3 (PR #2255 r2 の [P1]、Codex gpt-6.1-sol)。理由: §6 手順 4b の現在の Node の identity の版に `process.versions.node` (`24.22.3`) を使うと書いていたが、既存の receipt と setup は `process.version` (`v24.22.3`) を使う。同じ実行物でも一致しなくなるので、既存の形に厳密に合わせ、組み立てを setup と共有することを契約にした。
- 2026-12-04 r2 (PR #2255 r1 の [P1]、Codex gpt-6.1-sol)。理由: 既存の `verifyNodeGeneration` が戻り先の identity と現在の Node を照合すると誤って書いていた (実際は receipt・compiled bytes と identity の内部の整合だけを見る)。現在の Node との照合を §6 手順 4b の新しい検査として足し、§3・§9 に行を足し、§11 Q2 を未対応のリスクを含む形で書き直した。
- 参照する #2242 の revision: PR #2242 の head `3213bb9734caac7386a34bcb2a9033574901a53e` (レビュー中)。同書が改訂されたら本書を追従させる。

## 1. 目的と範囲

更新 (setup の流し直し、`consumer-runtime-update.md`) の後、利用者が明示した旧 generation へ consumer runtime を戻す手段を定める。

対象:

- CLI `ut-tdd update history` (戻せる generation の一覧) と `ut-tdd update rollback --to <generation_id>` (§4)。
- 戻り先の generation の条件と、旧 generation の保持の不変条件 (§5)。
- 戻すときの pointer の切り替えの方式 (§6)。
- 記録の版の検査 (`startRollback`) の呼び出し方 (§7)。
- 退避 (`backups`) の置き場と形 (§8)。
- 失敗・indeterminate の扱い (§9)。

範囲外 (#481 の他の slice):

- channel の検出、plan → 承認 → apply、remote からの取得 (`consumer-runtime-update.md` §8)。
- 切り替えの後の doctor / smoke と、その失敗による**自動** rollback (#481 実装分割 6)。自動 rollback は本書の内部関数 `applyConsumerRuntimeRollback` を再利用する前提だけを置く。
- 旧 generation の掃除 (GC) と保持数の上限 (§5 の不変条件だけを本書で決める)。
- 退避の**作成** (記録の移行の手順の責務。`record-schema-compat.md` §11 工程 ③)。
- 判定の中身 (`startRollback`、`record-schema-compat.md` §9) と配線の入力の組み立て (`record-schema-update-gate.md` §7)。本書は二重に定義しない。

## 2. 実測 (origin/main `17c1be22b`、2026-12-04)

1. **history は bundle ごとの hash 鎖**。各 bundle の `history.jsonl` は、install からその bundle までの全 record を持ち、`history_sequence`・`prior_bundle_digest`・`prior_history_tip_digest`・`record_digest` で鎖になっている (`src/setup/consumer-node-runtime.ts:425-500` の `parseHistoryRecords`)。launcher は active な bundle の history の鎖と最後の record を検査する (同 `:686`・`:706`)。
2. **`operation_kind` に `rollback` がすでにある**。`buildConsumerNodeRuntimePayloads` は `operation_kind = "rollback"` のとき、`prior_identity` (戻り先の identity) が prior history に記録されていること (`generation_identity_digest` の一致) と、`prior_attestation` (戻り先の node bootstrap receipt) を要求する (同 `:262-286`)。この検査は 2026-09-09 (`d61643834`) から入っており、公開済みの全 canary の history の parser は `rollback` を受け付ける。
3. **generation の同一性は `operation_id` と `attempt` を除いた identity**。`digestConsumerRuntimeGenerationIdentity` は identity から `operation_id` と `attempt` を除いて digest を取る (同 `:190-198`)。
4. **bundle の置き場** は `<runtime_root>/bundles/<operation_id>/attempt-<attempt>-<bundle_digest の 64 桁>` (同 `:503-512`)。版上げは旧 bundle を消さない (`consumer-runtime-update.md` §5)。
5. **pointer の切り替えの port 列** (`installConsumerNodeRuntime`、同 `:1267-1402`): lock → `snapshotPriorActivePointer` (prior pointer と prior bundle の history の照合、`assertPriorSnapshot`) → staging → `writeGenerationAndReceipt` → fsync → seal → `atomicRenameActivePointerCAS` → `verifyActiveBundle` → reconcile。rename の後の失敗と片付けの失敗は `consumer_runtime_indeterminate`。
6. **`update` コマンドは無い**。CLI に `update` 系の subcommand は無く、`update-check` は `status` の advisory として呼ばれるだけ (`src/cli.ts:607-613`)。
7. **setup の `operation_id`** は `packrt-` + sha256(`tag` NUL `generation_id`) の先頭 24 桁 (`src/setup/consumer-runtime-install.ts:327-329`)。

## 3. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| 戻し方 | active pointer を旧 bundle の directory へ**付け替えない**。戻り先の generation と同じ generation identity (`operation_id` と `attempt` だけが違う) の**新しい bundle** を、`history_sequence = n + 1`、`operation_kind = "rollback"` で実体化し、`installConsumerNodeRuntime` の port 列で active pointer をその bundle へ切り替える。新 bundle の `ut-tdd.mjs` と `node-bootstrap-receipt.json` は、保持している戻り先の bundle から読み、その bundle の manifest の digest と照合してから使う | 実測 1・2。旧 bundle へ付け替えると active な history の tip が古い record へ戻り、update と rollback の record が active な鎖から消える (#481 必須契約「update/rollback receipt は append-only」に反する)。次の版上げの `assertPriorSnapshot` も、active な history を鎖の続きとして要求する。`rollback` の検査はすでに実装済みで、これを使えば新しい切り替えの方式を作らずに済む (`consumer-runtime-update.md` §8「切り替えの方式は #481 が本書をそのまま使い、二重に決めない」) |
| `record-schema-update-gate.md` §7 の「pointer を戻す」の読み方 | 「active pointer が、戻り先の generation の identity を持つ bundle を指すようにする」と読む。§7 の契約 (`allow = true` の `gate.proceed` の中でだけ切り替える、`allow = false` では pointer・bundle・記録を変えない) は変えない | 同書の決定と矛盾しない。同書 §3「`gate.proceed` の意味」と同じく、`gate.proceed` は以後の port へ進む許可を 1 回記録する同期 callback とする |
| CLI | `ut-tdd update history [--json]` と `ut-tdd update rollback --to <generation_id> [--dry-run] [--json]` を足す (§4)。`--to` の明示を人の承認とみなす | #481 の CLI 候補のうち rollback と history だけを本書で凍結する。`consumer-runtime-update.md` §9 決定 c と同じく、戻り先を人が明示すること自体が明示指定である。無承認の自動適用はしない (#481 非 Scope) |
| 実行してよい場所 | consumer の main root だけ。linked worktree を cwd にした実行は、入口で既存の `consumer_runtime_update_unsupported` で拒否する | `consumer-runtime-update.md` §6・§9 決定 b。worktree は main の pin に従う。判定は同書と同じ `isLinkedWorktreeCheckout` を入口で 1 回だけ行う |
| ネットワーク | 使わない。入力は consumer の `.ut-tdd/runtime/` の下の保持済みの bytes だけ | remote 取得は高影響境界 (`consumer-runtime-update.md` §8)。rollback は remote を要しない |
| 戻り先の条件 | §5 の「戻せる generation」に限る。それ以外は新しい符号 `consumer_runtime_rollback_target_unavailable` で、何も書かずに拒否する | 戻り先が history に無い・bundle が欠けている・壊れているのは、記録の版とも検証の失敗とも原因が違い、利用者がすべきこと (別の generation を選ぶ、Release から setup し直す) も違う |
| 記録の版の検査 | `record-schema-update-gate.md` §7 の `buildRollbackGateInput` で入力を作り、`startRollback` を唯一の入口として呼ぶ。拒否の符号は同書の `consumer_runtime_record_schema_incompatible` を流用する | 同書 §3「rollback 経路で使う関数」。符号は同じ原因 (記録の版) なので分けない |
| `operation_id` | `packrb-` + sha256(`"rollback"` NUL 戻り先の `generation_id` NUL 現在の history tip の digest) の先頭 24 桁。`attempt = 1` | 実測 7 と同じ決定的な生成。現在の tip を入れるので、同じ状態からの再試行は同じ ID になり (idempotent)、別の時点の rollback とは衝突しない。setup の `packrt-` と接頭辞を分け、同じ generation の install の bundle の path と衝突させない |
| 現在の Node との照合 | rollback の計画で、戻り先の identity の `node_executable_identity` と、いま動いている Node の identity を照合し、違えば staging の前に `consumer_runtime_rollback_node_mismatch` で拒否する (§6 手順 4b)。既存の `verifyNodeGeneration` はこの照合をしないので、本書の新しい検査として足す | 既存の port 列は receipt と identity の内部の整合しか見ない (`src/setup/consumer-node-runtime.ts:1034-1044`)。照合しないと、Node を入れ替えた後の rollback が旧 receipt のまま通る。setup 経路にも同じ照合は無いが、setup の変更は本書の範囲外 (§11 Q2) |
| すでに戻り先が active | 戻り先の generation identity が現在の active な bundle の generation identity と同じなら、`already-active` で exit 0。何も書かない | 変更の無い再実行を止めない (`consumer-runtime-update.md` §3 手順 6 と同じ)。中断後の再試行もここへ収束する。同じ `operation_id` の bundle の path に残骸がある (前回の片付けの失敗) ときは、既存の `sealActivationBundle` の挙動のとおり `consumer_runtime_indeterminate` で止まり、残骸を上書きしない |
| snapshot | rollback は記録の版の snapshot (`<runtime_root>/record-schema/<generation_id>.json`) を新しく公開しない。戻り先の generation の snapshot (または、無いこと) をそのまま使う | 戻り先の `generation_id` は変わらないので、snapshot も同じ path である。配線を持つ版の generation は切り替えの前に snapshot を公開済み (`record-schema-update-gate.md` §4 手順 5)。無いのは配線より前の版の generation だけで、同書 §3 のとおり空の登録簿とみなす |
| 退避からの復元 | `startRollback` が `restorable` を 1 件以上返したときは、本 slice では `consumer_runtime_record_schema_incompatible` (finding `rollback-restore-unimplemented`) で、何も書かずに拒否する。復元の手順は退避を作る移行の slice と同時に定める (§8) | 登録簿の family が 0 件の間、`restorable` は空で、この分岐には届かない (`record-schema-update-gate.md` §9)。中途半端な復元 (一部の記録だけ戻して pointer の切り替えに失敗する) を設計しないまま許すより、明示して止めるほうが安全である。`startRollback` の判定 (全か無か) には手を入れない |
| GC | 本 slice は何も消さない。後の GC の slice が守る不変条件だけを §5 で定める。保持の単位は generation ではなく **bundle** とする | `consumer-runtime-update.md` §5「保持数と GC は #481」。本書の戻し方では同じ generation identity の bundle が複数できる (A と、A へ戻した A')。canary.16 の出口は直前の版へ戻れることだけを要する |
| 保持 generation への戻しの担い手 | **保持している bundle から戻すのは rollback 経路 (`update rollback`) だけ**とする。setup の再実行に旧版の Release を渡すのは「その Release からの再実体化」(`operation_kind = "update"`、bytes は Release から取り、保持している bundle を使わない) であり、rollback ではない。setup 経路は、起動できない現行版からの脱出口 (§4.3) として残すが、本書はそれを rollback の受入の手段に数えない | 保持している bundle を源にした戻しは、`operation_kind = "rollback"` の検査 (実測 2) と `startRollback` を通る経路に 1 本化する (`record-schema-compat.md` §3「consumer の更新は 1 本の手順」)。setup 経路が保持 bundle を再利用しない理由と、`sealActivationBundle` の衝突の静的な分析は §10 |
| 退避からの復元を拒否することと #2242 との関係 | #2242 §7 は `allow = true` なら切り替えてよいとするが、本書は `restorable` が空でないときは `allow = true` でも拒否する。これは同書より**厳しい側**への限定であり、同書の契約 (`allow = false` で何も変えない) には反しない | 上の「退避からの復元」の行 |

## 4. CLI

### 4.1 `ut-tdd update history [--json]`

- consumer の main root で、active な bundle の `history.jsonl` を読み、record を古い順に並べて表示する。各行は `history_sequence`、`operation_kind`、`generation_id`、`release_id`、`operation_id`、その generation が「戻せる」か (§5)、戻せないならその理由 (`not-retained` / `bundle-not-intact` / `active`)。
- `--json` は `{ "schema": "ut-tdd.update-history.v1", "active": { generation_id, release_id, history_sequence }, "records": [...], "rollback_targets": [{ generation_id, release_id, bundle_path }] }` を stdout に出す。
- 読むだけで、consumer tree に何も書かない (lock も取らない)。active な bundle の history が launcher の検査に通らないときは `consumer_runtime_identity_mismatch` で非 0。

### 4.2 `ut-tdd update rollback --to <generation_id> [--dry-run] [--json]`

1. 入口: main root か否かを判定し (§3)、worktree なら `consumer_runtime_update_unsupported`。`--to` が無い・空なら usage エラー (exit 2、何も読まない)。
2. `planConsumerRuntimeRollback` (§6 手順 1〜4) で、戻り先の解決・bundle の照合・`startRollback` の判定までを、**consumer lock を持った状態で**行う。
3. `--dry-run` なら、計画 (§6.1) と `startRollback` の結果 (`allow`、`readable`、`restorable`、`blocked`、`unrollbackable`) を表示して lock を外し、終わる。consumer tree は実行前と byte 同一 (lock の file は作って消すので、実行の後の tree には残らない。tree の比較は lock を外した後に行う)。`allow = false` でも exit は非 0 (拒否の予告であることを終了コードでも示す)。
4. `--dry-run` でなければ、`applyConsumerRuntimeRollback` (§6 手順 5 以降) へ進む。
5. 終了コード: 成功と `already-active` は 0、拒否・失敗は 1、`consumer_runtime_indeterminate` は 3 (検査の CLI の indeterminate と同じく、成功と通常の失敗のどちらとも区別する)、usage エラーは 2。
6. 結果は stdout (`--json` では `{ "schema": "ut-tdd.update-rollback.v1", status, reason?, from, to, operation_id?, record_schema?: RollbackDecision }`) に、拒否の理由と findings は stderr にも出す。

### 4.3 起動できない現行版からの脱出口

- `update rollback` は現在の active な版の launcher と bundle で動く。現在の版が起動できない (launcher の検査に落ちる、`ut-tdd.mjs` が起動時に落ちる) と、このコマンドには届かない。本書の rollback が対象にするのは「起動はするが、機能が悪い版」である。
- 起動できない版からは、戻したい版の Release と外部 anchor で `setup --solo --consumer-runtime-release` を流し直す (`consumer-runtime-update.md` §3 の入口。Release から再実体化し、`operation_kind = "update"`)。この経路は Release の asset を要し、保持している bundle を使わない。`setup` は Pack の Release に含まれる setup の実行物で動くので、壊れた active な bundle に依存しない (同書 §3 手順 1)。
- 現在の active な bundle そのものが壊れている (history・manifest が検査に通らない) ときは、本書の rollback は `consumer_runtime_identity_mismatch` で止まる (§6 手順 2)。history の鎖を作れないので `operation_kind = "rollback"` の bundle は作れない。setup 経路も同じ prior の読み取り (`readCommittedConsumerRuntimePrior`、`src/setup/consumer-runtime-install.ts:278-298`) で止まるので、この状態からは rollback ではなく、setup の再実行による作り直しで回復する (§11 Q5)。

## 5. 戻せる generation と保持の不変条件

**戻せる generation** は、次を全て満たす generation identity (実測 3 の意味) である。

1. active な bundle の history に、その generation identity の record (`operation_kind` は問わない) がある。
2. その generation identity を持つ bundle が `<runtime_root>/bundles/` の下に 1 つ以上あり、そのうち少なくとも 1 つが「無傷」である。無傷 = bundle の `bundle-manifest.json` が `validateConsumerNodeRuntimeBundle` を通り、manifest の全 file の sha256 が manifest と一致し、manifest の `bundle_path` が実際の path と一致し、`runtime_root` の中に実体がある (symlink で外へ出ない)。
3. 現在の active な generation identity と違う (同じなら `already-active`、§3)。

無傷の bundle が複数あるとき (同じ generation へ以前にも戻した場合など) は、history の record の新しい順で最初に無傷だった bundle を**源**に使う。源から読むのは `ut-tdd.mjs` と `node-bootstrap-receipt.json` と manifest の identity だけで、源の history は使わない (新 bundle の history は active な history の続きとして作る、§6)。

源の bundle の manifest の identity (その bundle を作ったときの `operation_id` と `attempt` を含む完全な identity) を、§6 手順 9 の `prior_identity` に渡す。これで `buildConsumerNodeRuntimePayloads` の照合は `exactTargetRecords` (identity の完全一致) で当たる (実測 2、`src/setup/consumer-node-runtime.ts:271-274`)。

**保持の不変条件** (後の GC の slice が守ること。本書は何も消さない)。単位は bundle である:

- active な bundle を消さない。
- active な history に現れる generation identity のそれぞれについて、無傷な bundle が 1 つしか無いなら、その bundle を消さない。消してよいのは、同じ generation identity の無傷な bundle が他にもある bundle か、利用者が GC の対象として明示した generation の bundle だけである。「直前に健全だった版」は history からは分からない (失敗した版上げは history に残らないが、切り替えた後に機能が悪いと分かった版は残る) ので、history 上の位置で保持を決めない。保持数の上限はこの規則の下で GC の slice が決める。
- §8 の退避の manifest が参照する generation と、その退避の file を消さない。
- 消すときは、`update history` の `rollback_targets` から先に外れることを、消した後の oracle で確かめる (存在しない bundle を戻せる先として表示しない)。

## 6. rollback の流れ

### 6.1 計画 (`planConsumerRuntimeRollback`)

1. `acquireConsumerLock` を取る (setup と同じ lock。並行する setup・rollback を排除する)。
2. active pointer と active な bundle を `snapshotPriorActivePointer` と同じ検査で読む。現在の generation identity、history、tip の digest を得る。検査に通らなければ `consumer_runtime_identity_mismatch`。
3. `--to` の `generation_id` から、§5 の条件で戻り先と源の bundle を決める。`generation_id` が一致する generation identity が history に複数ある (同じ `generation_id` で別の identity) ときは、history の新しい順で最初のものを選ぶ。条件を満たさなければ `consumer_runtime_rollback_target_unavailable` (`reason`: `not-in-history` / `not-retained` / `bundle-not-intact`) で終わる。
4. 記録の版の検査: 退避の `record_path` と記録の path は、どちらも consumer の **main root** から見た相対 path である (worktree の root ではない。rollback は main root でだけ動く、§3)。`readRecordSchemaSnapshot` で現在の generation と戻り先の generation の snapshot を読み、`readRecordBackups` (§8) で退避の一覧を作り、`buildRollbackGateInput({ targetSnapshot, currentSnapshot, executingRoots: RECORD_ROOTS, inventoryOf, backups })` を呼ぶ (`record-schema-update-gate.md` §7)。findings が返れば `consumer_runtime_record_schema_incompatible` (`record-schema-snapshot-invalid`) で、`startRollback` を呼ばずに終わる。戻り先の snapshot が `invalid` のときは #2242 §7 のとおり拒否する。**現在の** snapshot が `invalid` のときも、本書は拒否する (finding の `subject` は現在の snapshot の path)。現在の版が宣言した記録の置き場が分からないまま通すと、その置き場の新しい記録が列挙から漏れ、「記録 0 件は通る」で黙って通るからである (#2242 §3「列挙の起点」と同じ理由)。可用性より安全を取る判断であり、§11 Q6 に置く。入力ができたら `startRollback(input, gate)` を呼ぶ。`gate.proceed` は許可を 1 回記録するだけ。
4b. **現在の Node との照合** (本書で新設する目標契約): 注入した port `readCurrentNodeIdentity()` で、いま動いている Node の identity を、既存の receipt と setup が作るのと**同じ形**で得る。すなわち `node-${process.version}|sha256:${sha256 の 16 進小文字 64 桁 (realpathSync(process.execPath) の bytes)}` (例: `node-v24.22.3|sha256:<64 桁>`)。版は `process.version` (先頭に `v` が付く) であり、`process.versions.node` (`v` が付かない) ではない。根拠: node bootstrap の receipt は `node: { version: process.version, sha256: hashFile(nodePath) }` を書き (`src/runtime/node-bootstrap.ts:795`、`nodePath = realpathSync(request.nodePath ?? process.execPath)` は `:706`、`hashFile` は接頭辞の無い 16 進小文字 (`:115-118`)、`REVIEWED_NODE_VERSION = "v24.22.3"` は `:21`)、setup はその `node.version` と `node.sha256` を `node_executable_identity` に組み込む (`src/setup/index.ts:401-402`、`src/setup/consumer-runtime-install.ts:389`)。実装は、この文字列の組み立てを setup と 1 か所の関数で共有し、別々に書かない。得た値を戻り先の identity の `node_executable_identity` と文字列で比べる。違えば新しい符号 `consumer_runtime_rollback_node_mismatch` (結果に `expected` と `actual` を載せる) で、staging の前に終わる。consumer tree は byte 同一。port が Node の実行物を読めないときも同じ符号で fail-close する。理由: 戻り先を入れた後に Node を入れ替えてから別の版を入れ、戻り先へ戻すと、既存の port 列は旧 receipt の bundle をそのまま公開してしまう (r1 [P1])。
5. 許可が記録されなければ、`consumer_runtime_record_schema_incompatible` で、`RollbackDecision` (`blocked`・`unrollbackable`・`readable`・`restorable`) をそのまま結果に載せて終わる。許可があっても `restorable` が空でなければ §3 のとおり拒否する。
6. 計画は `{ from: 現在の identity, to: 戻り先の identity, source_bundle_path, operation_id, decision }` で、lock は `applyConsumerRuntimeRollback` へ引き継ぐ (`--dry-run` では外す)。

手順 1〜5 の間、consumer tree には lock 以外の何も書かない。

### 6.2 適用 (`applyConsumerRuntimeRollback`)

7. 新しい identity = 戻り先の identity の `operation_id` を §3 の `packrb-…` に、`attempt` を 1 に替えたもの。
8. 源の bundle から `ut-tdd.mjs` と `node-bootstrap-receipt.json` を読み、源の manifest の digest と**もう一度**照合する (計画から適用までの間の差し替えを検出する)。合わなければ `consumer_runtime_rollback_target_unavailable` (`bundle-not-intact`)。
9. `buildConsumerNodeRuntimePayloads({ identity: 新しい identity, compiled_esm, node_bootstrap_receipt, prior_bundle_digest: 現在の bundle の digest, prior_history_tip_digest: 現在の tip, history_sequence: n + 1, prior_history: 現在の history, prior_pointer: 現在の pointer, operation_kind: "rollback", prior_identity: 戻り先の identity, prior_attestation: 源の node-bootstrap-receipt })` で payload を作り、`buildConsumerNodeRuntimeBundle` で新 bundle を作る。ここで投げる例外 (`rollback prior identity not recorded` など) は `consumer_runtime_identity_mismatch` として、何も書かずに終わる。
10. `installConsumerNodeRuntime` の port 列を、`acquireConsumerLock` を除いて (lock は手順 1 のものを使う) そのまま走らせる。既存の `verifyNodeGeneration` (`src/setup/consumer-node-runtime.ts:1034-1044`) は、保持していた receipt・compiled bytes と identity の**内部の整合**だけを検査し、いま動いている Node (`process.execPath`・`process.versions.node`) とは照合しない。現在の Node との照合は、手順 4b の新しい検査が担う。
11. 成功したら lock を外し、`{ status: "rolled-back", from, to, operation_id }` で exit 0。

pointer の切り替え・失敗・片付けの意味は `consumer-runtime-update.md` §4 と `installConsumerNodeRuntime` のままで、本書は変えない。

## 7. 記録の版の検査との関係

- 検査は、新 bundle の staging (`createPrivateStaging`) より**前**に終わる (§6 手順 4〜5)。拒否のとき consumer tree は byte 同一である (lock を除く。lock は外す)。これは `record-schema-update-gate.md` §7「`allow = false` では pointer・bundle・記録を変えない」と同じ。
- 列挙の起点は同書 §7 のとおり、実行中の `RECORD_ROOTS` ∪ 現在の snapshot の `record_roots` ∪ 戻り先の snapshot の `record_roots`。
- rollback は記録の版を書き換えない。記録の移行も復元もしない (§3 の「退避からの復元」)。
- 登録簿の family が 0 件の間、`startRollback` は常に `allow = true` で `restorable = []` を返す (空振り)。記録の版が実際に rollback を止めることは L7 の fixture (注入した登録簿・`RECORD_ROOTS`・snapshot) で確かめ、実機では最初の family の登録の後に確かめる。それまで「rollback が実際に止まる」とは主張しない。

## 8. 退避 (`backups`) の置き場と形

- 置き場: `<runtime_root>/record-backups/<operation_id>/`。`operation_id` は退避を作った更新の `operation_id`。中に `manifest.json` と、退避した記録の file (`files/<record_path>`) を置く。`runtime_root` の下なので、Pack runtime の bytes と同じく consumer の記録の置き場 (`RECORD_ROOTS`) の外にあり、列挙の対象にならない。
- `manifest.json`:

```json
{
  "schema": "ut-tdd.record-backups.v1",
  "operation_id": "<退避を作った更新の operation_id>",
  "from_generation_id": "<移行前の generation_id>",
  "entries": [
    { "record_path": ".ut-tdd/records/review-verdict/v2.json", "schema_id": "review-verdict",
      "schema_revision": 2, "backup_path": "files/.ut-tdd/records/review-verdict/v2.json",
      "sha256": "sha256:<64 桁>" }
  ]
}
```

- `readRecordBackups({ runtimeRoot }, fs) => { backups: Backup[] } | { findings }`: `record-backups/` の下の全 `manifest.json` を読み、各 entry を `record-schema-compat.md` §10 の `Backup` (`{ record_path, schema_id, schema_revision, backup_path, intact }`) へ写す。`intact` は、`backup_path` の file の sha256 を読み取り時に計算し、manifest の `sha256` と一致するかで決める (file が無い・読めないときは `false`)。`backup_path` は manifest の directory から見た相対 path で、`record-schema-update-gate.md` §5 の `record_roots` と同じ path の制約を持つ。
- `record-backups/` が無いときは `backups = []`。manifest が parse できない・形が違う・path の制約に反するときは findings (`record-backups-invalid`) を返し、§6 手順 4 で `consumer_runtime_record_schema_incompatible` として、`startRollback` を呼ばずに拒否する (壊れた退避を「退避なし」として通さない)。
- 退避の**作成**は、`writable_version` を引き上げる移行の手順の責務である (`record-schema-compat.md` §6・§11)。本書は置き場と形だけを定め、作る側はこの形で書く。
- 退避からの**復元**は本 slice では行わない (§3)。復元の手順 (どの順で書き戻し、pointer の切り替えとどう順序付け、途中の失敗をどう扱うか) は、最初の family の移行の slice で本書を改訂して定める。

## 9. 失敗と indeterminate

| 段 | 失敗 | 結果 | consumer tree |
| --- | --- | --- | --- |
| 入口 | worktree | `consumer_runtime_update_unsupported`、exit 1 | 不変 |
| 計画 (手順 1〜5) | lock が取れない | 既存の lock の符号、exit 1 | 不変 |
| 計画 | active な bundle が検査に通らない | `consumer_runtime_identity_mismatch`、exit 1 | 不変 |
| 計画 | 戻り先が条件を満たさない | `consumer_runtime_rollback_target_unavailable`、exit 1 | 不変 |
| 計画 | snapshot・退避の manifest が壊れている、`startRollback` が拒否、`restorable` が空でない | `consumer_runtime_record_schema_incompatible`、exit 1 | 不変 |
| 計画 (手順 4b) | 現在の Node が戻り先の identity の Node と違う、Node の実行物を読めない | `consumer_runtime_rollback_node_mismatch`、exit 1 | 不変 |
| 適用 (手順 7〜9) | 源の bytes の再照合に失敗、payload の組み立てに失敗 | `consumer_runtime_rollback_target_unavailable` / `consumer_runtime_identity_mismatch`、exit 1 | 不変 |
| 適用 (手順 10) | pointer の rename の前の失敗 | `installConsumerNodeRuntime` の既存の符号、exit 1。新 bundle の staging を片付ける | 不変 |
| 適用 | rename の後の失敗、片付けの失敗、reconcile が committed でない | `consumer_runtime_indeterminate`、exit 3。成功を装わない。旧版 (rollback の前の版) への自動の巻き戻しを試みない | 残骸を隠さない |
| 適用の後 | lock を外せない | `consumer_runtime_indeterminate`、exit 3 | pointer は戻り先 |

- fsync・rename の失敗を自動で再試行しない (`consumer-runtime-update.md` §9 技術 4)。
- 中断 (プロセスの停止) の後の再実行: 同じ `--to` で再実行すると、(a) pointer が切り替わる前に止まっていれば、同じ `operation_id` で計画からやり直す。staging の残骸は `installConsumerNodeRuntime` の既存の扱いに従う。(b) 切り替わった後に止まっていれば、active な generation が戻り先と同じなので `already-active` で exit 0 になる。どちらでも history に rollback の record が 2 つ足されることはない。
- 旧 bundle (rollback の前の active を含む) は、成功・失敗のどちらでも byte 同一のまま残る (§5)。

## 10. 他の文書との境界

- `consumer-runtime-update.md` (#930): 切り替えの方式と失敗時の挙動の正本。本書は同じ port 列を `operation_kind = "rollback"` の bundle で使うだけで、変えない。同書 §5「rollback は pointer を旧 generation へ戻すだけで済む」は、実測 1 のとおり history の鎖を保つため「旧 generation と同じ identity の新しい bundle へ切り替える」と読み替える。同書の本文の改訂は本書の Green の PR で行う。
- `consumer-runtime-update.md` の §5 (`:67`) と §8 (`:99`) の「pointer を旧 generation へ戻す」は、本 PR で同書を改訂し、本書の戻し方 (同じ generation identity の新しい bundle へ切り替える) を指すようにした (改訂の注記は同書の冒頭)。
- `record-schema-update-gate.md` (PR #2242、レビュー中): rollback 経路の入口の契約の正本。本書は §7 の契約を呼ぶ側で、`buildRollbackGateInput` の入力の作り方 (§6 手順 4) と退避の置き場 (§8) を足す。同書が改訂されたら、本書の §6 手順 4 と §7 を追従させる。
- `record-schema-compat.md` (#2098、Green は PR #2248): `startRollback` と `Backup` の型の正本。
- `L12-consumer-runtime-upgrade-acceptance-test-design.md`: 実際の consumer での版上げの受入。canary.16 の AC-083 (e) の実機の受入 (canary.15 の consumer を ④ の版へ上げ、`update rollback` で戻す) はそこへ行を足す (§11 Q1)。

**10.1 #2242 の L7 `CANDIDATE-U-RSUPG-016` との関係 (control の追加入力、2026-12-04)**

- 016 は「版 B → 版 C の後、版 B の Release で再び setup を流して、保持していた generation へ戻す」を前提に、既存の版 B の snapshot を上書きも片付けもしないことを検査する。
- 本書の決定 (§3「保持 generation への戻しの担い手」) では、この操作は**保持 bundle への戻しではなく、版 B の Release からの再実体化**である。snapshot は `generation_id` の path なので同じ file に当たり、016 の snapshot の扱いの検査 (上書きしない、片付けない、内容が違えば拒否) はこの操作でも意味を持つ。直すべきは 016 の名前と前提の書き方だけである。
- `sealActivationBundle` の衝突 (`src/setup/consumer-node-runtime.ts:1131`、`bundle_path` がすでにあると `consumer_runtime_indeterminate`) の静的な分析: setup の `operation_id` は `packrt-` + hash(`tag` NUL `generation_id`)、`attempt` は 1 固定 (`src/setup/consumer-runtime-install.ts:327-329`・`:385`) なので、版 B の再 setup は版 B の初回と同じ `operation_id` と `attempt` になる。しかし `bundle_path` の末尾は `bundle_digest` (`src/setup/consumer-node-runtime.ts:503-512`) で、`bundle_digest` は history の file の digest・`history_sequence`・`prior_bundle_digest` を含む。再 setup の history は初回より長いので `bundle_digest` が違い、`bundle_path` は衝突しない**はず**である。staging の path (`staging/<operation_id>/attempt-1`) は初回の seal で rename されて残らない。ただし、これは静的な読みであり、実行で確かめていない (本 PR は `npm ci` をしない)。衝突しないことは対の L7 `CANDIDATE-U-RTRB-016` で固定し、衝突したら本書の §3 の担い手の決定は変えず、setup 経路の再実体化の側を直す。
- **#2242 への修正案** (#2242 の L6/L7 は別 PR で直す前提):
  1. L7 016 の題を「保持していた generation へ戻す」から「旧版の Release で setup を流し直す (同じ `generation_id` の再実体化)」へ改め、前提に「保持 bundle は使わない。保持 bundle からの戻しは `consumer-runtime-rollback.md` の `update rollback`」を足す。
  2. 016 の (i) に「再 setup の `bundle_path` が初回の版 B の `bundle_path` と違い、`sealActivationBundle` で `consumer_runtime_indeterminate` にならない」を前提の確認として足す (衝突するなら 016 は Red のまま、setup 経路の修正が先)。
  3. L6 §3「snapshot」の行の「保持していた generation へ戻す場合」と §4 手順 5 の同じ文言を、「同じ `generation_id` の generation を再び active にする場合 (setup の再実体化、または `update rollback`)」へ改める。
  4. L6 §11 Q1 の「#481 の rollback 経路 (現在のコードが `startRollback` を呼ぶ)」に、本書の CLI 名 `ut-tdd update rollback --to <generation_id>` を書き足す。

## 11. 未決

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 (blocking 依存) | AC-083 (e) は工程 ④ (UTV4-FR-070、ディレクトリ再編) をまたぐ rollback である。④ の版上げが consumer 側の記録・設定の path を動かすなら、戻したときに旧 path の記録・設定を元へ戻す必要がある。本書の rollback は runtime の bytes だけを戻し、consumer の記録・設定には触れない | FR-070 の consumer 側の移行の設計で決める。移行が consumer の file を動かすなら、移行の側で §8 の退避を作り、復元の手順を本書の改訂として足す。動かさないなら、本書の範囲で AC-083 (e) は満たせる。canary.16 の出口の判定の前に、④ の移行の設計でどちらかを明記する。**本書だけでは AC-083 (e) の runtime の部分 (Pack の bytes を前の版へ戻す) しか満たさない**。登録簿の family が 0 件のままだと `startRollback` は常に通すので、④ が consumer の記録・設定の path を動かすなら、旧版のコードが新しい配置を読む事故を gate は止めない。したがって「④ の版上げは、動かす記録の family を登録簿に載せるか、rollback できない範囲として宣言するまで出さない」を ④ (UTV4-FR-070) の Issue の blocking 依存として記録する (記録は control が行う) |
| Q2 (未対応のリスクを含む) | (a) §6 手順 4b の照合は、consumer が普段 receipt と同じ Node の実行物 (Release の node receipt が固定した platform ごとの sha256) で動いていることを前提にする。普段から違う Node で動いているなら、rollback は常に `consumer_runtime_rollback_node_mismatch` で止まる (fail-close で、可用性を失う側)。(b) setup 経路 (版上げ・Release からの再実体化) は現在の Node と照合しない。Node を入れ替えた後の setup は、Release の receipt の Node を前提にした bundle を公開する。これは本書の範囲外の**未対応のリスク**である | (a) は Red の段で最初に、公開済みの canary の consumer で `process.execPath` の sha256 と receipt の値が一致するかを実測する。一致しないのが普通なら、照合の比べ方 (版だけを比べる、など) を本書の改訂で決め直す。それまで「Node を入れ替えた後の rollback を止める」とは、L7 の注入した port の範囲でしか主張しない。(b) は setup 経路の別 Issue とし、起票は control が行う |
| Q3 | 自動 rollback (#481 実装分割 6) が本書の `applyConsumerRuntimeRollback` を再利用するとき、計画の承認 (`--to` の明示) を何で代えるか | 自動 rollback の slice で決める。本書の関数は承認の有無を引数で受けず、呼び出し側が責任を持つ |
| Q5 | 現在の active な bundle そのものが壊れているときの回復 (§4.3) | **決定 (2026-12-24、B12)**: 検証済みの Release による setup の再実行に限り、history を新しく始める再 install を許す。条件と手順は `consumer-runtime-update.md` §4.1 (b)。本書の rollback は従来どおり `consumer_runtime_identity_mismatch` で止まる |
| Q6 | 現在の snapshot が `invalid` のとき rollback を拒否するので、壊れた snapshot を持つ版からは本書の rollback で戻れない | family が 0 件の間、snapshot は空の登録簿だけを持ち、壊れるのは file の破損だけである。最初の family の登録の slice で、snapshot の修復の手段 (同じ版の setup の再実行で作り直す、など) を決める |
| Q4 | Product A/B (#481 必須契約) の独立性 | consumer root ごとに lock と runtime_root が分かれているので、本書の rollback は他の consumer root に触れない。L12 の受入で確かめる |
