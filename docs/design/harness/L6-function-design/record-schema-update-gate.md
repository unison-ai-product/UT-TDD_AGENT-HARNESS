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

> **L6 contract marker**: `RECORD_ROOTS`、`collectRecordInventory(input, fs)`、`readRecordSchemaSnapshot(input, fs)`、`publishRecordSchemaSnapshot(snapshot, fs)`、`checkRecordSchemaBeforeSwitch(input, gate)`、`buildRollbackGateInput(input)` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/records/record-inventory.ts` (列挙と snapshot の adapter) と、`src/setup/consumer-node-runtime.ts` の install の port 列への 1 か所の差し込み。判定そのものは `record-schema-compat.md` の `startUpgrade` / `startRollback` を呼ぶだけで、本書は二重に定義しない。oracle は `docs/test-design/harness/L7-record-schema-update-gate-test-design.md` の `U-RSUPG-001`〜`018` が固定する。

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
4. **登録簿の family は 0 件** (本書の初版時点。最初の family は §13 で登録する)。既存の 31 種の記録には envelope (`schema_id` / `schema_revision`) が無い (`record-schema-compat.md` §1)。
5. **Windows では読み取り専用で開いた directory の fd を fsync できない** (r4 で追加。2026-12-07、Node v24.22.3、win32 / Windows 11、NTFS の C: ドライブ)。`openSync(dir, "r")` は成功し、続く `fsyncSync(fd)` が `EPERM` (errno -4048、syscall `fsync`) で失敗する。数値と、方式を決めた経緯は §12。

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
| directory の fsync の platform 差 (r4) | POSIX は従来どおり directory の fsync を必須とする。win32 でも directory の fsync を試み、fsync の段が許容する符号 (実測で `EPERM` のみ) で失敗したときだけ「満たした」とみなす。それ以外の符号と open の段の失敗は POSIX と同じく失敗とする。win32 では rename の後に rename 先の file の fd も fsync する (§4 手順 5 段 3a)。許容する符号と platform の判定は §12 の 1 か所だけに置く | 実測 5。Node は Windows で directory の fd の flush を提供しない。何も足さずに許容すると rename の耐久化の手段が消えるので、win32 では rename 先の file の flush で補う (NTFS の前提、§12) |
| 同じ版の再実行 | `already-installed` の経路では検査しない (切り替えが無い)。snapshot が無ければ作る (回復。実行中のコードとその generation は同じ版なので、作る内容は切り替えのときと同じ) | `consumer-runtime-update.md` §3 手順 6 と同じ。変更の無い再実行を止めない |

## 4. setup 経路の流れ

1. `acquireConsumerLock` と `snapshotPriorActivePointer` までは従来どおり。
2. `checkRecordSchema`:
   1. 現在 active な generation の snapshot を `readRecordSchemaSnapshot` で読む (新規 install で active が無いときは「宣言なし」と同じ)。`invalid` なら `consumer_runtime_record_schema_incompatible` で終わる (finding は `record-schema-snapshot-invalid`)。
   2. 列挙の起点 = 実行中の `RECORD_ROOTS` ∪ snapshot の `record_roots`。`collectRecordInventory` で `Inventory` を作る。
   3. `startUpgrade({ next: 実行中の登録簿, installed }, gate)` を呼ぶ。
3. 許可が記録されなければ、lock を外して終わる。consumer tree (`.ut-tdd/runtime/` を含む) は実行前と byte 同一で、staging の directory も作られない。ただし例外が 1 つある。更新の FROM が envelope の writer より前 (§13) のとき、手順 2 の列挙の前に呼ぶ backfill が、envelope の無い正常な過去の記録へ envelope を加算する。その後に別の記録 (壊れた JSON など) が原因で `upgrade-inventory-incomplete` により拒否された場合、backfill が書き換えた記録は元に戻さない (backfill は加算だけで idempotent、戻しの機構は設けない)。この例外の下の byte 不変は「backfill が書き換えた記録を除く tree」について成り立ち、それ以外の記録・`.ut-tdd/runtime/`・staging は不変である。FROM に family がある・`invalid` のときは backfill しないので例外は無く、tree 全体が byte 同一である。
4. 許可が記録されたら、`createPrivateStaging` 以降を従来どおり進める。
5. `sealActivationBundle` の後、`atomicRenameActivePointerCAS` の前に、port `publishRecordSchemaSnapshot` で `<runtime_root>/record-schema/<generation_id>.json` を公開する。手順は次の 5 段で、この順序を守る。前の段が成功したときだけ次の段へ進む。
   1. 同じ directory (`<runtime_root>/record-schema/`。無ければ作り、作ったことを記録する) に一時ファイル `.<generation_id>-<operation_id>.tmp` を排他作成 (`wx`) で開き、内容を書く。
   2. 一時ファイルの fd を fsync して閉じる。
   3. 一時ファイルを `<generation_id>.json` へ rename する。
      - **段 3a** (win32 だけ、r4): §12 の `fsyncRenamedFile` を呼ぶ。win32 ではそれが `<generation_id>.json` を `r+` で開き、その fd を fsync して閉じる。POSIX ではこの段は何もしない。platform の判定は `fsyncRenamedFile` の中だけで行う。
   4. directory の fd を fsync する (rename の耐久化)。directory の fsync は必ず §12 の `fsyncDirectory` を `purpose: "publish"` で通す。win32 で fsync の段が許容する符号で失敗したときは、段 4 は成功として次へ進む (段 3a の file の flush が先にあるときだけ許容できる。§12)。
   5. 1〜4 (win32 では 3a を含む) が全て成功した後でだけ、`atomicRenameActivePointerCAS` へ進む。
   各段の失敗の扱い (どれも pointer の切り替えの前の失敗であり、`atomicRenameActivePointerCAS` は呼ばない):
   - 段 1・2 の失敗: 一時ファイルを消す。
   - 段 3 (rename) の失敗: 一時ファイルを消す。`<generation_id>.json` は作られていない。
   - 段 3a (win32 の rename 先の file の fsync) の失敗 (open・fsync・close のどれか): 段 4 の失敗と同じに扱う。
   - 段 4 (directory の fsync) の失敗 (§12 で許容されない失敗): rename は済んでいるが耐久性が保証されないので、本 port が作った `<generation_id>.json` を消し、directory を再び fsync する (削除の耐久化)。この再度の fsync は 1 回だけ試し、§12 の `fsyncDirectory` を `purpose: "delete"` で通す。削除の後には flush できる file が無く、NTFS の前提 (§12) が成り立たないので、win32 でも `EPERM` を含むどの符号も許容しない (r4 r1 [P2])。削除と再度の fsync のどちらかが失敗したら、snapshot が消えたことを耐久化できないので、残りの片付け (新 bundle の削除など) は試みたうえで、結果は必ず `consumer_runtime_indeterminate` とする。通常の非 0 にしてはならない。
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
- 通常の file で、拡張子が `.json` で、JSON の object として読め、最上位の `schema_id` が string のものだけを `records` に入れる (envelope の無い過去の記録は受理しない。§13 の backfill で envelope を付ける)。root 直下の一時ファイルの除外も §13。`schema_revision` は正の整数ならその値、そうでなければ `null`。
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
| `publishRecordSchemaSnapshot` (port) | `(snapshot, fs) => { created: boolean }` | §4 手順 5。`created` は本 port が file を作ったか (片付けの対象か)。`fs` は §12 の `deps` (注入した `platform` を含む) を兼ね、directory の fsync と段 3a は §12 の関数だけで行う (r4) |
| `checkRecordSchemaBeforeSwitch` | `(input: { executingRegistry: SchemaRegistry; executingRoots: readonly string[]; activeSnapshot: SnapshotRead; consumerRoot: string }, deps: { fs: InventoryFs; gate: { proceed: (decision: UpgradeDecision) => void } }) => UpgradeDecision` | §4 手順 2。`invalid` の snapshot では `startUpgrade` を呼ばず、`{ allowStart: false, findings: [record-schema-snapshot-invalid] }` を返す |
| `buildRollbackGateInput` | §7 | §7 |

`Inventory`・`UpgradeDecision`・`SchemaRegistry` は `record-schema-compat.md` §10 の型をそのまま使う。

## 9. AC-095 と canary.15 の出口との関係

- AC-095 の手段欄 (`ut-tdd-concept-v4-acceptance.md:164`) は、(d)(e) の単体検証を `gate.proceed` の順序までとしている。canary.15 の出口の (d)(e) は、`record-schema-compat.md` の判定関数の Green で判定する。本書の Green は canary.15 の出口の前提ではない。
- 本書は、#1800 回 1 で「置き場が無い」とされた (d)(e) の配線の検証の置き場を与える。登録簿の family が 0 件の間、配線は常に通る (空振り)。配線が実際に更新を止めることは、L7 の fixture (注入した登録簿と `RECORD_ROOTS`) で確かめ、実機では最初の family の登録の後に工程 ③ (#961) の自己導入で確かめる。それまで「更新が実際に止まる」とは主張しない。

## 10. 他の文書との境界

- `record-schema-compat.md`: 判定関数の正本。本書は呼ぶ側。
- `consumer-runtime-update.md` (#930): 切り替えの方式の正本。本書は §3 の流れに port を 1 つ足すだけで、pointer の公開・失敗時の挙動・launcher の互換は変えない。ただし §12 の `fsyncDirectory` は pointer の切り替えと `fsyncStaging`・`sealActivationBundle` も使う既存の関数なので、§12 の契約 (platform の注入、許容は fsync の段だけ) はそれらにも及ぶ。実測では win32 で `openSync(dir, "r")` は失敗しなかったので、open の段の `EPERM` を許容しなくなっても観測できる挙動の差は無い (r4)。
- `L7-consumer-safe-upgrade-test-design.md`: 失敗した upgrade の tree の復元。本書の拒否は tree を変える前に起きるので、復元を要しない。

## 11. 未決

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | 配線を持たない版 (canary.14 以前) へ setup 経路で戻すと、戻り先のコードは検査をしない。新しい family の記録が残っていても止まらない | 本書の範囲では塞げない (戻り先のコードを変えられない)。family の初登録は配線を含む版より後の版で行う。配線より前の版へ戻す rollback CLI は未提供であり、別の rollback slice と合わせて提供する。setup-guide には、canary.14 以前の版は検査しないことと rollback CLI 未提供を記す |
| Q2 | consumer lock が、動いているセッションの記録の書き込みを止めるか。検査と切り替えの間に新しい記録が書かれうる | 工程 ③ の自己導入で実測する。止めないなら、§4 手順 5 の後に再列挙して `startUpgrade` を再度通す (2 回目の拒否は indeterminate) 案を、実測の結果で決める |
| Q3 | 実行中のコードへ登録簿を組み込む方式 (build 時に `docs/governance/record-schema-registry.json` を埋め込む) | 実装の段で決める技術判断。Release の asset の集合は変えない (実測 1・2) |
| Q4 | `src/setup/pack-publication-adapter.ts` の `syncDirectory` (§12 の先例 B) を §12 の 1 か所へ寄せる | 本書の範囲外 (PLAN-L7-565 の設計が正本)。寄せる slice は #481 の Green とは別に切る。寄せるまでは drift が残ることを §12 に記録する (r4) |
| Q5 | win32 では `openSync(dir, "r+")` で開いた directory の fd の fsync が成功した (§12 の実測)。許容の代わりにこの open の形を使うか | 採らない (r4)。理由は 2 つ: (1) POSIX では directory を書き込み可で開けず (`EISDIR`)、open の形が platform で分かれる。(2) #481 r4 の範囲 (Windows で失敗しない耐久化の最小の改訂) を超える。採る場合は段 3a の置き換えではなく追加とし (段 3a も、directory の handle の flush も、効果は文書化されていない前提である点で同じ)、受け入れ条件は「CI の Windows runner で実測する」と「その flush が何を書き出すかの証跡」とする。採れば §12 の既知の限界 (削除の耐久化) を解く候補になる。採るなら §12 の 1 か所で行う |
| Q6 | NTFS 以外 (FAT32・exFAT・ReFS・network share) の win32 での耐久性 | 本書は NTFS を前提とする (§12)。それ以外の volume の検出も拒否もしない。consumer root を NTFS 以外に置く利用者が現れたら再検討する (r4) |
| Q7 | 段 3a の file の flush の代わりに、段 1 の `wx` の fd を rename の後まで保ち、その fd を fsync する (同じ module の pointer の切り替えの先例、`src/setup/consumer-runtime-filesystem.ts` の rename の直後の `fsyncSync(fd)`) | 非 blocking (r4 r1)。採れば `r+` で開き直さずに済み、「段 3a の前に読み取り専用にしない」という制約が消える。Green の段で決め、採るなら §12 の `fsyncRenamedFile` の規則と L7 017 の順序を同じ PR で改める |

## 12. directory の fsync の platform 差 (win32、r4)

**唯一の置き場**: 許容する符号の集合と platform の判定は、`src/setup/consumer-runtime-filesystem.ts` の `fsyncDirectory(path, deps, purpose)` ・`fsyncRenamedFile(path, deps)` と、同じ module の定数 `WIN32_TOLERATED_DIRECTORY_FSYNC_CODES = ["EPERM"]` の 1 か所 (1 つの module) だけに置く (未実装の目標契約)。`deps.platform` は注入し、composition root (install の port の組み立て) だけが `process.platform` を渡す。§4 手順 5 の段 3a・段 4・再度の fsync と、§10 の既存の呼び出し元は全てこの関数を通す。`process.platform` を個別に読む分岐や、符号の集合の写しを他に置かない。

`fsyncDirectory` の規則:

1. `openSync(path, "r")` で開く。open の段の失敗は、どの platform でも失敗として投げる。
2. `fsyncSync(fd)` の段の失敗は、`purpose === "publish"` で、`deps.platform === "win32"` で、かつ符号が `WIN32_TOLERATED_DIRECTORY_FSYNC_CODES` に含まれるときだけ「満たした」とみなして戻る。それ以外 (POSIX の全ての失敗、win32 の `EIO` など) は投げる。
3. fd は成否によらず閉じる。再試行しない。
4. `purpose` は `"publish"` (rename の耐久化。win32 では直前に rename 先の file の flush があるので許容できる) と `"delete"` (削除の耐久化。どの platform でも許容しない) の 2 つ。§10 の既存の呼び出し元 (pointer の切り替え・`fsyncStaging`・`sealActivationBundle`) は `"publish"` とし、現在の許容を保つ (その妥当性は `consumer-runtime-update.md` の範囲)。

`fsyncRenamedFile` の規則: `deps.platform === "win32"` のときだけ、`openSync(path, "r+")` → `fsyncSync(fd)` → `closeSync(fd)` を行い、どの段の失敗も投げる (許容しない)。それ以外の platform では fs を呼ばずに戻る。

**実測** (2026-12-07、Node v24.22.3、win32 / Windows 11 Home 10.0.26300、NTFS の C: ドライブ。一時 directory と `C:/dev/` の下の両方で同じ結果):

| 操作 | 結果 |
| --- | --- |
| `openSync(dir, "r")` / `openSync(dir, 0)` (O_RDONLY) | 成功 |
| 上の fd の `fsyncSync` / `fdatasyncSync` | `EPERM` (errno -4048、syscall `fsync` / `fdatasync`) |
| `fs.promises.open(dir, "r")` の `handle.sync()` | `EPERM` (errno -4048、syscall `fsync`) |
| `openSync(dir, "w")` | open の段で `EISDIR` (errno -4068、syscall `open`) |
| `openSync(dir, "r+")` / `fs.promises.open(dir, "r+")` と、その fd の fsync | 成功 (§11 Q5、採らない) |
| rename の後に rename 先の file を `r+` で開いて `fsyncSync` | 成功 |
| rename の後に rename 先の file を `r` で開いて `fsyncSync` | `EPERM` (errno -4048、syscall `fsync`) |
| 読み取り専用 (`0o444`) の file を `r+` で開く | open の段で `EPERM` (errno -4048、syscall `open`) |
| `wx` で開いた fd を rename の後に `fsyncSync` | 成功 |

したがって、許容する符号は fsync の段の `EPERM` だけとする。`EISDIR` は書き込み用の flag で open したときだけ出る open の段の符号で、規則 1 の open (`"r"`) では出ない。`ENOTSUP` は観測していない。段 3a は `r+` で開く (`r` では fsync が `EPERM`)。段 3a の前に snapshot を読み取り専用にしない (読み取り専用の file は `r+` で開けない)。

**NTFS の前提**: NTFS では rename による directory の項目の変更は metadata として NTFS の journal に記録される。本書は、rename 先の file の handle の `FlushFileBuffers` (Node の `fsyncSync`) が、その file の data と metadata を書き出し、rename を含む journal を耐久化する、という前提を置く。電源断の試験でこの前提を確かめてはいない。NTFS 以外の volume は前提の外である (§11 Q6)。

**既知の限界 (r4 r1 [P2])**: この前提は rename 先の file が残っている publish にだけ使える。段 3a・段 4 の失敗の後の削除には flush できる file が無く、削除の耐久化を確かめる手段が win32 には無い (`"r"` の directory の fsync は常に `EPERM`)。そのため win32 の実機では、段 3a・段 4 が失敗すると、削除の後の再度の fsync が `EPERM` で失敗し、結果は常に `consumer_runtime_indeterminate` になる (通常の非 0 にはならない)。これは安全側の限界として受け入れる。解く候補は §11 Q5。

**先例の drift**: src には directory の fsync の Windows の扱いが 2 つあり、食い違っている (2026-12-07、origin/main `84d434405`)。

| 先例 | 置き場 | platform の判定 | 許容する符号 | 許容する段 |
| --- | --- | --- | --- | --- |
| A | `src/setup/consumer-runtime-filesystem.ts` の `fsyncDirectory` (同期) | `process.platform` を直接読む (注入できない) | `EPERM` | open と fsync の両方 (同じ try の中) |
| B | `src/setup/pack-publication-adapter.ts` の `syncDirectory` (非同期) | `fsPort.platform` を注入 (既定は `process.platform`) | `EPERM`・`EISDIR`・`ENOTSUP` | open と sync の両方 |

本書は A を上の規則へ改め (platform の注入、許容は fsync の段の `EPERM` だけ)、それを唯一の置き場とする。B の `EISDIR`・`ENOTSUP` は上の実測では `"r"` の open からも fsync からも出ず、open の段の許容は実測の根拠が無い。B を 1 か所へ寄せるのは §11 Q4 の別 slice で行い、それまでは本節の drift の記録が残る。

## 13. 最初の family: `gate-run-evidence` (UTV4-AC-095、family ごとの別 PR の第 1 号)

AC-095 の実機検証 (#961) は、実登録簿に family が 1 件以上あることを前提にする。最初の family として gate 実行の証跡を登録する。判断は `ut-tdd advisor --decision design` (claude-fable-5-2) の回答を、下の実測で検証して採った。

実測 (origin/main `a87670963`):

- writer は `src/gate/run-evidence.ts` の `writeGateRunEvidence`。置き場は `.ut-tdd/gate_runs/<sha256>.json` (1 記録 = 1 file)、`.gitignore` 済みの runtime state で、tracked の過去の記録は無い。最上位に数値の `schema_version: 1` を持ち、`schema_id` / `schema_revision` は無い。
- reader の `src/state-db/gate-run-evidence-projection.ts` は `gate_run_id`・`gate_id`・`status`・`checked_at`・`plan_id` だけを読み、未知の欄を許す。内容の hash や厳密な schema 検査は無い。DB の行は `evidence_path` に `.ut-tdd/gate_runs/...` を持つ。
- writer は一時ファイル `.tmp-<uuid>` を同じ directory に作り、`link` の後に `unlink` する。crash すると残りうる (reader は `.json` だけを見るので無視する)。

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| family | `schema_id = "gate-run-evidence"`、`readable_versions = [1]`、`writable_version = 1`、`migration_ref = null` (最初の版の登録) | 数値の `schema_version: 1` がそのまま版 1 |
| 置き場 | `RECORD_ROOTS = [".ut-tdd/gate_runs"]`。置き場は移さない | 置き場を移すと reader (`gate-run-evidence-projection.ts`・`run-evidence.ts`)・DB の `evidence_path`・tests (約 100 箇所の参照) に波及する。移しても得る利点は legacy が無いことだけで、下の分類で同じ結果が得られる |
| writer | `buildGateRunEvidence` が `schema_id: "gate-run-evidence"` と `schema_revision: 1` を足す。`schema_version: 1` は残す (加算だけ) | reader は未知の欄を許す。`record-schema-compat.md` §2 の「envelope は writer が付ける」 |
| envelope の無い過去の記録 | **`collectRecordInventory` は envelope の無い記録を legacy として受理しない** (検査を弱めない、HP-002)。`schema_id` が無い `.json` は従来どおり `records` に入れず `upgrade-inventory-incomplete` で止める。過去の記録は、**writer 側の idempotent な backfill** で envelope を付ける: `backfillGateRunEnvelopes(repoRoot)` (`src/gate/run-evidence-backfill.ts`) が `.ut-tdd/gate_runs` の root 直下の通常の `.json` を走査し、`schema_id` と `schema_revision` の両方が無く、`schema_version === 1` で、envelope 導入前の writer が必ず書いていた必須 key (`gate_run_id`・`gate_id`・`checked_at`) を**全て string** として持つものだけに、`schema_id = "gate-run-evidence"`・`schema_revision = 1` を加えて atomic に書き直す (一時ファイル + rename)。既に envelope のあるもの・必須 key が欠けるもの (bare な `{"schema_version":1}` を含む)・読めない JSON は書き換えない (従来どおり `upgrade-inventory-incomplete`)。**過去の記録かどうかは記録の内容 (自己申告の欄を含む) では決めない**。識別の根拠は更新の FROM の install 状態で、`checkRecordSchema` の `activeSnapshot` (今動いている世代の snapshot、記録の外に更新ごとに公開される) が、(i) 無い (envelope の writer を持つ runtime は必ず snapshot を公開するので、無ければ FROM はそれより前)、または (ii) あるがその登録簿に `gate-run-evidence` の family が無い、のどちらかのときだけ、その 1 回の更新で backfill を呼ぶ。`backfillGateRunEnvelopes` 自体は記録の内容だけで対象を選ぶ (現行の writer の出力から envelope を削ったものも補う) ので、呼ぶかどうかは呼び出し側 (`checkRecordSchema`) が FROM の状態で決める。FROM の snapshot に family があるとき (すでに envelope の writer を持つ世代) と `invalid` のときは backfill せず、envelope の無い記録は常に `upgrade-inventory-incomplete`。backfill を呼んだ更新が snapshot を公開した後は FROM に family があるので、2 回目以降は何も補わない (完了の記録は snapshot であり、記録の中には置かない)。backfill は consumer の更新の `checkRecordSchema` の最初 (列挙の前) で呼び、2 回目以降は何もしない (手作業の移行は要らない)。backfill の後に列挙が拒否した場合 (FROM が envelope の writer より前で、正常な過去の記録と壊れた JSON などが共存するとき) も、backfill が書き換えた記録は元に戻さない。更新全体は拒否され、補われた記録だけが envelope 付きで残る (§4 手順 3 の例外)。次回の再実行は補われた記録を列挙で受理し、残りの問題だけを拒否する列挙そのものは純粋な読み取りで、envelope を落とす writer の退行は writer 側の oracle (`CANDIDATE-U-RSUPG-020`) と列挙の `upgrade-inventory-incomplete` が検出する | 過去の記録の中身は実際に版 1 だが、列挙で「envelope が無くても版 1」と読むと、現行の writer が envelope を落とす退行も正常として通してしまう (検査の弱体化)。envelope を付ける書き換えは加算だけで、列挙の検査の強さを変えない。一回限りの移行 command は gitignore された runtime state のために作る機構として過大なので、既存の更新経路の中の idempotent な backfill にする |
| 一時ファイル | 置き場の宣言に `transient_prefix` を持たせ (初期値は `.tmp-`、`GATE_RUN_TMP_PREFIX` を `run-evidence.ts` から export して共有する)、**root 直下**で basename がこの prefix で始まる通常の file は `allRecordPaths` に入れない。symlink・directory・他の特殊 entry は従来どおり数える | `.tmp-*` は atomic write の中間物で記録ではない。数えると crash の残骸で全ての版上げが止まる。prefix を writer と共有して命名の drift を防ぐ |
| 登録簿の二重 | `RECORD_SCHEMA_REGISTRY` (code) は `docs/governance/record-schema-registry.json` と構造として等しくなければならない。一致を `tests` で固定する | 実行中のコードの登録簿と tracked の登録簿の drift を許さない (§11 Q3) |

snapshot (§5) の形は変えない (`record_roots` だけ)。`transient_prefix` は実行中のコードの規則で、緩める方向にしか働かない。戻り先の古いコードが family を知らない場合は従来どおり `family-removed` で止まる。

AC-095 の達成の範囲: この family の登録で、実登録簿・実 `RECORD_ROOTS` の上で (a)〜(e) の判定が 1 件以上の実記録の型に対して実行される。自己導入の実機検証 (#961) は本書の範囲外で、その後に行う。
