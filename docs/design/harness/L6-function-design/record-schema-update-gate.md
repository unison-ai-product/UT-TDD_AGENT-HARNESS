---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_record_schema_update_gate
pair_artifact: docs/test-design/harness/L7-record-schema-update-gate-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-04
issue: 481
---

> **L6 contract marker**: `RECORD_ROOTS`、`collectRecordInventory(input, fs)`、`readRecordSchemaSnapshot(input, fs)`、`publishRecordSchemaSnapshot(snapshot, fs)`、`checkRecordSchemaBeforeSwitch(input, gate)`、`buildRollbackGateInput(input)` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/records/record-inventory.ts` (列挙と snapshot の adapter) と、`src/setup/consumer-node-runtime.ts` の install の port 列への 1 か所の差し込み。判定そのものは `record-schema-compat.md` の `startUpgrade` / `startRollback` を呼ぶだけで、本書は二重に定義しない。oracle は `docs/test-design/harness/L7-record-schema-update-gate-test-design.md` の候補 ID `CANDIDATE-U-RSUPG-001`〜 が固定する。

# 記録の版互換の検査を consumer の更新機構へ配線する — 関数設計 (issue #481、UTV4-FR-079 / UTV4-AC-095 (d)(e))

## 1. 目的と範囲

`record-schema-compat.md` (#2098) は、AC-095 (d)(e) の判定関数 `startUpgrade` / `startRollback` と、変更を行う callback `gate.proceed` を検査の後に 1 回だけ呼ぶ順序までを定めた。更新機構との配線は工程 ③ (#961) に残した (同書 §12 Q2)。#1800 回 1 では、(d)(e) の検証を持つテスト設計が無いため、AC-095 の (d)(e) を凍結から外した。

本書は、その配線を定める。対象は次の 2 つの経路である。

- **setup 経路** (#930、実装済み): main root での `setup --solo --consumer-runtime-release` の再実行による active pointer の切り替え。downgrade も同じ入口を通る (`consumer-runtime-update.md` §9 決定 c)。
- **rollback 経路** (#481、未実装): 保持した旧 generation へ戻す `ut-tdd update rollback`。本書はその入口が満たす契約だけを定め、CLI と退避の置き場は #481 の別 slice で決める。

範囲外:

- 判定の中身 (`startUpgrade` / `startRollback` の finding、`record-schema-compat.md` §4・§8・§9)。Codex lane の Green (#2098 系) が実装する。本書はその関数を呼ぶ側だけを扱う。
- 登録簿への family の登録 (同書 §12 Q1)。family ごとの別 PR で行う。
- 退避 (`backups`) の作成・置き場・保持期間 (同書 §12 Q3)。#481 の rollback の slice で決める。
- channel の検出、plan → 承認 → apply、remote からの取得 (`consumer-runtime-update.md` §8)。
- `harness.db` などの DB の移行。

## 2. 実測 (origin/main `0394be4a2`、2026-12-04)

1. **setup は新しい版自身のコードで動く**。`verifyConsumerRuntimeReleaseAssets` は、実行中の module の bytes が Release の compiled ESM と一致することを確かめる (`src/setup/consumer-runtime-release.ts:179`、`executingModulePath` は `src/cli.ts:3607`)。したがって setup 経路で「新しい版の登録簿」は、**実行中のコードに組み込まれた登録簿**である。Release に新しい asset を足す必要は無い。
2. **bundle のファイル集合は 7 つで固定**。版上げで集合が変わると launcher の互換が崩れ、切り替えの前に拒否される (`consumer-runtime-update.md` §9.1、`assertLauncherCompatible` は `src/setup/index.ts:465`)。登録簿を bundle の中に置くことはできない。
3. **install の port の順序** (`src/setup/consumer-node-runtime.ts:1304-1320`): `readConsumerIdentity` → `verifySealedAggregate` → `verifyNodeGeneration` → `acquireConsumerLock` → `snapshotPriorActivePointer` → `createPrivateStaging` → `writeGenerationAndReceipt` → `fsyncStaging` → `sealActivationBundle` → `atomicRenameActivePointerCAS` → `verifyActiveBundle` → reconcile。consumer tree への最初の書き込みは `createPrivateStaging` である (lock を除く)。
4. **登録簿の family は 0 件**。既存の 31 種の記録には envelope (`schema_id` / `schema_revision`) が無い (`record-schema-compat.md` §1)。

## 3. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| 検査の位置 (setup 経路) | `snapshotPriorActivePointer` の後、`createPrivateStaging` の前に port `checkRecordSchema` を 1 つ足す。consumer lock を持った状態で検査する | 実測 3。検査の前に consumer tree を変えない (`record-schema-compat.md` §8「検査より前に変更を行う実装を許さない」)。登録簿は実行中のコードにあるので (実測 1)、新 bundle の staging を待たずに検査できる |
| `gate.proceed` の意味 | `gate.proceed(decision)` は、以後の port (`createPrivateStaging` 以降) を進めてよいという許可を 1 つ記録するだけの同期 callback とする。install は、許可が**ちょうど 1 回**、`allowStart = true` の decision で記録されたときだけ `createPrivateStaging` へ進む | `startUpgrade` の `gate.proceed` は同期で、install の port は非同期。許可の記録で順序を表せば、判定関数の契約を変えずに済む |
| setup 経路で使う関数 | setup 経路は版の上げ下げを区別せず、常に `startUpgrade` を使う。`startRollback` は呼ばない | `release_id` に順序が無く、setup は上げも下げも同じ入口 (`consumer-runtime-update.md` §9 決定 c)。`backups = []` のとき両関数の許否は同じ条件で決まり、違うのは finding の語彙だけ。普通の版上げの失敗に `rollback-*` を出すと誤誘導になる |
| rollback 経路で使う関数 | #481 の rollback は `startRollback` を唯一の入口として呼ぶ。`target` は戻り先の generation の snapshot (§5)、`backups` は #481 の退避の一覧 | 退避から戻せる範囲を示せるのは `startRollback` だけ (AC-095 (e)) |
| 記録の列挙 | `RECORD_ROOTS` (consumer root から見た相対 directory の一覧) の下にある**全ての entry** を数える。初期値は空。family を登録簿に載せる PR が、その family の記録の置き場を同じ PR で `RECORD_ROOTS` に足す | 既存の envelope の無い記録を数えると、全ての版上げが `envelope-missing` で止まる。置き場を宣言した family だけを数え、宣言の外を数えない |
| 列挙の起点 | 実行中のコードの `RECORD_ROOTS` と、現在 active な generation の snapshot (§5) の `record_roots` の**和集合** | 旧い版へ戻すとき、戻り先のコードは新しい family の置き場を知らない。現在の generation が宣言した置き場も数えないと、新しい記録が列挙から漏れ、「記録 0 件は通る」で黙って通る |
| snapshot | その generation が使う登録簿と `RECORD_ROOTS` を `<runtime_root>/record-schema/<generation_id>.json` に置く。bundle の外に置く。**active pointer の切り替えの前に**耐久化して公開する (§4 手順 5)。公開に失敗したら切り替えない。同じ `generation_id` の generation を再び active にする場合 (setup の再実体化、または `update rollback`) は、既存の snapshot を再利用する (§4 手順 5) | 実測 2。rollback 経路と、次の setup の列挙の起点に使う。切り替えの後に公開すると、公開に失敗した generation が snapshot を持たないまま active になり、次の setup がそれを「宣言なし」(空) と区別できず、その generation の置き場の記録が和集合から漏れる (r1 [P1]) |
| snapshot が無い generation | 「宣言なし」(file が無い) は空の登録簿 `{ "registry_revision": 1, "families": [] }` と空の `record_roots` とみなす。「宣言あり、壊れている」(parse できない、形が違う、`validateSchemaRegistry` の finding がある、`generation_id` が path と違う) は fail-close | 配線を持つ版は切り替えの前に必ず snapshot を公開する (上の行) ので、active な generation に snapshot が無いのは、配線より前の版 (canary.14 以前) の generation だけである。配線より前の版は snapshot を持たない。一律に fail-close にすると旧版からの版上げ (roadmap canary.16 の出口) が壊れる。空とみなしても、列挙の起点が和集合なので新しい記録は `family-removed` / `family-absent-in-target` で止まる |
| 拒否の符号 | setup 経路の拒否は新しい符号 `consumer_runtime_record_schema_incompatible` とし、`startUpgrade` の findings をそのまま結果と stderr に載せる。exit は非 0 | 既存の検証失敗の符号 (asset・digest・launcher) とは原因が違い、利用者がすべきこと (記録の移行・退避) も違う。`consumer-runtime-update.md` §9 決定 b は版上げの入口の符号の話で、記録の版は対象外だった |
| 同じ版の再実行 | `already-installed` の経路では検査しない (切り替えが無い)。snapshot が無ければ作る (回復。実行中のコードとその generation は同じ版なので、作る内容は切り替えのときと同じ) | `consumer-runtime-update.md` §3 手順 6 と同じ。変更の無い再実行を止めない |

## 4. setup 経路の流れ

1. `acquireConsumerLock` と `snapshotPriorActivePointer` までは従来どおり。
2. `checkRecordSchema`:
   1. 現在 active な generation の snapshot を `readRecordSchemaSnapshot` で読む (新規 install で active が無いときは「宣言なし」と同じ)。`invalid` なら `consumer_runtime_record_schema_incompatible` で終わる (finding は `record-schema-snapshot-invalid`)。
   2. 列挙の起点 = 実行中の `RECORD_ROOTS` ∪ snapshot の `record_roots`。`collectRecordInventory` で `Inventory` を作る。
   3. `startUpgrade({ next: 実行中の登録簿, installed }, gate)` を呼ぶ。
3. 許可が記録されなければ、lock を外して終わる。consumer tree (`.ut-tdd/runtime/` を含む) は実行前と byte 同一で、staging の directory も作られない。
4. 許可が記録されたら、`createPrivateStaging` 以降を従来どおり進める。
5. `sealActivationBundle` の後、`atomicRenameActivePointerCAS` の前に、port `publishRecordSchemaSnapshot` で `<runtime_root>/record-schema/<generation_id>.json` を公開する。手順は次の 5 段で、この順序を守る。前の段が成功したときだけ次の段へ進む。
   1. 同じ directory (`<runtime_root>/record-schema/`。無ければ作り、作ったことを記録する) に一時ファイル `.<generation_id>-<operation_id>.tmp` を排他作成 (`wx`) で開き、内容を書く。
   2. 一時ファイルの fd を fsync して閉じる。
   3. 一時ファイルを `<generation_id>.json` へ rename する。
   4. directory の fd を fsync する (rename の耐久化)。
   5. 1〜4 が全て成功した後でだけ、`atomicRenameActivePointerCAS` へ進む。
   各段の失敗の扱い (どれも pointer の切り替えの前の失敗であり、`atomicRenameActivePointerCAS` は呼ばない):
   - 段 1・2 の失敗: 一時ファイルを消す。
   - 段 3 (rename) の失敗: 一時ファイルを消す。`<generation_id>.json` は作られていない。
   - 段 4 (directory の fsync) の失敗: rename は済んでいるが耐久性が保証されないので、本 port が作った `<generation_id>.json` を消し、directory を再び fsync する (削除の耐久化)。この再度の fsync は 1 回だけ試す。削除と再度の fsync のどちらかが失敗したら、snapshot が消えたことを耐久化できないので、残りの片付け (新 bundle の削除など) は試みたうえで、結果は必ず `consumer_runtime_indeterminate` とする。通常の非 0 にしてはならない。
   - いずれも、続けて新 bundle を片付け、本 port が作った directory を空なら消す。片付けが全て成功したら通常の非 0 で終わり、tree は実行前と byte 同一である。片付けのどれか (一時ファイル・snapshot の削除、再度の directory の fsync、新 bundle の削除) が失敗したら `consumer_runtime_indeterminate` で終わり、旧 pointer の bytes と mode は保ち、残骸を隠さない。
   - fsync の失敗を自動で再試行しない (`consumer-runtime-update.md` §9 技術 4 と同じ)。
   - 同じ path に snapshot がすでにある (同じ `generation_id` の generation を再び active にする場合。setup の再実体化、または `update rollback`) とき、bytes が今回の内容と同一なら書かずに進む。違うなら `consumer_runtime_record_schema_incompatible` (`record-schema-snapshot-invalid`) で終わる。この既存の file は片付けの対象にしない。
   - 上の各段の失敗は、pointer を切り替える前の失敗として扱う。`consumer-runtime-update.md` §4 と同じく、旧 pointer と mode を保ち、新 bundle と、本 port が作った snapshot と一時ファイルを片付けて非 0 で終わる。tree は実行前と同一である。片付けの失敗は `consumer_runtime_indeterminate`。
   - `atomicRenameActivePointerCAS` が rename の前に失敗したときも、本 port が作った snapshot を新 bundle と一緒に片付ける。
   - したがって、配線を持つ版の generation が snapshot 無しで active になることはない。

## 5. snapshot

```json
{
  "schema": "ut-tdd.record-schema-snapshot.v1",
  "generation_id": "<generation_id>",
  "registry": { "registry_revision": 1, "families": [] },
  "record_roots": []
}
```

- `record_roots` の各要素は consumer root から見た相対 directory で、`record-schema-compat.md` §2 の `migration_ref` の path と同じ制約 (先頭が `/`・drive 名・`\`、`..` の segment、空の segment を含まない) を持つ。昇順・重複なし。
- snapshot 自体は `RECORD_ROOTS` の下に置かない (列挙の対象にしない)。
- 読み取りの結果は `{ kind: "absent" } | { kind: "ok", snapshot } | { kind: "invalid", findings }` の 3 つ。`absent` は file が無いときだけ。読み取りの I/O の失敗 (権限など) は `invalid`。

## 6. 記録の列挙 (`collectRecordInventory`)

- 各 root の下を再帰的にたどる。**通常の directory (symlink でない directory) は走査専用で、`allRecordPaths` にも `records` にも入れない** (中身だけをたどる。空の directory は何も足さない)。directory 以外の全 entry を consumer root からの相対 path (区切りは `/`) で `allRecordPaths` に入れる。root 自体が無いときは 0 件。root が通常の directory でない (file・symlink など) ときは、その root を `allRecordPaths` に入れる (下の規則で `records` に入らず、`upgrade-inventory-incomplete` で止まる)。
- 通常の file で、拡張子が `.json` で、JSON の object として読め、最上位の `schema_id` が string のものだけを `records` に入れる。`schema_revision` は正の整数ならその値、そうでなければ `null`。
- `schema_id` が無い・string でない `.json`、`.json` 以外の file、symlink (directory を指すものを含む。たどらない)、その他の特殊な entry は `records` に入れない。`allRecordPaths` には入るので、`startUpgrade` が `upgrade-inventory-incomplete` で止める (標本で通さない、`record-schema-compat.md` §2「全記録」)。
- 並び順は path の code point 昇順。file の読み取りは注入した `fs` だけで行う。

## 7. rollback 経路の契約 (#481)

`buildRollbackGateInput({ targetSnapshot, currentSnapshot, executingRoots, inventoryOf, backups }) => { target, installed, backups } | { findings }`

- `target` = 戻り先の generation の snapshot の `registry` (`absent` なら空の登録簿)。`invalid` なら findings を返し、`startRollback` を呼ばずに拒否する。
- 列挙の起点 = 実行中の `RECORD_ROOTS` ∪ 現在の snapshot の `record_roots` ∪ 戻り先の snapshot の `record_roots`。
- #481 の rollback は、この入力で `startRollback` を呼び、`allow = true` のときの `gate.proceed` の中でだけ pointer を戻す。`allow = false` では pointer・bundle・記録を変えず、結果の `blocked` と `unrollbackable` (rollback できない範囲) と、`readable` と `restorable` (戻せる範囲) を表示する。
- 本書は CLI の形と退避の置き場を決めない (#481 の別 slice)。

## 8. 公開関数

| 関数 | signature | 役割 |
| --- | --- | --- |
| `RECORD_ROOTS` | `readonly string[]` | 実行中のコードが宣言する記録の置き場。初期値は空 |
| `collectRecordInventory` | `(input: { consumerRoot: string; roots: readonly string[] }, fs: InventoryFs) => Inventory` | §6 |
| `readRecordSchemaSnapshot` | `(input: { runtimeRoot: string; generationId: string }, fs: SnapshotFs) => SnapshotRead` | §5 |
| `publishRecordSchemaSnapshot` (port) | `(snapshot, fs) => { created: boolean }` | §4 手順 5。`created` は本 port が file を作ったか (片付けの対象か) |
| `checkRecordSchemaBeforeSwitch` | `(input: { executingRegistry: SchemaRegistry; executingRoots: readonly string[]; activeSnapshot: SnapshotRead; consumerRoot: string }, deps: { fs: InventoryFs; gate: { proceed: (decision: UpgradeDecision) => void } }) => UpgradeDecision` | §4 手順 2。`invalid` の snapshot では `startUpgrade` を呼ばず、`{ allowStart: false, findings: [record-schema-snapshot-invalid] }` を返す |
| `buildRollbackGateInput` | §7 | §7 |

`Inventory`・`UpgradeDecision`・`SchemaRegistry` は `record-schema-compat.md` §10 の型をそのまま使う。

## 9. AC-095 と canary.15 の出口との関係

- AC-095 の手段欄 (`ut-tdd-concept-v4-acceptance.md:164`) は、(d)(e) の単体検証を `gate.proceed` の順序までとしている。canary.15 の出口の (d)(e) は、`record-schema-compat.md` の判定関数の Green で判定する。本書の Green は canary.15 の出口の前提ではない。
- 本書は、#1800 回 1 で「置き場が無い」とされた (d)(e) の配線の検証の置き場を与える。登録簿の family が 0 件の間、配線は常に通る (空振り)。配線が実際に更新を止めることは、L7 の fixture (注入した登録簿と `RECORD_ROOTS`) で確かめ、実機では最初の family の登録の後に工程 ③ (#961) の自己導入で確かめる。それまで「更新が実際に止まる」とは主張しない。

## 10. 他の文書との境界

- `record-schema-compat.md`: 判定関数の正本。本書は呼ぶ側。
- `consumer-runtime-update.md` (#930): 切り替えの方式の正本。本書は §3 の流れに port を 1 つ足すだけで、pointer の公開・失敗時の挙動・launcher の互換は変えない。
- `L7-consumer-safe-upgrade-test-design.md`: 失敗した upgrade の tree の復元。本書の拒否は tree を変える前に起きるので、復元を要しない。

## 11. 未決

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | 配線を持たない版 (canary.14 以前) へ setup 経路で戻すと、戻り先のコードは検査をしない。新しい family の記録が残っていても止まらない | 本書の範囲では塞げない (戻り先のコードを変えられない)。family の初登録は配線を含む版より後の版で行い、配線より前の版へ戻すときは #481 の rollback 経路 (`ut-tdd update rollback --to <generation_id>`。現在のコードが `startRollback` を呼ぶ、`consumer-runtime-rollback.md`) を使う、と setup-guide に書く。setup-guide の改訂は Green の PR で行う |
| Q2 | consumer lock が、動いているセッションの記録の書き込みを止めるか。検査と切り替えの間に新しい記録が書かれうる | 工程 ③ の自己導入で実測する。止めないなら、§4 手順 5 の後に再列挙して `startUpgrade` を再度通す (2 回目の拒否は indeterminate) 案を、実測の結果で決める |
| Q3 | 実行中のコードへ登録簿を組み込む方式 (build 時に `docs/governance/record-schema-registry.json` を埋め込む) | 実装の段で決める技術判断。Release の asset の集合は変えない (実測 1・2) |
