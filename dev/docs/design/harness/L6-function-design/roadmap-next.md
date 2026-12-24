---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_roadmap_next
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-roadmap-next-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
updated: 2026-12-16
issue: 2082
---

> **L6 contract marker**: `selectNext(input: RoadmapNextInput) => Selection` (純粋関数)、`buildReport(selection, envelope: Envelope) => RoadmapNextResult`、`renderRoadmapNext(result, format) => { stdout: string; stderr: string[] }`、`exitCodeOf(result) => 0 | 1 | 2 | 3`、`evaluateStageEntry(stage, deps) => "met" | "unmet" | "unknown"` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。取得の層の `parseRoadmapSnapshot`、`loadRoadmapNext`、`createRoadmapNextPorts` (§8.1、§8.2) と、FR-005 の検査の `deriveStartStatus(facts: StartFacts)` (§8.3) も同じ粒度の契約である (#2125、#2097 の補足)。置き場は `src/roadmap/next.ts` (純粋関数。fs / network / 時計を読まない)、`src/roadmap/next-inputs.ts` (GitHub の取得とキャッシュ)、CLI は `src/cli/roadmap.ts`。oracle は `dev/docs/test-design/harness/L7-unit/L7-roadmap-next-test-design.md` の候補 ID `CANDIDATE-U-RMNEXT-001`〜 が固定する。

# 次の作業の選定 — 関数設計 (issue #2082、親 #530、UTV4-FR-082 / UTV4-AC-098)

## 1. 目的と範囲

UTV4-FR-082: `ut-tdd roadmap next --lane <lane>` は、その lane が次にやる 1 件と理由を、決まった規則で出す。着手できる条件と並べ順を固定し、LLM の判断を使わない。本書は、その規則を GitHub の状態の fixture だけで判定できる関数の契約にする。

実測 (origin/main `bcd3eaf2f`、2026-12-01): `src/` に `roadmap` の実装は無い。GitHub (`unison-ai-product/UT-TDD_AGENT-HARNESS`) について次を確かめた。

- Issue に **優先度を持つラベルは無い** (ラベル一覧に `P0` / `priority:*` は無い)。`lane:claude` / `lane:codex` / `lane:pack` / `lane:staged` はあるが、本書は lane を Issue のラベル `lane:<l>` から読む (§2。`lane:pack` / `lane:staged` は lane の値でないので無視する)。
- GraphQL は `Issue.parent`、`Issue.subIssuesSummary`、`Issue.blockedBy` (依存)、`Issue.assignees`、`Issue.labels`、`Issue.createdAt` を返す。REST の `issues/N/dependencies/blocked_by` と `issues/N/sub_issues` も使える。
- PR の `closingIssuesReferences` は `Refs #N` を拾わない (#2016 は本文に `Refs` を持つが `closingIssuesReferences` は空)。契約 PR は `Refs` を使うので、PR と Issue の結び付けは本文の解析も要る (§6)。

範囲外 (別担当・別 Issue。重なる部分は参照だけで二重に定義しない): 二重着手の検査は UTV4-FR-005 の検査 (§3 のポート)。ロードマップの正本の schema と読み込みは UTV4-FR-081 (`dev/docs/design/harness/L6-function-design/roadmap-canonical.md`、#2084、merge 済み。本書は **その §3 の `Roadmap` / `Stage` / `Condition` の型、`loadRoadmap`、`deriveStageMembers` を参照するだけ**で、型を再定義しない)。滞留の検出は UTV4-FR-083 (`dev/docs/design/harness/L6-function-design/stall-detection.md`、#2073)。派生一覧の再生成 (FR-080) と自動修正 (FR-084) には触れない。作業の自動分解と自動の起票は行わない。

## 2. 決定

| 論点 | 決定 | 根拠 |
|---|---|---|
| 候補にする単位 | open で、sub-issue を持たない (`subIssuesSummary.total = 0`) Issue (葉)。sub-issue を持つ Issue は容器で、候補にしない | `github-issue-hierarchy.md` §2。親の完了は子の完了で決まり、親そのものは着手の単位でない |
| 工程の決め方 | Issue が属する工程は、FR-081 の `deriveStageMembers` が返す各工程の `parent_issue` の子孫 (その工程の `parent_issue` 自身を含む)。本書は sub-issue をたどる処理を持たない | FR-081 §3 / §6。工程への割り当てを二重に導かない |
| lane の決め方 | Issue の lane は **Issue のラベル** `lane:<l>` (`<l>` は `control` / `claude` / `codex`) から読む。有効なラベルがちょうど 1 つのときだけ lane を持つ。工程の `lane` は、本書の選定には使わない | FR-081 §3「個々の Issue の lane は Issue のラベルから読み、本 file には書かない」。`lane:pack` / `lane:staged` は既存のラベルだが lane の値ではないので無視する (実測のラベル一覧) |
| 優先度の取得元 | Issue のラベル `priority:P0`〜`priority:P3` (完全一致、大文字小文字を区別)。複数あれば番号の小さい方。無い、または規則に合わないものは `none` で最後に並べる | 実測のとおり既存のラベルが無い。ラベルは Green で作る (§8)。AC-098 の P0〜P2 を表せる最小の形 |
| 依存の取得元 | GitHub の Issue の依存 (`blockedBy`)。ブロッカーが 1 件でも open なら未解消 | 実測のとおり API がある。本文の文章からは読まない |
| 入口の条件 | 工程の入口の評価は **本書が契約する** (§4.1 の `evaluateStageEntry`)。結果は `met` / `unmet` / `unknown` の 3 値で、`unknown` は `unmet` と同じく候補にしない (fail-close)。選定の純粋関数は結果の 3 値だけを受ける | FR-081 §6「入口の条件の評価は FR-082 の契約が持つ」。FR-081 は条件の形だけを定める |
| 親の無い Issue の取得元 | 取得の層が、**repo の open の Issue すべて**を GraphQL で取得する (§8)。工程に属さない open の Issue が「親・担当の無い Issue」の一覧の対象 | FR-081 §7「一覧は正本の子孫ではない Issue も対象にするため、FR-082 が別の Issue の取得元を持つ」 |
| 着手済み | 二重着手の検査 (FR-005) をポート `startStatus` として呼び、`free` 以外は候補にしない。本書は assignee も PR の結び付けも読まない | AC-098 (h)。FR-005 の検査を再実装しない |
| 並べ順 | 優先度 (P0 が先、`none` が最後) → 作成時刻の古い順 → Issue 番号の小さい順。この 3 キーだけ。同じ入力は同じ結果 | FR-082 の本文。番号の昇順が最後の tie-break |
| 判断に使うもの | 上の規則だけ。LLM・advisor・agent・乱数・現在時刻を選定に使わない | FR-082 / BR-051 |
| GitHub を読めないとき | 取得時刻つきの古い結果を出し、exit は成功 (§8)。キャッシュも無いときは `unavailable` と明示し、これも exit は成功 (空の結果にしない)。session の開始を止めない | FR-082 / AC-098 (e) |

## 3. 入力 (ポート)

```ts
interface RoadmapNextInput {
  lane: string;                                  // [a-z][a-z0-9-]*
  issues: IssueSnapshot[];                       // repo の open の Issue すべてと、blockedBy と open の PR の参照 (§6) に現れる Issue (state は問わない)
  roadmap: Roadmap;                              // FR-081 §3 の型。`loadRoadmap` が返した `ok` の値
  members: StageMembers;                         // FR-081 の `deriveStageMembers(roadmap, source)` の結果 (工程 id → 子孫の Issue と状態)
  entryStatus: Record<string, "met" | "unmet" | "unknown">;   // key = Stage.id。`evaluateStageEntry` の結果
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
  labels: string[]; parent: number | null;       // 直接の親 (無ければ null)
  subIssueTotal: number; blockedBy: { number: number; state: "OPEN" | "CLOSED" }[];
  blockedByComplete: boolean;                    // blockedBy を全件取得できたか。false (ページが残った) は未解消と同じに扱う。fixture の既定は true
}
interface PrSnapshot { number: number; isDraft: boolean; labels: string[]; body: string; closingIssues: number[]; }
```

- `Roadmap` は FR-081 (roadmap-canonical §3) の型 (`schema_version: "ut-tdd.roadmap/v1"`、`stages: Stage[]`。`Stage` = `id`、`title`、`parent_issue`、`lane`、`depends_on`、`entry: Condition[]`、`exit: Condition[]`、`Condition` = `oracle` か `command`) をそのまま使い、本書は項目を足さない (2026-12-16 の改訂で FR-081 が任意の `start_after` を足した。FR-081 §3.4)。`StageMembers` は `deriveStageMembers` の戻り値で、工程 id から子孫の Issue 番号を引けるものとして読む (正確な形は FR-081 の実装に従う。§10 Q1)。本書が使うのは `id`、`parent_issue`、`depends_on`、`start_after`、`entry` と、`members` だけである。
- `startStatus` は FR-005 の検査の出力である。`claimed` / `in-progress` / `free` / `unknown` の導出は **§8.3 が定める** (#2097)。選定 (`selectNext`) は値を読むだけで、assignee も PR の結び付けも読まない。
- `entryStatus` に key が無い工程は `unknown`、`startStatus` に key が無い Issue は `unknown` として扱う。
- `issues` の順序、`labels` の順序、object の key 順は結果に影響しない。
- `selectNext` は `Selection` (`lane`、`outcome` の `selected` / `none`、`selected`、`candidates`、`excluded`、`orphans`、`unplannedPrs`) だけを返す純粋関数で、`source` と `stalls` を作らない。`buildReport` が `Envelope` を足して §5 の `RoadmapNextResult` にする。`unavailable` は取得の層が `buildReport` を呼ばずに作る (選定する入力が無い)。期間の判定 (`unplannedPrFailAfter` と `nowMs`) は `selectNext` が `Selection.unplannedFail: boolean` として返し、`buildReport` が **そのまま `RoadmapNextResult.unplannedFail` に写す** (§5)。`renderRoadmapNext` は `unplannedFail` かつ stale でないときだけ `fail:`、それ以外は `warning:` を出し、`exitCodeOf` は `unplannedFail && !source.stale` のとき 1 を返す。結果の外の情報 (`nowMs` など) で出力と終了コードを決めない。

## 4. 選定 (`selectNext`)

open の Issue ごとに、次の順で最初に当てはまる除外の理由を 1 つだけ記録し、どれにも当たらない Issue が候補である。

| 順 | 除外の理由 (`reason`) | 条件 |
|---|---|---|
| 1 | `closed` | `state = CLOSED` (blockedBy のために取得した closed の Issue。結果には載せない) |
| 2 | `container` | `subIssueTotal > 0` (`orphans` の判定は別、下の注) |
| 3 | `orphan:no-parent` | どの工程にも属さず (`members` に無く、どの工程の `parent_issue` でもない)、`parent` が null |
| 4 | `orphan:stage-unresolved` | どの工程にも属さず、`parent` が非 null |
| 5 | `orphan:no-lane` / `orphan:lane-ambiguous` | 有効な `lane:<l>` ラベル (`l` は `control` / `claude` / `codex`) が 0 個 / 2 個以上 (異なる値)。工程に属する Issue にも適用する |
| 6 | `created-invalid` | `Date.parse(createdAt)` が NaN |
| 7 | `other-lane` | Issue の lane (ラベル) が `input.lane` と違う |
| 8 | `draft` | Issue のラベルに `draft` が完全一致で含まれる (`draft` を含むだけのラベルは対象外)。AI が起草した下書きは、人間が `draft` ラベルを外すまで着手させない (AC-046 (b)、UTV4-FR-035) |
| 9 | `dependency-unresolved` | `blockedBy` に `state = OPEN` が 1 件でもある、または `blockedByComplete = false` |
| 10 | `entry-unmet` / `entry-unknown` | 属する工程の `entryStatus` が `unmet` / `unknown` (工程に属さない Issue はここに来ない。順 3〜4 で除外済み) |
| 11 | `claimed` / `in-progress` / `start-unknown` | `startStatus` が `claimed` / `in-progress` / `unknown` |

- 工程の決め方: `members` に載る (または `parent_issue` に一致する) 工程。複数の工程に載る Issue (工程の `parent_issue` が別の工程の子孫にある入れ子) は、`id` の辞書順で最初の工程に属するとする。`parent_issue` の重複は FR-081 の静的な検査が落とす前提。
- **`orphans` は除外の判定とは別に、open の Issue すべて (容器を含む) について、順 3〜5 の条件だけで決める** (FR-082 の「親・出口の条件・担当の無い Issue を一覧で出す」は葉に限らない。出口の条件は FR-081 の検査が全工程に保証するので、Issue 側の欠落は親 (工程) と担当 (lane) の 2 つ)。したがって、子を持つのに親も工程も無い Issue は、`excluded` には `container` として、`orphans` には `orphan:no-parent` などとして両方に載る。`orphans` は lane に依らず、どの lane の実行でも同じ。`excluded` には `closed` 以外の全除外 (`other-lane` を含む) が、順 1〜11 で最初に当たった理由 1 つで載る。`candidates` と `excluded` は互いに素。
- 優先度: `priority:P<k>` (k = 0..3) のうち最小の k を `rank = k`、無ければ `rank = 4` (`none`)。`priority:P9` のような規則外のラベルは無視する。
- 並べ替え: `(rank, Date.parse(createdAt), number)` の昇順。`createdAt` は時刻 (ms) で比べ、文字列では比べない。
- 選ぶのは先頭の 1 件。**理由 (`decidedBy`)** は、先頭と 2 番目を比べて最初に違ったキー (`priority` / `createdAt` / `number`)。候補が 1 件なら `only-candidate`、`runnerUp` は 2 番目の番号 (無ければ null)。候補が 0 件なら選ばない (`ready なし`)。

### 4.1 入口の評価 (`evaluateStageEntry`)

`evaluateStageEntry(stage: Stage, deps: EntryDeps) => "met" | "unmet" | "unknown"` は、`next-inputs.ts` が工程ごとに 1 回呼び、結果を `entryStatus` に入れる (選定の純粋関数の外)。`EntryDeps` = `{ runCommand(argv: string[], timeoutMs: number) => { exit: number } | "timeout" | "error"; oracleVerdict(id: string) => "pass" | "fail" | "none" | "unknown"; parentIssueState(n: number) => "OPEN" | "CLOSED" | "unknown"; stageById(id: string) => Stage | undefined }`。

1. **依存**: 着手条件の先行工程 `stage.start_after ?? stage.depends_on` の各工程について (2026-12-16 改訂、FR-081 §3.4。`start_after` を書かない工程は改訂前と同じく `depends_on` を見る。`start_after: []` は先行工程なし)、その `parent_issue` が `CLOSED` なら満たす。`OPEN` なら `unmet`、`unknown` なら `unknown`。(工程の完了は、その `parent_issue` の close で表す。`github-issue-hierarchy.md` §4「親 Issue は必須子 Issue と親固有 AC が完了するまで close しない」。工程の `exit` の条件は評価しない。重い検査を入口のたびに走らせないため)
2. **自分の入口**: `stage.entry` の各条件を評価する。`command` は **shell を通さず** `argv` のまま実行し、終了コード 0 なら満たす、非 0 なら `unmet`、`timeout` / `error` なら `unknown` (1 件 10 秒。入口の評価の全体で 30 秒を超えたら、残りは `unknown`)。`oracle` は `oracleVerdict(id)` が `pass` なら満たし、`fail` / `none` なら `unmet`、`unknown` なら `unknown`。
3. **合成**: 依存と入口の全条件が満たされれば `met`。1 つでも `unmet` があれば (他に `unknown` があっても) `unmet`。`unmet` が無く `unknown` があれば `unknown`。条件が 1 つも無い (依存なし、入口なし) 工程は `met`。
4. 入口の評価は直接の依存だけを見る (推移的にはたどらない)。入口の評価は着手条件だけを見て、合流条件・完了条件・公開条件 (FR-081 §3.4) は評価しない。`depends_on` と `start_after` の循環は `checkRoadmap` が `RM-CYCLE` で拒否するので、評価関数は循環を検出せず、到達もしない (§8)。`command` の `argv[0]` の制約 (`ut-tdd` / `node` / `npm run`) は FR-081 の検査が保証する。本書は追加で検査しない。実行は read-only の検査でなければならないという規範は、FR-081 の `command` の定義に従う (本書は副作用の有無を判定しない)。
5. `oracleVerdict` の実体 (どこの証跡を読んで `pass` とするか) は FR-081 が定めておらず、本書も v1 では定めない。実装が束縛するまで、すべての `oracle` の入口の条件を `unknown` として返す (fail-close。§10 Q7)。

## 5. 出力

```ts
interface RoadmapNextResult {
  schema_version: "roadmap-next.v1";
  outcome: "selected" | "none" | "unavailable" | "roadmap-invalid";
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
| `roadmap-invalid` | 1 行: `roadmap: invalid (正本を読めない。ut-tdd roadmap check を実行)` (終了コードは 3。GitHub の状態に依らず repo の file の欠陥なので、キャッシュで隠さない) |
| 古い結果 | `selected` / `none` の行の後に 1 行 `stale: fetchedAt=<ISO>` を足す (`unavailable` には足さない) |

`--json` は `RoadmapNextResult` を 1 つの JSON として標準出力へ出す (key の順は型の宣言順、配列は上記の順)。同じ入力は同じバイト列になる。

## 6. 予定外の PR と一覧

**予定外の PR**: open の PR (draft を含む) のうち、`exemptLabels` のどれも持たず、工程に繋がる Issue を 1 件も参照しないもの。

- 参照する Issue = `closingIssues` と、本文の行 (code fence の中と `>` の引用行は読まない) のうち `^\s*(Closes|Fixes|Resolves|Refs)\b[:\s]*((#\d+[\s,]*)+)$` (大文字小文字を区別しない) に一致する行の `#N` (複数可)。
- 工程に繋がる = 参照する Issue のどれかが `issues` にあり (state は問わない。closed でもよい)、`members` に載る (または工程の `parent_issue` に一致する)。取得の層は、open の PR が参照する Issue を **state を問わず** 取得して `issues` に含める。`issues` に無い番号 (存在しない Issue) だけが、繋がらない参照になる。
- 結果は `unplannedPrs` に番号で載せ、標準エラーに `warning: unplanned-pr #<n>` を出す。`unplannedPrFailAfter` が非 null で `nowMs >= Date.parse(unplannedPrFailAfter)` のとき (移行の期間の後) は、標準エラーを `fail: unplanned-pr #<n>` にし、終了コードを 1 にする。null のときは警告だけで、終了コードは変わらない。古い結果 (stale) のときは、期間の後でも警告だけで終了コードを変えない (古い PR の一覧で session を落とさない)。
- 既定の `exemptLabels` は `dependencies`、`github_actions` (dependabot の PR。実測のラベル一覧にある)。

**一覧 (標準エラー)**: `orphans` は `warning: orphan #<n> <reason>`。滞留は FR-083 の `formatStallLines(items)` の出力をそのまま 1 項目 1 行で出す (検出の規則は本書に持たない)。滞留を取得できないときは、FR-083 (stall-detection §8) と同じ `stalls: unavailable (GitHub を読めない)` の 1 行。標準エラーの行は、昇順の番号と上の固定の形だけで、同じ入力は同じ行になる。

## 7. 終了コード

| 順 | 条件 | 終了コード |
|---|---|---|
| 1 | 引数の誤り (`--lane` が無い、複数ある、値が `control` / `claude` / `codex` のどれでもない)。取得の前に行い、誤りなら取得せず終了する。lane の値は FR-081 の `Stage.lane` の列挙と同じ固定の集合で、`stages` や取得結果に依らない | 2 (標準エラーに使い方と、3 つの lane) |
| 2 | `roadmap-invalid` (`loadRoadmap` が `violations` / `unreadable`、または `checkRoadmap` が違反を返す) | 3 |
| 3 | 予定外の PR が期間の後で、stale でない | 1 |
| 4 | 上のどれでもない (選定した、`ready なし`、古い結果を出した、`unavailable`) | 0 |

GitHub を読めない状態 (古い結果も `unavailable` も) は成功で、AC-098 (e) と一致する。session の開始は、この command の終了コードと所要 (10 秒) に依らず続行する。

## 8. 取得、キャッシュ、古い結果 (`next-inputs.ts`)

- 正本は取得より先に `loadRoadmap` で読む (local の file で、GitHub に依らない)。`violations` / `unreadable` なら `roadmap-invalid` で終了する。`ok` のときは続けて `checkRoadmap(roadmap, catalog)` (FR-081 §3.1。`deriveStageMembers` の事前条件は「`loadRoadmap` が成功して `checkRoadmap` が空を返したもの」) を呼び、違反が 1 件でもあれば `roadmap-invalid` で終了する (`catalog` は repo の file だけから組み立て、ネットを触らない。FR-081 §3.3)。どちらの場合もキャッシュを使わず、取得も行わない。`roadmap check` の GitHub 照会 (`verifyParents`) は呼ばない (それは CI の責務)。したがって工程 id の重複、`parent_issue` の重複、`depends_on` の循環などは、選定や入口の評価に到達しない。
- 取得は GraphQL で repo の open の Issue すべて (親の無い Issue の一覧の取得元)、open の PR をページングし、`deriveStageMembers` で `members` を導く (sub-issue の取得は FR-081 の層を使う)。open の Issue のほかに、open の PR が参照する Issue (state を問わない) と blockedBy の Issue を追加で取得して 1 回の取得にまとめる (Issue は `parent{number}`、`subIssuesSummary{total}`、`blockedBy(first: 50){nodes{number state}}`、`labels`、`createdAt`。`pageInfo.hasNextPage` が true の Issue は `blockedByComplete = false` として入力に載せる。純粋関数は 50 件の件数を知らず、`blockedByComplete` だけで未解消と同じに扱う)。全体で 10 秒 (`POST_MERGE_COMMAND_TIMEOUT_MS` と同じ値) で打ち切る。途中の失敗で部分的な結果を使わない。
- 成功した取得は、`RoadmapNextInput` から **`lane` と `nowMs` を除いた全体** (**`roadmap` と `members` を含む**。`issues`、`roadmap`、`members`、`entryStatus`、`startStatus`、`prs`、`unplannedPrFailAfter`、`exemptLabels`) と `stalls` を含む `Envelope` の値と取得時刻を、`schema_version` つきで `.ut-tdd/state/roadmap-snapshot.json` に原子的に書く (出力ではなく入力を保存する。滞留の検出 §8 と同じ)。失敗したら、このキャッシュだけから (**取得時点の `roadmap` を使い、再読込した `roadmap` の内容は使わずに**)、**今回要求された `lane` と現在の `nowMs` を与えて** `selectNext` を走らせ、`source.stale = true` と取得時刻を出す。工程の定義が取得後に変わっていても、古い結果は取得時点の工程で一意に再生される (正本が壊れているかの判定だけは、取得の前に現行の file で行う)。lane は固定の集合なので、キャッシュの内容で lane の検証を変えない。キャッシュが読めない・破損・`schema_version` 不一致のときは、キャッシュが無いものとして扱う。lane は lane ごとのキャッシュに分けず、1 つのキャッシュを lane 違いで再生してよい。
- キャッシュが一度も無く取得もできないときは、空の結果にせず `unavailable` を返す (空は `ready なし` に見えるため)。
- Green で作るもの: ラベル `priority:P0`〜`priority:P3` と `lane:control` (GitHub のラベルの追加。書き込み権限の変更ではない)。

### 8.1 snapshot の形と読み込みの検証 (#2125 の補足)

`.ut-tdd/state/roadmap-snapshot.json` は 1 つの JSON で、key はこの順に 4 つだけ持つ。

```ts
interface RoadmapSnapshot {
  schema_version: "roadmap-snapshot.v1";          // 完全一致。版を上げたら旧版は読まない
  fetchedAt: string;                               // 取得を始めた時刻 (ISO、UTC の `toISOString()`)
  input: {                                         // RoadmapNextInput から lane と nowMs を除いたもの (§3 の型。key はこの順)
    issues: IssueSnapshot[]; roadmap: Roadmap; members: StageMembers;
    entryStatus: Record<string, "met" | "unmet" | "unknown">;
    startStatus: Record<number, "free" | "claimed" | "in-progress" | "unknown">;
    prs: PrSnapshot[]; unplannedPrFailAfter: string | null; exemptLabels: string[];
  };
  stalls: string[] | null;                         // Envelope の stalls (§8.2 の 5)
}
```

- 読み込みでは、次のどれかに当たれば **キャッシュが無いもの**として扱う (§8 の `unavailable` の経路)。JSON として読めない。`schema_version` が `"roadmap-snapshot.v1"` と完全一致しない。`fetchedAt` が `Date.parse` で NaN、または今回の `nowMs` より未来。`stalls` が null でも文字列の配列でもない。`input` の各 field が §3 の型に合わない (`issues` / `prs` の要素の field と型、`roadmap.schema_version = "ut-tdd.roadmap/v1"` と `stages` が配列、`members` の値が整数の配列、`entryStatus` / `startStatus` の値が上の列挙、`unplannedPrFailAfter` が null か文字列、`exemptLabels` が文字列の配列)。検証を通っても `selectNext` が例外を投げる snapshot も、キャッシュが無いものとして扱う。
- 古さの上限は設けない。古い結果には必ず `stale: fetchedAt=<ISO>` を付けるので、読み手が古さを判断できる (FR-083 の 180 分の上限は持ち込まない)。repo 名は保存しない (file は repo の `.ut-tdd/state/` にあり、repo ごとに分かれる)。
- 書き込みは、同じ directory の一意な一時 file (`<path>.<pid>.<乱数>.tmp`) に全体を書いてから rename する。複数の lane を同時に実行しても、書きかけの file を読ませない。書き込みの失敗は、今回の結果と終了コードに影響させない。

### 8.2 取得の層の入口 (`next-inputs.ts`、#2125 の補足)

| 関数 | 契約 |
|---|---|
| `parseRoadmapSnapshot(text) => RoadmapSnapshot \| undefined` | §8.1 の検証 (未来の `fetchedAt` の判定を除く)。純粋関数 |
| `loadRoadmapNext(ports, { lane, nowMs }) => Promise<RoadmapNextResult>` | 例外を投げない。取得に成功すれば snapshot を書き、`selectNext` → `buildReport` (`stale = false`)。失敗すれば snapshot だけから、今回の `lane` と `nowMs` で再選定する (`stale = true`、snapshot の `fetchedAt` と `stalls`)。snapshot も無ければ `unavailableResult`。正本の読み込みと `checkRoadmap` は呼び出し側 (CLI) が取得の前に済ませる (§8 の 1 項目め) |
| `RoadmapNextPorts` | `{ fetchInput(timeoutMs) => Promise<{ input, stalls }>; readSnapshot() => string \| undefined; writeSnapshot(text); clock() }`。`fetchInput` は失敗・途中の失敗・予算の超過で throw し、部分の結果を返さない |
| `createRoadmapNextPorts(repoRoot, roadmap, options)` | 実 port。`options` で `graphql` (GraphQL の 1 回の呼び出し `(query, variables, timeoutMs) => 応答`。FR-083 の `stall-inputs.ts` の `GraphqlRunner` と同じ形)、`clock`、`startCheck` (§8.3。既定は実の `deriveStartStatus`)、`runCommand`、`stallPorts`、`derive` を差し替えられる。**fake の gh は `options.graphql` で注入する**。CLI の黒箱は PATH の fake の `gh` で検査する |

1. **取得**: GraphQL で open の Issue 全件と open の PR 全件をページングする (Issue の `labels` は 50 件、PR の `labels` と `closingIssuesReferences` は 50 件で、残りのページがあれば取得の失敗)。そのあと、open の PR が参照する Issue (§6 の規則)、`blockedBy` の Issue、工程の `parent_issue` を番号指定 (alias の一括 query) で追加し、さらに取得集合の Issue の `parent` を、null か取得済みに届くまで追加する (10 回を超える反復は取得の失敗)。番号指定で存在しない番号 (PR の番号を含む。GraphQL の `NOT_FOUND`) は `issues` に載せない。`NOT_FOUND` 以外の GraphQL の error は取得の失敗。repo は `gh api graphql -F owner={owner} -F name={repo}` の placeholder で、`repoRoot` を cwd にして gh に解決させる (2026-12-04 に実 gh で、placeholder の解決と、`NOT_FOUND` のとき応答の JSON が残り gh が非 0 で終わることを確かめた)。
2. **members** (§10 Q1 の決着): `deriveStageMembers(roadmap, source)` を 1 回呼び、`source` は取得集合から作る (`children(n)` = 取得集合で `parent = n` の Issue の番号の昇順、`state(n)` = 取得集合の状態)。sub-issue の REST の再帰は 10 秒に収まらないので使わない。戻り値 `{ ok, stages: [{ id, members }] }` を `StageMembers` (`Record<工程 id, number[]>`) に写す。`ok = false` または `members = null` は空にせず取得の失敗とする。open の Issue と PR の参照先は祖先の鎖が取得集合に入るので、所属は REST の再帰と同じになる。取得集合に無いのは「参照されない closed の子孫」だけで、`selectNext` は closed を読まず、予定外の PR の判定は参照先だけを見るので、選定は変わらない。snapshot の `members` は選定のための部分集合で、`roadmap status` の open / closed の件数とは一致しない。
3. **entryStatus**: 工程ごとに `evaluateStageEntry` を 1 回呼ぶ。`parentIssueState` は取得集合の状態 (無ければ `unknown`)、`oracleVerdict` は §4.1 の 5 のとおり常に `unknown`。`runCommand` は shell を通さず `argv` のまま起動し、`argv[0] = ut-tdd` は実行中の CLI の入口 (`process.execPath` と `process.argv[1]`) で起動する。timeout は `timeout`、起動できない・signal で終わったものは `error`。入口の評価は 10 秒の取得の予算の外で、§4.1 の 30 秒の予算を使う。
4. **startStatus**: §8.3 の `deriveStartStatus` を、取得集合の open の Issue・open の PR・取得した assignee から 1 回呼ぶ。`startCheck` で差し替えるのは検査の fixture だけで、既定は実の導出である。FR-005 が未接続を表す固定の警告行は持たない (旧 `warning: start-status unbound (FR-005 未接続)` と、全件 `unknown` を返す既定の port は #2097 で廃止する)。
5. **stalls**: FR-083 の `loadStalls` を、取得の予算の残りで打ち切って呼び (`fetchGithub` の timeout を `min(要求, 残り)` にする)、`formatStallLines(items)` を `stalls` にする。FR-083 が `unavailable`、または FR-083 自身のキャッシュの古い結果 (`stale`) を返したら null (古い滞留の行を新しい `fetchedAt` で保存しない)。残りの予算が無ければ null。取得に失敗したときは、live に取り直さず snapshot の `stalls` を再生する。
6. `unplannedPrFailAfter` は §10 Q3 のとおり既定 null、`exemptLabels` は §6 の既定 (`dependencies`、`github_actions`)。
7. `session start` からの呼び出し (L7 `026`) は §8.4 に定める。配線は L7 `027` が Green になった後の同じ PR 系列で行う (§8.4 の順序)。

### 8.3 startStatus の導出 (#2097、L6 §10 Q2 の決着)

FR-005 (2026-11-12 簡素化) の二重着手の防止は Issue の self-assign (claim) である。FR-005 の検査は、claim と、その Issue を扱う open の PR を読む **純粋関数** `deriveStartStatus` として本書が束縛する (置き場は `src/roadmap/next-inputs.ts`。FR-005 の lint / bot の実装には依存しない。2 人目の assign の拒否は FR-005 側の責務で、本書は読むだけ)。

```ts
interface StartFacts {
  open: IssueSnapshot[];                    // open の Issue (取得集合)
  assignees: Record<number, string[]>;      // key = open の Issue 番号。取得できた Issue だけが key を持つ
  prs: PrSnapshot[];                        // open の PR 全件 (draft を含む。§8.2 の 1 の取得集合)
}
deriveStartStatus(facts: StartFacts): Record<number, "free" | "claimed" | "in-progress" | "unknown">;
```

`open` の各 Issue n について、次を上から判定する (最初に当たったものが結果)。

| 順 | 条件 | 値 |
|---|---|---|
| 1 | `assignees` に n の key が無い | `unknown` |
| 2 | `assignees[n]` が 1 件以上 | `claimed` |
| 3 | open の PR (draft を含む) の `referencedIssues(pr)` (§6 の規則。`closingIssues` と本文の `Closes` / `Fixes` / `Resolves` / `Refs` の行) に n が入る PR が 1 件以上 | `in-progress` |
| 4 | 上のどれでもない | `free` |

- **`in-progress` の定義**: open の PR が、`Refs` を含む §6 の参照の規則で n を参照している。PR の draft か否か、PR の作者、ラベルは問わない (draft も着手の証拠。dependabot の `exemptLabels` は予定外の PR の判定だけに使い、ここでは使わない)。closed / merged の PR は取得集合に無いので数えない。n が closed の PR の参照先でも、n 自身が open でなければ対象外。
- **`claimed` と `in-progress` の優先**: assignee があれば PR の有無に依らず `claimed` (順 2 が先)。assignee の有無と PR の有無は独立で、両方があれば `claimed`。
- 返す結果の key は `open` の全件で、`startStatus` の key が欠ける Issue を作らない (欠けたものは `selectNext` が `unknown` と読む。§3)。
- **assignee の取得**: §8.2 の 1 の Issue の query (一覧と番号指定の両方) の field に `assignees(first:1){nodes{login}}` を足す。判定に要るのは「1 件以上」だけなので件数は取らず、ページングの未了は失敗にしない。取得した assignee は `IssueSnapshot` に足さず、取得の層の中の `assignees` (番号 → login の配列) として `StartFacts` に渡すだけにする。**snapshot の形 (§8.1) と `schema_version` は変えない** (snapshot が保存するのは導出後の `startStatus`)。応答に `assignees` の field が無い Issue は `assignees` に key を作らず、順 1 の `unknown` になる (取得の前提が崩れたものを `free` にしない。fail-close)。
- 取得全体の失敗 (途中の失敗・予算の超過) は従来どおり throw で、部分の `startStatus` を作らない。
- `startCheck` の型は `(facts: StartFacts) => Record<number, StartStatus>` (旧 `(issues) => Record`) に変える。既定は `deriveStartStatus`。検査の fixture が全件 `unknown` を返す port を注入することは可能だが、L7 `027` は注入せず既定のまま通す。

### 8.4 取得の層の入口と fake の gh の注入、session start の接続 (#2097)

取得の層の入口の名前は §8.2 のとおり **`loadRoadmapNext(createRoadmapNextPorts(repoRoot, roadmap, options), { lane, nowMs })`** で、内側の取得は `fetchRoadmapNextInput(options, timeoutMs)` (`src/roadmap/next-fetch.ts`) である。新しい入口は足さない。fake の gh は **`options.graphql`** に、query 文字列と variables で応答を返す関数として注入する (`dev/tests/support/roadmap-next-inputs-fake.ts` の `fakeGraphql(repo, calls)`。repo の fixture に Issue の `assignees` (login の配列) を持たせ、応答の `assignees.nodes` に写す。assignees の field が応答に無い fixture は §8.3 の順 1 の検査に使う)。`startCheck` は渡さない (実の `deriveStartStatus` を使うため)。実の FR-081 は、temp directory に fixture の `dev/docs/governance/roadmap.json` を書き、`loadRoadmap(ROADMAP_RELATIVE_PATH, { readText })` で読んだ `roadmap` を `createRoadmapNextPorts` に渡す。`deriveStageMembers` は `options.derive` を渡さず既定 (実) を使い、入口の command は `runCommand` を渡さず既定の `createEntryCommandRunner` (実。`argv = ["node","-e","process.exit(1)"]` が `unmet`) を使う。

**session start の接続 (L7 `026`)**: `ut-tdd session start` (`runSessionStartSideEffects`、`src/cli.ts`) は、人間向けの digest を出す経路 (`json` でないとき) の最後に、次の規則で `roadmap next` を呼ぶ。

1. lane は環境変数 `UT_TDD_LANE` (`<lane>` または `<lane>/<role>` の形。`src/runtime/claude-status-notice.ts` と同じ命名) の `/` より前の部分。`control` / `claude` / `codex` のどれでもない、または未設定なら、呼ばない (lane を推測しない)。
2. 呼び出しは `runSessionStartRoadmapNext` (`src/cli/roadmap-next.ts`) が行い、`session start` の action が `runSessionStartSideEffects` (digest) の後、`session-log: start` の前に呼ぶ。`runSessionStartSideEffects` は delegation 経由の同期呼び出しと共有されるため変更しない。注入点は `roadmapNext(lane) => { status, stdout, stderr, error? }` で、既定は同じ CLI の `ut-tdd roadmap next --lane <lane>` を **子 process** (`spawnSync`、timeout 10 秒) で起動する。同期の取得 (`execFileSync` / `spawnSync`) は同じ process の `Promise.race` では打ち切れないため、10 秒の上限は子 process の timeout で保証する。正本の検査 (`loadRoadmap` / `checkRoadmap`)、stale の再生、`invalidResult` は `roadmap next` の CLI の内側にあり、ここでは重複させない。fake はこの注入点に渡す。子の標準出力を digest の後に、標準エラーを標準エラーに出す。
3. 例外、子の終了コードが 1 / 2 / 3、10 秒の超過 (timeout) のどれでも、`session start` は続行し、終了コードは 0、`session-log: start ...` の行も出す。`session start` は `roadmap next` の終了コードを継承しない (§7 の最終段落)。失敗は標準エラーの 1 行 `roadmap next: skipped (<理由>)` に留める。
4. 順序の制約 (#2125 の advisor 合意): 026 の配線は 027 が Green になった後でなければ入れない。同じ PR 系列の最後の PR で、027 を Green にしてから 026 を配線する。

## 9. 不変条件

- Pre: `lane` は検証済み。入力は §3 の型。
- Post: `candidates` に出る Issue は、open、葉、工程に属し、lane (ラベル) が一致し、依存が解消済みで、入口の条件が `met` で、`startStatus` が `free` である。選ぶのは `candidates` の先頭の 1 件。open の `issues` の各番号は `candidates` か `excluded` のどちらか一方に必ず現れる。同じ入力から同じバイト列。純粋関数は I/O・時計・乱数・LLM を呼ばない。`startStatus` で決まる着手済みの判定を、assignee や PR の結び付けから選定の側で作り直さない。

## 10. 未決 (本書では決めない)

| ID | 内容 | 扱い |
|---|---|---|
| Q1 | `StageMembers` の正確な形 (FR-081 は戻り値を「各工程の子孫の Issue 番号と状態」と述べるだけで、型を固定していない) | **決着 (#2125)**: 選定の入力は `Record<工程 id, number[]>`。FR-081 の実装の戻り値 `{ ok, stages }` からの写し方と、`ok = false` / `members = null` を取得の失敗とする規則は §8.2 の 2 |
| Q2 | FR-005 の検査が `in-progress` (着手済みの PR) を返すか | **決着 (#2097)**: §8.3 の `deriveStartStatus` が返す。`in-progress` = open の PR (draft を含む) が §6 の規則 (`Refs` を含む) で Issue を参照している。`claimed` (assignee あり) が優先。assignee を取得できない Issue は `unknown` |
| Q3 | `unplannedPrFailAfter` の日付 | 移行の期間の長さは control が決める。Green の実装は値を注入で受け、既定は `null` (警告だけ) |
| Q6 | `stall-detection.md` (#2075) は起草中で、この文書の作成時点の origin/main にはまだ無い。本書は FR-083 の `formatStallLines` と、取得不能時の文言 `stalls: unavailable (GitHub を読めない)` (#2075 の §8) を参照する | #2075 の merge 後に文言を再確認し、違えば合わせる。違いがあっても本書の選定には影響しない |
| Q7 | `oracle` の入口の条件の合否の証跡の読み方 (FR-081 は定めていない。`trace/AC_COVERAGE.md` の状態列は人が保守する表で、機械の証跡ではない) | v1 は `unknown` (fail-close) と定め、実装が証跡を束縛するまで `oracle` の入口の条件を持つ工程は選定されない。束縛の設計は別 Issue |
| Q5 | FR-081 / FR-005 / FR-083 の実ポートの接続 | 実装の完了条件に入れる (L7 §6)。fake の合格だけで FR-082 の実装 Issue を close しない |
| Q4 | この repo は assignee が 1 つの GitHub account を共有する (FR-005 の claim の運用) | FR-005 の運用の問題で、本書の範囲外。`startStatus` が正しく返れば本書は動く |

## 11. 根拠

`UTV4-FR-082`、`UTV4-AC-098`、`UTV4-BR-051`、`UTV4-FR-005` (二重着手)、`UTV4-FR-004` (Issue が正本)、`UTV4-FR-081` と `dev/docs/design/harness/L6-function-design/roadmap-canonical.md` (`Roadmap` 型、`loadRoadmap`、`deriveStageMembers`)、`UTV4-FR-083` と `dev/docs/design/harness/L6-function-design/stall-detection.md` (滞留と `formatStallLines`)、`dev/docs/governance/github-issue-hierarchy.md` §2、`src/feedback/post-merge-backstop.ts` の `POST_MERGE_COMMAND_TIMEOUT_MS`。
