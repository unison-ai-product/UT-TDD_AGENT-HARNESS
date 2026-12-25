---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_roadmap_canonical
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-roadmap-canonical-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
updated: 2026-12-16
issue: 2084
---

> **L6 contract marker**: `loadRoadmap(path, io) => LoadResult`、`checkRoadmap(roadmap, catalog) => Violation[]`、`verifyParents(roadmap, resolver) => Promise<ParentCheck>`、`deriveStageMembers(roadmap, source) => StageMembers` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。対応 oracle は対の L7 の `CANDIDATE-U-RMAP-001`〜`019` (`017`〜`019` は §3.4 の 4 条件の改訂で追加)。共有の `function-spec.md` と L7 unit-test index への登録は、本書の凍結後に別 PR で行う。FR-082 (`roadmap next`、#2082) が読む入力の正本は本書が定める。

# ロードマップの正本 — 関数設計 (issue #2084、親 #530、UTV4-FR-081 / UTV4-AC-097)

## 1. 目的と範囲

UTV4-FR-081: ロードマップの正本を、機械が読める 1 つの file で持つ。持つのは **工程・親 Issue の番号・入口と出口の条件・工程間の依存・担当 lane** までとする。個々の Issue がどの工程に属するかは、GitHub の sub-issue の親子関係から導き、正本に書かない (二重に書かない)。出口の条件は文章ではなく検査の ID かコマンドで書く。静的な検査は CI で fail-close する。現在地は commit せず、コマンドの出力とする。

実測 (origin/main `bcd3eaf2f`、2026-12-01):

- ロードマップの正本は無い。現在地は `dev/docs/governance/candidates/v4-roadmap/README.md` の「現在地」の節に、人が文章で保守している。工程 ①〜⑪ の表と、canary の表も同じ README にある。
- 既存の台帳検査 `dev/docs/governance/candidates/v4-ledger-check.mjs` は、JSON の決定台帳と要求・要件・受入の対応を手書きの検査で確かめる。`package.json` に ajv は無いが、`zod` は既存の依存で、`src/schema/` が使っている (ADR-001 の単一正本)。
- `src/github/gh-command.ts` に `gh` の呼び出しの層はあるが、sub-issue の取得や Issue の存在確認・状態の取得の実装は無い。
- `.github/workflows/harness-check.yml` の `permissions` は `contents: read` だけである。

範囲外 (別担当・別 Issue): FR-082 (`ut-tdd roadmap next`、#2082。並べ順・着手できる条件の評価・二重着手の検査)、FR-080 (派生一覧の再生成)、FR-083 (滞留の検出)。README の「現在地」の節をコマンドへの参照に置き換える編集は、実装 (Green) の PR で行い、本書の PR では行わない。

## 2. 決定

advisor `claude-fable-5-2` / decision `design` に相談し (2026-12-01)、repo の実測で前提を確かめて採択した。

| 論点 | 決定 | 根拠 |
|---|---|---|
| 形式と置き場 | `dev/docs/governance/roadmap.json` (JSON)。schema の正本は §3 の field 表を表した **zod の定義 1 つ** (ADR-001「core 内部は zod を単一正本」。`package.json` の既存の依存 `zod`、依存の追加なし)。object は strict (未知の key を拒否)。別の JSON Schema file は置かない | ADR-001 の方針に従い、実行時の検証と型を 1 定義で持つ。依存の追加はゼロトラスト原則で PO 承認が要るため避ける。YAML のコメントは、条件を文章で書く抜け道になる。schema を 2 か所に書くと drift 源になる。置き場所の移行 (工程 ④) の後の path は registry が定める |
| 自由文 | 各工程の `title` の 1 つだけに限る | 説明欄を足すと、出口の文章化と Issue の割り当ての抜け道になる |
| 条件の表現 | 判別 union `{kind: "oracle", id}` と `{kind: "command", argv}`。文字列だけの条件は拒否する。`oracle` の `id` は、宣言された検査の ID の集合に実在すること (§3.3 の `catalog`)。`command` は §3.2 の規則で、文章を包んだだけの argv を拒否する | 存在しない ID と、文章を object で包んだだけの command は、実質は文章である |
| 出口と入口 | 出口は 1 件以上。入口は空でもよい | 工程の完了は検査で判定できなければならない |
| 検査の層 | 純粋な静的層 (`loadRoadmap` / `checkRoadmap`、ネットを触らない。repo の file の有無と `package.json` の読み取りだけは `catalog` 経由で行う) と、GitHub 照会層 (`verifyParents`、`IssueResolver` を注入) の 2 層 | AC-097 の oracle は、fixture の resolver で決定的に回す |
| `command` の扱い | **検査は command を実行しない**。形 (§3.2) だけを見る。file の有無の確認と `package.json` の読み取りは実行ではない | 検査が副作用を持たないようにする |
| 親 Issue の存在 | CI は照会できないとき fail-close。ローカルは `--offline` を明示したときだけ照会を省略し、別の終了符号で未検証と返す | 未検証を pass 扱いにすると fail-close の意味がなくなる |
| 現在地 | `ut-tdd roadmap status` の出力。commit しない | 手で保守する表を置かない |
| 工程間の 4 条件 (2026-12-16 改訂、#1078) | 工程の依存を **着手条件・合流条件・完了条件・公開条件** に分ける (§3.4)。field の追加は任意の `start_after` の 1 つだけとし、`schema_version` は `v1` のまま。`depends_on` は公開条件の先行工程と読み替える。合流条件は正本に持たない | 工程の順序は守りつつ、技術的に始められる作業を完了待ちから外す。advisor の判断で、読み手の無い `merge_after` と schema v2 への再構成は採らない |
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
  "depends_on":  string[]             // 公開条件の先行工程 (§3.4)。他の工程の id。空でよい。循環しない
  "start_after"?: string[]            // 着手条件の先行工程 (§3.4)。任意。省略時は depends_on と同じ。[] は先行工程なし。循環しない
  "entry":       Condition[]          // 着手条件の検査。空でよい。`command` だけ (`oracle` の合否を読む手段が無いため、書くと RM-SHAPE)
  "exit":        Condition[]          // 完了条件の検査。1 件以上
}
Condition = { "kind": "oracle",  "id": string }          // 例: "UTV4-AC-097"、"AT-DIST-003"。catalog.oracleIds に実在 (§3.3)
          | { "kind": "command", "argv": string[] }       // §3.2 の規則に合うこと
```

- 全ての object で、上に挙げた key 以外を拒否する (未知の key は違反)。
- `lane` は FR-082 の `--lane` と同じ語である。個々の Issue の lane は Issue のラベルから読み、本 file には書かない。
- 優先度・作成日時は Issue から読む。本 file は持たない。
- 工程に属する Issue の集合は、`parent_issue` の子孫 (GitHub の sub-issue の再帰) として導く (§6)。本 file に Issue の番号を並べることは、AC-097 (d) の違反である。
- 本 file は、`dev/docs/design/harness/L3-functional/roadmap.md` (検証ロードマップ、V 字の層ごとの検証の順序) とは別物である。リリース・移行の工程のロードマップの正本は本 file である。
### 3.2 `command` の形の規則と、Issue 番号の混入の規則

**command (文章を包んだだけの argv を拒否する)**: `argv` は 1 件以上の、改行を含まない空でない文字列の列で、`argv[0]` が次のどれかであること。どれにも当たらなければ `RM-COND-COMMAND-INVALID` とする。

- `ut-tdd`: `argv[1]` が `catalog.cliCommands` (CLI に登録された command の名前の集合) にある。
- `node`: `argv[1]` が repo の相対 path で、その file が存在する。
- `npm`: `argv[1]` が `run` で、`argv[2]` が `package.json` の `scripts` にある。

`npx` と、これ以外の実行体は許さない (取得してすぐ実行する形を契約に入れない。ゼロトラスト原則)。文章 (`["テストが通ること"]`、`["tests", "pass"]`) は、`argv[0]` が一覧に無いので落ちる。

**Issue 番号の混入 (`RM-ASSIGN-EMBEDDED`、機械で判定できる規則)**: 番号を書いてよいのは `parent_issue` (integer) だけである。`title`、`command` の `argv` の全要素について、次のどれかに当たれば違反とする。

1. `#<数字>`。
2. `/issues/<数字>` または `/pull/<数字>`。
3. 大文字小文字を区別せず、`issue`、`parent`、`child` を含む option の `=<数字>` (例: `--issue=3001`)。
4. 要素が数字だけ (例: `["--issue", "3001"]` の `"3001"`)。
5. `title` と `command` の `argv` の全要素に、**3 桁以上の数字の連なり**がある (例: title `工程の対象 Issue は 3001`、argv の要素 `工程の対象 Issue は 3001`)。版の番号 (`1.0.0`、`canary.14`) と 2 桁以下の数字は許す。

`oracle` の `id` (`UTV4-AC-097` など) は、`catalog` に実在する ID として別に検査し、この規則の対象にしない。この規則に当たる正当な `title` や `argv` を書きたい場合は、数字を書かない (番号は Issue や script 側に置く)。

### 3.3 `catalog` の中身

`checkRoadmap` が受け取る `catalog` は、呼び出し側が組み立てて注入する (検査を純粋に保つ)。

- `oracleIds`: 宣言された検査の ID の集合。`dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の `UTV4-AC-NNN` と、`docs/test-design/` の文書が表で宣言した ID (`AT-*`、`U-*`、`CANDIDATE-*` を含む)。宣言の収集は新設の `collectDeclaredCheckIds(docs) => Set<string>` が行う (§3.1)。`src/lint/oracle-test-trace.ts` の `ORACLE_ID` は `U|IT|ST|P|M` だけを対象にし `CANDIDATE-*` と `AT-*` を一致させないので、そのままは再利用できない。`collectDeclaredCheckIds` は、`U|IT|ST|P|M` の部分は同じ正規表現を使い (二重に定義しない)、`AT-*`、`CANDIDATE-` 接頭辞つき、`UTV4-AC-NNN` の収集を足す。`AT-*`・`CANDIDATE-*`・`UTV4-AC-NNN` は、表の先頭のセルで宣言したものに限る (本文や箇条書きでの言及は数えない)。`U|IT|ST|P|M` の ID は、`oracle-test-trace.ts` と同じく文書中の出現を数える (同じ規則を二重に持たないため。2026-12-02 の改訂で明記)。
- `cliCommands`: CLI に登録された command 名の集合。
- `fileExists(path)`: repo の相対 path の file の有無。
- `npmScripts`: `package.json` の `scripts` の key の集合。

- canary の表と「版のはしご」は本 file の対象ではない (FR-081 が持つ項目に含まれない)。工程 ①〜⑪ への移し替えは Green の PR で行う。各工程の `exit` は `{kind: "oracle"}` だけで書き、`id` は `catalog.oracleIds` に宣言された ID (`UTV4-AC-NNN` と、test-design の表で宣言された `AT-*` など) とする。その工程の完了条件を表す検査を選ぶ。撤回された要件の AC や、工程の一部しか受けない AC で埋めない。

**改訂 (2026-12-02、#2084 の Green の review r1)**: 改訂前は「既に存在する AC の ID」(`UTV4-AC-NNN` だけ) と書いていた。しかし台帳の AC は FR 単位であり、リリース・移行の工程の完了 (公開・投入など) を受ける AC はほとんど無い。そのため、§3.3 の `catalog.oracleIds` (元から `AT-*` を含む) に揃えた。宣言の収集は、表の先頭のセルの宣言に限る (§3.3。本文や箇条書きでの言及は宣言ではない)。工程の出口と親 Issue は次のとおりとする (README の「結論：工程 ①〜⑪」と各工程の親 Issue に基づく)。

| 工程 | 親 Issue | 出口 (`exit` の oracle) |
|---|---|---|
| ① | #946 | `AT-RMAP-S01-001` (対の L7 §7。README の ① の完了条件 3 点 = canary.6 の公開、その公開 asset からの `AT-DIST-003` (015〜019) と `AT-835-008` の PASS、#418 の close を全部受ける) |
| ④ | #2196 | `UTV4-AC-079`、`UTV4-AC-082`、`UTV4-AC-083` (README の canary.16 → 0.3.0 の行が名指しする ④ の出口) と `AT-RMAP-S04-001` (同じ行が加えて求める、canary.14 と canary.15 の両方を起点とする版上げの成功。対の L7 §7) |
| ⑪ | #2197 | `AT-RMAP-S11-001` (対の L7 §7 で宣言する) |

その他の工程の出口と親 Issue は、Green の PR が同じ規則で選び、その PR の review で判定する。親 Issue 同士は祖先・子孫の関係にしない (子孫の集計が二重になるため)。v4 全体の親 #530 は、どの工程の `parent_issue` にもしない。

### 3.4 工程間の 4 条件 (2026-12-16 改訂、#1078)

改訂前は、全 11 工程が `depends_on` で直列につながり、`depends_on` の工程が完了するまで次の工程に着手できなかった。実態はこれと合わない (2026-12-16 の実測: ② #958、③ #961、④ #2196、⑤ #1084、⑥ #1005、⑦ #877 の親 Issue はすべて open のまま、④ の再編と ⑤ の縮退は既に進んでいる)。とくに ③ の受入は ④ の再編版を使うのに、④ の着手には ③ の完了が要り、待ち合わせになっていた。そこで、工程の順序は保ったまま、依存を次の 4 つの条件に分ける。

| 条件 | 問うこと | 正本での表し方 | 評価する所 |
|---|---|---|---|
| 着手条件 | 技術的に作業を始められるか | `start_after` (省略時は `depends_on`) の各工程の完了と、`entry` の検査 | `roadmap next` の入口の評価 (FR-082 §4.1)。機械で評価する |
| 合流条件 | 他の変更と競合せずに main へ取り込めるか | **正本に持たない** | PR ごとの CI (`harness-check`、design-protection) と `ut-tdd pr merge`。工程は複数の PR の束なので、「工程の合流」という時点は無い。競合は合流のときに解く |
| 完了条件 | 必要な保証と受入が成り立ったか | `exit` の検査と、`parent_issue` の close | 工程の完了は `parent_issue` の close で表す (`github-issue-hierarchy.md` §4)。`exit` の oracle は運用での受入 (対の L7 §7) |
| 公開条件 | 利用者へ安全に配布できるか | `depends_on` の工程と、その `depends_on` を推移的にたどった全工程の完了 | 宣言だけを持つ。リリースの手順がこれを読む gate の配線は後続とする (本改訂では実装しない) |

- **後方互換**: `start_after` を書かない工程は、着手条件の先行工程が `depends_on` と同じになり、改訂前と同じ評価になる。`start_after: []` は「先行工程なし」であり、省略とは意味が違う。
- **順序の保ち方**: 公開条件は `depends_on` を推移的にたどる。したがって、着手と完了が前後しても、ある工程を公開するときには、それより前の全工程が完了している。完了の順序は制約しない (工程の一部を先に終えてよい)。
- **完了条件の制約**: 完了条件に、自分の完了を (公開条件を通して) 推移的に前提とする成果物を入れてはならない。入れると待ち合わせになる。例: ③ の完了条件に ⑤ の配布版 (公開物) を入れると、⑤ の公開が ③ の完了を推移的に前提とするので循環する。③ の完了条件に入れてよい ④ の成果物は、**④ の再編が main に合流した後の commit から作った、未公開の Pack (再編版)** だけである。公開した canary を要件にすると、④ の公開が ③ の完了を待つので循環する。
- **検査 (`checkRoadmap`)**: `start_after` の各要素に `RM-DEP-UNKNOWN` を適用する。循環は、着手のグラフ (`start_after ?? depends_on`) と公開のグラフ (`depends_on`) を **別々に** 調べる (`RM-CYCLE`)。2 つを合わせたグラフでは調べない。`A.start_after = [B]` と `B.depends_on = [A]` は「B の完了 → A の着手 → A の完了 → B の公開」で実行できるので、合わせると偽の循環になる。
- **表示 (`roadmap status`)**: `start_after` がある工程は、`depends_on` に並べて `start_after` を出す。条件の評価はしない (§6)。
- 正本は Pack で配らない (`roadmap.json` を読むのは repo の CLI だけである)。したがって、旧版の CLI が未知の key を `RM-SHAPE` で拒否する問題は、schema と data を同じ PR で変えれば起きない。

**工程 ②〜⑦ の値 (2026-12-16 の実態)**。⑧〜⑪ は `start_after` を書かず、改訂前と同じ直列とする。

| 工程 | `depends_on` (公開条件) | `start_after` (着手条件) | 完了条件 (`exit`) | 理由 |
|---|---|---|---|---|
| ② | `["S01"]` | 書かない (`S01` を継承) | `AT-RMAP-S02-001` | ① は完了済み。変更なし |
| ③ | `["S02"]` | `["S01"]` | `AT-RMAP-S03-001` (対の L7 §7 で、④ の再編版を使う経路を足す) | 導入する Pack があれば始められる。② の凍結を待つ技術的な理由は無い |
| ④ | `["S03"]` | `[]` | 変更なし (`UTV4-AC-079`、`082`、`083`、`AT-RMAP-S04-001`) | 再編は ③ の完了を待たずに始められる。③ の完了前に ④ を公開しないことは公開条件が守る |
| ⑤ | `["S04"]` | `[]` | 変更なし | 縮退は ④ と並行で進められる。④ の移動との競合は合流のときに解く |
| ⑥ | `["S05"]` | `[]` | 変更なし | 要件の再整理は先に進められる。凍結 (完了) の公開は ⑤ の後 |
| ⑦ | `["S06"]` | `[]` | 変更なし | テンプレートとスキルの補強は先に進められる。配布は ⑥ の後 |

data (`roadmap.json`) の変更は、schema が `start_after` を受け付けるようになる実装の PR で同時に行う (strict の schema が未知の key を拒否するため、本書の PR では変えない)。

## 3.1 契約上の関数シグネチャ

- `loadRoadmap(path, io) => LoadResult`: file を読み、parse と §3 の形の検査 (型・必須・未知の key・文字列だけの条件) までを行う。`LoadResult` は `{kind: "ok", roadmap}`、`{kind: "violations", violations}`、`{kind: "unreadable", reason}` の 3 つを区別する。Issue の割り当てを表す key (`issues` / `children` / `members` / `assigned`) の判定 (`RM-ASSIGN-KEY`) は、一般の未知の key (`RM-SHAPE`) より先に、**この関数が**行う。ネットを触らない。`roadmap status` と FR-082 の `roadmap next` が共有する唯一の読み込み口である。
- `checkRoadmap(roadmap, catalog) => Violation[]`: 意味検査 (§3.3 の `catalog` 以外の入力は読まない)。工程 id の重複、`depends_on` と `start_after` の未定義と循環 (§3.4 の 2 つのグラフ)、`exit` の欠落、`oracle` の `id` の実在、`command` の形 (§3.2)、`parent_issue` の工程間の重複、Issue 番号の混入 (§3.2 の規則) を調べる。
- `verifyParents(roadmap, resolver) => Promise<ParentCheck>`: `IssueResolver.lookup(n) => IssueRef | NotFound | Unavailable` を呼び、`parent_issue` が **Issue** として存在することを確かめる (PR は不可、open と closed は問わない)。`ParentCheck` は `{kind: "checked", violations}` と `{kind: "unavailable", unresolved: number[]}` を区別し、`Unavailable` を空の違反として返さない。`unavailable` は CLI で終了符号 3 (`--offline` なら 4) になる (§5)。
- `collectDeclaredCheckIds(docs) => Set<string>` (新設): `docs/test-design/` の文書の表で宣言された検査の ID (`U|IT|ST|P|M` の ID、`AT-*`、`CANDIDATE-` 接頭辞つきのもの) と、acceptance 台帳の `UTV4-AC-NNN` を集める。呼び出し側が `catalog.oracleIds` を組み立てるために使う。
- `deriveStageMembers(roadmap, source) => StageMembers`: `SubIssueSource.children(n) => number[] | Unavailable` と `IssueStateSource.state(n) => "open" | "closed" | Unavailable` から、各工程の `parent_issue` の子孫の Issue 番号と状態を導く。本 file は読むだけで書かない。FR-082 と `roadmap status` が使う。

- pre: `loadRoadmap` は path が読めること。読めなければ `{kind: "unreadable"}` を返し、CLI は検査不能 (終了符号 3、§5) とする。`verifyParents` と `deriveStageMembers` の入力の `roadmap` は、`loadRoadmap` が成功して `checkRoadmap` が空を返したものに限る。
- post: `checkRoadmap` の戻り値は、入力が同じなら **同じ順序で同じ内容** である (§4 の並べ順)。`loadRoadmap` と `checkRoadmap` は file も repo の状態も変えない。`roadmap status` が書くのは gitignore された `.ut-tdd/cache/roadmap-status.json` だけである (§6)。`command` を実行しない。
- invariant: Issue の番号が存在してよい場所は、各工程の `parent_issue` (integer) の 1 か所だけである。出口は文章だけで書けない。現在地は tracked な file に書かれない (出力と、gitignore された実行時の保存結果だけ)。

## 4. 違反コードと並べ順

違反は `{code, stage, path, detail}` で返す。`stage` は工程 id (file 全体の違反は `null`)、`path` は file 内の位置。

| code | 条件 |
|---|---|
| `RM-SHAPE` | 型・必須の欠落・未知の key (割り当て key を除く)・`kind` が不明・`argv` が空・文字列だけの条件 |
| `RM-COND-COMMAND-INVALID` | `command` の `argv` が §3.2 の規則に合わない (文章を包んだだけ、許さない実行体、存在しない file・script・command) |
| `RM-ID-DUP` | 工程 id の重複 |
| `RM-DEP-UNKNOWN` | `depends_on` または `start_after` が未定義の工程を指す |
| `RM-CYCLE` | 公開のグラフ (`depends_on`) または着手のグラフ (`start_after ?? depends_on`) に循環がある (自己参照を含む。2 つのグラフは別々に調べる、§3.4)。`detail` に循環の経路を、工程 id の昇順の最小の点から始めて 1 回だけ載せる |
| `RM-EXIT-EMPTY` | `exit` が空 |
| `RM-COND-UNKNOWN-ORACLE` | `oracle` の `id` が `catalog.oracleIds` に無い |
| `RM-PARENT-DUP` | `parent_issue` が複数の工程で同じ。工程の出現順で後ろの工程について 1 件ずつ返し、`detail` に先の工程の id を載せる |
| `RM-PARENT-MISSING` | `parent_issue` が Issue として存在しない (存在しない番号、PR の番号) |
| `RM-ASSIGN-KEY` | 工程に `issues` / `children` / `members` / `assigned` など Issue の割り当てを表す key がある |
| `RM-ASSIGN-EMBEDDED` | `title` や `argv` に、§3.2 の Issue 番号の混入の規則 (1〜5) に当たる文字列がある |

- 並べ順: 工程の出現順 → code の表の順 → `path` の辞書順。同じ入力は同じ出力になる。
- `RM-ASSIGN-KEY` は、`loadRoadmap` が一般の未知の key (`RM-SHAPE`) より先に判定する。どちらでも AC-097 (d) は fail する。`loadRoadmap` が `violations` を返したとき、CLI はその違反だけを出して止め (終了符号 1)、`checkRoadmap` には進まない。したがって、割り当て key と文字列の混入が同時にある正本では、前者だけが報告される。
- `RM-ASSIGN-EMBEDDED` の走査は、`title` と `command` の `argv` の全要素を対象にする。

## 5. 検査の入口と終了符号

`ut-tdd roadmap check [--offline] [--json]`

| 終了符号 | 意味 |
|---|---|
| 0 | 静的な検査も親 Issue の確認も違反なし |
| 1 | 違反あり (`--json` で違反コードの一覧) |
| 3 | 検査不能: file が読めない、または (`--offline` なしで) GitHub を読めず親 Issue を確認できない。fail-close |
| 4 | `--offline` で親 Issue を確認していない (他の静的な検査は違反なし)。pass とは別の符号 |

- 2 は使わない。`doctor` が singleton の衝突 (fail-fast) で使い、CLI の usage エラーの慣用でもあるため、検査結果の符号と衝突させない (本 command 固有の方針)。
- `loadRoadmap` の `unreadable` と、`verifyParents` の `unavailable` (`--offline` なし) は、CLI まで終了符号 3 として伝わる。`--offline` では照会をせず、親を確認しないまま終了符号 4 になる。
- CI は `--offline` なしで呼ぶ。`harness-check.yml` の static job に配線する。そのためには、job の `permissions` に `issues: read` が要る。**権限の追加は GITHUB_TOKEN の権限の変更であり、実装の前に PO の承認を得る** (§8 の未決 1)。
- 一時的な障害 (rate limit、5xx) の再試行は最小限にし、違反 (終了符号 1) と検査不能 (3) をログで区別する。

## 6. 現在地: `ut-tdd roadmap status [--json]`

- `loadRoadmap` と `deriveStageMembers` の結果から、工程ごとに、`parent_issue`、`lane`、`depends_on`、(あれば) `start_after`、`entry` と `exit` の条件の列挙、導いた子孫の Issue の open / closed の件数を、取得時刻つきで出力する。
- 出力が本体で、tracked な file には書かない (commit される現在地を作らない)。書くのは、取得に成功したときの gitignore された実行時の保存結果 `.ut-tdd/cache/roadmap-status.json` だけである (下の障害時の動作のため。保存は成功時に **行う**)。
- 条件を **満たしているかの評価は行わない** (`command` を実行しない。`oracle` の合否の証跡の読み方は定めない)。入口の条件の評価は FR-082 の契約が持つ。FR-081 は、評価に使われる条件の形だけを定める。
- 取得に成功した結果は、gitignore された実行時の状態 `.ut-tdd/cache/roadmap-status.json` (commit しない。`.gitignore` は `.ut-tdd/cache/*` を除外している) に取得時刻つきで保存する。GitHub を読めないときは、この保存した結果を `stale: true` と取得時刻つきで出し、終了符号は成功とする (session の開始を止めない)。保存した結果が無い初回は、file の内容だけ (`members: null`、`stale: true`、`snapshot: "none"`) を出し、終了符号は成功とする。`status` のこの障害時の動作は本書が定め、FR-082 の障害時の動作とは別の契約である (FR-082 の側は FR-082 の契約が定める)。

## 7. 実装の分割と他の契約との関係

契約 (本書と対の L7) → Red → 昇格 → Green の順。Green は (1) `loadRoadmap` / `checkRoadmap` と `roadmap.json` の初期の内容 (工程 ①〜⑪)、(2) `verifyParents` / `deriveStageMembers` と CLI、(3) CI の配線と README の「現在地」の節の置き換え、に分けてよい。

- FR-004 (チケットの正本は GitHub Issue): 本書は Issue の内容を複製せず、番号だけを `parent_issue` に持つ。子孫の導出は GitHub の sub-issue による。
- FR-082 (`roadmap next`、#2082): 入力は本書の `Roadmap` 型 (§3)。「親・出口の条件・担当の無い Issue の一覧」は、正本の子孫ではない Issue も対象にするため、FR-082 が別の Issue の取得元を持つ (本書の `Roadmap` 型だけでは足りない)。着手できる条件の評価、並べ順、二重着手の検査 (FR-005) は FR-082 の契約が持ち、本書は定めない。
- FR-080 (派生一覧の再生成): `roadmap status` の出力は派生物であり commit しない。FR-080 の再生成の対象にはしない。

## 8. 未決事項

1. **CI の権限**: 親 Issue の存在検査を CI で行うには、static job に `issues: read` の権限が要る (現状は `contents: read` だけ)。GITHUB_TOKEN の権限の追加は authorization の境界に当たるため、実装の前に PO の承認が要る。承認が得られない場合の代替は、親 Issue の存在検査を CI の外 (control が手で行う) にすることだが、AC-097 (c) の「CI で fail-close」を満たさない。
2. **宣言の収集の置き場**: `collectDeclaredCheckIds` を `oracle-test-trace.ts` の隣に置くか、同 file の `ORACLE_ID` を export して共有するかは、実装の時に決める (どちらでも契約は変わらない)。
3. **FR-082 との合意**: §3 の `Roadmap` 型と `loadRoadmap` の戻り値を FR-082 の契約が前提にすること。FR-082 の契約 PR (#2082) の側で、本書の型を参照して二重に定義しないことを確かめる。
