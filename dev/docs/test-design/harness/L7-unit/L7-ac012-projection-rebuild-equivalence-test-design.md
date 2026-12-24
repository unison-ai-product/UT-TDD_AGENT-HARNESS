---
title: "L7 AC-012 projection rebuild equivalence test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/ac012-projection-rebuild-equivalence.md
parent_doc: dev/docs/design/harness/L6-function-design/ac012-projection-rebuild-equivalence.md
status: confirmed
updated: 2026-12-14
issue: 1128
owner: PM
---

# AC-012 投影再構築同値性のテスト設計 (issue #1128)

## 1. 位置付け

対の L6 は `dev/docs/design/harness/L6-function-design/ac012-projection-rebuild-equivalence.md`。UTV4-AC-012 のうち、対象 projection row、DB-only 判定、別の空 memory DB への再構築と全列比較を固定する。#2603 の decision-receipt schema / conflict 規則は対象にせず、未登録の source ownership は本 pair の検査で未分類として止める。

本書は候補 oracle のみを定義する。実装・受入済みを意味しない。共有の `L7-unit-test-design.md` に行は追加しない。全 oracle は temp repo / `:memory:` DB に限り、ローカルまたは CI の `.ut-tdd/harness.db` を開かない。

## 2. 共通 fixture

- source fixture は temp repo に置き、canonical source bytes を変更しないまま同じ非空 ID を `sourceSnapshotIdCanonical` / `sourceSnapshotIdBefore` / `sourceSnapshotIdRebuilt` に渡す。source owner の reader が作る `canonicalRows`、read-only `before` rows、fresh rebuild `rebuilt` rows は同じ snapshot から独立に得る。
- 2 回の rebuild は同じ固定時刻で走らせる (`vi.setSystemTime`)。この時計固定は生成 timestamp 値を同一化するためであり、比較時に列を除外する理由にはしない。
- `beforeDb` と `rebuiltDb` は異なる `openHarnessDb(":memory:")` 接続である。`beforeDb` は source fixture のprojectionを持つ。`rebuiltDb` は空から同じfixtureのcanonical sourceを使い再構築する。さらにsource-map ownerのreaderから canonicalRows を作り、DB既存値だけを期待値に使わない。
- 比較対象 table は L6 §2 の table registry / source map が宣言する全 user table。primary key と全列を対象にする。SQLite internal table と file/page bytes は対象外。
- DB-only negative fixture は source map に登録済みの table へ source の無い既存 row を挿入し、fresh rebuild はその row を作らない状態にする。production DB は使わない。
- 永続 table または他 owner source の row は fixture が source map で所有元を宣言する。map 未登録なら comparator の成功ではなく incomplete を期待する。#2603 の refactor decision receipt は本 fixtureで再定義しない。

## 3. 候補 oracle

| ID | 入力 | 期待結果 | 防ぐ誤り |
|---|---|---|---|
| `CANDIDATE-U-DBREBUILD-001` | 同じ非空 ID を canonical/before/rebuilt の 3 snapshot field に渡し、同じ snapshot から作る `canonicalRows` と別々の `:memory:` DB の before/rebuilt。対象 table に同じ PK・同じ全列値の行がある | `compareProjectionRebuildRows` は `complete=true`, `ok=true`, `dbOnlyCount=0`, findings 0。列順・挿入順を変えても同じ。結果 `sourceSnapshotId` は canonical ID | 行数のみで一致判定する / DB接続を共有する / 既存DBだけを期待値にする |
| `CANDIDATE-U-DBREBUILD-002` | canonicalRowsとbeforeDbは同じ。rebuiltDbのみ同じ行数・PK集合のまま1列値を変える。独立した対照では同じ PK の値型を変える | いずれも `content_mismatch` をそのtable/key/columnで返し `ok=false` | 件数一致を内容一致と扱う / 差異列や値型差を隠す |
| `CANDIDATE-U-DBREBUILD-003` | canonicalRowsとrebuiltDbは同じ。beforeDbにだけsourceの無いghost rowを追加 | `existing_only` と `dbOnlyCount=1`、`ok=false` | DB-only rowを再生成結果から無言で落とす / 不一致を0件と報告する |
| `CANDIDATE-U-DBREBUILD-004` | (a) `registeredTables` 内で source map のない table、(b) owner/source のない table、(c) canonical/before/rebuilt の sourceSnapshotId を空または各 pair が異なる値にする、(d) canonical/before/rebuilt の `readComplete=false` を各一軸、(e) unknown / duplicate / missing table entry を各一軸 | すべて `complete=false`, `ok=false`; (a)(b)(e) `source_unmapped`、(c) table 無しの `source_snapshot_mismatch` で、結果 `sourceSnapshotId` は常に canonical ID、(d) 該当 source を reason に持つ `read_failed` | table/source の欠落・余剰・重複、snapshot identity の欠落や差替え、いずれかの read failure を成功扱いする |
| `CANDIDATE-U-DBREBUILD-005` | 同一 table に別 PK で `010`,`001`,`110`,`101`,`011` を1件ずつ作る。`111` の値差は別 oracle に分離する | `010`,`110` は `existing_only`、`001`,`101` は `rebuilt_only`、`011` は `database_only`。全て `ok=false`。全行を含む `dbOnlyCount=2` は `010` と `011` だけを数える | 3 source の非対称・両 DB 共通の ghost row を見逃す / 同じ PK の値差を dbOnly に混ぜる |
| `CANDIDATE-U-DBREBUILD-006` | canonicalRows にだけある PK `100` を1件置き、before/rebuilt の他の入力は一致させる | `canonical_only` を該当 table/key で返し `complete=true`, `ok=false`, `dbOnlyCount=0` | before と rebuilt の相互比較だけで pass する / canonical にある再構築対象 row を落とす |
| `CANDIDATE-U-DBREBUILD-007` | 同じ PK と同じ古い列値を before/rebuilt の両方に置き、canonical の同じ PK だけ値を変える | `content_mismatch` を該当 table/key/column で返し `complete=true`, `ok=false`, `dbOnlyCount=0` | before/rebuilt が一致すれば canonical 不一致を見逃す |

各oracleがL6の単一関数へ渡す入力・見る出力は以下に固定する。テーブル名・PK・列値は小さなfixtureの具体値を使い、正系と各負系で同一のsourceMap定義を保つ。

| L6関数 | oracle | 独立変数 | 必須assertion |
|---|---|---|---|
| `compareProjectionRebuildRows` | `CANDIDATE-U-DBREBUILD-001` | 接続分離・挿入順・列順 | source/before/rebuilt全値一致でcomplete/pass、db-only 0 |
| `compareProjectionRebuildRows` | `CANDIDATE-U-DBREBUILD-002` | rebuiltの単一列値 | mismatch kind/table/PK/列を特定しfail |
| `compareProjectionRebuildRows` | `CANDIDATE-U-DBREBUILD-003` | beforeのみの非canonical row | existing-only、dbOnlyCount 1、fail |
| `compareProjectionRebuildRows` | `CANDIDATE-U-DBREBUILD-004` | table map・snapshot identity・reader状態 | 各不正条件のfinding種別、canonical output identity、complete false、fail |
| `compareProjectionRebuildRows` | `CANDIDATE-U-DBREBUILD-005` | C/B/R PK presence・値差・dbOnlyCount | L6 §3 の全 presence kind とcount単位を固定しfail |
| `compareProjectionRebuildRows` | `CANDIDATE-U-DBREBUILD-006` | canonical-only PK | canonical 行欠落を `canonical_only` で識別しfail |
| `compareProjectionRebuildRows` | `CANDIDATE-U-DBREBUILD-007` | before/rebuilt一致・canonical列値差 | 正本だけとの内容差を `content_mismatch` で識別しfail |

## 4. 後続実装への境界

- `HARNESS_DB_TABLES` の追加・削除・PK変更は source map と比較 fixture の更新を要する。source owner が無ければ比較対象から外さず、未分類として fail-close する。
- `refactor_candidates` の source mapping は #2603 の凍結契約を参照して後続で接続する。GitHub binding / project / outbox / review registry も各 owner source contract を明示するまで、AC-012 を満たしたと宣言しない。
- 本 test design は rebuild/delete CLI の実機運用、既存 DB の変更・migration、AC-036 schema inventory を実行しない。
