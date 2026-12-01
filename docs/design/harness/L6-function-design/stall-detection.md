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

> **L6 contract marker**: `detectStalls(input: StallInput, nowMs: number) => StallItem[]` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/handover/stall-detection.ts` (純粋関数。fs / network / 時計を読まない) と `src/handover/stall-inputs.ts` (GitHub の取得とキャッシュ) を想定する。oracle は `docs/test-design/harness/L7-stall-detection-test-design.md` の候補 ID `CANDIDATE-U-STALL-001`〜 が固定する。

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

## 8. 取得と古い結果

- GitHub からの取得は 10 秒 (`POST_MERGE_COMMAND_TIMEOUT_MS`) で打ち切る。session の開始を止めない。
- キャッシュするのは**入力のスナップショット**と取得時刻であり、出力ではない。古い結果は、キャッシュした入力に**今の `nowMs`** で `detectStalls` をかけ直して出す (経過の分が進む)。
- 戻り値は `{ items, fetchedAt, stale }` か `{ unavailable: true }`。キャッシュが一度も無く取得できないときは**空の一覧にせず** `unavailable` を返す (空は「滞留なし」に見える)。表示は `stalls: unavailable (GitHub を読めない)` の 1 行。
- 取得の失敗は exit を失敗にしない。

## 9. 実装の配線 (Green 側。契約の範囲外のものは触れない)

1. `src/handover/stall-detection.ts` (純粋関数、`formatStallLines`)。
2. `src/handover/stall-inputs.ts` (`gh` の取得、キャッシュ、timeout)。
3. `renderSessionStartDigest` に 1 節を足す。`roadmap next` (FR-082) は同じ `formatStallLines` を呼ぶ。
4. §lane 間の依頼 に印の 1 行を足す。
5. `docs/governance/candidates/v4-roadmap/trace/AC_COVERAGE.md` の AC-099 行を、実装の PR で更新する。

## 10. 未決事項 (本書では決めない)

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | `lane:<name>` ラベルの付与率 (低いと `ready-no-request` の担当が `unassigned` ばかりになる) | 実装の前に実測する。`unassigned` でも一覧には出すので検出は損なわれない |
| Q2 | 30 分 2 つの仮の値 (#1465 で確定) | 名前付き定数で注入可能。確定したら表を改訂する |
| Q3 | FLAG 後に新 head が出ない状態 | §1 の範囲外。FR-083 の改訂が必要なら別 Issue |
