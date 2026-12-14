---
title: "L7 AC-012 projection rebuild equivalence test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/ac012-projection-rebuild-equivalence.md
parent_doc: docs/design/harness/L6-function-design/ac012-projection-rebuild-equivalence.md
status: draft
updated: 2026-12-14
issue: 1128
owner: PM
---

# AC-012 投影再構築同値性のテスト設計 (issue #1128)

## 1. 位置付け

対の L6 は `docs/design/harness/L6-function-design/ac012-projection-rebuild-equivalence.md`。UTV4-AC-012 のうち、対象 projection row、DB-only 判定、別の空 memory DB への再構築と全列比較を固定する。#2603 の decision-receipt schema / conflict 規則は対象にせず、未登録の source ownership は本 pair の検査で未分類として止める。

本書は候補 oracle のみを定義する。実装・受入済みを意味しない。共有の `L7-unit-test-design.md` に行は追加しない。全 oracle は temp repo / `:memory:` DB に限り、ローカルまたは CI の `.ut-tdd/harness.db` を開かない。

## 2. 共通 fixture

- source fixture は temp repo に置き、canonical source bytes を変更しないまま `sourceSnapshotId` を両方の比較側へ渡す。
- 2 回の rebuild は同じ固定時刻で走らせる (`vi.setSystemTime`)。この時計固定は生成 timestamp 値を同一化するためであり、比較時に列を除外する理由にはしない。
- `beforeDb` と `rebuiltDb` は異なる `openHarnessDb(":memory:")` 接続である。`beforeDb` は source fixture の正常 projection を持つ。`rebuiltDb` は空から同じ fixture の canonical source を使い再構築する。
- 比較対象 table は L6 §2 の table registry / source map が宣言する全 user table。primary key と全列を対象にする。SQLite internal table と file/page bytes は対象外。
- DB-only negative fixture は source map に登録済みの table へ source の無い既存 row を挿入し、fresh rebuild はその row を作らない状態にする。production DB は使わない。
- 永続 table または他 owner source の row は fixture が source map で所有元を宣言する。map 未登録なら comparator の成功ではなく incomplete を期待する。#2603 の refactor decision receipt は本 fixtureで再定義しない。

## 3. 候補 oracle

| ID | 入力 | 期待結果 | 防ぐ誤り |
|---|---|---|---|
| `CANDIDATE-U-DBREBUILD-001` | 同じ sourceSnapshotId から構築した2つの独立 memory DB。対象 table に同じ PK・同じ全列値の行がある | `complete=true`, `ok=true`, `dbOnlyCount=0`, findings 0。列順・挿入順を変えても同じ | 行数のみで一致判定する / DB接続を共有する |
| `CANDIDATE-U-DBREBUILD-002` | 2つのDBで行数とPK集合は同じだが、1列の値だけを変える | `content_mismatch` をそのtable/key/columnで返し `ok=false` | 件数一致を内容一致と扱う / 差異列を隠す |
| `CANDIDATE-U-DBREBUILD-003` | beforeDb にだけ source の無い ghost row を足し、同じcanonical inputから rebuiltDb を作る | `existing_only` と `dbOnlyCount=1`、`ok=false` | DB-only rowを再生成結果から無言で落とす / 不一致を0件と報告する |
| `CANDIDATE-U-DBREBUILD-004` | (a) source map に無いHARNESS_DB_TABLES table、(b) ownerの無い永続row、(c) before/rebuildで異なる sourceSnapshotId、(d) source読み込み失敗 | すべて `complete=false`, `ok=false`; (a)(b) `source_unmapped`、(c) snapshot不一致、(d) read failureをfindingにする | 比較対象の欠落、未知の永続row、入力の差替え、読み取り失敗を成功扱いする |
| `CANDIDATE-U-DBREBUILD-005` | beforeDbにだけ有るrow、rebuiltDbにだけ有るrow、同一PKで値が異なるrowを各1件 | それぞれ `existing_only`, `rebuilt_only`, `content_mismatch` を区別し、すべて `ok=false` | 差異方向を区別しない / rebuilt-only rowを見逃す |

## 4. 後続実装への境界

- `HARNESS_DB_TABLES` の追加・削除・PK変更は source map と比較 fixture の更新を要する。source owner が無ければ比較対象から外さず、未分類として fail-close する。
- `refactor_candidates` の source mapping は #2603 の凍結契約を参照して後続で接続する。GitHub binding / project / outbox / review registry も各 owner source contract を明示するまで、AC-012 を満たしたと宣言しない。
- 本 test design は rebuild/delete CLI の実機運用、既存 DB の変更・migration、AC-036 schema inventory を実行しない。
