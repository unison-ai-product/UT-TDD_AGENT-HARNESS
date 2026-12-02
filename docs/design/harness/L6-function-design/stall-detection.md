---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_stall_detection
pair_artifact: docs/test-design/harness/L7-stall-detection-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-11-30
issue: 2073
---

> **L6 contract marker**: `detectStalls(input: StallInput, nowMs: number) => StallItem[]` は unit-test-granularity contract である。置き場は `src/handover/stall-detection.ts` (純粋関数。fs / network / 時計を読まない。実装済み)、`src/handover/stall-load.ts` (port を受け取る取得・キャッシュ・表示の組み立て)、`src/handover/stall-inputs.ts` (GitHub の取得と変換) である。oracle は `docs/test-design/harness/L7-stall-detection-test-design.md` の候補 ID `CANDIDATE-U-STALL-001`〜 が固定する。

# 滞留の検出 — 関数設計 (issue #2073、親 #530、UTV4-FR-083 / UTV4-AC-099)

## 1. 目的と範囲

2026-11-30 の実測で、止まりが 4 種あった (報告の取りこぼし 30 分、review 依頼の漏れ 2 件、返事の漏れ 1 件、head の不一致の見落とし 1 件)。いずれもエージェントの記憶に頼っていた。本書は、GitHub の状態と記録だけから「止まっているもの」を決定的に導き、担当 lane と経過時間つきの一覧にする関数の契約を定める。

範囲は UTV4-FR-083 の対象 (a)〜(e) の 5 種の検出と、その表示 (session の開始と `ut-tdd roadmap next`) の入力である。FR-082 (`roadmap next` の選定) の規則、FR-084 (自動修正)、FR-064 (CI 分割) には触れない。`roadmap next` は本書の `detectStalls` の出力を表示するだけで、検出の規則を持たない。

**範囲外 (黙って落とさず明記する)**: 非 PASS verdict (FLAG) の後に新しい head が出ないまま止まる状態は FR-083 の (a)〜(e) に含まれないため、本書では検出しない。必要なら FR-083 の改訂として別 Issue で扱う。AC-099 も対象にしない。

## 2. 既存の仕組みとの関係 (2026-11-30、`61ccf501a` の実測)

| 既存 | 場所 | 本書での扱い |
| --- | --- | --- |
| review の dispatch 状態と SLA (verdict 60 分) | `src/feedback/review-dispatch.ts` の `analyzeReviewDispatch`、`DEFAULT_REVIEW_DISPATCH_SLA` | 60 分はこの定数を参照する (新しい定数を作らない)。`ReviewRequest` / `ReviewReceipt` (head 付き) を入力の型として再利用する |
| 反対側の review 提供者 | `src/feedback/live-review-projection.ts` の `oppositeReviewProvider` | (a) の担当 lane の導出に使う |
| 未 claim の inbox の警告 (15 分) | `src/runtime/claude-memory-wake.ts` の `CLAUDE_INBOX_BACKLOG_WARN_AGE_MS` | 配送の滞留 (inbox) で、本書の検出とは別物。二重表示せず、一覧も別 (`inbox:` 行) のまま |
| merge 後の手順違反の検出 | `src/feedback/post-merge-backstop.ts` | merge 済みの PR が対象。本書は未 merge の滞留だけを対象にし、重ならない |
| session の開始の digest | `src/handover/session-start-digest.ts` の `renderSessionStartDigest` | 本書の `formatStallLines` の出力を 1 節として足す (Green の配線) |
| lane への依頼と督促の規則 | `docs/governance/operating-rules-delegation-routing.md` §lane 間の依頼 | 「30 分ごとに督促」は文章だけで実装が無い (実測: `src/` に実装なし)。本書が最初の機械可読の形になる |

lane への依頼の機械可読な形はこれまで存在しない。依頼の正本の置き場は §lane 間の依頼 のとおり PR / Issue のコメントなので、本書は同じコメントに 1 行の印を足すだけにする (新しいチャネルを作らない)。

## 3. 入力

`StallInput` は GitHub と repo の記録だけを持つ (エージェントの記憶・ローカルの memory は入力にしない)。

| 項目 | 内容 |
| --- | --- |
| `prs[]` | `number`、`state` (`OPEN` / `MERGED` / `CLOSED`)、`isDraft`、`headSha`、`headChangedAt` (head が現在の SHA に変わったことを GitHub が記録した時刻。§4 の注)、`readyAt` (最新の ready_for_review 時刻。無ければ `createdAt`)、`mergeable` (`MERGEABLE` / `CONFLICTING` / `UNKNOWN`)、`labels[]`、`requiredChecks` (`{ headSha, allSuccess, completedAt }`)、`comments[]` |
| `reviewRequests[]` | `ReviewRequest` (`pr`、`exactHead`、`authorFamily`、`requestedAt`) |
| `reviewReceipts[]` | `ReviewReceipt` (`pr`、`head`、`kind`、`verdict`、`at`) |
| `issues[]` | `number`、`state`、`comments[]` (lane への依頼の対象。PR と同じ形) |
| `comments[]` の要素 | `author`、`createdAt` (編集時刻ではない)、`body` |
| `thresholds` | §4 の 4 つの値 (`headMismatchMin`、`mergeWaitMin`、`readyNoRequestMin`、`laneRequestMin`)。省略時は既定値。`reviewUnansweredMin` は受け付けず、`DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes` に従う |

## 4. 種別としきい値 (数値で固定)

経過は `nowMs - startedAt` の ms で比較する。**出す条件は 経過 >= しきい値** (ちょうどの値で出す。1 ms でも満たなければ出さない)。表示の `elapsedMin` は経過を分に切り捨てた整数とする。

| 種別 (`kind`) | FR-083 | AC-099 | 条件 (すべて満たす) | 起点 `startedAt` | しきい値 | 担当 lane |
| --- | --- | --- | --- | --- | --- | --- |
| `head-mismatch` | (c) | (b) | PR が OPEN。**古い head** 宛ての review 依頼か verdict があり、**現在の head** 宛ての依頼が無い | `headChangedAt` | **0 分** (検出した時点で出す) | 依頼元の lane (`authorFamily`) |
| `review-unanswered` | (a) | (a) | PR が OPEN。現在の head 宛ての review 依頼があり、**有効な verdict の受領**が無い (ack / in_review の受領は解消にならない。有効の条件は §4 の注) | 依頼の `requestedAt` | **60 分** (`DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes` を参照) | 反対側の review 提供者 (`oppositeReviewProvider(authorFamily)`) |
| `merge-waiting` | (d) | (c) | PR が OPEN、draft でない、`mergeable` が `CONFLICTING` でない、`do-not-merge` ラベルが無い。**現在の head** の closing review の verdict が `PASS` で、**有効な受領** (下の注と同じ条件。現 head・現 revision の依頼に対する、別 family・依頼以後の `PASS`) であること。現在の head の required check が全部成功 | `max(verdict の at, requiredChecks.completedAt)` | **30 分** | `control` |
| `ready-no-request` | (e) | (d) | PR が OPEN、draft でない。**どの head 宛てにも** review 依頼が 1 件も無い | `readyAt` | **15 分** | PR の `lane:<name>` ラベル。無ければ `unassigned` (一覧には出す) |
| `lane-unanswered` | (b) | (e)(f)(g) | OPEN の PR / Issue のコメントに、依頼の印があり、その後に宛先 lane の返事の印が無い | 依頼コメントの `createdAt` | **30 分** | 依頼の印の宛先 lane |

しきい値の根拠 (既存の契約から導く。新しい発明をしない):

- 60 分: `DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes` (既存の SLA そのもの)。
- 30 分 (`merge-waiting`、`lane-unanswered`): §lane 間の依頼 の「30 分ごとに督促」の間隔。この規則自体が仮の値 (#1465 で決める) なので、**この 2 つは仮の値**であり、名前付きの定数 (`STALL_MERGE_WAIT_MIN`、`STALL_LANE_REQUEST_MIN`) として注入できるようにする。#1465 が値を変えたら本書の表を改訂する。
- 15 分 (`ready-no-request`): `CLAUDE_INBOX_BACKLOG_WARN_AGE_MS` (未 claim の警告) と同じ 15 分。依頼を出すだけの作業の猶予として十分に短い。
- 0 分 (`head-mismatch`): 依頼した head と違う head の PR は、その review が無効であり猶予を置く理由が無い。ただし FLAG の是正で push した直後は、現 head への再依頼を出すまで出続ける (それが期待する動作)。

注 (有効な verdict の受領): `review-unanswered` を解消する受領と、`merge-waiting` の `PASS` に使える受領は、`src/feedback/review-dispatch.ts` の受領条件 (`analyzeReviewDispatch`) と同じにする。すなわち 受領の `memoryId`・`pr`・`head`・`reviewRevision` が依頼と一致し、`reviewerFamily` が依頼の `authorFamily` と別で、`at` が依頼の `requestedAt` 以後で、`kind = verdict`。PR と head だけで対応づけない (同じ head の旧 revision の PASS で、新 revision の依頼を消さない)。実装は検出の規則を複製せず、この判定を再利用する。

注 (`headChangedAt`): head が変わってからの経過を測るため、起点は **commit の committedDate ではなく**、PR の timeline に記録された head の更新イベント (commit の追加、force push) の `createdAt` のうち現在の head に対応する最新のものとする。取得できないときは `data_incomplete` とする (committedDate で代用しない)。前日に作った commit を 10 分前に push した場合の経過は 10 分である。

注 (境界の違い): 本書の `review-unanswered` は経過 **>=** 60 分で出す。`review-dispatch.ts` の SLA 違反 (`breaches`) は経過 **>** 60 分で、ちょうど 60 分では違反にならない。これは意図した違いである。本書の一覧は「しきい値に達した」を示す表示で、SLA 違反の判定ではない。実装は `breaches` を流用せず、`DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes` の値だけを共有する。

AC-099 の (f) (依頼を出し、しきい値に満たないまま置く) は、**30 分未満の `lane-unanswered`** で判定する。

## 5. 優先と重なり (同じ PR で重なったとき)

1. `head-mismatch` が出る PR には、`review-unanswered` と `merge-waiting` を出さない (古い head の依頼・verdict で鳴らさない)。
2. `review-unanswered` と `merge-waiting` は、PR の**現在の head**に対する**現行の依頼** (下の注) と、その依頼に対する有効な受領・check だけで判定する。古い head の PASS で `merge-waiting` を出さない。

注 (現行の依頼): 現在の head 宛ての依頼が複数あるとき (同じ head への再依頼で `reviewRevision` が増えた場合)、**`requestedAt` が最も遅い依頼 1 件だけ**を現行とする (同時刻なら `reviewRevision` の辞書順で大きい方、それも同じなら `memoryId` の辞書順で大きい方)。それより前の同 head の依頼は失効 (superseded) とし、`review-unanswered` にも `merge-waiting` にも使わない。旧依頼の有効な `PASS` も現行の依頼の受領ではないので、`merge-waiting` の根拠にしない。これにより同じ PR・同じ head で `review-unanswered` と `merge-waiting` が同時に出ることはない。
3. `ready-no-request` は、依頼が一度も無い PR だけに出す。一度でも依頼があれば `head-mismatch` / `review-unanswered` の領分である。
4. `lane-unanswered` は PR / Issue ごとに独立で、ほかの種別と重なっても出す。

## 6. lane への依頼と返事の印 (`lane-unanswered` の入力)

コメント本文の**行全体**が次の形に一致する行だけを印として読む。

```
lane-request: to=<lane>
lane-reply: from=<lane>
```

- `<lane>` は `[a-z][a-z0-9-]*`。行頭が `>` の引用行と、code fence の中の行は読まない (返信が依頼行を引用して幽霊の依頼を作るのを防ぐ)。
- 時刻は `createdAt` を使い、編集は無視する。
- `lane-reply: from=X` は、**それより前の** X 宛ての依頼をすべて解消する (同じ lane 宛ての依頼が複数あっても 1 つの返事で足りる)。返事の `createdAt` が依頼より後でなければ解消にならない。別の lane の返事は解消にならない。
- closed / merged の PR と closed の Issue は対象外。
- この印の置き場は §lane 間の依頼 に 1 行足す (Green の PR で足す。本書では規則文書を改訂しない)。

## 7. 出力

```ts
interface StallItem {
  kind: "head-mismatch" | "review-unanswered" | "merge-waiting" | "lane-unanswered" | "ready-no-request";
  subject: { type: "pr" | "issue"; number: number };
  lane: string;            // "codex" | "claude" | "control" | "unassigned" | 宛先 lane
  startedAt: string;       // ISO
  elapsedMin: number;      // 切り捨ての整数
  thresholdMin: number;
  status: "stalled" | "data_incomplete";
}
```

- 並び順は 種別の順 (表の `head-mismatch`、`review-unanswered`、`merge-waiting`、`lane-unanswered`、`ready-no-request`) → `elapsedMin` の降順 → `subject.number` の昇順 → `subject.type` (`pr` が先)。同じ入力は同じ順を返す。
- 解消した項目は、次の実行で一覧に出ない (状態を持たず、毎回入力から導く)。
- 起点の時刻が欠けている、または `nowMs` より未来のときは、落とさず `status = "data_incomplete"` で一覧に出す (`elapsedMin` は 0)。

`formatStallLines(items) => string[]` は 1 項目 1 行で、`kind`、対象 (`PR #N` / `Issue #N`)、`lane=<lane>`、`<elapsedMin>m` を含める。session の開始と `roadmap next` は、この関数の出力を表示するだけにする。

## 8. 取得・キャッシュ・表示 (`loadStalls` と `formatStallSection`)

GitHub の取得とキャッシュは、検出の規則 (§4〜§7) と分ける。`src/handover/stall-load.ts` が、取得の手段を **port として受け取る**純粋な組み立て (`loadStalls`、`formatStallSection`) を持つ。`gh` の実行 (取得) は `src/handover/stall-inputs.ts`、GraphQL 応答から入力への変換は `src/handover/stall-snapshot.ts` (§8.2) が持つ。

### 8.1 型と規則

```ts
interface StallGithubSnapshot { prs: StallPr[]; issues: StallIssue[] }
interface StallCache { fetchedAt: string; github: StallGithubSnapshot }   // 入力のスナップショットと取得時刻。出力ではない
interface StallLoadPorts {
  fetchGithub: (timeoutMs: number) => StallGithubSnapshot;   // 失敗・打ち切り・不完全な取得 (ページの取りこぼし) は throw する
  readReviewRecords: () => { reviewRequests: ReviewRequest[]; reviewReceipts: ReviewReceipt[] };   // repo の記録。毎回読み、キャッシュしない
  readCache: () => StallCache | undefined;                    // 無い・読めない・形が違うときは undefined
  writeCache: (cache: StallCache) => void;
}
type StallLoadResult =
  | { items: StallItem[]; fetchedAt: string; stale: boolean }
  | { unavailable: true };
loadStalls(ports: StallLoadPorts, nowMs: number) => StallLoadResult
formatStallSection(result: StallLoadResult) => string[]
```

`loadStalls` の規則 (**例外を投げない**。session の開始を止めず、取得の失敗で exit を失敗にしない):

1. **最初に** `ports.readReviewRecords()` を呼ぶ。失敗したら、GitHub の取得にもキャッシュにも進まず `{ unavailable: true }` にする (依頼の記録を空として扱うと、依頼済みの PR が `ready-no-request` に見える)。このとき `fetchGithub` も `writeCache` も呼ばない。古いキャッシュがあっても使わない (記録を読めない状態で古い一覧を出さない)。
2. `ports.fetchGithub(STALL_FETCH_TIMEOUT_MS)` を呼ぶ。`STALL_FETCH_TIMEOUT_MS` は **30 秒** (`GH_COMMAND_TIMEOUT_MS` と同じ値。取得全体の予算)。SessionStart は取得しない (下の §9-3) ので、session を止めないための 10 秒に縮める理由が無く、実測では 3 回の `gh` の呼び出しに 12〜22 秒かかった (2026-12-01)。実際の打ち切りは port の実装の責務で、打ち切ったら throw する。
3. 成功したら、`ports.writeCache({ fetchedAt: <nowMs の ISO>, github })` を呼び (書き込みの失敗は結果に影響させず握りつぶす)、規則 1 で読んだ記録と合わせて `detectStalls` を `nowMs` で呼ぶ。`{ items, fetchedAt: <nowMs の ISO>, stale: false }`。**不完全な取得はキャッシュしない** (`fetchGithub` が throw するので書き込みに到達しない)。
4. 取得が失敗したら `ports.readCache()` を読む。キャッシュが無い、`fetchedAt` が不正、`nowMs - fetchedAt` が `STALL_CACHE_MAX_AGE_MIN` (**180 分**) を**超える**、または `fetchedAt` が `nowMs` より未来のときは `{ unavailable: true }` にする (空の `items` にしない。空は「滞留なし」に見える)。使えるキャッシュは、その `github` に規則 1 で読んだ**今の**記録を合わせ、**今の `nowMs`** で `detectStalls` をかけ直す (経過の分が進む)。`{ items, fetchedAt: <cache の fetchedAt>, stale: true }`。
5. キャッシュするのは GitHub の部分だけ。repo の記録は古いキャッシュと混ぜず、毎回その時点のものを使う。

180 分の根拠: 取得が失敗したままの古い一覧は、新しく出た PR を含まない。session をまたぐ作業の長さ (3 時間) を超えた一覧は「滞留なし」の判断材料にしない。値は仮 (#1465 の確定で見直す) で、名前付き定数 `STALL_CACHE_MAX_AGE_MIN` とする。

`formatStallSection(result)` は session の開始の digest と `roadmap next` が**同じ関数**で表示するための行を返す (表示側に検出の規則を持たない):

- `{ unavailable: true }` は `stalls: unavailable (GitHub を読めない)` の 1 行だけ。
- `items` が空なら `stalls: none` の 1 行。滞留 0 を表すのは、取得できた (`unavailable` でない) ときだけ。
- `items` があれば `formatStallLines(items)` の行をそのまま並べる。
- `stale = true` のときは、先頭に `stalls: stale snapshot (fetchedAt=<ISO>)` の 1 行を足す (空の `items` のときも)。

### 8.2 GitHub の取得と変換 (取得は `src/handover/stall-inputs.ts`、変換は `src/handover/stall-snapshot.ts`)

2 つの関数に分ける。**取得** `fetchGithubSnapshot(runners, slug, timing) => StallGithubSnapshot` は、GraphQL と REST の runner (`graphql(query, variables, timeoutMs)`、`rest(path, timeoutMs)`) を呼んで応答を集める。**変換** `toGithubSnapshot(raw) => StallGithubSnapshot` は、集めた応答 (`raw` = PR と Issue の node、push event の一覧、base ref ごとの必須 check 名) を `StallPr` / `StallIssue` にする純粋関数。runner の既定は `gh api` (`ghCommandEnv` を通す) で、全体の予算 (`timing.timeoutMs`) の残りを 1 回ごとの呼び出しに渡す。

取得の規則 (途中までのデータを返さず、不完全なら throw する。不完全なスナップショットを完全として扱わない):

- OPEN の PR 全件: 詳細の fragment を付けた単一の一覧クエリ (`pullRequests(states: OPEN, first: 25, after: $cursor)`) を cursor で最後まで辿る (番号の一覧と詳細の 2 段にしない。呼び出し回数を 30 秒の予算に収めるため。2026-12-01 の実測)。各 PR の接続 (labels、status check の contexts) が 1 ページに収まらないものは不完全として throw。
- コメント (PR・Issue 共通): 最新 100 件を取り、`hasPreviousPage` が真なら `before` cursor で古い方を最後まで辿る (全件を取る)。1 つの対象で 5 ページ (500 件) を超えたら throw (古い未返信の依頼を黙って落とさない)。
- OPEN の Issue: GraphQL の issue search (`repo:<owner>/<name> is:issue is:open "lane-request"`) で、コメントに `lane-request` を含むものだけを取る。全件のコメントを取ると OPEN の Issue 286 件で約 8 秒かかり、予算を食う (2026-12-01 の実測)。search は title・body・comments を検索するので、取得後に §6 の印を parse して絞る (余分な一致は誤検出にならない)。
- ページ数の上限 (PR の一覧・search とも 5 ページ。1 ページは PR の一覧が 25 件、search が 100 件) を超える、または 1 回でも失敗・予算切れなら throw。
- 必須 check 名: PR の base ref ごとに、(a) GraphQL の `baseRef.branchProtectionRule.requiredStatusCheckContexts` と (b) REST の `repos/<owner>/<name>/rules/branches/<base>` の `required_status_checks` の context の**和集合**。
- push event: REST の `repos/<owner>/<name>/events` (PushEvent。最新 100 件ずつ、最大 3 ページ)。

変換の規則:

- `headSha` = PR の現在の head の oid。`state`、`isDraft`、`mergeable`、`labels` (名前の配列)、`createdAt` は応答の値。
- `readyAt` = 最新の `ReadyForReviewEvent` の `createdAt`。無ければ `createdAt`。
- `headChangedAt` = **現在の head の oid に対応づけられる**更新の時刻だけを使う。(a) `afterCommit.oid` が現在の head の `HeadRefForcePushedEvent` の `createdAt`、(b) `payload.head` が現在の head で `payload.ref` が PR の head の branch (`refs/heads/<headRefName>`) の PushEvent の `created_at`。該当が複数あれば遅い方。ただし選んだ更新が、**その branch について分かっているすべての更新** ((a) と (b) の対象外のものも含む、現在以外の head への force push と PushEvent) の中で最新でなければ `null` とする (repository events は 30 秒〜6 時間遅れうる。T-120m に H1 へ force push、T-60m に H2 へ force push、T-10m に H1 へ通常 push で戻した場合に、最後の PushEvent が未反映なら過去の H1 宛てイベントを選んで 120 分と誤表示するのを防ぐ。遅延を取り切れる証拠は無いので、最新と確認できない更新は採用せず `data_incomplete` にする)。該当が無ければ `null` (§4 の注のとおり `data_incomplete` にし、`committedDate`・`updatedAt`・check suite の作成時刻で代用しない。check suite は SHA 単位で、別の branch への push と共有されうるため、現在の head の更新と対応づけられない)。
- `requiredChecks` = 必須 check 名の集合 (上の取得の和集合) を基準にする。応答の check (`CheckRun.name`、`StatusContext.context`) のうち、その名前に一致するものを必須の check として見る。`headSha` は**応答の commit の oid** (現在の head と異なれば、§4 のとおり `merge-waiting` の根拠にならない)。`allSuccess` は、必須の名前の集合が 1 件以上あり、**そのすべて**に一致する check が応答にあって成功 (`CheckRun` の conclusion が `SUCCESS`、`StatusContext` の state が `SUCCESS`) のとき真。1 件でも未報告 (応答に無い) ・未完了・失敗なら偽。必須の名前の集合が空 (読めない・設定が無い) なら偽。`completedAt` は一致した必須 check の完了時刻 (`CheckRun.completedAt`、`StatusContext.createdAt`) の最大で、1 件でも時刻が無ければ `null`。同じ名前の check が複数あれば、最も遅い完了のものを使う。
- `comments` は取得した全件 (`author.login`、`createdAt`、`body`。古い順)。
- Issue は OPEN のものだけを `StallIssue` にする。search で絞るため、`lane-request` を含まない Issue は `issues` に入らない (印が無いので `lane-unanswered` の対象にもならない)。

repo の記録 (`readReviewRecords`) は、`.ut-tdd/review/requests/*.json` と `.ut-tdd/review/receipts/*.json` を読む (`post-merge-backstop.ts` の `readJsonFiles` と同じ置き場。ファイルが無ければ空、JSON が壊れていれば throw)。

## 9. 実装の配線 (Green 側。契約の範囲外のものは触れない)

1. `src/handover/stall-detection.ts` (純粋関数、`formatStallLines`)。実装済み (#2109)。
2. `src/handover/stall-load.ts` (`loadStalls`、`formatStallSection`。§8.1) と `src/handover/stall-inputs.ts` (`gh` の取得、port の組み立て。§8.2) と `src/handover/stall-snapshot.ts` (応答から入力への純粋な変換 `toGithubSnapshot`。§8.2。ファイルの行数ゲートのため取得と分ける)。
3. `renderSessionStartDigest` の `[1/4 runtime-signals]` に、post-merge backstop の行の次に `formatStallSection` の行を足す。`selectSessionStartDigest` は `stalls` (注入した結果) を入力で受け取り、無ければ (`:memory:` の DB と `externalObservationsStatus === "not_checked"` を除き) `stallLoader(repoRoot, nowMs)` を 1 回呼ぶ (post-merge backstop と同じ形。`stallLoader` の既定は `loadStalls` を実 port で呼ぶ関数で、test が差し替えられる入力にする)。優先は 注入した `stalls` > `not_checked` / `:memory:` (取得しない) > `stallLoader`。`not_checked` のときは `  stalls: not checked` の 1 行を、`EXTERNAL_OBSERVATIONS_NOT_CHECKED` の末尾に足す。SessionStart の実経路 (`src/cli.ts`) は CANDIDATE-U-SSOBS-001 (SessionStart は GitHub を呼ばない) のため常に `not_checked` を渡し、`stalls: not checked` と表示する (滞留の検出で SessionStart に GitHub 取得を持ち込まない)。取得して表示するのは、明示的に `loadStalls` を呼ぶ側である。`roadmap next` (FR-082) は同じ `loadStalls` と `formatStallSection` を呼ぶ (FR-082 の Green の範囲)。
4. §lane 間の依頼 (`docs/governance/operating-rules-delegation-routing.md`) に、§6 の印の 1 行を足す。
5. `docs/governance/candidates/v4-roadmap/trace/AC_COVERAGE.md` の AC-099 行の「状態」は、他の行と同じく受入の実行まで「未実行」のまま据え置く (017 (a) は #1465、019 (b) は FR-082 が未了で、AC-099 の受入は未完了)。

## 10. 未決事項 (本書では決めない)

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | `lane:<name>` ラベルの付与率 (低いと `ready-no-request` の担当が `unassigned` ばかりになる) | 実装の前に実測する。`unassigned` でも一覧には出すので検出は損なわれない |
| Q2 | 30 分 2 つの仮の値 (#1465 で確定) | 名前付き定数で注入可能。確定したら表を改訂する |
| Q3 | FLAG 後に新 head が出ない状態 | §1 の範囲外。FR-083 の改訂が必要なら別 Issue |
| Q4 | 180 分の `STALL_CACHE_MAX_AGE_MIN`。push event (REST の events) は直近 300 件・90 日までしか遡れない | 実測で見直す。遡れない PR、events が未反映で最新と確認できない PR の `headChangedAt` は `null` で `data_incomplete` として一覧に出る (検出は損なわれず、経過だけが分からない) |
| Q5 | issue search の索引の遅れ。投稿直後のコメントが検索に出るまでの時間は保証されない | 遅れた分は一覧への出現が遅れる (PR は search を使わず全件取得するので影響しない)。Issue で取りこぼしが実測されたら、PR と同じ全件取得に戻す |
