---
title: "L7 record schema compat test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/record-schema-compat.md
parent_doc: docs/design/harness/L6-function-design/record-schema-compat.md
status: confirmed
updated: 2026-12-01
issue: 2098
---

# 構造化正本の記録の版互換と rollback の限界 テスト設計 (issue #2098、UTV4-AC-095)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/record-schema-compat.md` (未実装の目標契約)。本書はその §2 決定、§3 登録簿、§4 違反、§5 読む、§6 書く、§7 引き上げ、§8 更新の前の検査、§9 rollback、§10 公開関数を検証する oracle を定義する。

UTV4-AC-095 の手段欄は、(a)(b)(c) の判定の置き場を `docs/test-design/harness/L7-unit-test-design.md` とし、(d)(e) の置き場を未定としている。本書は #2042・#2073・#2087 と同じ慣習で独立の文書として oracle を宣言し、共有の `L7-unit-test-design.md` への索引行と、AC-095 の手段欄・FR-079 の凍結の注記の更新は、正式 ID への昇格 PR で行う。(d)(e) は、更新機構 (工程 ③、#961) に依らない判定関数 (`startUpgrade` / `startRollback`) と、変更を行う callback `gate.proceed` を呼ぶ順序までを本書の oracle にする。更新機構との配線と、自己導入での実機の oracle は工程 ③ の実測で決める (L6 §12 Q2)。

候補 ID `CANDIDATE-U-RECSCHEMA-001`〜`024` を宣言する。oracle ファミリ ID `U-RECSCHEMA` は `git grep U-RECSCHEMA` で未使用を確認済み (2026-12-01、`6dc097c33`)。正式 ID への昇格は #2042 の L7 §1 と同じ三段階 (昇格 PR で 1:1)。

## 2. fixture の共通の約束

- 001〜023 は、登録簿 (parse 済みの値)、記録 (JSON の値)、注入した `exists`、fake の `io.writeFile`、fake の `gate.proceed` を直接渡す。file も `process` も時刻も使わない。`gate.proceed` と `io.writeFile` は呼び出しの回数と引数を記録する spy にする。024 だけが実 repo を読む (Green 後)。
- **登録簿 R1** (独立に書いたリテラル。被検関数から作らない):

  | schema_id | readable_versions | writable_version | migration_ref |
  | --- | --- | --- | --- |
  | `review-verdict` | `[1, 2]` | `2` | `docs/migration/record-schema/review-verdict.md#1-to-2` |
  | `receipt` | `[1]` | `1` | `null` |

- **記録 A1** = `{ "schema_id": "review-verdict", "schema_revision": 1, "verdict": "PASS", "extra": { "z": 1 } }`。記録 A2 は `schema_revision` が 2。記録 A3 は `schema_revision` が 3。`extra` のような未知の欄は、読み取りの変換が無いことの判定に使う。
- **書き込みの固定の例 W**: `writeRecord({ registry: R1, schemaId: "review-verdict", subject: "docs/r.json", body: { verdict: "PASS", head: "abc", nested: { b: 1, a: 2 } } }, io)` が `io.writeFile` へ渡す text は、次の byte 列 (JavaScript の文字列リテラルの記法。`\n` は LF 1 バイト、末尾の LF は 1 つ):

  ```
  "{\n  \"schema_id\": \"review-verdict\",\n  \"schema_revision\": 2,\n  \"head\": \"abc\",\n  \"nested\": {\n    \"a\": 2,\n    \"b\": 1\n  },\n  \"verdict\": \"PASS\"\n}\n"
  ```

- **導入済みの記録の一覧**は、`{ path, schema_id, schema_revision }` の列と、`allRecordPaths` (全 path) を別に与える。「全 path を覆う」ときは、`allRecordPaths` の集合と `records` の path の集合が等しい。
- **同居の E0**: 違反の fixture には、単独なら問題の無い記録 (または family) E0 を同居させ、「違反が 1 件あっても E0 を巻き込まない・見落とさない」を判定する。「E0 同居」と書いた行がこれに当たる。
- 1 行は mutation を 1 本だけ殺すように、入力を 1 か所だけ変える。

## 3. AC-095 との対応

| AC-095 | 内容 | oracle |
| --- | --- | --- |
| (a) | `readable_versions` に含まれない版の記録を読ませる → 型付きの finding で止まる | 001〜005 |
| (b) | `writable_version` 以外の版で記録を書く → deny する | 006〜009 |
| (c) | `migration_ref` なしに `writable_version` を引き上げる → deny する | 010〜013 |
| (d) | 更新の前に、導入済みの全記録が新しい版の `readable_versions` に入るかを検査しない | 014〜017 |
| (e) | 新しい `writable_version` で書いた記録が残っているのに、その版を読めない旧版へ rollback する | 018〜022 |
| 期待 (a) | 型付きの finding で止める | 002、003、004 |
| 期待 (b)(c) | deny する | 006、007、010、011 |
| 期待 (d) | 更新を始めない | 014、016 (`gate.proceed` 0 回) |
| 期待 (e) | 更新の前に拒否し、rollback できない範囲を示す。旧版の `readable_versions` に入る範囲と、退避から戻せる範囲は rollback できる | 018、019、020、021 |
| 登録簿・決定性・純粋性 | 補完 | 012、017、023、024 |

## 4. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-RECSCHEMA-001` | **AC-095 (a) の基準**。R1、期待の `schema_id = review-verdict`。(i) A1 (版 1)、(ii) A2 (版 2)、(iii) 入力の記録は deep freeze する | (i)(ii) `{ ok: true, revision, record }`。`record` は渡した記録と同一の参照で、`extra` を含む全欄が不変 (欄の補完・削除・変換なし)。(iii) 例外を投げない (入力を変更しない) | `readable_versions` に入る古い版 (1) を読めないことにしない。読むときに欄を足す・消す・型を変える実装を許さない |
| `CANDIDATE-U-RECSCHEMA-002` | **AC-095 (a)**。(i) A3 (版 3、`readable_versions` の外)、(ii) `readable_versions = [2, 3]` の登録簿 R2 に対して、読める範囲より古い版 1 の記録 | (i)(ii) とも `{ ok: false, finding: { rule: "record-schema-unreadable-version", subject, found, readable } }` (`found` と `readable` は入力のリテラルと一致)。結果は `ok` と `finding` の 2 キーだけで、`record` を持たない | 近い版・最新の版・既定の版へ読み替えて `ok` にしない。「古い版は常に読める」「新しい版を best-effort で読む」を許さない。中身を一部でも返さない |
| `CANDIDATE-U-RECSCHEMA-003` | (a) の欄の欠落・不正。(i) `raw` が null、(ii) 配列、(iii) 文字列、(iv) `schema_id` 欄なし、(v) `schema_revision` 欄なし、(vi) `schema_revision = "2"`、(vii) `2.5`、(viii) `0`、(ix) `-1`、(x) `NaN`、(xi) `Infinity`、(xii) `schema_id = "receipt"` の記録を期待 `review-verdict` で読む、(xiii) 期待 `schema_id = "no-such"` | (i)〜(v) `record-schema-missing`。(vi)〜(xi) `record-schema-revision-invalid`。(xii) `record-schema-id-mismatch`。(xiii) `record-schema-unknown-family`。いずれも `ok = false`、`record` を持たない | 文字列 `"2"` を数値 2 に変換して読まない。別の family の記録を、版が合うからと読まない。欠落を `unreadable-version` と取り違えない |
| `CANDIDATE-U-RECSCHEMA-004` | 主たる違反の優先 (L6 §4)。(i) `schema_id` 不一致かつ `schema_revision = 99` の記録、(ii) 期待 `schema_id` が登録簿に無く、記録は版 99、(iii) 登録簿 R3 が不変条件に違反 (`writable_version` が `readable_versions` の外) のまま、A1 を読む | (i) `record-schema-id-mismatch` の 1 件だけ。(ii) `record-schema-unknown-family` の 1 件だけ。(iii) `record-schema-registry-invalid` (`writable-not-readable`) の 1 件だけで、`ok` にしない (fail-close) | 1 つの記録に複数の違反を重ねない。壊れた登録簿で読みを通さない |
| `CANDIDATE-U-RECSCHEMA-005` | (a) の読み取りの純粋性。同じ入力で `readRecord` を (i) 2 回呼ぶ、(ii) 登録簿の families の順を逆にして呼ぶ | (i)(ii) 結果が deep equal | 呼ぶ度・登録簿の並びで結果が変わる実装を許さない |
| `CANDIDATE-U-RECSCHEMA-006` | **AC-095 (b)**。R1、`review-verdict` (`writable_version = 2`、`readable_versions = [1, 2]`)。`requestedRevision` が (i) `1` (読めるが書けない古い版)、(ii) `3`、(iii) `"2"` (文字列)、(iv) `2.0` ではなく `2` (正例)、(v) 未指定 (正例) | (i)(ii)(iii) `record-write-version-denied` (`reason = not-writable-version`、`requested` と `writable = 2` を載せる)、`io.writeFile` 0 回。(iv)(v) `io.writeFile` 1 回で、書かれた text の `schema_revision` は 2 | 読める版だからと古い版で書かせない。文字列 `"2"` を通さない。deny のときに file を書かない |
| `CANDIDATE-U-RECSCHEMA-007` | (b) の envelope。(i) `body` が `schema_revision: 2` を持つ (値は `writable_version` と同じ)、(ii) `body` が `schema_id` を持つ、(iii) `schemaId = "no-such"`、(iv) 登録簿が不変条件に違反 | (i)(ii) `record-write-version-denied` (`reason = envelope-in-body`)。(iii) `record-schema-unknown-family`。(iv) `record-schema-registry-invalid`。いずれも `io.writeFile` 0 回 | 本文に版の欄を持たせて writer の envelope を迂回させない。値が正しいことを理由に通さない |
| `CANDIDATE-U-RECSCHEMA-008` | (b) の出力。固定の例 W。(i) `io.writeFile` の引数、(ii) `body` の欄の並び (入れ子を含む) を逆にした入力、(iii) 書かれた text を `JSON.parse` して R1 で `readRecord` | (i) `subject = "docs/r.json"`、text は W のリテラルと byte で一致 (末尾の LF は 1 つ)。(ii) text が (i) と byte で一致。(iii) `ok = true`、`revision = 2` | 期待値を被検関数から作って自己一致させない。入力の欄の並び・時刻・環境で text が変わる実装を許さない。往復で読めない text を書かない |
| `CANDIDATE-U-RECSCHEMA-009` | (b) の書き込みの副作用。`writeRecord` が通った場合に (i) `io.writeFile` の呼び出しの回数と引数、(ii) 返す `WriteOutcome` | (i) 1 回だけ、`subject` の path へだけ。(ii) `{ ok: true, revision: 2, text }` で、`text` は `io.writeFile` に渡した text と同一 | 複数回書く・別の path へ書く・text を返さない実装を許さない |
| `CANDIDATE-U-RECSCHEMA-010` | **AC-095 (c)**。`prev = R1`。`next` は `review-verdict` の `writable_version` を 3 に上げ (`readable_versions = [1, 2, 3]`)、`migration_ref` が (i) null、(ii) 空文字、(iii) 欄そのものが無い、`exists` はすべて true | (i)(ii) `record-schema-bump-denied` (`reason = migration-ref-absent`、`subject = review-verdict`)。(iii) `record-schema-registry-invalid` (`reason = migration-ref-type`、`subject = review-verdict`) だけ (不変条件が先で、bump-denied は重ねない)。E0 (`receipt`、変更なし) は finding なし | `migration_ref` なしの引き上げを通さない。他の family を巻き込まない。欄なしの登録簿を bump の判定へ進めない |
| `CANDIDATE-U-RECSCHEMA-011` | (c) の参照の中身。(c) と同じ引き上げ (2 → 3) で `migration_ref` が (i) `docs/m.md` (形式違反)、(ii) `docs/m.md#2-to-4` (`to` が違う)、(iii) `docs/m.md#1-to-3` (`from` が違う)、(iv) `docs/m.md#2-to-3` で `exists` が false、(v) `docs/migration/record-schema/review-verdict.md#1-to-2` (前の引き上げの参照をそのまま)、(vi) `docs/m.md#2-to-3` で `exists` が true (正例)、(vii) path が repo の外・不正: `C:/outside/m.md#2-to-3`、`/outside/m.md#2-to-3`、`../outside/m.md#2-to-3`、`docs/../m.md#2-to-3`、`docs\m.md#2-to-3`、`docs//m.md#2-to-3` (`exists` はすべて true) | (i) `migration-ref-format`。(ii)(iii)(v) `migration-ref-range`。(iv) `migration-ref-not-found`。(vi) finding なし。(vii) すべて `migration-ref-format` | 参照の形だけ・存在だけで通さない。前の引き上げの参照を使い回して通さない。repo の外の path を `exists` が true というだけで通さない |
| `CANDIDATE-U-RECSCHEMA-012` | 引き上げでない変更と登録簿の不変条件。(i) `writable_version` が同じで `readable_versions` に 3 を足す (`migration_ref` は null のまま)、(ii) `prev` に無い family `new-fam` を `migration_ref = null` で足す、(iii) `writable_version` を 2 から 1 へ下げる、(iv) 1 → 3 を `docs/m.md#1-to-3` (`exists` true) で上げる、(v) 登録簿の不変条件の違反を 1 つずつ (`schema_id` が `Bad_ID`、同じ `schema_id` が 2 つ、`readable_versions` が空、`[2, 1]`、`[1, 1]`、`[0, 1]`、`[1.5]`、`writable_version` が `readable_versions` の外、`migration_ref` が数値) | (i)(ii)(iv) finding なし。(iii) `record-schema-bump-denied` (`writable-lowered`)。(v) それぞれ `record-schema-registry-invalid` (`schema-id-format` / `duplicate-schema-id` / `readable-empty` / `readable-not-ascending-integers` ×4 / `writable-not-readable` / `migration-ref-type`)。`validateSchemaRegistry` の結果は `checkWritableBump` が `next` に対して返す finding と一致 | 読める版を足すだけの変更に移行を要求しない。新設の family に移行を要求しない。引き下げを黙って通さない |
| `CANDIDATE-U-RECSCHEMA-013` | (c) の複数 family (E0 同居)。`next` で `review-verdict` は正しく引き上げ (`#2-to-3`、`exists` true)、`receipt` は `writable_version` を 1 から 2 に `migration_ref = null` で上げる | `receipt` だけに `migration-ref-absent`。`review-verdict` の finding なし。finding の並びは (`rule`、`subject`) の code point 昇順 | 1 つの family の正しい引き上げが、別の family の違反を隠さない |
| `CANDIDATE-U-RECSCHEMA-014` | **AC-095 (d) の基準**。`next` = `review-verdict` の `readable_versions = [2, 3]`、`writable_version = 3`。導入済みの記録: `p1` は版 1、`p2` は版 2。`allRecordPaths = [p1, p2]`。`gate.proceed` は spy | `allowStart = false`、finding は `upgrade-record-unreadable` (`reason = version-not-readable`、`subject = p1`、`found = 1`、`readable = [2, 3]`) の 1 件だけ (`p2` は読める)。`gate.proceed` 0 回 | 新しい版で読めない記録が 1 件でもあるのに更新を始めない。読める記録を巻き込まない |
| `CANDIDATE-U-RECSCHEMA-015` | (d) の正例と全件の検査。(i) 全記録 (版 2 と 3 が混在) が `next` で読める、(ii) 記録 100 件のうち最後の 1 件だけが読めない、(iii) 読めない記録が 3 件 (path `p9`、`p3`、`p5`) | (i) `allowStart = true`、finding なし、`gate.proceed` ちょうど 1 回。(ii) `allowStart = false`、finding 1 件 (最後の記録)、`gate.proceed` 0 回。(iii) finding 3 件 (subject は `p3`、`p5`、`p9` の昇順)。記録 0 件・`allRecordPaths` 0 件は `allowStart = true` | 標本 (先頭の数件) だけを調べて通さない。最初の 1 件で打ち切らない。`gate.proceed` を 2 回以上呼ばない |
| `CANDIDATE-U-RECSCHEMA-016` | (d) の全記録の保証。(i) `allRecordPaths` に `p7` があり `records` に無い、(ii) `records` に `schema_revision = null` の記録、(iii) 記録の family が `next` に無い (`removed-fam`)、(iv) (i)〜(iii) のどれでもない正例 | (i) `upgrade-inventory-incomplete` (`subject = p7`)、`allowStart = false`。(ii) `upgrade-record-unreadable` (`envelope-missing`)。(iii) `upgrade-record-unreadable` (`family-removed`)。いずれも `gate.proceed` 0 回。(iv) `allowStart = true`、`gate.proceed` 1 回 | 一覧に載らなかった記録を「無い」ことにして通さない。envelope の読めない記録・消えた family の記録を通さない |
| `CANDIDATE-U-RECSCHEMA-017` | (d)(e) の決定性・順序。(i) 同じ入力で `startUpgrade` を 2 回、(ii) `records` と `allRecordPaths` の並びを逆にした入力、(iii) 入力の deep freeze、(iv) 順序: (1) 全記録が読める入力で、spy の `gate.proceed(decision)` が受けた引数を記録し、呼ばれたときに `installed.records` へ読めない記録を 1 件足す (変更を模す)。(2) `startRollback` でも同じ (proceed が `installed.records` へ blocked になる記録を足す) | (i)(ii) 結果が deep equal、finding の並びは (`rule`、`subject`) の code point 昇順。(iii) 例外なし。(iv) `proceed` が受けた引数 `decision` は返り値と deep equal で、検査の結果 (`allowStart = true`、finding なし / `allow = true`) を持つ。戻り値も同じで、proceed の後の状態 (足した記録) を検査に使っていない | 入力の並びで結果が変わる実装を許さない。検査の前に変更を始めない |
| `CANDIDATE-U-RECSCHEMA-018` | **AC-095 (e) の基準**。`target` = R1 の旧版相当 (`review-verdict` の `readable_versions = [1, 2]`)。導入済みの記録: `p1` は版 1、`p3` は版 3 (新しい `writable_version` で書いた)。`backups = []`。`gate.proceed` は spy | `allow = false`。`blocked = [{ path: "p3", schema_id: "review-verdict", found: 3, reason: "newer-writable-record" }]`。`unrollbackable = [{ schema_id: "review-verdict", revisions: [3] }]`。`findings` は `rollback-unreadable-records-remain` (`subject = p3`) の 1 件。`readable = ["p1"]`。`gate.proceed` 0 回 (更新の前に拒否し、何も変えない) | 新しい版で書いた記録が残っているのに rollback を始めない。rollback できない範囲 (family と版) を示す。読める記録 (`p1`) を blocked に入れない |
| `CANDIDATE-U-RECSCHEMA-019` | (e) の読める範囲。(i) 全記録が旧版の `readable_versions` に入る (版 1 と 2)、(ii) 記録 0 件 | (i) `allow = true`、`readable` = 全 path (昇順)、`restorable = []`、`blocked = []`、`gate.proceed` ちょうど 1 回。(ii) `allow = true` | 旧版で読める記録だけなら rollback を許す。読める範囲を過剰に拒否しない |
| `CANDIDATE-U-RECSCHEMA-020` | (e) の退避から戻せる範囲。`p3` (版 3) に対して退避が (i) `{ record_path: "p3", schema_id: "review-verdict", schema_revision: 2, intact: true }`、(ii) (i) で `intact = false`、(iii) (i) で `schema_revision = 3`、(iv) (i) で `record_path = "p4"` (別の記録の退避)、(v) (i) で `schema_id = "receipt"` | (i) `allow = true`、`restorable = ["p3"]`、`gate.proceed` 1 回。(ii) `blocked` の `reason = backup-not-intact`、`allow = false`。(iii) `backup-version-unreadable`。(iv)(v) 一致する退避が無いので、版 3 の記録は `newer-writable-record` (`target` の `readable_versions` の最大値 2 より大きい)。いずれも `allow = false` のとき `gate.proceed` 0 回 | 退避の存在だけで通さない (digest が合う `intact` と、退避の版が旧版で読めることの両方が要る)。別の記録・別の family の退避で通さない |
| `CANDIDATE-U-RECSCHEMA-021` | (e) の全か無かと範囲の提示 (E0 同居)。記録: `p1` は版 1 (読める)、`p2` は版 3 で intact な退避 (版 2) がある、`p3` は版 3 で退避なし | `allow = false`。`readable = ["p1"]`、`restorable = ["p2"]`、`blocked` は `p3` だけ、`unrollbackable = [{ review-verdict, [3] }]`。`gate.proceed` 0 回 (部分 rollback をしない)。拒否でも戻せる範囲を結果に載せる | 戻せる記録だけを先に戻さない。拒否のときに戻せる範囲を隠さない |
| `CANDIDATE-U-RECSCHEMA-022` | (e) の family と一覧。(i) 記録の family (`new-fam`) が `target` に無く、退避もある、(ii) `allRecordPaths` に `p8` があり `records` に無い、(iii) `reason` の分類: `target` の `readable_versions` が `[2]` の family で、版 3 の記録 (退避なし) と版 1 の記録 (退避なし)、(iv) `schema_revision = null` の記録 `pn` を、退避なしと、intact で版 2 の退避ありの 2 通り | (i) `blocked` の `reason = family-absent-in-target`、`allow = false`。(ii) `rollback-inventory-incomplete` (`subject = p8`)、`allow = false`、`gate.proceed` 0 回。(iii) 版 3 は `newer-writable-record`、版 1 は `backup-missing` (L6 §9 の分類の順)。(iv) 退避なしは `blocked` の `reason = envelope-missing`、`found = null`、`unrollbackable` に `revisions: [null]` が載り、`allow = false`、`gate.proceed` 0 回。退避ありは `restorable = ["pn"]`、`allow = true` | target に無い family の記録を通さない。一覧に載らなかった記録を「無い」ことにしない |
| `CANDIDATE-U-RECSCHEMA-023` | **純粋性** (L6 §2「判定の純粋性」)。`src/records/schema-compat.ts` の import と識別子を構文解析する | `node:fs`、`node:fs/promises`、`node:os`、`node:child_process`、`process.env`、`process.cwd`、`Date`、`Math.random`、`crypto.randomUUID`、`localeCompare` への参照が 0 | file・環境・時刻・乱数・locale に触れる実装を許さない (更新機構から独立した unit test を保つ) |
| `CANDIDATE-U-RECSCHEMA-024` | 実 repo (Green 後に有効、`test-repository-isolation` に登録)。(a) 実 repo の `docs/governance/record-schema-registry.json` が `validateSchemaRegistry` の finding 0、(b) `origin/main` の同 file を `prev` として `checkWritableBump` の finding 0、(c) 変更前の実 repo の登録簿のコピーを `prev` とし (families が空なら 1 family を足したものを `prev` にする)、その既存の family の `writable_version` を 1 つ上げ、その版を `readable_versions` に足し、`migration_ref` を null にしたものを `next` として `checkWritableBump(prev, next)` を呼ぶと `record-schema-bump-denied` (`migration-ref-absent`)。(c) の `prev` は `origin/main` ではなく (b) と独立に作るので、`origin/main` に登録簿が無い・family が無い間も成立する。`origin/main` に登録簿が無い間は (b) の `prev = null` で finding 0 | (a)〜(c) の記述どおり | 登録簿が実 repo で壊れている・移行なしの引き上げが CI をすり抜ける状態を許さない |

## 5. 変異 (mutation) と oracle の対応

| 変異 (誤った実装) | 殺す oracle |
| --- | --- |
| `readable_versions` に無い版を、近い版・最新の版・既定の版へ読み替えて通す、または記録の一部を返す | 002 |
| 古い版は常に読める、新しい版は best-effort で読む | 001、002 |
| 読むときに欄を補完・削除・型変換する、入力を変更する | 001、003 |
| 文字列の版 `"2"` を数値に変換して読む | 003 |
| 別の family の記録を、版が合うからと読む | 003、004 |
| 欠落と読めない版を取り違える、1 つの記録に違反を重ねる | 003、004 |
| 不変条件に違反した登録簿で読み・書きを通す (fail-close しない) | 004、007 |
| 呼ぶ度・登録簿の並びで結果が変わる | 005、017 |
| 読める古い版で書かせる、`writable_version` 以外で書く、文字列の版を通す | 006 |
| deny のときに file を書く | 006、007 |
| 本文に envelope の欄を持たせて writer の付与を迂回させる | 007 |
| 出力が入力の欄の並び・時刻・環境で変わる、往復で読めない text を書く | 008 |
| 複数回・別の path へ書く | 009 |
| `migration_ref` なしの引き上げを通す、他の family を巻き込む | 010、013 |
| 参照の形・存在・範囲のどれかだけを見て通す、前の引き上げの参照を使い回す、repo の外の path を通す | 011 |
| 読める版を足すだけの変更・新設の family に移行を要求する、引き下げを通す | 012 |
| 引き上げでなく、登録簿の不変条件の違反を検出しない | 012 |
| 新しい版で読めない記録があるのに更新を始める (`gate.proceed` を呼ぶ) | 014、016 |
| 標本だけを検査する、最初の 1 件で打ち切る、`gate.proceed` を複数回呼ぶ | 015 |
| 一覧に載らなかった記録・envelope の読めない記録・消えた family の記録を通す | 016 |
| 検査の前に変更を始める (検査の結果を `proceed` へ渡せない、proceed の後の状態を検査に使う) | 017 |
| 新しい版で書いた記録が残っているのに rollback を始める、rollback できない範囲を示さない | 018 |
| 読める記録を blocked に入れる、過剰に拒否する | 018、019 |
| 退避の存在だけで通す (digest・退避の版を見ない)、別の記録・family の退避で通す | 020 |
| 部分 rollback をする、拒否のときに戻せる範囲を隠す | 021 |
| target に無い family の記録を通す、一覧に載らなかった記録を通す、`reason` の分類の順が違う | 022 |
| 判定がファイル・環境・時刻・乱数・locale に依存する | 023 |
| 実 repo の登録簿の破損、移行なしの引き上げが CI をすり抜ける | 024 |

## 6. Red の判定の形

- 001〜023 は純粋関数と fake の `io` / `gate` の unit test (023 は source の構文解析)。実装前は module 不在で fail する (Red)。024 は Green 後に有効化する (登録簿が Green PR で入るため)。
- AC-095 の合格条件「(a) 型付きの finding で止める」は 001・002・003、「(b)(c) deny する」は 006・007 (b) と 010・011 (c)、「(d) 更新を始めない」は 014・016、「(e) 更新の前に拒否し、rollback できない範囲を示す。旧版の `readable_versions` に入る範囲と退避から戻せる範囲は rollback できる」は 018・019・020・021 の assertion で判定する。
- (d)(e) の oracle は、更新機構に依らない判定関数と `gate.proceed` の順序までを判定する。更新機構との配線と実機の oracle は工程 ③ (#961) の実測で決め、決まったら本書へ追記する (L6 §12 Q2)。
