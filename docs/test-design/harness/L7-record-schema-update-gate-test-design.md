---
title: "L7 record schema update gate test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/record-schema-update-gate.md
parent_doc: docs/design/harness/L6-function-design/record-schema-update-gate.md
status: confirmed
updated: 2026-12-07
issue: 481
---

# 記録の版互換の検査を consumer の更新機構へ配線する テスト設計 (issue #481、UTV4-AC-095 (d)(e))

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/record-schema-update-gate.md` (未実装の目標契約)。本書はその §3 決定、§4 setup 経路の流れ、§5 snapshot、§6 記録の列挙、§7 rollback 経路の契約を検証する oracle を定義する。判定関数 (`startUpgrade` / `startRollback`) の中身は `L7-record-schema-compat-test-design.md` の `U-RECSCHEMA-*` が持ち、本書は重ねない。

候補 ID `CANDIDATE-U-RSUPG-001`〜`018` を宣言する。oracle ファミリ ID `U-RSUPG` は `git grep RSUPG` で未使用を確認済み (2026-12-04、`0394be4a2`)。正式 ID への昇格は `L7-record-schema-compat-test-design.md` §1 と同じ三段階 (契約 → Red → 昇格 PR で 1:1)。共有の `L7-unit-test-design.md` への索引行と、AC-095 の手段欄・FR-079 の凍結の注記の更新は、昇格 PR で行う。

## 2. fixture の共通の約束

- 001〜005・011〜013 は、注入した `fs` (メモリ上の tree)、登録簿のリテラル、spy の `gate.proceed` を直接渡す。実 file・`process`・時刻を使わない。
- 006〜010・014〜018 は、`consumer-runtime-update` の既存の fixture (`tests/support/consumer-runtime-update-fixture.ts`) と同じく、使い捨ての consumer root に版 A を入れた状態から、版 B の Release で setup を流す。版 B の「実行中の登録簿」と `RECORD_ROOTS` は、test から注入する (実 repo の登録簿は family が 0 件なので使わない)。
- **登録簿 N** (版 B 相当): `review-verdict` (`readable_versions = [2, 3]`、`writable_version = 3`)。**登録簿 O** (旧版相当): `review-verdict` (`readable_versions = [1, 2]`、`writable_version = 2`)。被検関数から作らず、独立に書いたリテラルにする。
- **置き場**: `RECORD_ROOTS = [".ut-tdd/records/review-verdict"]`。記録 `v1.json` は `{ "schema_id": "review-verdict", "schema_revision": 1 }`、`v2.json` は版 2、`v3.json` は版 3。
- **同居の E0**: 置き場の外 (`.ut-tdd/evidence/legacy.json`、envelope 無し) を常に置き、列挙が置き場の外を数えないことを判定する。
- **platform の注入 (r4)**: 017・018 は、L6 §12 の `deps.platform` に `linux` (POSIX 系) と `win32` (win32 系) を注入して両方の系統を流す。どちらの系統も Linux と Windows の両方の host で流し、`skipIf(win32)` や host の `process.platform` による分岐を使わない。そのため 017・018 の記録用の fs は、directory の fd の `fsyncSync` を記録したうえで、失敗を注入しない呼び出しは成功を返して実 OS へ渡さない (実測では Windows の host で `"r"` で開いた directory の fd の fsync は `EPERM` になる。L6 §12)。file の fd の fsync は、注入しない限り実 OS へ渡す。
- 「tree が byte 同一」は、consumer root の全 file の path・bytes・mode を実行の前後で比べる (`.ut-tdd/runtime/` を含む)。

## 3. AC-095 / L6 との対応

| 対象 | 内容 | oracle |
| --- | --- | --- |
| AC-095 (d) の配線 | 新しい版で読めない記録があれば、setup 経路は切り替えを始めず、tree を変えない | 006、007 |
| AC-095 (e) の配線 | 旧版へ戻すとき、現在の generation が宣言した置き場の記録も数え、戻せない範囲を示して拒否する | 008、011、012 |
| L6 §6 列挙 | 全 entry を数え、標本で通さない。通常の directory は走査専用 | 001、002、003、013 |
| L6 §5 snapshot | 宣言なし = 空、壊れている = fail-close | 004、005、009 |
| L6 §4 手順 5 snapshot の公開の順序 | 切り替えの前に耐久化して公開し、公開に失敗したら切り替えない | 007、014、015、016、017、018 |
| L6 §12 directory の fsync の platform 差 (r4) | POSIX は directory の fsync を必須とし、win32 は fsync の段の `EPERM` だけを満たしたとみなし、rename 先の file を fsync する | 017、018 |
| L6 §3 setup 経路は `startUpgrade` だけ | `rollback-*` を出さない | 010 |

## 4. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-RSUPG-001` | `collectRecordInventory`。置き場に `v1.json`・`v2.json`、E0 を置く | `allRecordPaths = [".ut-tdd/records/review-verdict/v1.json", ".ut-tdd/records/review-verdict/v2.json"]`、`records` は同じ 2 件で `schema_revision` が 1 と 2。E0 は含まれない。並びは code point 昇順 | 置き場の外 (E0) を数える。`records` を `schema_id` で絞って `allRecordPaths` から落とす |
| `CANDIDATE-U-RSUPG-002` | 置き場に (i) `notes.txt`、(ii) `schema_id` の無い `x.json`、(iii) JSON として読めない `y.json`、(iv) symlink `z.json` を、それぞれ 1 つずつ `v2.json` と同居させる | (i)〜(iv) とも、その path は `allRecordPaths` にあり `records` に無い。続けて `startUpgrade` (登録簿 N) に渡すと `upgrade-inventory-incomplete` (subject = その path) で `allowStart = false` | 読めない entry を黙って飛ばして `allRecordPaths` からも落とす (標本で通す) |
| `CANDIDATE-U-RSUPG-003` | `schema_revision` が (i) `"2"`、(ii) `0`、(iii) 欄なし の `.json` (`schema_id` は `review-verdict`) | `records` に `schema_revision = null` で入る。`startUpgrade` で `upgrade-record-unreadable` (`envelope-missing`) | 文字列 `"2"` を 2 と読む。欄なしを記録から外す |
| `CANDIDATE-U-RSUPG-004` | `readRecordSchemaSnapshot`。snapshot の file が無い | `{ kind: "absent" }`。`checkRecordSchemaBeforeSwitch` はこれを空の登録簿・空の `record_roots` として扱い、実行中の `RECORD_ROOTS` だけで列挙する | 無いことを `invalid` にする (配線より前の版からの版上げが止まる) |
| `CANDIDATE-U-RSUPG-005` | snapshot が (i) JSON として読めない、(ii) `schema` が違う、(iii) `registry` が `validateSchemaRegistry` の finding を持つ (`readable_versions = []`)、(iv) `generation_id` が path の `<generation_id>` と違う、(v) `record_roots` に `../x` を含む | (i)〜(v) とも `{ kind: "invalid", findings }`。`checkRecordSchemaBeforeSwitch` は `startUpgrade` を呼ばず `allowStart = false`、finding は `record-schema-snapshot-invalid`、`gate.proceed` 0 回 | 壊れた snapshot を「宣言なし」と同じに扱って通す |
| `CANDIDATE-U-RSUPG-006` | **AC-095 (d) の配線の基準**。版 A が有効、置き場に `v1.json`・`v2.json`。版 B (登録簿 N) の Release で setup を流す。port の呼び出しを順に記録する | 非 0、符号 `consumer_runtime_record_schema_incompatible`、結果と stderr に `upgrade-record-unreadable` (`subject = .ut-tdd/records/review-verdict/v1.json`、`found = 1`、`readable = [2, 3]`) が 1 件。port の記録は `snapshotPriorActivePointer` の後に `checkRecordSchema` があり、`createPrivateStaging` 以降は 0 回。consumer lock は外れている。tree が byte 同一で、staging の directory も新しい snapshot も無い | staging・seal の後に検査する。検査の拒否の後に新 bundle の残骸が残る。既存の検証失敗の符号で返す |
| `CANDIDATE-U-RSUPG-007` | 006 から `v1.json` を除いた状態 (置き場は `v2.json` だけ) で同じ setup | exit 0。`gate.proceed` がちょうど 1 回、`createPrivateStaging` より前に呼ばれる。`active.json` が版 B を指す (`U-RTUPD-001` と同じ結果)。`<runtime_root>/record-schema/<版 B の generation_id>.json` が作られ、`registry` は登録簿 N、`record_roots` は注入した `RECORD_ROOTS` と一致する。port の記録で `publishRecordSchemaSnapshot` は `sealActivationBundle` の後、`atomicRenameActivePointerCAS` の前にある | 検査を通った版上げを止める。snapshot を作らない。snapshot に旧版の登録簿を書く。pointer の切り替えの後に snapshot を公開する |
| `CANDIDATE-U-RSUPG-008` | **AC-095 (e) の setup 経路**。版 B (登録簿 N、`RECORD_ROOTS` あり) が有効で snapshot がある。置き場に `v3.json`。版 C (登録簿は family 0 件、`RECORD_ROOTS = []`) の Release で setup を流す (配線を持つ旧い登録簿への downgrade 相当) | 非 0、`consumer_runtime_record_schema_incompatible`、finding は `upgrade-record-unreadable` (`family-removed`、subject = `v3.json`)。tree が byte 同一 | 版 C 自身の `RECORD_ROOTS` (空) だけで列挙して「記録 0 件」で通す (列挙の起点が和集合でない) |
| `CANDIDATE-U-RSUPG-009` | 版 B が有効で snapshot が 005 (iii) の形に壊れている。版 C の setup | 非 0、`consumer_runtime_record_schema_incompatible`、finding `record-schema-snapshot-invalid`。tree が byte 同一 | 壊れた snapshot を無視して版 C の列挙だけで通す |
| `CANDIDATE-U-RSUPG-010` | 006 と 008 の結果の findings の全件 | `rule` はすべて `upgrade-*` か `record-schema-snapshot-invalid` で、`rollback-*` は 0 件。setup 経路で `startRollback` の spy は 0 回 | 版の上げ下げを推測して `startRollback` を呼ぶ |
| `CANDIDATE-U-RSUPG-011` | **AC-095 (e) の rollback 経路の契約**。`buildRollbackGateInput`: `targetSnapshot = absent`、`currentSnapshot` は登録簿 N と置き場あり、`executingRoots = []`、置き場に `v2.json`・`v3.json`、`backups = []`。結果を `startRollback` に渡す (spy の `gate.proceed`) | `target` は空の登録簿、`installed.allRecordPaths` は 2 件 (現在の snapshot の置き場から列挙)。`startRollback` の結果は `allow = false`、`blocked` 2 件 (`family-absent-in-target`)、`unrollbackable = [{ schema_id: "review-verdict", revisions: [2, 3] }]`、`gate.proceed` 0 回 | 戻り先の snapshot が無いことで列挙を空にして通す |
| `CANDIDATE-U-RSUPG-012` | 011 で `targetSnapshot` を 005 (iii) の壊れた形にする | `{ findings }` (`record-schema-snapshot-invalid`) を返し、`target` を作らない。呼び出し側は `startRollback` を呼ばない | 壊れた戻り先を空の登録簿とみなして判定へ進む |
| `CANDIDATE-U-RSUPG-013` | **入れ子の記録 (r1 [P2])**。置き場に `sub/v2.json` (版 2、正しい envelope)、空の directory `empty/`、`v2.json` を置く。`startUpgrade` (登録簿 N) に渡す | `allRecordPaths = [".ut-tdd/records/review-verdict/sub/v2.json", ".ut-tdd/records/review-verdict/v2.json"]` (directory の `sub`・`empty` は含まない)、`records` も同じ 2 件。`allowStart = true`、findings 0 件。比較として、`sub` を directory を指す symlink に変えると、`sub` の path が `allRecordPaths` にあり `records` に無く、`upgrade-inventory-incomplete` (subject = `sub` の path) で止まる (symlink はたどらない) | 通常の directory を entry として数えて正しい入れ子の記録を必ず拒否する。directory の symlink をたどって置き場の外を数える |
| `CANDIDATE-U-RSUPG-014` | **snapshot の公開の失敗 (r1 [P1])**。版 A (snapshot あり、`record_roots = []`) が有効。版 B (登録簿 N、`RECORD_ROOTS` あり、置き場は `v2.json` だけ) の setup で、`publishRecordSchemaSnapshot` の (i) 一時ファイルの書き込み、(ii) rename に失敗を注入する | (i)(ii) とも非 0 で、`consumer_runtime_indeterminate` ではない通常の失敗。`atomicRenameActivePointerCAS` は 0 回。`active.json` の bytes と mode、tree 全体が実行前と byte 同一 (新 bundle・版 B の snapshot・一時ファイルが残らない)。続けて版 B を障害なしで再実行すると 007 の結果になり、その後 `RECORD_ROOTS = []` の版 C の setup は、置き場に `v3.json` を足した状態で 008 と同じ `family-removed` で止まる | snapshot の公開に失敗しても pointer を版 B へ切り替える (次の setup が版 B の置き場を和集合に入れられず、版 C が通る)。失敗を indeterminate にして版 B を active のまま残す |
| `CANDIDATE-U-RSUPG-015` | (i) snapshot の公開の後、`atomicRenameActivePointerCAS` の rename の前に失敗を注入する。(ii) さらに、本 port が作った snapshot の片付け (`rmSync`) にも失敗を注入する | (i) 非 0 の通常の失敗。版 B の snapshot と新 bundle が片付けられ、tree が実行前と byte 同一。(ii) `consumer_runtime_indeterminate`。旧 pointer の bytes と mode は不変。残骸を隠さない | 切り替えなかった generation の snapshot を残す (tree が変わる)。片付けの失敗を通常の失敗にする |
| `CANDIDATE-U-RSUPG-016` | 保持していた generation へ戻す。版 B → 版 C の後、版 B の Release で再び setup を流す。(i) 版 B の snapshot がそのまま残っている、(ii) 版 B の snapshot の `record_roots` を書き換えてある。(i) では続けて rename の前に失敗を注入した場合も見る | (i) snapshot を書き直さない (bytes と mtime 不変) で切り替える。rename の前の失敗では、既存の版 B の snapshot を片付けない (byte 同一で残る)。(ii) `consumer_runtime_record_schema_incompatible` (`record-schema-snapshot-invalid`) で非 0、pointer は版 C のまま、tree は byte 同一 | 既存の snapshot を上書きする。既存の snapshot を自分が作ったものとして片付ける。内容の違う snapshot を黙って採用する |
| `CANDIDATE-U-RSUPG-017` | **snapshot の公開の段の順序 (r2、r4 で win32 系を追加)**。注入した platform が `linux` と `win32` の 2 通り (§2)。007 と同じ成功の版上げで、snapshot の directory・一時ファイル・`<generation_id>.json`・`active.json` に向く fs の呼び出し (`openSync`・`writeSync`/`writeFileSync`・`fsyncSync` (fd と対象の path を対応づける)・`closeSync`・`renameSync`) を順に記録する | 記録の順は、一時ファイルの排他作成と書き込み → 一時ファイルの fd の `fsyncSync` → `closeSync` → 一時ファイルから `<generation_id>.json` への `renameSync` (ちょうど 1 回) → `record-schema/` の directory の fd の `fsyncSync` → `active.json` を移動先とする `renameSync`。`<generation_id>.json` への直接の書き込みは 0 回。**POSIX 系**: 上の順で、rename の後に `<generation_id>.json` を開く呼び出しは 0 回。**win32 系** (r4): 一時ファイルから `<generation_id>.json` への `renameSync` の後、directory の fd の `fsyncSync` の前に、`<generation_id>.json` を `"r+"` で開く `openSync` → その fd の `fsyncSync` → `closeSync` がちょうど 1 組入る。それ以外の順は POSIX 系と同じで、directory の fd の `fsyncSync` も呼ぶ | 一時ファイルの fsync を省く。directory の fsync を省く。directory の fsync を rename の前に行う。rename の後に一時ファイルを fsync する。directory の fsync の前に pointer を切り替える。snapshot を直接書く。win32 系で rename 先の file の fsync を省く、`"r"` で開く、directory の fsync の後に行う。win32 系で directory の fsync を呼ばない (許容は失敗したときだけ)。POSIX 系で rename 先の file を開いて fsync する |
| `CANDIDATE-U-RSUPG-018` | **snapshot の公開の各段の失敗 (r2、r4 で platform の 2 系統を追加)**。007 の入力で次の 1 か所に失敗を注入する: (a) 一時ファイルの fd の `fsyncSync`、(b) 一時ファイルから `<generation_id>.json` への `renameSync`、(c) rename の後の directory の fd の `fsyncSync`。それぞれに、(i) 片付けは成功、(ii) 片付けの 1 つ (a・b は一時ファイルの削除、c は `<generation_id>.json` の削除) にも失敗を注入、の 2 通り。(c) にはさらに (iii) `<generation_id>.json` の削除は成功し、その後の再度の directory の fd の `fsyncSync` だけに失敗を注入、を加える。(a)(b) と下の (c) の POSIX 系は platform に `linux` を注入し、失敗の符号は `EIO`。**(c) は platform の注入で 2 系統 (r4)**: POSIX 系 = `linux` を注入し、符号 `EIO` で上の (i)(ii)(iii)。さらに (c-p) 符号 `EPERM` を注入。win32 系 = `win32` を注入し、(c-w1) directory の fd の `fsyncSync` に `EPERM`、(c-w2) 同じく `EIO` で (i)(ii)(iii)、(c-w3) 段 4 の directory の `openSync` (最初の 1 回だけ) に `EPERM`、(c-w4) (iii) の再度の `fsyncSync` だけに `EPERM` (最初の directory の fsync は `EIO`、削除は成功)。**(d) (r4)**: `win32` を注入し、段 3a の rename 先の file の fd の `fsyncSync` に `EIO` を注入し、(i)(ii) の 2 通り。両系統とも両方の host で流す (§2) | (a)(b)(c) の (i): 非 0 の通常の失敗 (`consumer_runtime_indeterminate` でない)。`active.json` を移動先とする `renameSync` は 0 回。`active.json` の bytes と mode、tree 全体が実行前と byte 同一 (一時ファイル・`<generation_id>.json`・新 bundle・作った directory が残らない)。(c) では `<generation_id>.json` の削除の後に directory の fsync が再び呼ばれる。失敗した fsync を再試行しない。(ii): `consumer_runtime_indeterminate` で非 0。`active.json` を移動先とする `renameSync` は 0 回、旧 pointer の bytes と mode は不変。削除できなかった残骸は残り、成功を装わない。(c)(iii): `consumer_runtime_indeterminate` で非 0 (通常の非 0 ではない)。`active.json` を移動先とする `renameSync` は 0 回、旧 pointer の bytes と mode は不変。再度の directory の fsync はちょうど 1 回 (再試行しない)。新 bundle の削除は試みられる。(c-p): POSIX は `EPERM` を許容しないので (c) の (i) と同じ。(c-w1): 段 4 を満たしたとみなし、成功の版上げとして exit 0。`<generation_id>.json` は残り、その bytes は今回の内容。`<generation_id>.json` の削除と再度の directory の fsync は 0 回。`active.json` を移動先とする `renameSync` はちょうど 1 回で、directory の fsync の後。(c-w2): POSIX 系の (i)(ii)(iii) とそれぞれ同じ。(c-w3): open の段の `EPERM` は許容しないので (c) の (i) と同じ (片付けの再度の directory の fsync も含む)。(c-w4): 再度の fsync の `EPERM` は満たしたとみなすので、通常の非 0 (`consumer_runtime_indeterminate` でない) で、tree は実行前と byte 同一。(d): (c) の (i)(ii) とそれぞれ同じ (`<generation_id>.json` を消し、directory を再び fsync する)。`active.json` を移動先とする `renameSync` は 0 回 | fsync や directory の fsync の失敗を無視して pointer を切り替える (クラッシュ後に pointer が B で snapshot が欠ける r1 [P1] の経路)。(c) で rename 済みの snapshot を残したまま通常の失敗にする。片付けの失敗を通常の失敗にする。(c) の再度の directory の fsync の失敗を握りつぶして通常の非 0 にする。fsync を再試行する。win32 の `EPERM` を失敗として切り替えない。win32 の `EIO` や POSIX の `EPERM` を許容する。open の段の `EPERM` を許容する。段 3a の失敗を無視して切り替える。host の `process.platform` で系統を選ぶ (注入した platform を見ない) |

## 5. 置き場と段階

- 001〜005・011〜013 は `tests/record-schema-update-gate.test.ts` (純粋・注入の fs)。006〜010・014〜018 は `tests/record-schema-update-gate-setup.test.ts` (使い捨ての consumer root)。
- 段階: 本書と対の L6 の契約 PR → Red (`it.fails`、001〜018) → 昇格 (候補 ID を正式 ID へ、src を含まない PR) → Green。Green は `record-schema-compat.md` の判定関数の Green (#2098 系) の merge 後に着手する (判定関数を import するため)。
- 実機の oracle (自己導入で、最初の family の登録後に版上げが実際に止まること) は工程 ③ (#961) の受入で扱い、本書には置かない (L6 §9)。
