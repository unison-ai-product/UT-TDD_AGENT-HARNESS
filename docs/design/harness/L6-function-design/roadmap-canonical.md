---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_roadmap_canonical
pair_artifact: docs/test-design/harness/L7-roadmap-canonical-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
issue: 2084
---

> **L6 contract marker**: `loadRoadmap(path, io) => LoadResult`、`checkRoadmap(roadmap, catalog) => Violation[]`、`verifyParents(roadmap, resolver) => Promise<Violation[]>`、`deriveStageMembers(roadmap, source) => StageMembers` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。対応 oracle は対の L7 の `CANDIDATE-U-RMAP-001`〜`013`。共有の `function-spec.md` と L7 unit-test index への登録は、本書の凍結後に別 PR で行う。FR-082 (`roadmap next`、#2082) が読む入力の正本は本書が定める。

# ロードマップの正本 — 関数設計 (issue #2084、親 #530、UTV4-FR-081 / UTV4-AC-097)

## 1. 目的と範囲

UTV4-FR-081: ロードマップの正本を、機械が読める 1 つの file で持つ。持つのは **工程・親 Issue の番号・入口と出口の条件・工程間の依存・担当 lane** までとする。個々の Issue がどの工程に属するかは、GitHub の sub-issue の親子関係から導き、正本に書かない (二重に書かない)。出口の条件は文章ではなく検査の ID かコマンドで書く。静的な検査は CI で fail-close する。現在地は commit せず、コマンドの出力とする。

実測 (origin/main `bcd3eaf2f`、2026-12-01):

- ロードマップの正本は無い。現在地は `docs/governance/candidates/v4-roadmap/README.md` の「現在地」の節に、人が文章で保守している。工程 ①〜⑪ の表と、canary の表も同じ README にある。
- 既存の台帳検査 `docs/governance/candidates/v4-ledger-check.mjs` は、JSON の決定台帳と要求・要件・受入の対応を手書きの検査で確かめる (schema の依存は使っていない)。`package.json` に ajv は無い。
- `src/github/gh-command.ts` に `gh` の呼び出しの層はあるが、sub-issue の取得や Issue の存在確認の実装は無い。
- `.github/workflows/harness-check.yml` の `permissions` は `contents: read` だけである。

範囲外 (別担当・別 Issue): FR-082 (`ut-tdd roadmap next`、#2082。並べ順・着手できる条件の評価・二重着手の検査)、FR-080 (派生一覧の再生成)、FR-083 (滞留の検出)。README の「現在地」の節をコマンドへの参照に置き換える編集は、実装 (Green) の PR で行い、本書の PR では行わない。

## 2. 決定

advisor `claude-fable-5-2` / decision `design` に相談し (2026-12-01)、repo の実測で前提を確かめて採択した。

| 論点 | 決定 | 根拠 |
|---|---|---|
| 形式と置き場 | `docs/governance/roadmap.json` (JSON)。schema の正本は §3 の field 表と `checkRoadmap` の検査で、別の JSON Schema file は置かない | 決定台帳と同じ流儀で、依存の追加が要らない (ゼロトラスト原則で依存の追加は PO 承認が要る)。YAML のコメントは、条件を文章で書く抜け道になる。schema を 2 か所に書くと drift 源になる。置き場所の移行 (工程 ④) の後の path は registry が定める |
| 自由文 | 各工程の `title` の 1 つだけに限る | 説明欄を足すと、出口の文章化と Issue の割り当ての抜け道になる |
| 条件の表現 | 判別 union `{kind: "oracle", id}` と `{kind: "command", argv}`。文字列だけの条件は拒否する。`oracle` の `id` は acceptance 台帳に実在すること | 存在しない ID は、実質は文章である |
| 出口と入口 | 出口は 1 件以上。入口は空でもよい | 工程の完了は検査で判定できなければならない |
| 検査の層 | 純粋な静的層 (`loadRoadmap` / `checkRoadmap`、ネットを触らない) と、GitHub 照会層 (`verifyParents`、`IssueResolver` を注入) の 2 層 | AC-097 の oracle は、fixture の resolver で決定的に回す |
| `command` の扱い | **検査は command を実行しない**。形 (argv が空でない文字列の列) だけを見る | 検査が副作用を持たないようにする |
| 親 Issue の存在 | CI は照会できないとき fail-close。ローカルは `--offline` を明示したときだけ照会を省略し、別の終了符号で未検証と返す | 未検証を pass 扱いにすると fail-close の意味がなくなる |
| 現在地 | `ut-tdd roadmap status` の出力。commit しない | 手で保守する表を置かない |
| 共有の読み込み層 | `loadRoadmap` を 1 つだけ置く。`roadmap status` と FR-082 の `roadmap next` が同じ戻り値の型を使う | 型が分かれると、FR-082 との間で入力の解釈がずれる |

## 3. 正本 file の schema (FR-082 が読む入力)

```text
{
  "schema_version": "ut-tdd.roadmap/v1",
  "stages": [ Stage, ... ]            // 1 件以上
}
Stage = {
  "id":          string               // 一意。形式は ^S[0-9]{2,3}$
  "title":       string               // 自由文はここだけ。Issue 番号 (#N、URL) を含めない
  "parent_issue": integer             // 親 Issue の番号。工程につきちょうど 1 つ。工程をまたいで重複しない
  "lane":        "control" | "claude" | "codex"
  "depends_on":  string[]             // 他の工程の id。空でよい。循環しない
  "entry":       Condition[]          // 空でよい
  "exit":        Condition[]          // 1 件以上
}
Condition = { "kind": "oracle",  "id": string }          // 例: "UTV4-AC-097"。acceptance 台帳に実在
          | { "kind": "command", "argv": string[] }       // 1 件以上、各要素は空でない文字列
```

- 全ての object で、上に挙げた key 以外を拒否する (未知の key は違反)。
- `lane` は FR-082 の `--lane` と同じ語である。個々の Issue の lane は Issue のラベルから読み、本 file には書かない。
- 優先度・作成日時は Issue から読む。本 file は持たない。
- 工程に属する Issue の集合は、`parent_issue` の子孫 (GitHub の sub-issue の再帰) として導く (§6)。本 file に Issue の番号を並べることは、AC-097 (d) の違反である。
- 本 file は、`docs/design/harness/L3-functional/roadmap.md` (検証ロードマップ、V 字の層ごとの検証の順序) とは別物である。リリース・移行の工程のロードマップの正本は本 file である。
- canary の表と「版のはしご」は本 file の対象ではない (FR-081 が持つ項目に含まれない)。工程 ①〜⑪ への移し替えは Green の PR で行い、各工程の `exit` は、既に存在する AC の ID で書く。

## 3.1 契約上の関数シグネチャ

- `loadRoadmap(path, io) => LoadResult`: file を読み、parse と §3 の形の検査 (型・必須・未知の key・文字列だけの条件) までを行う。成功なら型付きの `Roadmap` を返し、失敗なら `Violation[]` を返す。ネットを触らない。`roadmap status` と FR-082 の `roadmap next` が共有する唯一の読み込み口である。
- `checkRoadmap(roadmap, catalog) => Violation[]`: 純粋な意味検査。工程 id の重複、`depends_on` の未定義と循環、`exit` の欠落、`oracle` の `id` の実在 (`catalog` は acceptance 台帳の ID の集合)、`parent_issue` の工程間の重複、Issue の割り当ての混入 (§4) を調べる。
- `verifyParents(roadmap, resolver) => Promise<Violation[]>`: `IssueResolver.lookup(n) => IssueRef | NotFound | Unavailable` を呼び、`parent_issue` が **Issue** として存在することを確かめる (PR は不可、open と closed は問わない)。`Unavailable` は違反ではなく検査不能として扱う (§5)。
- `deriveStageMembers(roadmap, source) => StageMembers`: `SubIssueSource.children(n) => number[]` から、各工程の `parent_issue` の子孫の Issue 番号を導く。本 file は読むだけで書かない。FR-082 と `roadmap status` が使う。

- pre: `loadRoadmap` は path が読めること。読めなければ `Violation` ではなく検査不能 (終了符号 3、§5) とする。`verifyParents` と `deriveStageMembers` の入力の `roadmap` は、`loadRoadmap` が成功して `checkRoadmap` が空を返したものに限る。
- post: `checkRoadmap` の戻り値は、入力が同じなら **同じ順序で同じ内容** である (§4 の並べ順)。`loadRoadmap` と `checkRoadmap` は file も repo の状態も変えない。`command` を実行しない。
- invariant: Issue の番号が存在してよい場所は、各工程の `parent_issue` (integer) の 1 か所だけである。出口は文章だけで書けない。現在地は file に書かれない (出力だけ)。

## 4. 違反コードと並べ順

違反は `{code, stage, path, detail}` で返す。`stage` は工程 id (file 全体の違反は `null`)、`path` は file 内の位置。

| code | 条件 |
|---|---|
| `RM-SHAPE` | 型・必須の欠落・未知の key・文字列だけの条件・`kind` が不明・`argv` が空 |
| `RM-ID-DUP` | 工程 id の重複 |
| `RM-DEP-UNKNOWN` | `depends_on` が未定義の工程を指す |
| `RM-CYCLE` | `depends_on` に循環がある (自己参照を含む)。`detail` に循環の経路を、工程 id の昇順の最小の点から始めて 1 回だけ載せる |
| `RM-EXIT-EMPTY` | `exit` が空 |
| `RM-COND-UNKNOWN-ORACLE` | `oracle` の `id` が acceptance 台帳に無い |
| `RM-PARENT-DUP` | `parent_issue` が複数の工程で同じ |
| `RM-PARENT-MISSING` | `parent_issue` が Issue として存在しない (存在しない番号、PR の番号) |
| `RM-ASSIGN-KEY` | 工程に `issues` / `children` / `members` / `assigned` など Issue の割り当てを表す key がある |
| `RM-ASSIGN-EMBEDDED` | `title` や `argv` を含む全ての文字列に `#<数字>` または `/issues/<数字>` がある |

- 並べ順: 工程の出現順 → code の表の順 → `path` の辞書順。同じ入力は同じ出力になる。
- `RM-ASSIGN-KEY` は、一般の未知の key (`RM-SHAPE`) より先に判定する (理由が分かる)。どちらでも AC-097 (d) は fail する。
- `RM-ASSIGN-EMBEDDED` の走査は、`title` と `argv` の全要素と `oracle` の `id` を対象にする。

## 5. 検査の入口と終了符号

`ut-tdd roadmap check [--offline] [--json]`

| 終了符号 | 意味 |
|---|---|
| 0 | 静的な検査も親 Issue の確認も違反なし |
| 1 | 違反あり (`--json` で違反コードの一覧) |
| 3 | 検査不能: file が読めない、または (`--offline` なしで) GitHub を読めず親 Issue を確認できない。fail-close |
| 4 | `--offline` で親 Issue を確認していない (他の静的な検査は違反なし)。pass とは別の符号 |

- 2 は使わない (`doctor` が singleton の衝突で使っているため)。
- CI は `--offline` なしで呼ぶ。`harness-check.yml` の static job に配線する。そのためには、job の `permissions` に `issues: read` が要る。**権限の追加は GITHUB_TOKEN の権限の変更であり、実装の前に PO の承認を得る** (§8 の未決 1)。
- 一時的な障害 (rate limit、5xx) の再試行は最小限にし、違反 (終了符号 1) と検査不能 (3) をログで区別する。

## 6. 現在地: `ut-tdd roadmap status [--json]`

- `loadRoadmap` と `deriveStageMembers` の結果から、工程ごとに、`parent_issue`、`lane`、`depends_on`、`entry` と `exit` の条件の列挙、導いた子孫の Issue の open / closed の件数を、取得時刻つきで出力する。
- 出力するだけで、file にも repo にも書かない (commit される現在地を作らない)。
- 条件を **満たしているかの評価は行わない** (`command` を実行しない。`oracle` の合否の証跡の読み方は定めない)。入口の条件の評価は FR-082 の契約が持つ。FR-081 は、評価に使われる条件の形だけを定める。
- GitHub を読めないときは、取得時刻つきの古い結果を出し、終了符号は成功とする (session の開始を止めない。FR-082 と同じ)。ただし古い結果は `stale: true` を持つ。

## 7. 実装の分割と他の契約との関係

契約 (本書と対の L7) → Red → 昇格 → Green の順。Green は (1) `loadRoadmap` / `checkRoadmap` と `roadmap.json` の初期の内容 (工程 ①〜⑪)、(2) `verifyParents` / `deriveStageMembers` と CLI、(3) CI の配線と README の「現在地」の節の置き換え、に分けてよい。

- FR-004 (チケットの正本は GitHub Issue): 本書は Issue の内容を複製せず、番号だけを `parent_issue` に持つ。子孫の導出は GitHub の sub-issue による。
- FR-082 (`roadmap next`、#2082): 入力は本書の `Roadmap` 型 (§3)。着手できる条件の評価、並べ順、二重着手の検査 (FR-005) は FR-082 の契約が持ち、本書は定めない。
- FR-080 (派生一覧の再生成): `roadmap status` の出力は派生物であり commit しない。FR-080 の再生成の対象にはしない。

## 8. 未決事項

1. **CI の権限**: 親 Issue の存在検査を CI で行うには、static job に `issues: read` の権限が要る (現状は `contents: read` だけ)。GITHUB_TOKEN の権限の追加は authorization の境界に当たるため、実装の前に PO の承認が要る。承認が得られない場合の代替は、親 Issue の存在検査を CI の外 (control が手で行う) にすることだが、AC-097 (c) の「CI で fail-close」を満たさない。
2. **oracle の `id` の台帳**: v1 は acceptance 台帳の `UTV4-AC-NNN` だけを実在の対象にする。L12 の `AT-*` などを出口に書く必要が出たら、`catalog` の範囲を広げる契約改訂が要る。
3. **FR-082 との合意**: §3 の `Roadmap` 型と `loadRoadmap` の戻り値を FR-082 の契約が前提にすること。FR-082 の契約 PR (#2082) の側で、本書の型を参照して二重に定義しないことを確かめる。
