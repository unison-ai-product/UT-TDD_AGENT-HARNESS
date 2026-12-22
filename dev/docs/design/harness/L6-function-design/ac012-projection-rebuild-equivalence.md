---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_ac012_projection_rebuild_equivalence
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-ac012-projection-rebuild-equivalence-test-design.md
related_l0: dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md
next_pair_freeze: L7
created: 2026-12-14
issue: 1128
owner: PM
---

# AC-012 投影再構築の同値性 — 関数設計 (issue #1128)

## 1. 目的と境界

UTV4-AC-012 は「harness.db を消して正本ファイルから作り直す」「作り直しの前後で索引の内容が一致する」「DB にしか無い状態は 0 件」を要求する。本契約は、行数ではなく、既存 projection と独立した空 DB に同じ canonical input snapshot から作った projection の全行内容を比べる oracle を定める。

比較器は `harness.db` を変更・削除しない。既存 DB は read-only で観測し、再構築先は別の `:memory:` DB とする。AC-012 の実機での削除・移行はこの契約や test fixture の実行で行わない。

本書は SQLite schema/index 定義の照合 (AC-036 / harness-db-schema-inventory)、個々の decision receipt の形式・競合・supersede 規則 (#2603)、または永続行の移行手順を再定義しない。既存 #2045 の `db rebuild` 運用は本書の比較 oracle を代替しない。これらの仕様が行の canonical source を定めていない場合、本比較は「未分類」として fail-close する。

## 2. 対象データと canonical source

- 比較対象は `HARNESS_DB_TABLES` が宣言する harness の user table row 全体である。SQLite の内部表、page bytes、index B-tree の物理表現は比較対象にしない。「索引の内容」はこの user table row 内容を指す。
- 各 table の source map は table 名、canonical owner、入力 snapshot への参照、row identity (宣言済み primary key)、および rebuild 方法を持つ。owner は canonical docs/state/log または既存の canonical ledger とする。remote API の現在値や harness.db の既存 row は、それだけでは canonical source として認めない。必要な remote 値は既存の canonical file/ledger に記録された場合にだけ入力とする。projection table 自身を source にしてはならない。
- `clearRebuildableProjectionTables` が消去対象から除く永続 table (`refactor_candidates`, `github_object_bindings`, `github_project_item_projection`, `github_projection_outbox`, `review_evidence_registry`) も比較対象から黙って除外しない。各 row の canonical source と再構築方法が確認できるまでは `source_unmapped` / `comparison_incomplete` とし、AC-012 の pass を返さない。既存の保全・書込権限は本書で変更しない。
- `refactor_candidates` の判断正本は #2603 の decision-receipt pair が所有する。本書はその receipt schema や投影規則を複製せず、freeze 済み owner contract が source map に結ばれるまで当該 table を未分類として扱う。
- 一回の比較で使う source snapshot は両 DB に同じ bytes を与える。snapshot identity は repo input tree と参照する canonical ledger の identity/digest を束ねる。読み込み失敗、snapshot 差替え、途中変化は空集合や成功として扱わない。

## 3. 単位契約 (unit contract)

値比較は列名と値型を含めた正規化で行う。SQLite `NULL` は `null`、integer/real は数値型を保持し、blob はbyte列として比較する。SQLite内部表、接続識別子、ページ配置は入力に含めない。

```ts
type ProjectionValue = null | boolean | number | string | Uint8Array;
type ProjectionRow = Record<string, ProjectionValue>;
interface ProjectionTableRows {
  table: string;
  columns: string[];
  primaryKey: string[];
  rows: ProjectionRow[];
  readComplete: boolean;
}
interface ProjectionSource {
  table: string;
  owner: string;
  sourceRef: string;
  primaryKey: string[];
  rebuildMethod: string;
}
interface ProjectionRebuildComparisonInput {
  sourceSnapshotIdCanonical: string;
  sourceSnapshotIdBefore: string;
  sourceSnapshotIdRebuilt: string;
  registeredTables: string[];
  sourceMap: ProjectionSource[];
  canonicalRows: ProjectionTableRows[];
  before: ProjectionTableRows[];
  rebuilt: ProjectionTableRows[];
}
type ProjectionFindingKind =
  | "existing_only" | "rebuilt_only" | "canonical_only" | "database_only" | "content_mismatch"
  | "source_unmapped" | "source_snapshot_mismatch" | "read_failed";
interface ProjectionRebuildFinding {
  table?: string;
  key?: Record<string, ProjectionValue>;
  kind: ProjectionFindingKind;
  columns?: string[];
  reason?: string;
}
interface ProjectionRebuildComparison {
  ok: boolean;
  complete: boolean;
  sourceSnapshotId: string;
  comparedTables: string[];
  dbOnlyCount: number;
  findings: ProjectionRebuildFinding[];
}
compareProjectionRebuildRows(input: ProjectionRebuildComparisonInput) => ProjectionRebuildComparison
```

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `compareProjectionRebuildRows` | `compareProjectionRebuildRows(input: ProjectionRebuildComparisonInput) => ProjectionRebuildComparison` | `registeredTables` は `HARNESS_DB_TABLES` と同じ集合で重複なし。canonical/before/rebuilt の各 table は列名・PK・row を持ち、3 つの non-empty `sourceSnapshotId` は同じ値。canonical rows は sourceMap の owner/source からその snapshot を読み取った期待値、before は read-only 既存 row、rebuilt は独立 fresh DB の row。 | 全対象 table について canonical/before/rebuilt の PK 集合と全列値を照合し、差異を finding に返す。`dbOnlyCount` は table ごとの before PK tuple 集合から canonical PK tuple 集合に無いものを数えた合計。 | 入力配列・DBを変更しない。行順・挿入順に結果は依存しない。結果の `sourceSnapshotId` は常に `sourceSnapshotIdCanonical` をそのまま返す。map・table 集合・snapshot identity の不一致、またはどれかの読取失敗は `complete=false` かつ `ok=false`。同一 PK の列名・値型・値の差は `content_mismatch`。 | `CANDIDATE-U-DBREBUILD-001`〜`007`。 |

関数の判定手順は次の通り。

1. `registeredTables`、`sourceMap`、canonical/before/rebuilt の table 集合が、同じ table をそれぞれ一度だけ含むことを照合する。欠落・未知・重複 table、owner/source/rebuild method 欠落を `source_unmapped` とする。finding が特定 table に結びつかない入力全体の欠陥では `table` を省略する。canonical/before/rebuilt の `readComplete=false` は、それぞれ該当 table の `read_failed` として記録し、空集合へ丸めない。
2. `sourceSnapshotIdCanonical`、`sourceSnapshotIdBefore`、`sourceSnapshotIdRebuilt` のいずれかが空、または 3 値が一致しない場合は、`table` を省いた `source_snapshot_mismatch` を記録して `complete=false` にする。結果の `sourceSnapshotId` はこの場合も `sourceSnapshotIdCanonical` を返す。
3. 各 table で PK tuple を安定順に比較する。canonical (C)、before (B)、rebuilt (R) の存在 bit はこの順で表す。非ゼロの集合差は次のとおり分類する: `100`=`canonical_only`、`010`=`existing_only`、`001`=`rebuilt_only`、`110`=`existing_only`、`101`=`rebuilt_only`、`011`=`database_only`。`111` は列名・値型・値がすべて一致すれば finding 無し、どれかが異なれば `content_mismatch` とする。`existing_only` は before に row があり rebuilt に無いこと、`rebuilt_only` は rebuilt に row があり before に無いことを表す。`canonical_only` は canonical row が両 DB に無いこと、`database_only` は同じ PK row が両 DB にあり canonical に無いことを表す。
4. `dbOnlyCount` は各 table の before PK tuple 集合のうち canonical PK tuple 集合に無い個数を合計する。同じ PK の列値 / 値型 mismatch は row-only ではないため加算しない。したがって存在 bit `010` と `011` だけが加算対象で、`dbOnlyCount` の単位は table identity を含む一意な PK tuple である。
5. `complete=true` は対象全 table の読み取り・map・snapshot 照合が完了した場合だけ、`ok=true` は `complete=true` かつ canonical/before/rebuilt の PK 集合・全列値が一致し、`dbOnlyCount=0`、findings が空の場合だけ返す。

## 4. 成立条件と非目的

- Fresh DB は空の別 memory DB とし、同じ snapshot を使って migration と projection を実行する。既存 DB のコピーや複製を再構築先として使わない。
- 既存 DB を削除せず、production `harness.db` への書込み、VACUUM、schema repair、row migration は行わない。
- 時刻など再構築ごとに変わる列を無視してよい既定規則は置かない。意図的な volatile 列が必要なら、canonical source との同値判定を列単位に定義した設計変更と oracle が先に要る。
- migration/schema の期待物と、行の出所・内容の同値性は別の判定である。schema だけが一致しても AC-012 は pass しない。
