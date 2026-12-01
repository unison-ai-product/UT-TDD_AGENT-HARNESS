---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_roadmap_next
pair_artifact: docs/test-design/harness/L7-roadmap-next-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
issue: 2082
---

> **L6 contract marker**: `selectNext(input: RoadmapNextInput) => Selection` (純粋関数)、`buildReport(selection, envelope: Envelope) => RoadmapNextResult`、`renderRoadmapNext(result, format) => { stdout: string; stderr: string[] }`、`exitCodeOf(result) => 0 | 1 | 2` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/roadmap/next.ts` (純粋関数。fs / network / 時計を読まない)、`src/roadmap/next-inputs.ts` (GitHub の取得とキャッシュ)、CLI は `src/cli/roadmap.ts`。oracle は `docs/test-design/harness/L7-roadmap-next-test-design.md` の候補 ID `CANDIDATE-U-RMNEXT-001`〜 が固定する。

# 次の作業の選定 — 関数設計 (issue #2082、親 #530、UTV4-FR-082 / UTV4-AC-098)

## 1. 目的と範囲

UTV4-FR-082: `ut-tdd roadmap next --lane <lane>` は、その lane が次にやる 1 件と理由を、決まった規則で出す。着手できる条件と並べ順を固定し、LLM の判断を使わない。本書は、その規則を GitHub の状態の fixture だけで判定できる関数の契約にする。

実測 (origin/main `bcd3eaf2f`、2026-12-01): `src/` に `roadmap` の実装は無い。GitHub (`unison-ai-product/UT-TDD_AGENT-HARNESS`) について次を確かめた。

- Issue に **優先度を持つラベルは無い** (ラベル一覧に `P0` / `priority:*` は無い)。`lane:claude` / `lane:codex` / `lane:pack` / `lane:staged` はあるが、本書は lane を Issue のラベルから取らない (§2)。
- GraphQL は `Issue.parent`、`Issue.subIssuesSummary`、`Issue.blockedBy` (依存)、`Issue.assignees`、`Issue.labels`、`Issue.createdAt` を返す。REST の `issues/N/dependencies/blocked_by` と `issues/N/sub_issues` も使える。
- PR の `closingIssuesReferences` は `Refs #N` を拾わない (#2016 は本文に `Refs` を持つが `closingIssuesReferences` は空)。契約 PR は `Refs` を使うので、PR と Issue の結び付けは本文の解析も要る (§6)。

範囲外 (別担当・別 Issue。重なる部分は参照だけで二重に定義しない): 二重着手の検査は UTV4-FR-005 の検査 (§3 のポート)。ロードマップの正本の schema と読み込みは UTV4-FR-081 (別 Issue)。滞留の検出は UTV4-FR-083 (`docs/design/harness/L6-function-design/stall-detection.md`、#2073)。派生一覧の再生成 (FR-080) と自動修正 (FR-084) には触れない。作業の自動分解と自動の起票は行わない。

## 2. 決定

| 論点 | 決定 | 根拠 |
|---|---|---|
| 候補にする単位 | open で、sub-issue を持たない (`subIssuesSummary.total = 0`) Issue (葉)。sub-issue を持つ Issue は容器で、候補にしない | `github-issue-hierarchy.md` §2。親の完了は子の完了で決まり、親そのものは着手の単位でない |
| lane の決め方 | Issue の lane は、その Issue が属する工程 (stage) の lane。Issue の祖先 (自分を含む) のうち、工程の `parentIssue` に一致する最初のものを工程とする (§4)。Issue ごとの lane ラベルは使わない | FR-081 は「個々の Issue の割り当ては sub-issue の親子から導く (二重に書かない)」。lane の二重管理を避ける |
| 優先度の取得元 | Issue のラベル `priority:P0`〜`priority:P3` (完全一致、大文字小文字を区別)。複数あれば番号の小さい方。無い、または規則に合わないものは `none` で最後に並べる | 実測のとおり既存のラベルが無い。ラベルは Green で作る (§8)。AC-098 の P0〜P2 を表せる最小の形 |
| 依存の取得元 | GitHub の Issue の依存 (`blockedBy`)。ブロッカーが 1 件でも open なら未解消 | 実測のとおり API がある。本文の文章からは読まない |
| 入口の条件 | 工程の `entry` (FR-081 の正本の項目) を、ポート `entryStatus` が `met` / `unmet` / `unknown` で返す。`unknown` は `unmet` と同じく候補にしない (fail-close) | 条件の評価 (検査の ID やコマンドの実行) は FR-081 の責務。本書は結果の 3 値だけを受ける |
| 着手済み | 二重着手の検査 (FR-005) をポート `startStatus` として呼び、`free` 以外は候補にしない。本書は assignee も PR の結び付けも読まない | AC-098 (h)。FR-005 の検査を再実装しない |
| 並べ順 | 優先度 (P0 が先、`none` が最後) → 作成時刻の古い順 → Issue 番号の小さい順。この 3 キーだけ。同じ入力は同じ結果 | FR-082 の本文。番号の昇順が最後の tie-break |
| 判断に使うもの | 上の規則だけ。LLM・advisor・agent・乱数・現在時刻を選定に使わない | FR-082 / BR-051 |
| GitHub を読めないとき | 取得時刻つきの古い結果を出し、exit は成功 (§8)。キャッシュも無いときは `unavailable` と明示し、これも exit は成功 (空の結果にしない)。session の開始を止めない | FR-082 / AC-098 (e) |

## 3. 入力 (ポート)

```ts
interface RoadmapNextInput {
  lane: string;                                  // [a-z][a-z0-9-]*
  issues: IssueSnapshot[];                       // open の Issue と、blockedBy と open の PR の参照 (§6) に現れる Issue (state は問わない)
  stages: StageView[];                           // FR-081 の正本の読み出し
  entryStatus: Record<string, "met" | "unmet" | "unknown">;   // key = stage id
  startStatus: Record<number, "free" | "claimed" | "in-progress" | "unknown">; // key = Issue 番号。FR-005 の検査の結果
  prs: PrSnapshot[];                             // open の PR
  unplannedPrFailAfter: string | null;           // ISO。null は警告だけ
  exemptLabels: string[];                        // 予定外の検査の対象外にするラベル
  nowMs: number;                                 // unplannedPrFailAfter との比較だけに使う
}
// 取得の包み (選定の入力ではない)。buildReport が結果に足す
interface Envelope { fetchedAt: string; stale: boolean; stalls: string[] | null; } // stalls = FR-083 の formatStallLines の出力。取得できなければ null
interface IssueSnapshot {
  number: number; state: "OPEN" | "CLOSED"; createdAt: string;
  labels: string[]; ancestors: number[];         // 親、祖父母、…の番号 (近い順、最大 3 段)
  subIssueTotal: number; blockedBy: { number: number; state: "OPEN" | "CLOSED" }[];
  blockedByComplete: boolean;                    // blockedBy を全件取得できたか。false (ページが残った) は未解消と同じに扱う。fixture の既定は true
}
interface StageView { id: string; parentIssue: number; lane: string; entry: string[]; exit: string[]; }
interface PrSnapshot { number: number; isDraft: boolean; labels: string[]; body: string; closingIssues: number[]; }
```

- `StageView` は FR-081 の読み込みが返す正本の写しである。FR-081 の契約は別 Issue で、本書は **本書が使う項目 (`id`、`parentIssue`、`lane`、`entry`、`exit`) だけ**を前提にする。FR-081 の契約が凍結されたときに項目が違っていれば、本書を改訂する (§10 Q1)。
- `startStatus` は FR-005 の検査の出力である。本書は `claimed` と `in-progress` の意味を定めない (`claimed` は Issue の self-assign、FR-005)。`in-progress` は FR-005 の検査が「着手済みの PR がある」を返すときの値で、FR-005 側が未対応なら `unknown` を返し、本書は候補にしない (§10 Q2)。
- `entryStatus` に key が無い stage は `unknown`、`startStatus` に key が無い Issue は `unknown` として扱う。
- `issues` の順序、`labels` の順序、object の key 順は結果に影響しない。
- `selectNext` は `Selection` (`lane`、`outcome` の `selected` / `none`、`selected`、`candidates`、`excluded`、`orphans`、`unplannedPrs`) だけを返す純粋関数で、`source` と `stalls` を作らない。`buildReport` が `Envelope` を足して §5 の `RoadmapNextResult` にする。`unavailable` は取得の層が `buildReport` を呼ばずに作る (選定する入力が無い)。期間の判定 (`unplannedPrFailAfter` と `nowMs`) は `selectNext` が `Selection.unplannedFail: boolean` として返し、`buildReport` が **そのまま `RoadmapNextResult.unplannedFail` に写す** (§5)。`renderRoadmapNext` は `unplannedFail` かつ stale でないときだけ `fail:`、それ以外は `warning:` を出し、`exitCodeOf` は `unplannedFail && !source.stale` のとき 1 を返す。結果の外の情報 (`nowMs` など) で出力と終了コードを決めない。

## 4. 選定 (`selectNext`)

open の Issue ごとに、次の順で最初に当てはまる除外の理由を 1 つだけ記録し、どれにも当たらない Issue が候補である。

| 順 | 除外の理由 (`reason`) | 条件 |
|---|---|---|
| 1 | `closed` | `state = CLOSED` (blockedBy のために取得した closed の Issue。結果には載せない) |
| 2 | `container` | `subIssueTotal > 0` (`orphans` の判定は別、下の注) |
| 3 | `orphan:no-parent` | `ancestors` が空で、自分も工程の `parentIssue` でない |
| 4 | `orphan:stage-unresolved` | 自分と `ancestors` のどれも、工程の `parentIssue` に一致しない |
| 5 | `orphan:stage-no-exit` / `orphan:stage-no-lane` | 属する工程の `exit` が空、または `lane` が空 |
| 6 | `created-invalid` | `Date.parse(createdAt)` が NaN |
| 7 | `other-lane` | 属する工程の `lane` が `input.lane` と違う |
| 8 | `dependency-unresolved` | `blockedBy` に `state = OPEN` が 1 件でもある、または `blockedByComplete = false` |
| 9 | `entry-unmet` / `entry-unknown` | 工程の `entryStatus` が `unmet` / `unknown` |
| 10 | `claimed` / `in-progress` / `start-unknown` | `startStatus` が `claimed` / `in-progress` / `unknown` |

- 工程の決め方: 自分、親、祖父母、…の順に見て、`parentIssue` が一致する最初の工程。`ancestors` に自分と同じ番号が現れる (循環) と `orphan:stage-unresolved` とする。複数の工程が同じ `parentIssue` を持つ入力は FR-081 の静的な検査が落とす前提で、本書では `id` の辞書順で最初のものを使う。
- **`orphans` は除外の判定とは別に、open の Issue すべて (容器を含む) について、順 3〜5 の条件だけで決める** (FR-082 の「親・出口・担当の無い Issue を一覧で出す」は葉に限らない)。したがって、子を持つのに親も工程も無い Issue は、`excluded` には `container` として、`orphans` には `orphan:no-parent` などとして両方に載る。`orphans` は lane に依らず、どの lane の実行でも同じ。`excluded` には `closed` 以外の全除外 (`other-lane` を含む) が、順 1〜10 で最初に当たった理由 1 つで載る。`candidates` と `excluded` は互いに素。
- 優先度: `priority:P<k>` (k = 0..3) のうち最小の k を `rank = k`、無ければ `rank = 4` (`none`)。`priority:P9` のような規則外のラベルは無視する。
- 並べ替え: `(rank, Date.parse(createdAt), number)` の昇順。`createdAt` は時刻 (ms) で比べ、文字列では比べない。
- 選ぶのは先頭の 1 件。**理由 (`decidedBy`)** は、先頭と 2 番目を比べて最初に違ったキー (`priority` / `createdAt` / `number`)。候補が 1 件なら `only-candidate`、`runnerUp` は 2 番目の番号 (無ければ null)。候補が 0 件なら選ばない (`ready なし`)。

## 5. 出力

```ts
interface RoadmapNextResult {
  schema_version: "roadmap-next.v1";
  outcome: "selected" | "none" | "unavailable";
  lane: string;
  selected: { number: number; stage: string; priority: "P0" | "P1" | "P2" | "P3" | "none";
              createdAt: string; candidateCount: number;
              decidedBy: "only-candidate" | "priority" | "createdAt" | "number"; runnerUp: number | null } | null;
  candidates: number[];                          // 並べ順
  excluded: { number: number; reason: string }[];   // 番号の昇順
  orphans: { number: number; reason: string }[];    // 番号の昇順
  unplannedPrs: number[];                        // 昇順
  unplannedFail: boolean;                        // 期間の後で unplannedPrs が非空 (stale でも true になりうる。終了コードは stale を見る)
  stalls: string[] | null;                       // FR-083 の formatStallLines の出力。取得できなければ null
  source: { fetchedAt: string; stale: boolean };
}
```

標準出力は **選定の結果だけ**とする (警告と一覧は標準エラー、§6)。

| 状態 | 標準出力 (text) |
|---|---|
| `selected` | 1 行: `next: #<n> lane=<lane> stage=<stage> priority=<P0..P3 または none> created=<createdAt> candidates=<k> decided-by=<key> runner-up=<#m または none>` |
| `none` | 1 行: `ready なし → control へ依頼` (Issue 番号を含まない。固定の文字列) |
| `unavailable` | 1 行: `roadmap: unavailable (GitHub を読めず、取得済みの結果も無い)` (終了コードは 0。空の結果と区別できる専用の文言) |
| 古い結果 | `selected` / `none` の行の後に 1 行 `stale: fetchedAt=<ISO>` を足す (`unavailable` には足さない) |

`--json` は `RoadmapNextResult` を 1 つの JSON として標準出力へ出す (key の順は型の宣言順、配列は上記の順)。同じ入力は同じバイト列になる。

## 6. 予定外の PR と一覧

**予定外の PR**: open の PR (draft を含む) のうち、`exemptLabels` のどれも持たず、工程に繋がる Issue を 1 件も参照しないもの。

- 参照する Issue = `closingIssues` と、本文の行 (code fence の中と `>` の引用行は読まない) のうち `^\s*(Closes|Fixes|Resolves|Refs)\b[:\s]*((#\d+[\s,]*)+)$` (大文字小文字を区別しない) に一致する行の `#N` (複数可)。
- 工程に繋がる = 参照する Issue のどれかが `issues` にあり (state は問わない。closed でもよい)、その Issue か祖先が工程の `parentIssue` に一致する (§4 の工程の決め方)。取得の層は、open の PR が参照する Issue を **state を問わず** 取得して `issues` に含める。`issues` に無い番号 (存在しない Issue) だけが、繋がらない参照になる。
- 結果は `unplannedPrs` に番号で載せ、標準エラーに `warning: unplanned-pr #<n>` を出す。`unplannedPrFailAfter` が非 null で `nowMs >= Date.parse(unplannedPrFailAfter)` のとき (移行の期間の後) は、標準エラーを `fail: unplanned-pr #<n>` にし、終了コードを 1 にする。null のときは警告だけで、終了コードは変わらない。古い結果 (stale) のときは、期間の後でも警告だけで終了コードを変えない (古い PR の一覧で session を落とさない)。
- 既定の `exemptLabels` は `dependencies`、`github_actions` (dependabot の PR。実測のラベル一覧にある)。

**一覧 (標準エラー)**: `orphans` は `warning: orphan #<n> <reason>`。滞留は FR-083 の `formatStallLines(items)` の出力をそのまま 1 項目 1 行で出す (検出の規則は本書に持たない)。滞留を取得できないときは、FR-083 (stall-detection §8) と同じ `stalls: unavailable (GitHub を読めない)` の 1 行。標準エラーの行は、昇順の番号と上の固定の形だけで、同じ入力は同じ行になる。

## 7. 終了コード

| 順 | 条件 | 終了コード |
|---|---|---|
| 1 | 引数の誤り。**構文の検証** (`--lane` が無い、複数ある、形が `[a-z][a-z0-9-]*` でない) は取得の前に行い、誤りなら取得せず終了する。**意味の検証** (lane が、実際に使う `stages` のどの工程にも無い) は、`stages` を得た後に行う: 取得に成功したときは取得した `stages`、取得に失敗してキャッシュを使うときはキャッシュの `stages`、どちらも無い (`unavailable`) ときは検証できないので行わない | 2 (標準エラーに使い方と、検証に使った `stages` の既知の lane の一覧) |
| 2 | 予定外の PR が期間の後で、stale でない | 1 |
| 3 | 上のどれでもない (選定した、`ready なし`、古い結果を出した、`unavailable`) | 0 |

GitHub を読めない状態 (古い結果も `unavailable` も) は成功で、AC-098 (e) と一致する。session の開始は、この command の終了コードと所要 (10 秒) に依らず続行する。

## 8. 取得、キャッシュ、古い結果 (`next-inputs.ts`)

- 取得は GraphQL で open の Issue と PR をページングし、open の PR が参照する Issue (state を問わない) と blockedBy の Issue を追加で取得して 1 回の取得にまとめる (Issue は `parent{number parent{number parent{number}}}`、`subIssuesSummary{total}`、`blockedBy(first: 50){nodes{number state}}`、`labels`、`createdAt`。`pageInfo.hasNextPage` が true の Issue は `blockedByComplete = false` として入力に載せる。純粋関数は 50 件の件数を知らず、`blockedByComplete` だけで未解消と同じに扱う)。全体で 10 秒 (`POST_MERGE_COMMAND_TIMEOUT_MS` と同じ値) で打ち切る。途中の失敗で部分的な結果を使わない。
- 成功した取得は、`RoadmapNextInput` から **`lane` と `nowMs` を除いた全体** (**`stages` を含む**。`issues`、`stages`、`entryStatus`、`startStatus`、`prs`、`unplannedPrFailAfter`、`exemptLabels`) と `stalls` を含む `Envelope` の値と取得時刻を、`schema_version` つきで `.ut-tdd/state/roadmap-snapshot.json` に原子的に書く (出力ではなく入力を保存する。滞留の検出 §8 と同じ)。失敗したら、このキャッシュだけから (**現行の `stages` は読まずに**)、**今回要求された `lane` と現在の `nowMs` を与えて** `selectNext` を走らせ、`source.stale = true` と取得時刻を出す。工程の定義が取得後に変わっていても、古い結果は取得時点の工程で一意に再生される。キャッシュの `stages` に要求された lane が無いときは引数の誤り (§7 の順 1、終了コード 2、既知の lane はキャッシュの `stages` から出す) とする。キャッシュが読めない・破損・`schema_version` 不一致のときは、キャッシュが無いものとして扱う。lane は lane ごとのキャッシュに分けず、1 つのキャッシュを lane 違いで再生してよい。
- キャッシュが一度も無く取得もできないときは、空の結果にせず `unavailable` を返す (空は `ready なし` に見えるため)。
- Green で作るもの: ラベル `priority:P0`〜`priority:P3` (GitHub のラベルの追加。書き込み権限の変更ではない)。

## 9. 不変条件

- Pre: `lane` は検証済み。入力は §3 の型。
- Post: `candidates` に出る Issue は、open、葉、工程に属し、lane が一致し、依存が解消済みで、入口の条件が `met` で、`startStatus` が `free` である。選ぶのは `candidates` の先頭の 1 件。open の `issues` の各番号は `candidates` か `excluded` のどちらか一方に必ず現れる。同じ入力から同じバイト列。純粋関数は I/O・時計・乱数・LLM を呼ばない。`startStatus` で決まる着手済みの判定を、assignee や PR の結び付けから選定の側で作り直さない。

## 10. 未決 (本書では決めない)

| ID | 内容 | 扱い |
|---|---|---|
| Q1 | FR-081 の正本の項目名 (`StageView` が本書の仮定と違う場合) | FR-081 の契約が merge されたら、本書の §3 を合わせて改訂する (参照するだけで二重に定義しない) |
| Q2 | FR-005 の検査が `in-progress` (着手済みの PR) を返すか | 返さないなら FR-005 側の実装 Issue で足す。本書は `unknown` を候補にしないので、足りない間は選定が保守的になるだけで、誤って選ぶことはない |
| Q3 | `unplannedPrFailAfter` の日付 | 移行の期間の長さは control が決める。Green の実装は値を注入で受け、既定は `null` (警告だけ) |
| Q6 | `stall-detection.md` (#2075) は起草中で、この文書の作成時点の origin/main にはまだ無い。本書は FR-083 の `formatStallLines` と、取得不能時の文言 `stalls: unavailable (GitHub を読めない)` (#2075 の §8) を参照する | #2075 の merge 後に文言を再確認し、違えば合わせる。違いがあっても本書の選定には影響しない |
| Q5 | FR-081 / FR-005 / FR-083 の実ポートの接続 | 実装の完了条件に入れる (L7 §6)。fake の合格だけで FR-082 の実装 Issue を close しない |
| Q4 | この repo は assignee が 1 つの GitHub account を共有する (FR-005 の claim の運用) | FR-005 の運用の問題で、本書の範囲外。`startStatus` が正しく返れば本書は動く |

## 11. 根拠

`UTV4-FR-082`、`UTV4-AC-098`、`UTV4-BR-051`、`UTV4-FR-005` (二重着手)、`UTV4-FR-004` (Issue が正本)、`UTV4-FR-081` (工程と lane の導出)、`UTV4-FR-083` と `docs/design/harness/L6-function-design/stall-detection.md` (滞留と `formatStallLines`)、`docs/governance/github-issue-hierarchy.md` §2、`src/feedback/post-merge-backstop.ts` の `POST_MERGE_COMMAND_TIMEOUT_MS`。
