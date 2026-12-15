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

> **L6 contract marker**: `writeDelegationRecord(input) => DelegationRecord`、`deriveAuthorModel(input) => Outcome<string>` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は、委譲の実行が残す audit record から author model を機械的に導く規則を凍結する。oracle は `docs/test-design/harness/L7-author-model-delegation-record-test-design.md` の `CANDIDATE-U-AMREC-001`〜`023` が固定する。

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

`deriveAuthorModel({ repoRoot, authorFamily, exactHead })` は次の順で判定する。導出は read-only で、file を書かない。

1. `.ut-tdd/delegation/records/` の全 file (`.json` / `.reserved` / `.abandoned` / `.reaped`。`.tmp` は読まない) を読む。1 件でも JSON 不正・schema 不一致・exact keys 不一致なら `review_author_model_record_invalid` で止める (読めない file を無視して進めない)。
2. **未解決の予約**: `.reserved` のうち、同じ `recordId` の `.json` も `.abandoned` も無いもの。**開始 HEAD は照合の鍵にしない** (委譲中に HEAD が動いても、確定が失敗しても、予約は残り続ける)。
3. 候補 = (i) `.json` の record のうち `provider === authorFamily` かつ `reviewLane === false` かつ (`headAtStart === exactHead` または `headAtEnd === exactHead`) のもの。(ii) 未解決の予約のうち `provider === authorFamily` かつ `reviewLane === false` かつ **範囲内** のもの (model は予約の `model`)。reviewer の run は候補に入れない。予約の範囲内の判定: `headAtStart` が非 null で `exactHead` がその **真の祖先** (git `merge-base --is-ancestor` で判定) なら範囲外 (予約より前の commit であり、その run は author でない)。回収済み (`.reaped`) の予約でも範囲は `headAtReap` で閉じない (子の終了を確認していないので、回収後の commit も author し得る。手順 3a)。**範囲の向き**: 範囲外にするのは「`exactHead` が `headAtStart` の真の祖先」のときだけで、`exactHead` が `headAtStart` と同一・子孫・無関係な系統・不明のときは範囲内 (予約は候補のまま)。**解除済みの tombstone** (手順 3a の解除 (a)) だけは、さらに `exactHead` の commit 時刻 (committer time、注入 port) が OS の起動時刻より **後** なら範囲外とする (再起動後の commit は、停止済みの子が author していない)。起動時刻以前・時刻が不明なら範囲内のまま (候補として残るので、別 model の `.json` と同居すれば手順 6 の `ambiguous`)。再起動の前に子が commit していた head も、model を失わず誤帰属もしない (候補のまま)。git の判定が失敗・不明なときは範囲内とする (fail-close)。
3a. **終了未確認の回収 (tombstone)**: `.reaped` (`reapReason: owner_dead_deadline_passed`) が付いた予約で、同じ `recordId` の `.json` が無いもののうち、`provider === authorFamily` かつ `reviewLane === false` かつ **`headAtStart` が `exactHead` の祖先または同一 (= `exactHead` が `headAtStart` の子孫または同一)、または `null`** (git の判定が失敗・不明なときも該当。`exactHead` が無関係な系統の head なら該当しない) のものが 1 件でもあれば、author model は不明であり `review_author_model_record_unconfirmed` で止める。他の候補 (別 model の正常な `.json` を含む) があっても止める。ただし次の **解除条件** を満たす tombstone は止めない。`.json` が確定した予約 (子が正常に終えた) は tombstone ではない。
   - **解除 (a) 同一 host で再起動済み**: `ownerHost` が現在の hostname と等しく、OS の起動時刻 (`now - uptime`) が予約の `startedAt` より安全マージン (既定 5 分) 以上後なら、予約の時点で存在した process はすべて消えているので子の停止が確認でき、その tombstone は 3a の拒否 (`review_author_model_record_unconfirmed`) の対象から外れる。外れた予約は **候補として残り**、範囲は手順 3 の解除済みの規則 (commit 時刻が起動時刻より後なら範囲外) で閉じる。したがって再起動前の commit の head は `unconfirmed` ではなく手順 6 の結果 (別 model の record と同居なら `ambiguous`、同じ model や候補が予約だけなら予約の model) になり、再起動後の commit の head は予約を含まない通常の導出になる。起動時刻は注入可能な port (boot time) から取り、取れない・不明なら解除しない (fail-close)。
   - **解除 (b) は置かない**: 予約は子が動いた directory を記録していない (exact keys は `recordId, provider, reviewLane, model, headAtStart, startedAt, deadlineAt, ownerPid, ownerHost` のみ)。解除のためだけに key を足さない。
   - `ownerHost` が現在の hostname と違う tombstone には (a) が使えず (別 host の再起動では子の停止を確認できない)、拒否が続く。別 host が親の予約は、同じ repository を複数 host から使う稀な場合に限り、`headAtStart` の子孫の head で拒否が残るが、誤った model を返すよりは安全側であり許容する。`headAtStart` の子孫でない系統の head には 3a の拒否は及ばないが、予約は手順 3 の候補のままなので、別 model の record と同居すれば `ambiguous` になる (予約の範囲の判定は手順 3 のとおり保守的で、本書は変えない)。
   この拒否は **安全側の拒否であり、解除条件を満たすまで自動では進まない**。
4. 候補が 0 件なら `review_author_model_record_missing`。
5. 候補に `model === null` が 1 件でもあれば `review_author_model_record_invalid`。
6. 候補の model の異なり値が 2 種以上なら `review_author_model_record_ambiguous`。同じ model の複数件は 1 件とみなす。範囲内の予約の model が `.json` の model と異なれば、ここで止まる (予約は既存の正常 record で上書きされない)。
7. 残った model を `authorModelDenial(authorFamily, model)` (#2480) に通す。拒否されたら、その reason (`review_author_model_family_mismatch` / `review_author_model_unknown`) で止める。

導出できたときだけ、その model を request の `authorModel` に入れる。`live-dispatch` は導出できなければ request を書かず、provider も起動しない。

#### 3.2.1 回収 (reap) - 機械だけの解決

未解決の予約が crash 等で永続しても導出が永久に止まらないよう、次の回収を行う。回収は **導出の前に `live-dispatch` が** 実行し、また **各 `--execute` の起動前の確保の直前に** 実行する (回収の失敗は委譲・導出を妨げない。失敗した予約は未回収のまま fail-close を保つ)。

- 回収の条件 (すべて機械で判定できる): 未解決 (`.json` も `.abandoned` も `.reaped` も無い) かつ、(`ownerHost` が現在の hostname と違う、または `ownerPid` の process が生きていない) かつ `now >= deadlineAt`。この条件は **子の終了の証拠ではない** (`timeout` は親が強制するので、親が死ねば子は残り得る)。
- 回収の動作: `<recordId>.reaped` を新規作成 (排他) し、`headAtReap` に現在の HEAD を、`reapReason` に `owner_dead_deadline_passed` (終了未確認) を残す。`.reserved` は消さない。
- 効果: 回収は予約を「解決」するが、子の終了を確認していないので **範囲は閉じない**。終了未確認の `.reaped` は §3.2 手順 3a の tombstone として働き、`headAtStart` を祖先 (または同一) に持つ head の導出を `review_author_model_record_unconfirmed` で止める。回収済みの予約は候補にも残る (model を失わない)。

**保証と限界 (停止性の言い直し)**: (1) 親が生きている間は `deadlineAt` までに `.json` か失敗か `.abandoned` に至る。(2) 親が死んだ予約は `deadlineAt` の後の回収で `.reaped` (終了未確認) になる。(3) 保証するのは **誤った model を返さないこと** (主性質) と、予約が回収の前後とも導出を fail-close に保つことだけである。tombstone の範囲 (`headAtStart` の子孫の head) は、**同一 host で OS が再起動すれば解除条件 (a) で自動的に緩む** (人の手順は要らない)。緩むのは、再起動後の commit の head (予約を含まない通常の導出) と、再起動前の commit の head (予約が候補のまま残る手順 6 の結果) である。再起動前の commit の head は、別 model の record と同居すれば `ambiguous` のままで、孤児の子が author した可能性を残す。別 host が親の予約は解除されない。この拒否は、親の kill / crash (E2) という稀な経路で、孤児の子が author し得る範囲を安全側に閉じたものであり、`headAtStart` の子孫でない系統の head では `unconfirmed` は起きない。範囲の head が再び通常の導出になるのは、(a) を満たしたうえで再起動後に commit された head だけである (再起動が起きない間は拒否が続く)。回収をしない実装 (呼び出し前の導出単体) も fail-close のままである。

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
6. 未解決の予約は有限時間で回収されるが (§3.2.1)、親の消失と期限だけの回収は子の終了を確認していないので終了未確認の tombstone になり、範囲の head の導出は止まり続ける。保証するのは誤った model を返さないことで、自動復旧ではない (§3.2.1)。

## 5. 単体契約 (unit contract)

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `writeDelegationRecord` | `--execute` の実行結果、routing の model、HEAD 2 点 | 起動前に `.reserved` (model・deadline・owner を含む) を確保し、終了時に temp 経由で exact keys の 1 件を新規公開する。既存は上書きしない。確保に失敗したら起動しない。確定に失敗したら `.json` を残さず非 0。起動に至らなかった予約には `.abandoned` を残す。dead で期限を過ぎた予約は終了未確認の `.reaped` にする (範囲は閉じず tombstone になる) | model 不明は `null` |
| `deriveAuthorModel` | repoRoot、authorFamily、exactHead | 1 種類の model、または §3.2 の reason | reviewer の record を候補に入れない。範囲内の未解決の予約は開始 HEAD を問わず候補になり、別 model なら `ambiguous` |
| `live-dispatch` の author model | 申告値の有無、導出結果 | 導出値を request に入れる。不一致は拒否 | 申告だけで進まない |

## 6. 実装順序 (別 PR)

1. L7 `CANDIDATE-U-AMREC-*` を引用する Red test。
2. `src/team/delegation-record.ts` (新規。write と derive)、`src/cli/delegation.ts` の write の配線、`src/cli/review-live.ts` の derive の配線。
