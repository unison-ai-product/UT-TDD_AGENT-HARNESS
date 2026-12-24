---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_author_model_delegation_record
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-author-model-delegation-record-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-14
issue: 2522
owner: PM
---

> **L6 contract marker**: `writeDelegationRecord(input) => DelegationRecord`、`deriveAuthorModel(input) => Outcome<string>` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は、委譲の実行が残す audit record から author model を機械的に導く規則を凍結する。oracle は `dev/docs/test-design/harness/L7-unit/L7-author-model-delegation-record-test-design.md` の `CANDIDATE-U-AMREC-001`〜`023` が固定する。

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

`ut-tdd claude|codex` は `--execute` の実行ごとに、子プロセスの終了後 (成功・失敗のどちらでも) 1 件の record を書く。dry-run (`--execute` 無し) は書かない。

**子プロセスを起動した委譲が `.json` 無しで終わる経路 (網羅)**: 次のすべてを、導出が「予約を候補として読む」規則 (§3.2) 1 つで閉じる。

- (E1) 確定の書き込み失敗 (非 0 終了)。
- (E2) 親プロセスの crash / kill (確定処理に到達しない)。
- (E3) 委譲中に HEAD が `H1` から `H2` に動く (子が commit する、並行 run が commit する) うえで E1 または E2 が起きる。予約は開始 HEAD しか持たないので、**開始 HEAD は照合の鍵にしない** (§3.2 手順 2)。
- (E4) 並行 run: 別 run の `.json` が正常に確定しても、自分の予約は残る。
- (E5) 確定中の crash で `.json` が部分書き込みになる (temp 経由の公開で防ぐ。下記)。
- (E6) 子が起動に至らなかったのに `.abandoned` の作成に失敗する。起動したのか不明なので E1 と同じ扱い (予約は候補として残る)。

書き込みは次の 3 段に分ける。

1. **起動前の確保 (reserve)**: 子プロセスを起動する前に、`.ut-tdd/delegation/records/` を作成し、`<recordId>.reserved` を新規作成 (排他) できることを確かめる。失敗したら子プロセスを起動せず、委譲を非 0 終了で止める (reason `delegation_record_reserve_failed`)。`.reserved` の中身は exact keys `{ schemaVersion, recordId, provider, reviewLane, model, headAtStart, startedAt, deadlineAt, ownerPid, ownerHost }` (schema `ut-tdd.delegation-reservation/v1`)。`model` は起動前に routing が解決した model で、解決できなければ `null`。`headAtStart` は `git rev-parse HEAD` の結果で取れなければ `null`。`deadlineAt` は子プロセスの最大実行時間 (spawn の `timeout`) を `startedAt` に足した時刻で、実装は子をこの時間で止める。ただしこの `timeout` は親プロセスが強制するので、**親が kill / crash した場合に子が `deadlineAt` を過ぎても動き続けないことは保証されない** (`timeout` を渡せない adapter は §3.2.1 の reap を行わず、導出は fail-close のままにする)。`ownerPid` / `ownerHost` は親プロセスの pid と hostname。
2. **終了時の確定 (commit)**: 子プロセスの終了後に record を `<recordId>.json.tmp` へ書き、`.json` を新規作成 (排他。上書きしない公開) として公開し、成功したら `.reserved` を削除する。`.tmp` は導出が読まない (crash で残っても `.json` にならない)。確定に失敗したとき、委譲は既に実行済みなので「実行しない」は取り戻せない。`.json` を残さず (`.tmp` は削除する)、`.reserved` を証跡として残し、委譲を非 0 終了にして reason `delegation_record_commit_failed` を出す。残った `.reserved` は §3.2 で、`.json` と同じ重みの **候補** として読まれる (誤った model で進むことは無い)。
3. **予約の解決 (resolve)**: 予約は次のいずれかで解決済みになる。(a) 同じ `recordId` の `<recordId>.json` が存在する (`.reserved` の削除に失敗して残っていても解決済み)。(b) 子プロセスが起動に至らなかった (spawn port が起動前に失敗した) とき、同じ `recordId` の `<recordId>.abandoned` を新規作成 (排他) する。`.abandoned` の作成に失敗したら予約は未解決のまま残る。(c) 回収 (reap、§3.2.1)。(c) は解決ではなく **候補の範囲を有限に閉じる** 操作である。

- 置き場: `.ut-tdd/delegation/records/<recordId>.json`。`recordId` は `<provider>-<startedAt の compact 形>-<nonce>` とする。既存の file は上書きしない。
- schema: `ut-tdd.delegation-record/v1`。exact keys は `{ schemaVersion, recordId, provider, role, model, reviewLane, headAtStart, headAtEnd, startedAt, completedAt, exitCode }`。余分な key・欠落 key は読み取りで拒否する。
- `.abandoned` の中身: schema `ut-tdd.delegation-abandoned/v1`、exact keys `{ schemaVersion, recordId, abandonedAt }`。読み取りで余分・欠落 key、`recordId` と file 名の不一致を拒否する (空 file は不正)。`.reaped` の中身: schema `ut-tdd.delegation-reaped/v1`、exact keys `{ schemaVersion, recordId, headAtReap, reapedAt, reapReason }` (`headAtReap` は回収時の `git rev-parse HEAD`、取れなければ `null`。`reapReason` は列挙で、現在の値は `owner_dead_deadline_passed` の 1 つだけ。この値は **「親の消失と期限の経過だけで回収した。子の終了は確認していない (termination unconfirmed)」** を表す)。同じく exact keys を検証する。
- `model` は routing が解決した model (`routing.model`) の文字列。解決できないときは `null` を書く (推測で埋めない)。
- `reviewLane` は routing の `review_lane` の真偽値。`headAtStart` / `headAtEnd` は `git rev-parse HEAD` の結果 (40 hex) で、取れないときは `null` を書く。`null` の head は導出で一致しないので、記録が無いのと同じく止まる (委譲そのものは止めない。HEAD を読めない環境で既存の委譲を壊さないため)。

### 3.2 author model の導出 (derive)

`deriveAuthorModel({ repoRoot, authorFamily, exactHead })` は次の順で判定する。導出は、手順 3a の終点 head の記録 (`.terminated`、1 回だけの排他作成) を除いて file を書かない。

1. `.ut-tdd/delegation/records/` の全 file (`.json` / `.reserved` / `.abandoned` / `.reaped` / `.terminated`。`.tmp` は読まない) を読む。1 件でも JSON 不正・schema 不一致・exact keys 不一致なら `review_author_model_record_invalid` で止める (読めない file を無視して進めない)。
2. **未解決の予約**: `.reserved` のうち、同じ `recordId` の `.json` も `.abandoned` も無いもの。**開始 HEAD は照合の鍵にしない** (委譲中に HEAD が動いても、確定が失敗しても、予約は残り続ける)。
3. 候補 = (i) `.json` の record のうち `provider === authorFamily` かつ `reviewLane === false` かつ (`headAtStart === exactHead` または `headAtEnd === exactHead`) のもの。(ii) 未解決の予約のうち `provider === authorFamily` かつ `reviewLane === false` かつ **範囲内** のもの (model は予約の `model`)。reviewer の run は候補に入れない。予約の範囲内の判定: `headAtStart` が非 null で `exactHead` がその **真の祖先** (git `merge-base --is-ancestor` で判定) なら範囲外 (予約より前の commit であり、その run は author でない)。回収済み (`.reaped`) の予約でも範囲は `headAtReap` で閉じない (子の終了を確認していないので、回収後の commit も author し得る。手順 3a)。**範囲の判定 (予約ごと)**: (1) `exactHead` が `headAtStart` の真の祖先なら範囲外。(2) 終了未確認の `.reaped` の予約で、`<recordId>.terminated` (手順 3a。終点 head `T` を持つ) が **まだ無い** なら、範囲は閉じない (範囲内。かつ手順 3a の拒否の対象)。(3) `.terminated` があれば、範囲は **祖先関係だけ** で閉じる: `exactHead` が `T` と同一、または `T` の祖先で、かつ (1) に当たらないなら範囲内、`T` の子孫・無関係な系統・`T` から見て先の head は範囲外。(4) 回収されていない未解決の予約は (1) だけで判定する (従来どおり、無関係な系統・不明は範囲内)。範囲内の予約は通常の候補で、別 model の record と同居すれば手順 6 の `ambiguous` になる (その head では孤児の子が author した可能性が残るので、これが正しい結果である)。**commit 時刻 (committer date) は範囲の判定に使わない** (`GIT_COMMITTER_DATE` と時計のずれで偽れるため)。
3a. **終了未確認の回収 (tombstone) と終点 head**: `.reaped` (`reapReason: owner_dead_deadline_passed`) が付き、同じ `recordId` の `.json` も `.terminated` も無い予約で、`provider === authorFamily` かつ `reviewLane === false` かつ **`headAtStart` が `exactHead` の祖先または同一 (= `exactHead` が `headAtStart` の子孫または同一)、または `null`** (git の判定が失敗・不明なときも該当。`exactHead` が無関係な系統の head なら該当しない) のものが 1 件でもあれば、author model は不明であり `review_author_model_record_unconfirmed` で止める。他の候補 (別 model の正常な `.json` を含む) があっても止める。`.json` が確定した予約 (子が正常に終えた) は tombstone ではない。
   - **終点 head の記録 (子の死亡が確認できた最初の導出が 1 回だけ行う)**: 条件は、`ownerHost` が現在の hostname と等しく、OS の起動時刻 (`now - uptime`) が予約の `startedAt` より安全マージン (既定 5 分) 以上後であること。予約の時点で存在した process はすべて消えているので、子の停止が確認できる。起動時刻は注入可能な port から取り、取れない・不明なら記録しない。この確認は **起動時刻と `startedAt` の比較だけ** で、commit 時刻は使わない。
   - **終点 head `T` の出どころ**: 予約は branch / worktree を記録していない (予約の exact keys は `recordId, provider, reviewLane, model, headAtStart, startedAt, deadlineAt, ownerPid, ownerHost` のみで、本書は key を足さない)。予約は、子が動いた repository root の `.ut-tdd/delegation/records/` にあるので、`T` は **その予約を置いている repoRoot の `git rev-parse HEAD`** (`headAtStart` と `headAtReap` と同じ取得元) とする。導出している `exactHead` から取らない (子が別の ref に置いた commit が、後で clean に見えるのを防ぐ)。
   - **fail-close の端**: (i) 記録は `<recordId>.terminated` (schema `ut-tdd.delegation-terminated/v1`、exact keys `{ schemaVersion, recordId, terminalHead, recordedAt }`) の **排他作成 (compare-and-set)** で行う。同時に 2 つの導出が走っても、勝った 1 つの `T` だけが残り、負けた側はそれを読む (異なる `T` は残らない)。導出が書く file はこの 1 つだけである。(ii) 観測した `T` が `null`、または `headAtStart` が `null`、または `T` が `headAtStart` の子孫 (同一を含む) でない (branch の reset・削除) なら **記録せず**、tombstone のまま `unconfirmed` に留める。(iii) **`T` で確定できるのは `T` の祖先 (同一を含む) にある commit だけ** である。repoRoot の現在の HEAD は孤児の全 commit を含むとは限らない (孤児が `H1` から `H2` を commit した後、同じ repoRoot が `H1` から分岐した別 branch の `T` に切り替わると、`T` は `H2` を含まない)。そこで記録の前に、`headAtStart` を含む全ての local ref (`git for-each-ref --contains <headAtStart>` の先端) **と、全 worktree の HEAD** (`git worktree list --porcelain` の `HEAD` 行。linked worktree の detached HEAD は `for-each-ref` に出ない。`headAtStart` の子孫であるものだけを対象にする) が `T` と同一または `T` の祖先であることを確かめ、`T` の祖先にない後続 commit を持つ ref または worktree HEAD が 1 つでもあれば (git の判定が失敗・不明なときも) **記録せず** `unconfirmed` に留める。新しい記録も時刻も足さない (検出は `headAtStart` からの到達だけで行う)。
   - 記録後の予約は手順 3 (3) の祖先判定だけで範囲が決まり、3a の拒否の対象から外れる。範囲内の head は通常の候補として手順 6 に進む (`ambiguous` になり得る)。
   - `ownerHost` が違う、起動時刻が不明、再起動していない予約は記録できず、`unconfirmed` が続く。別 host が親の予約は、同じ repository を複数 host から使う稀な場合に限り拒否が残るが、誤った model を返すよりは安全側であり許容する。
   この拒否は **安全側の拒否であり、記録の条件を満たすまで自動では進まない**。review の起動 (`live-dispatch`) は `unconfirmed` / `ambiguous` のどちらでも **止まる** (request を書かず provider も起動しない。上限 model で続ける fallback は無い。`src/cli/review-live.ts:371` `if (!author.ok) throw new Error(author.reason)`)。
4. 候補が 0 件なら `review_author_model_record_missing`。
5. 候補に `model === null` が 1 件でもあれば `review_author_model_record_invalid`。
6. 候補の model の異なり値が 2 種以上なら `review_author_model_record_ambiguous`。同じ model の複数件は 1 件とみなす。範囲内の予約の model が `.json` の model と異なれば、ここで止まる (予約は既存の正常 record で上書きされない)。
7. 残った model を `authorModelDenial(authorFamily, model)` (#2480) に通す。拒否されたら、その reason (`review_author_model_family_mismatch` / `review_author_model_unknown`) で止める。

導出できたときだけ、その model を request の `authorModel` に入れる。`live-dispatch` は導出できなければ request を書かず、provider も起動しない。

#### 3.2.1 回収 (reap) - 機械だけの解決

未解決の予約が crash 等で永続しても導出が永久に止まらないよう、次の回収を行う。回収は **導出の前に `live-dispatch` が** 実行し、また **各 `--execute` の起動前の確保の直前に** 実行する (回収の失敗は委譲・導出を妨げない。失敗した予約は未回収のまま fail-close を保つ)。

- 回収の条件 (すべて機械で判定できる): 未解決 (`.json` も `.abandoned` も `.reaped` も無い) かつ、(`ownerHost` が現在の hostname と違う、または `ownerPid` の process が生きていない) かつ `now >= deadlineAt`。この条件は **子の終了の証拠ではない** (`timeout` は親が強制するので、親が死ねば子は残り得る)。
- 回収の動作: `<recordId>.reaped` を新規作成 (排他) し、`headAtReap` に現在の HEAD を、`reapReason` に `owner_dead_deadline_passed` (終了未確認) を残す。`.reserved` は消さない。
- 効果: 回収は予約を「解決」するが、子の終了を確認していないので **範囲は閉じない**。終了未確認の `.reaped` は §3.2 手順 3a の tombstone として働き、終点 head `T` が記録されるまで、`headAtStart` を祖先 (または同一) に持つ head の導出を `review_author_model_record_unconfirmed` で止める。`T` の記録後は祖先関係だけで範囲が閉じ、範囲内では通常の候補になる。

**保証と限界 (停止性の言い直し)**: (1) 親が生きている間は `deadlineAt` までに `.json` か失敗か `.abandoned` に至る。(2) 親が死んだ予約は `deadlineAt` の後の回収で `.reaped` (終了未確認) になる。(3) 同一 host で OS が再起動すれば、次の導出が終点 head `T` を 1 回だけ記録し (人の手順は要らない)、`T` の先の head (再起動後の commit) は通常の導出に戻る。`T` と同一・`T` の祖先で `headAtStart` 以降の head は予約が候補のまま残り、別 model の record と同居すれば `ambiguous` で止まる (孤児の子が author した可能性が残るので正しい結果で、不具合ではない)。(4) 保証するのは **誤った model を返さないこと** (主性質) だけである。別 host が親・再起動なし・起動時刻不明の予約は `unconfirmed` が続く。

**既知の限界 (解かない)**: (a) どの ref からも到達できない commit (削除済み branch の commit など。到達による検出の対象外) と、子が worktree に残した未 commit の変更を、後から別の人が commit した head は、`T` の先の head として範囲外になり、孤児の子の作業が別 model の record に帰属し得る。(b) rebase / cherry-pick / squash で SHA が変わると祖先関係が切れる (通常の record と同じ限界)。(c) 時計が `startedAt` と起動の間に戻されると、再起動の判定が誤る (起動が `startedAt` より後に見えない場合は記録せず fail-close、進んで見える場合は誤って記録し得る)。

### 3.3 申告値の扱い

`review live-dispatch --author-model <model>` は任意の照合値になる。

- 不在なら record からの導出だけで進む。
- 指定があり導出値と一致すれば進む。
- 指定があり導出値と違えば `review_author_model_record_mismatch` で拒否する。request は書かない。

§3.3 の「不在は `review_author_model_required`」は、本書により「記録が無い」(`review_author_model_record_missing`) に置き換える。`review_author_model_required` は、consume 側で旧 request (`authorModel` を持たない) を拒否する reason として残す (`live-review-author-model.md` §3.4)。

### 3.4 既知の制約

record は委譲の終了時点の HEAD (`headAtStart` / `headAtEnd`) で照合する。委譲の後に commit したとき、commit 後の exact head には record が一致せず、導出は `review_author_model_record_missing` で止まる。これは fail-close であり、誤った model で進むことはない。commit をまたぐ照合 (祖先関係による照合) は、本書の範囲外とし、必要なら別の決定で扱う。ただし未解決の予約の範囲 (§3.2 手順 3) は候補を **増やす** 方向にだけ祖先関係を使う (除外は「予約の真の祖先」だけで、不明は範囲内)。これは fail-close を弱めない。

## 4. 不変条件

1. author model は委譲の record (確定した `.json`、または確定していない予約の model) からのみ導く。固定値・仮定値・reviewer の record からは導かない。
2. 記録が無い・曖昧・壊れている・null は、すべて止める (fail-close)。
3. 申告値と導出値が違えば拒否する。
4. record を書けない見込みのとき (起動前の確保に失敗) は委譲を実行しない。実行後に確定へ失敗したとき (E1)、親が crash したとき (E2) は、予約が残り、その model は開始 HEAD に関係なく候補になる。同じ family で別 model の record と同居すれば `ambiguous` で止まる。
5. **主性質**: 子プロセスを起動して `.json` に至らなかった同じ provider の run (`reviewLane` false) が、exactHead の commit を author し得るとき、導出はその run の model と異なる model を返さない (E1〜E6 すべて)。範囲外にできるのは、予約より前の commit (予約の真の祖先) だけ。終了未確認の回収は範囲を閉じず、tombstone として止める (手順 3a)。
6. 未解決の予約は有限時間で回収されるが (§3.2.1)、親の消失と期限だけの回収は子の終了を確認していないので終了未確認の tombstone になり、終点 head の記録 (同一 host の再起動を確認した最初の導出が 1 回だけ行う、§3.2 手順 3a) までは範囲の head の導出が止まる。記録後は祖先関係だけで範囲が閉じる。保証するのは誤った model を返さないことで、範囲内の `ambiguous` は正しい結果である (§3.2.1)。

## 5. 単体契約 (unit contract)

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `writeDelegationRecord` | `--execute` の実行結果、routing の model、HEAD 2 点 | 起動前に `.reserved` (model・deadline・owner を含む) を確保し、終了時に temp 経由で exact keys の 1 件を新規公開する。既存は上書きしない。確保に失敗したら起動しない。確定に失敗したら `.json` を残さず非 0。起動に至らなかった予約には `.abandoned` を残す。dead で期限を過ぎた予約は終了未確認の `.reaped` にする (範囲は閉じず tombstone になる) | model 不明は `null` |
| `deriveAuthorModel` | repoRoot、authorFamily、exactHead | 1 種類の model、または §3.2 の reason | reviewer の record を候補に入れない。範囲内の未解決の予約は開始 HEAD を問わず候補になり、別 model なら `ambiguous` |
| `live-dispatch` の author model | 申告値の有無、導出結果 | 導出値を request に入れる。不一致は拒否 | 申告だけで進まない |

## 6. 実装順序 (別 PR)

1. L7 `CANDIDATE-U-AMREC-*` を引用する Red test。
2. `src/team/delegation-record.ts` (新規。write と derive)、`src/cli/delegation.ts` の write の配線、`src/cli/review-live.ts` の derive の配線。
