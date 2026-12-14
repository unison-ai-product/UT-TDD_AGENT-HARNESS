---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_author_model_delegation_record
pair_artifact: docs/test-design/harness/L7-author-model-delegation-record-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-14
issue: 2522
owner: PM
---

> **L6 contract marker**: `writeDelegationRecord(input) => DelegationRecord`、`deriveAuthorModel(input) => Outcome<string>` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は、委譲の実行が残す audit record から author model を機械的に導く規則を凍結する。oracle は `docs/test-design/harness/L7-author-model-delegation-record-test-design.md` の `CANDIDATE-U-AMREC-001`〜`017` が固定する。

# 委譲の記録からの author model の導出 - 機能設計 (Issue #2522)

## 1. 目的と範囲

`live-review-author-model.md` (#2480) の author model は `review live-dispatch --author-model` の自己申告であり、過少申告を防げない。本書は、author model の出どころを委譲の記録 (`ut-tdd claude|codex --execute` が残す audit record) に変え、`live-dispatch` がそこから導くようにする。記録が無い・曖昧・壊れているときは止める (fail-close)。

範囲:

- 委譲の実行が model を audit record に残す規則 (§3.1)。
- `live-dispatch` が record から author model を導く規則と reason (§3.2)。
- 申告値 (`--author-model`) を任意の照合値として残す規則 (§3.3)。

範囲外: reviewer の選定と tier の比較 (`blind-review-packet.md` §4.3)。request の digest と consume の検査 (`live-review-author-model.md` §3.2、§3.4 は変えない)。

## 2. 現状 (origin/main で実測)

- `src/cli/delegation.ts` の `executeAdapterPlanForCli` は子プロセスの model (`plan.model`) を audit に残さない。`SessionStart` / `PostToolUse` / `Stop` の hook 記録に model の欄が無い。
- review の attestation (`projectReviewVerdict`) は `model` を持つが、reviewer の記録であり author の記録ではない。
- `review live-dispatch` は `--author-model` を手入力で受ける (`src/cli/review-live.ts`)。

## 3. 方式

### 3.1 委譲の記録 (write)

`ut-tdd claude|codex` は `--execute` の実行ごとに、子プロセスの終了後 (成功・失敗のどちらでも) 1 件の record を書く。dry-run (`--execute` 無し) は書かない。書き込みは次の 2 段に分ける。

1. **起動前の確保 (reserve)**: 子プロセスを起動する前に、`.ut-tdd/delegation/records/` を作成し、`<recordId>.reserved` を新規作成 (排他) できることを確かめる。失敗したら子プロセスを起動せず、委譲を非 0 終了で止める (reason `delegation_record_reserve_failed`)。`.reserved` の中身は exact keys `{ schemaVersion, recordId, provider, reviewLane, headAtStart, startedAt }` (schema `ut-tdd.delegation-reservation/v1`、`headAtStart` は `git rev-parse HEAD` の結果で取れなければ `null`) とする。`.reserved` は record の候補には数えないが、導出は §3.2 の手順 2 で未解決の予約として読む (`.json` だけを読むのではない)。
2. **終了時の確定 (commit)**: 子プロセスの終了後に `<recordId>.json` を新規作成 (排他) し、成功したら `.reserved` を削除する。確定に失敗したとき、委譲は既に実行済みなので「実行しない」は取り戻せない。このときは `.json` を残さず (部分書き込みは削除する)、`.reserved` を証跡として残し、委譲を非 0 終了にして reason `delegation_record_commit_failed` を出す。`.json` が無く `.reserved` だけが残るので、その run は未解決の予約となり、導出は同じ HEAD・family について `delegation_record_unresolved_reservation` で止まる (§3.2 手順 2。同じ HEAD・family に別の正常 record があっても、それで進まない。誤った model で進むことはない)。
3. **予約の解決 (resolve)**: 予約 (`<recordId>.reserved`) は次のどちらかで解決済みになる。(a) 同じ `recordId` の `<recordId>.json` が存在する (確定の成功。`.reserved` の削除に失敗して残っていても解決済みとして扱う)。(b) 子プロセスが起動に至らなかった (spawn port が起動前に失敗した) とき、同じ `recordId` の `<recordId>.abandoned` を新規作成 (排他) して残す。`.abandoned` の作成に失敗したら予約は未解決のまま残り、導出は止まる (fail-close)。どちらも人の手順を要しない。確定に失敗した run の予約は、HEAD が進めば (§3.2 手順 2 の照合に一致しなくなるので) 自然に導出を止めなくなる。


- 置き場: `.ut-tdd/delegation/records/<recordId>.json`。`recordId` は `<provider>-<startedAt の compact 形>-<nonce>` とする。既存の file は上書きしない。
- schema: `ut-tdd.delegation-record/v1`。exact keys は `{ schemaVersion, recordId, provider, role, model, reviewLane, headAtStart, headAtEnd, startedAt, completedAt, exitCode }`。余分な key・欠落 key は読み取りで拒否する。
- `model` は routing が解決した model (`routing.model`) の文字列。解決できないときは `null` を書く (推測で埋めない)。
- `reviewLane` は routing の `review_lane` の真偽値。`headAtStart` / `headAtEnd` は `git rev-parse HEAD` の結果 (40 hex) で、取れないときは `null` を書く。`null` の head は導出で一致しないので、記録が無いのと同じく止まる (委譲そのものは止めない。HEAD を読めない環境で既存の委譲を壊さないため)。

### 3.2 author model の導出 (derive)

`deriveAuthorModel({ repoRoot, authorFamily, exactHead })` は次の順で判定する。

1. `.ut-tdd/delegation/records/` の全 file (`.json` / `.reserved` / `.abandoned`) を読む。1 件でも JSON 不正・schema 不一致・exact keys 不一致なら `review_author_model_record_invalid` で止める (読めない file を無視して進めない)。
2. **未解決の予約**: `.reserved` のうち、同じ `recordId` の `.json` も `.abandoned` も無く (§3.1 手順 3)、`provider === authorFamily` かつ `reviewLane === false` かつ (`headAtStart === exactHead` または `headAtStart === null`) のものが 1 件でもあれば、`delegation_record_unresolved_reservation` で止める。既存の正常 record (別 model を含む) があっても、それで導出しない。
3. 候補 = `provider === authorFamily` かつ `reviewLane === false` かつ (`headAtStart === exactHead` または `headAtEnd === exactHead`) の record。reviewer の run は候補に入れない。
4. 候補が 0 件なら `review_author_model_record_missing`。
5. 候補に `model === null` が 1 件でもあれば `review_author_model_record_invalid`。
6. 候補の model の異なり値が 2 種以上なら `review_author_model_record_ambiguous`。同じ model の複数件は 1 件とみなす。
7. 残った model を `authorModelDenial(authorFamily, model)` (#2480) に通す。拒否されたら、その reason (`review_author_model_family_mismatch` / `review_author_model_unknown`) で止める。

導出できたときだけ、その model を request の `authorModel` に入れる。`live-dispatch` は導出できなければ request を書かず、provider も起動しない。

### 3.3 申告値の扱い

`review live-dispatch --author-model <model>` は任意の照合値になる。

- 不在なら record からの導出だけで進む。
- 指定があり導出値と一致すれば進む。
- 指定があり導出値と違えば `review_author_model_record_mismatch` で拒否する。request は書かない。

§3.3 の「不在は `review_author_model_required`」は、本書により「記録が無い」(`review_author_model_record_missing`) に置き換える。`review_author_model_required` は、consume 側で旧 request (`authorModel` を持たない) を拒否する reason として残す (`live-review-author-model.md` §3.4)。

### 3.4 既知の制約

record は委譲の終了時点の HEAD (`headAtStart` / `headAtEnd`) で照合する。委譲の後に commit したとき、commit 後の exact head には record が一致せず、導出は `review_author_model_record_missing` で止まる。これは fail-close であり、誤った model で進むことはない。commit をまたぐ照合 (祖先関係による照合) は、本書の範囲外とし、必要なら別の決定で扱う。

## 4. 不変条件

1. author model は委譲の record からのみ導く。固定値・仮定値・reviewer の record からは導かない。
2. 記録が無い・曖昧・壊れている・null・未解決の予約がある、は、すべて止める (fail-close)。
3. 申告値と導出値が違えば拒否する。
4. record を書けない見込みのとき (起動前の確保に失敗) は委譲を実行しない。実行後に確定へ失敗したときは、実行済みであることを非 0 終了と reason で示し、その run の予約を未解決のまま残す (同じ HEAD・family の導出は、既存の record があっても止まる)。

## 5. 単体契約 (unit contract)

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `writeDelegationRecord` | `--execute` の実行結果、routing の model、HEAD 2 点 | 起動前に `.reserved` を確保し、終了時に exact keys の 1 件を新規作成する。既存は上書きしない。確保に失敗したら起動しない。確定に失敗したら `.json` を残さず非 0。起動に至らなかった予約には `.abandoned` を残す | model 不明は `null` |
| `deriveAuthorModel` | repoRoot、authorFamily、exactHead | 1 種類の model、または §3.2 の reason | reviewer の record を候補に入れない。未解決の予約があれば既存の record で導出しない |
| `live-dispatch` の author model | 申告値の有無、導出結果 | 導出値を request に入れる。不一致は拒否 | 申告だけで進まない |

## 6. 実装順序 (別 PR)

1. L7 `CANDIDATE-U-AMREC-*` を引用する Red test。
2. `src/team/delegation-record.ts` (新規。write と derive)、`src/cli/delegation.ts` の write の配線、`src/cli/review-live.ts` の derive の配線。
