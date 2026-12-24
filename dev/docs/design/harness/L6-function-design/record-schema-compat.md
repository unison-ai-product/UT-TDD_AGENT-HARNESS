---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_record_schema_compat
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-record-schema-compat-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
issue: 2098
---

> **L6 contract marker**: `validateSchemaRegistry(registry)`、`readRecord(input)`、`writeRecord(input, io)`、`checkWritableBump(prev, next, deps)`、`startUpgrade(input, gate)`、`startRollback(input, gate)` は unit-test-granularity contract である。判定関数・登録簿・読み込み adapter は #2248 で合流した。置き場は `src/records/schema-compat.ts` (純粋関数。file・`process`・時刻に触れない)。登録簿は tracked の `dev/docs/governance/record-schema-registry.json`、その読み込みの adapter は `src/records/schema-compat-io.ts`。oracle は `dev/docs/test-design/harness/L7-unit/L7-record-schema-compat-test-design.md` の `U-RECSCHEMA-001`〜`024` が固定する。実 repo の 024 は #2252 で正式 ID `U-RECSCHEMA-024` に昇格し、`test-repository-isolation` の snapshot 読み取りとして有効化した。

# 構造化正本の記録の版互換と rollback の限界 — 関数設計 (issue #2098、親 #530、UTV4-FR-079 / UTV4-AC-095)

## 1. 目的と範囲

UTV4-FR-079: 構造化正本の記録 (receipt・verdict・設計の版など) は `schema_id`・`readable_versions`・`writable_version`・`migration_ref` を持つ。reader は `readable_versions` に含まれない版の記録を読まず、型付きの finding で止める (黙って読み替えない)。writer は `writable_version` の版だけを書く。`writable_version` の引き上げは `migration_ref` が指す移行を通し、移行前の記録は戻せる形で残す。consumer の更新は 1 本の手順にし、更新の前に、導入済みの全記録が新しい版の `readable_versions` に入るかを検査する。新しい `writable_version` で書いた記録が残っている間は、その版を読めない旧版へ rollback できず、この rollback は更新の前に拒否する。旧版の `readable_versions` に入る範囲か、移行前に退避した記録から戻せる範囲だけ rollback を許す。

出口 (UTV4-AC-095): (a) `readable_versions` に含まれない版の記録を読ませると型付きの finding で止まる。(b) `writable_version` 以外の版で書くと deny する。(c) `migration_ref` なしに `writable_version` を引き上げると deny する。(d) 更新の前に、導入済みの全記録が新しい版の `readable_versions` に入るかを検査し、入らなければ更新を始めない。(e) 新しい `writable_version` で書いた記録が残っているのに、その版を読めない旧版へ rollback しようとすると、更新の前に拒否し、rollback できない範囲を示す (旧版の `readable_versions` に入る範囲と、移行前に退避した記録から戻せる範囲は rollback できる)。

実測 (origin/main `6dc097c33`、2026-12-01):

- 版互換の登録簿・関数は無い。`git grep -E "readable_versions|writable_version|migration_ref"` は、旧計画の資料 (`docs/archive/v4-roadmap-pre-20261113/migration/05_SURFACE_AND_SCHEMA_PLAN.md`) と要件・受入・決定台帳の文章にだけ当たり、`src/` には 1 件も無い。
- 記録の版の書き方が揃っていない。`src/` の `schema_version` は、`provider-handover.v1`、`ut-tdd.project/v1`、`d3b-provider-evidence-envelope/v1`、`ut-tdd.consumer-runtime.v1` のような文字列、`node-bootstrap.ts` の数値 `1` / `2`、`release-manifest.ts` の `"v1"` / `"v2"` (2 つの版を許す唯一の例) が混在する (31 ファイル)。
- reader の多くは版の不一致を `null` を返すだけで扱う (例: `provider-judgment.ts`、`provider-handover.ts`、`provider-judgment-evidence.ts`)。どの版を読めなかったのか、読める版は何かを呼び出し側へ返さない。型付きの finding で止める契約は無い。
- 版の欄を持つこと自体の静的検査は UTV4-AC-111 (a) (FR-095) が受け持つ。本書は欄の有無ではなく、**読むとき・書くとき・更新と rollback の前の判定**を定める。

範囲外 (参照するだけで、二重に定義しない):

- チケットの正本は GitHub Issue であり、本書の対象外 (UTV4-FR-004)。登録簿に Issue / ticket の family を置かない。
- 記録の欄の有無の静的検査 (UTV4-AC-111 (a)、FR-095)。本書の envelope (§3) はその欄の形を決めるが、検査自体は FR-095。
- 派生物の印 `ut-tdd:derived v1` と `regenerate-result.v1` (FR-080、`derived-regeneration.md`)。派生物は再生成できるので、移行も rollback の退避も要らず、本書の登録簿に載せない。
- 失敗した upgrade を upgrade 前の tree へ戻す (`L7-consumer-safe-upgrade-test-design.md` の範囲)。本書は「版を読めるか」の判定であり、tree の復元の手順ではない。
- 更新機構そのもの (工程 ③、#961) と、`harness.db` を含む DB の schema の移行。本書は更新機構が呼ぶ判定関数 (§8 §9) までを定める。

## 2. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| 版の単位 | 版は **family (`schema_id`) ごとの正の整数 `schema_revision`**。package の版とは独立 | 旧計画の資料の方針 (package の minor と schema の版を同じ数字にしない) |
| 記録の envelope | 記録 (JSON) の最上位に `schema_id` (string) と `schema_revision` (整数) を持つ。1 記録 = 1 file (UTV4-FR-006) | FR-095 (a) の「schema の版の欄」 |
| 登録簿 | tracked の `dev/docs/governance/record-schema-registry.json` が**唯一の登録簿**。family ごとに `schema_id`、`readable_versions` (昇順で重複の無い正の整数の配列)、`writable_version` (`readable_versions` の要素)、`migration_ref` (string または null) を持つ。記録 1 件ごとに `readable_versions` を持たせない | reader の知識は family の単位で 1 か所 |
| 読む | `readRecord` は、(`schema_id`、`schema_revision`) が登録簿に合うときだけ記録を**そのまま**返す。欄の補完・削除・型の変換・近い版への読み替えをしない。読めないときは記録の中身を返さず、finding だけを返す | AC-095 (a)「黙って読み替えない」 |
| 書く | `writeRecord` は envelope を**自分で付ける** (`schema_revision` = `writable_version`)。呼び出し側が版を指定するなら、それが `writable_version` と厳密に等しいときだけ受ける。本文に envelope の欄を含めることを禁止する | AC-095 (b) |
| 引き上げ | `writable_version` の引き上げは、`migration_ref` (形式 `<repo 相対 path>#<from>-to-<to>`。path は repo 内の相対 path で、先頭が `/`・drive 名 (`C:`)・`\`・`..` の segment・空の segment を含まない。`from` = 引き上げ前の `writable_version`、`to` = 引き上げ後) が実在する移行を指すときだけ許す。引き下げは別の判定 (rollback、§9) で、この判定は deny する | AC-095 (c) |
| 更新の前の検査 | `startUpgrade` が**唯一の入口**。検査 (導入済みの全記録が新しい版の `readable_versions` に入るか) が通ったときだけ、更新の変更を行う callback `gate.proceed` を 1 回呼ぶ。通らなければ呼ばない (= 更新を始めない) | AC-095 (d)、FR-079「consumer の更新は 1 本の手順」 |
| rollback | `startRollback` も同じ形。**全か無か**: 戻せない記録が 1 件でもあれば、全体を拒否し、何も変えない。ただし結果には、戻せる範囲 (旧版で読める / 退避から戻せる) と戻せない範囲をすべて示す | AC-095 (e)。部分 rollback は混在した状態を作る |
| 全記録 | 検査の対象は「導入済みの全記録」。呼び出し側が渡す記録の一覧 (`installed.records`) が、全 path の一覧 (`installed.allRecordPaths`) を覆わなければ、検査は通さない (標本で通さない) | AC-095 (d)「全記録」 |
| 判定の純粋性 | 本書の関数は、file・環境変数・cwd・時刻・乱数に触れない。入力はすべて注入する (`exists`、記録の一覧、退避の一覧) | 決定性と、更新機構から独立した unit test |

## 3. envelope と登録簿

記録 (JSON object) の最上位:

```json
{ "schema_id": "review-verdict", "schema_revision": 2, "...": "本文" }
```

登録簿 (`dev/docs/governance/record-schema-registry.json`):

```json
{
  "registry_revision": 1,
  "families": [
    { "schema_id": "review-verdict", "readable_versions": [1, 2], "writable_version": 2,
      "migration_ref": "docs/migration/record-schema/review-verdict.md#1-to-2" },
    { "schema_id": "receipt", "readable_versions": [1], "writable_version": 1, "migration_ref": null }
  ]
}
```

- `schema_id` は `^[a-z][a-z0-9-]*$`。登録簿の中で一意。
- `migration_ref` は、**現在の `writable_version` へ引き上げた移行**を指す。最初の版で登録した family (引き上げの履歴が無い) は null でよい。null か非 null かは、引き上げの判定 (§7) が前の登録簿との比較で使う。
- 登録簿の不変条件 (`validateSchemaRegistry`、§4 の `record-schema-registry-invalid`): `schema_id` の形と一意、`readable_versions` が空でない・昇順・重複なし・正の整数、`writable_version` が `readable_versions` の要素、`migration_ref` が string か null。

## 4. 検出する違反 (`finding.rule`)

`Finding` は `{ rule, subject, reason?, schema_id?, found?, readable?, requested?, writable? }`。`subject` は、記録なら file の path (呼び出し側が渡す)、family なら `schema_id`。並び順は (`rule`、`subject`) の code point 昇順。

| rule | reason | 出す場面 |
| --- | --- | --- |
| `record-schema-registry-invalid` | `schema-id-format` / `duplicate-schema-id` / `readable-empty` / `readable-not-ascending-integers` / `writable-not-readable` / `migration-ref-type` | 登録簿の不変条件の違反。読み・書き・引き上げは、この違反がある登録簿では何もせず、この finding で止まる (fail-close) |
| `record-schema-unknown-family` | - | 呼び出し側が指定した `schema_id` が登録簿に無い |
| `record-schema-missing` | - | 記録が object でない、または `schema_id` / `schema_revision` の欄が無い |
| `record-schema-id-mismatch` | - | 記録の `schema_id` が、呼び出し側の期待の `schema_id` と違う |
| `record-schema-revision-invalid` | - | `schema_revision` が正の整数でない (文字列 `"2"`、小数、0、負、NaN、Infinity) |
| `record-schema-unreadable-version` | - | `schema_revision` が family の `readable_versions` に含まれない。`found` と `readable` を載せる |
| `record-write-version-denied` | `not-writable-version` / `envelope-in-body` | (b) `writable_version` と等しくない版の指定、または本文が envelope の欄を持つ。`requested` と `writable` を載せる |
| `record-schema-bump-denied` | `migration-ref-absent` / `migration-ref-format` / `migration-ref-range` / `migration-ref-not-found` / `writable-lowered` | (c) `writable_version` の引き上げの違反と、引き下げ |
| `upgrade-record-unreadable` | `version-not-readable` / `envelope-missing` / `family-removed` | (d) 導入済みの記録が、新しい登録簿で読めない |
| `upgrade-inventory-incomplete` | - | (d) `allRecordPaths` にあるのに `records` に無い path |
| `rollback-unreadable-records-remain` | `envelope-missing` / `newer-writable-record` / `family-absent-in-target` / `backup-missing` / `backup-not-intact` / `backup-version-unreadable` | (e) 旧版で読めず、退避からも戻せない記録 |
| `rollback-inventory-incomplete` | - | (e) 記録の一覧が全 path を覆わない |

1 件の記録につき、読み (`readRecord`) の主たる違反は次の順で最初に当たる 1 つだけ: `record-schema-registry-invalid` → `record-schema-unknown-family` → `record-schema-missing` → `record-schema-id-mismatch` → `record-schema-revision-invalid` → `record-schema-unreadable-version`。

## 5. 読む (`readRecord`、AC-095 (a))

`readRecord({ registry, expectedSchemaId, raw, subject })` は次を順に評価する。

1. 登録簿に `validateSchemaRegistry` の finding があれば、その finding で止まる。
2. `expectedSchemaId` が登録簿に無ければ `record-schema-unknown-family`。
3. `raw` が object でない、または `schema_id` / `schema_revision` が無ければ `record-schema-missing`。
4. `raw.schema_id !== expectedSchemaId` なら `record-schema-id-mismatch` (別の family の記録は、版が何であれ読まない)。
5. `raw.schema_revision` が正の整数でなければ `record-schema-revision-invalid` (文字列を数値に変換しない)。
6. `schema_revision` が `readable_versions` に無ければ `record-schema-unreadable-version` (`found`、`readable` を載せる)。**近い版・最新の版への読み替え、既定の版での読み込みをしない**。
7. 上のどれでもなければ `{ ok: true, revision, record: raw }`。`record` は渡された `raw` と同一で、欄の補完・削除・変換をしない。

読めないときの結果は `{ ok: false, finding }` だけで、`record` を持たない (部分的にも返さない)。`raw` は変更しない。

## 6. 書く (`writeRecord`、AC-095 (b))

`writeRecord({ registry, schemaId, subject, requestedRevision?, body }, io)` は次の順で評価し、通ったときだけ `io.writeFile(subject, text)` を 1 回呼ぶ。

1. 登録簿の違反 → `record-schema-registry-invalid`。`schemaId` が無い → `record-schema-unknown-family`。
2. `requestedRevision` が指定されていて `writable_version` と厳密に等しくない (`readable_versions` に入る古い版を含む。文字列 `"2"` も不一致) → `record-write-version-denied` (`not-writable-version`、`requested`、`writable`)。
3. `body` が `schema_id` または `schema_revision` の欄を持つ (値が正しくても) → `record-write-version-denied` (`envelope-in-body`)。
4. 通れば、envelope を `schema_id`、`schema_revision` (= `writable_version`) の順で先頭に付け、続けて `body` の欄を**入れ子を含めて code point 昇順**に並べた JSON を、2 空白の indent、末尾に LF を 1 つ付けて組み立てる (決定的。時刻・環境を含めない)。

deny のとき `io.writeFile` は呼ばない。組み立てた text は `readRecord` が同じ登録簿で `ok` にする (往復)。

## 7. `writable_version` の引き上げ (`checkWritableBump`、AC-095 (c))

`checkWritableBump(prev: SchemaRegistry | null, next: SchemaRegistry, deps: { exists: (path: string) => boolean }) => Finding[]`。`prev` は引き上げ前 (例: `origin/main` の登録簿)、`next` は変更後。family ごとに:

- `prev` に family が無い (新設) → 違反なし。`migration_ref` は null でよい。
- `next.writable_version === prev.writable_version` → 違反なし (`readable_versions` だけの変更も違反にしない。読める版を足すだけなら移行は要らない)。
- `next.writable_version < prev.writable_version` → `record-schema-bump-denied` (`writable-lowered`)。引き下げは rollback の判定 (§9) で扱う。
- `next.writable_version > prev.writable_version` (引き上げ) → 次を順に評価し、最初に当たる 1 つを出す:
  1. `migration_ref` が null または空文字 → `migration-ref-absent`。(欄そのものが無い登録簿は、`migration_ref` が string か null の不変条件に反するので、この判定より前に `record-schema-registry-invalid` (`migration-ref-type`) で止まる。)
  2. 形式 `^[^#\s]+#(\d+)-to-(\d+)$` でない、または path が repo 内の相対 path でない (先頭が `/`、`^[A-Za-z]:` で始まる、`\` を含む、`..` の segment を含む、空の segment を含む) → `migration-ref-format`。
  3. `from` が `prev.writable_version`、`to` が `next.writable_version` と一致しない → `migration-ref-range`。
  4. `deps.exists(<path>)` が false → `migration-ref-not-found`。
- 引き上げで 1 〜 4 のどれにも当たらなければ違反なし。複数の version を一度に上げてもよい (`#1-to-3`)。

登録簿の不変条件の違反 (`next` または `prev` が `validateSchemaRegistry` に通らない) は、`checkWritableBump` が `record-schema-registry-invalid` だけを返して止まる (引き上げの finding は重ねない。不変条件が先で、引き上げの判定は不変条件を満たす登録簿の間だけ行う)。

「移行前の記録は戻せる形で残す」は、移行の手順 (工程 ③) が `startRollback` の入力 `backups` を作ることで満たし、その有無は §9 が判定する。本節は、移行の参照があることだけを検査する。

## 8. 更新の前の検査 (`startUpgrade`、AC-095 (d))

```
startUpgrade({ next, installed }, gate) => { allowStart: boolean; findings: Finding[] }
```

- `installed.records`: `{ path, schema_id, schema_revision: number | null }[]` (導入済みの記録の envelope。envelope が読めなければ `schema_revision = null`)。`installed.allRecordPaths`: 記録の置き場にある全 path (呼び出し側の列挙)。
- 検査:
  1. `allRecordPaths` にあるのに `records` に無い path → `upgrade-inventory-incomplete` (subject = path)。
  2. 各記録: `schema_revision = null` → `upgrade-record-unreadable` (`envelope-missing`)。family が `next` に無い → `family-removed`。`schema_revision` が `next` の family の `readable_versions` に無い → `version-not-readable` (`found`、`readable` を載せる)。
  3. 1 件でも finding があれば `allowStart = false`。全記録を調べ、違反は**すべて**返す (最初の 1 件で打ち切らない)。
- `allowStart = true` のときだけ `gate.proceed(decision)` を**ちょうど 1 回**呼ぶ。`decision` は返す `{ allowStart, findings }` と同じ値で、**検査が終わった後に作って渡す** (検査の前に変更を始める実装は、検査の結果を `proceed` に渡せない)。`false` のとき `gate.proceed` は呼ばない。`gate.proceed` は更新の変更 (tree の書き換え) を行う callback で、更新機構 (工程 ③) が渡す。検査より前に変更を行う実装を許さない。
- 記録 0 件・`allRecordPaths` 0 件は通る。

## 9. rollback の判定 (`startRollback`、AC-095 (e))

```
startRollback({ target, installed, backups }, gate) => RollbackDecision
```

- `target`: rollback 先の版の登録簿。`installed`: §8 と同じ形。`backups`: `{ record_path, schema_id, schema_revision, backup_path, intact: boolean }[]` (移行前に退避した記録。`intact` は退避の digest を照合した結果で、呼び出し側が与える)。
- 各記録を次の順で分類する。
  1. **readable**: `schema_revision` が null でなく、family が `target` にあり、`schema_revision` が `target` の `readable_versions` に入る (旧版のまま読める範囲)。
  2. **restorable**: 1 でなく、`record_path` と `schema_id` が一致する退避があり、`intact = true` で、退避の `schema_revision` が `target` の `readable_versions` に入る (移行前の退避から戻せる範囲)。
  3. **blocked**: 上のどちらでもない。理由 (`reason`) は次の順で最初に当たるもの: `schema_revision = null` で退避からも戻せない → `envelope-missing` (版が不明なので `found = null`)。family が `target` に無い → `family-absent-in-target`。一致する退避が無い → `backup-missing` (記録の版が `target` の `readable_versions` の最大値より大きいときは、代わりに `newer-writable-record`)。「一致する退避」は `record_path` と `schema_id` の両方が記録と等しい退避だけで、別 path・別 family の退避は数えない。一致する退避はあるが `intact = false` → `backup-not-intact`。`intact = true` だが退避の版が `target` で読めない → `backup-version-unreadable`。
- 結果: `{ allow, readable: string[], restorable: string[], blocked: { path, schema_id, found, reason }[], unrollbackable: { schema_id, revisions: (number | null)[] }[], findings }`。`blocked` が 1 件でもある、または記録の一覧が全 path を覆わない (`rollback-inventory-incomplete`) とき `allow = false`。`findings` は blocked 1 件につき `rollback-unreadable-records-remain` (subject = path)。`unrollbackable` は「rollback できない範囲」で、family の昇順、版は昇順 (版が不明な `null` は末尾)。版が不明な記録も範囲から落とさない。
- `allow = true` のときだけ `gate.proceed(decision)` を 1 回呼ぶ (`decision` は返す `RollbackDecision` と同じ値で、**検査が終わった後に作って渡す**)。`allow = false` では呼ばない (= 更新の前に拒否し、何も変えない)。拒否のときも、`readable` と `restorable` (戻せる範囲) を結果に載せる。
- 「新しい `writable_version` で書いた記録が残っている間」は、`schema_revision` が `target` の `readable_versions` に無い記録が `installed` にある状態として判定する。時刻・書いた時期の記録は使わない。

## 10. 公開関数・入力・結果

| 関数 | signature | 役割 |
| --- | --- | --- |
| `validateSchemaRegistry` | `(registry: unknown) => Finding[]` | 純粋。§3 の不変条件 |
| `readRecord` | `(input: { registry; expectedSchemaId: string; raw: unknown; subject: string }) => ReadOutcome` | 純粋。§5 |
| `writeRecord` | `(input: { registry; schemaId: string; subject: string; requestedRevision?: unknown; body: Record<string, unknown> }, io: { writeFile: (path: string, text: string) => void }) => WriteOutcome` | §6。通ったときだけ `io.writeFile` を 1 回 |
| `checkWritableBump` | `(prev: SchemaRegistry \| null, next: SchemaRegistry, deps: { exists: (path: string) => boolean }) => Finding[]` | 純粋 (読み取りは注入した `exists` だけ)。§7 |
| `startUpgrade` | `(input: { next: SchemaRegistry; installed: Inventory }, gate: { proceed: (decision: UpgradeDecision) => void }) => UpgradeDecision` | §8 |
| `startRollback` | `(input: { target: SchemaRegistry; installed: Inventory; backups: Backup[] }, gate: { proceed: (decision: RollbackDecision) => void }) => RollbackDecision` | §9 |

```ts
interface SchemaFamily { schema_id: string; readable_versions: number[]; writable_version: number; migration_ref: string | null }
interface SchemaRegistry { registry_revision: 1; families: SchemaFamily[] }
interface Finding { rule: string; subject: string; reason?: string; schema_id?: string; found?: number; readable?: number[]; requested?: unknown; writable?: number }
type ReadOutcome = { ok: true; revision: number; record: Record<string, unknown> } | { ok: false; finding: Finding }
type WriteOutcome = { ok: true; revision: number; text: string } | { ok: false; finding: Finding }
interface Inventory { records: { path: string; schema_id: string; schema_revision: number | null }[]; allRecordPaths: string[] }
interface UpgradeDecision { allowStart: boolean; findings: Finding[] }
interface Backup { record_path: string; schema_id: string; schema_revision: number; backup_path: string; intact: boolean }
interface RollbackDecision {
  allow: boolean; readable: string[]; restorable: string[];
  blocked: { path: string; schema_id: string; found: number | null; reason: string }[];
  unrollbackable: { schema_id: string; revisions: (number | null)[] }[]; findings: Finding[];
}
```

## 11. 他の FR との境界

- FR-004: チケットは Issue が正本。登録簿に載せない。本書は Issue の内容を複製しない。
- FR-006: 1 記録 = 1 file の構造化正本が前提。本書は file の分け方を決めない。
- FR-095 (a) / UTV4-AC-111 (a): envelope の欄 (`schema_id`、`schema_revision`) が記録にあるかの**静的検査**は FR-095。本書は読み書きの判定。実際の移行の互換は AC-095 と合わせて確かめる (AC-111 の手段欄)。
- FR-080: 派生物の印の版 (`ut-tdd:derived v1`) と `regenerate-result.v1` は対象外 (再生成できる)。登録簿自体は手で保守する正本で、派生物ではない。
- 工程 ③ (#961): #481 の配線で更新機構が `startUpgrade` / `startRollback` を唯一の入口として呼び、`gate.proceed` に変更を渡す。退避 (`backups`) の作成と digest 照合は更新機構の責務。
- `L7-consumer-safe-upgrade-test-design.md`: 失敗した upgrade の tree の復元。本書の rollback の拒否とは別の範囲。

## 12. 段階と未決

- 段階: (1) 契約 PR (本書と L7)、(2) Red PR (AC-095 (a)〜(e) を判定する test)、(3) Green PR (純粋関数 + 登録簿の adapter。family の登録は family ごとに別 PR)。
- 骨格 (family ごとの整数の版、唯一の登録簿、envelope を writer が付ける、更新と rollback の入口を関数 1 本にして `gate.proceed(decision)` を検査の後に 1 回だけ呼ぶ、rollback は全か無か) は、既存の要件の本文から一意に導いた技術判断である。高影響境界 (認証・課金・PII・本番・破壊的な data 操作) に当たらない。

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | 既存の `schema_version` (31 ファイル、§1) の `schema_id` / `schema_revision` への移行。文字列や数値の形が揃っていない | family ごとに登録簿へ載せる PR で行う。移行までは登録簿に無い family を本書は扱わない (`record-schema-unknown-family`) |
| Q2 | (d)(e) の検証の置き場。AC-095 の手段欄と FR-079 の凍結の注記は、(d)(e) を凍結の対象外にしている | 本書は更新機構に依らない判定関数と `gate.proceed` の順序までを L7 の oracle にする。更新機構への配線は #481、自己導入での実機検証は工程 ③ (#961) で扱う。正式 ID 001〜023 の昇格 (#2128) と判定実装 (#2248) の証跡は、FR-079 の凍結の注記と AC-095 の手段欄を参照 |
| Q3 | 退避の置き場・保持期間・digest の方式 | 工程 ③ の実測で決める。本書は `backups` の形 (`intact` を含む) だけを固定する |
| Q4 | `harness.db` など DB の行・schema の版 | 範囲外。DB の移行は本書に含めない |
