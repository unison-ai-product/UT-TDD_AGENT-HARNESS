---
title: "L7 ロードマップの正本 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/roadmap-canonical.md
status: confirmed
updated: 2026-12-16
issue: 2084
---

# ロードマップの正本 テスト設計 (issue #2084、UTV4-FR-081 / UTV4-AC-097)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/roadmap-canonical.md` である。oracle ID は `CANDIDATE-U-RMAP-001`〜`020` (`017`〜`019` は L6 §3.4 の 4 条件の改訂、2026-12-16、#1078) を、未実装の oracle の規約どおり `CANDIDATE-` 接頭辞で本書に一意に宣言する (Red の test が citation する昇格の時点で formal ID にする)。共有の `L7-unit-test-design.md` と `function-spec.md` には触れない。FR-082 (`roadmap next`、#2082) の oracle は別の文書が持ち、本書は入力の形 (L6 §3) だけを定める。

## 2. AC-097 との対応

| AC-097 の項目 | 判定する oracle |
|---|---|
| (a) 依存が循環する正本 | `CANDIDATE-U-RMAP-001` |
| (b) 出口の条件が文章だけの工程 | `CANDIDATE-U-RMAP-002`、`003` |
| (c) 存在しない親 Issue を指す工程 | `CANDIDATE-U-RMAP-004`、`007` |
| (d) 個々の Issue の割り当てを正本に書く | `CANDIDATE-U-RMAP-005` |
| 正しい正本は pass する | `CANDIDATE-U-RMAP-006` |
| 付随する契約 (決定性・副作用なし・共有の読み込み・CI の配線と失敗の伝播・実 file・status の障害時) | `CANDIDATE-U-RMAP-008`〜`016` |
| 工程間の 4 条件 (L6 §3.4。着手条件の `start_after`、2 つのグラフの循環、実 file の値) | `CANDIDATE-U-RMAP-017`〜`019` |

AC-097 は、(a)〜(d) が全て fail し、正しい正本が pass するときに合格とする。FR-081 の完了条件 (`roadmap check` が CI で fail-close) は、`CANDIDATE-U-RMAP-011`、`014`、`013` で判定する。

## 3. fixture

- **基準の正本の fixture** (全検査を通る。各 oracle で 1 点だけ壊す): `schema_version: "ut-tdd.roadmap/v1"`、3 工程。
  - `S01`: title `基準 1`、`parent_issue: 3101`、lane `control`、`depends_on: []`、`entry: []`、`exit: [{kind: "oracle", id: "UTV4-AC-097"}]`。
  - `S02`: title `基準 2`、`parent_issue: 3102`、lane `claude`、`depends_on: ["S01"]`、`entry: [{kind: "command", argv: ["npm", "run", "typecheck"]}]`、`exit: [{kind: "oracle", id: "AT-FIXTURE-001"}, {kind: "command", argv: ["node", "dev/scripts/fixture-check.mjs"]}]`。
  - `S03`: title `基準 3`、`parent_issue: 2084`、lane `codex`、`depends_on: ["S02"]`、`entry: []`、`exit: [{kind: "oracle", id: "UTV4-AC-084"}]`。
- `catalog` は fixture で与える: `oracleIds` = {`UTV4-AC-097`、`UTV4-AC-084`、`AT-FIXTURE-001`}、`cliCommands` = {`roadmap`、`status`}、`fileExists` は `dev/scripts/fixture-check.mjs` と `dev/scripts/fixture-marker.mjs` だけ真、`npmScripts` = {`typecheck`}。実 file は読まない (`013` を除く)。
- `IssueResolver` は fixture で与える: `3101` は Issue (**closed**)、`3102` は Issue (open)、`2084` は Issue (open)、`2069` は PR、`9999` は存在しない、`7777` は `Unavailable`。実ネットワークは使わない。
- `SubIssueSource` は fixture で与える (親 `2084` の子 `3001`、`3002`、さらに `3001` の子 `3003`)。`IssueStateSource` は `3001` を open、`3002` を closed、`3003` を open とする。

## 4. oracle

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `CANDIDATE-U-RMAP-001` | (a) 依存の循環 | 入力: (i) `S01 → S02 → S03 → S01` の循環、(ii) `S02` が自分自身に依存する自己参照。期待: どちらも `checkRoadmap` が `RM-CYCLE` を返し、`roadmap check` は終了符号 1。(i) の `detail` は経路を `S01, S02, S03, S01` の形で 1 回だけ載せる。反例: 循環を見落として pass する、自己参照を見落とす、経路が毎回違う順序で出る |
| `CANDIDATE-U-RMAP-002` | (b) 出口が文章だけ・空・文章を包んだだけ | 入力: (i) `exit: ["テストが通ること"]` (文字列だけ)、(ii) `exit: []`、(iii) `exit` の key が無い、(iv) `{kind: "command", argv: []}`、(v) `{kind: "other"}`、(vi) `{kind: "command", argv: ["テストが通ること"]}` (文章を command で包む)、(vii) `{kind: "command", argv: ["tests", "pass"]}`、(viii) `{kind: "command", argv: ["node", "no-such.mjs"]}`、(ix) `{kind: "command", argv: ["npx", "foo"]}`、(x) `{kind: "command", argv: ["npm", "run", "no-such-script"]}`。期待: (i)(iii)(iv)(v) は `RM-SHAPE`、(ii) は `RM-EXIT-EMPTY`、(vi)〜(x) は `RM-COND-COMMAND-INVALID`。いずれも終了符号 1。基準の fixture の `command` (`npm run typecheck`、`node dev/scripts/fixture-check.mjs`) は通る。反例: 文字列の条件を許す、空の出口を許す、文章を object で包んだだけで通る、`npx` を許す |
| `CANDIDATE-U-RMAP-003` | (b) 存在しない検査 ID と、台帳外の実在の ID | 入力: (i) `exit: [{kind: "oracle", id: "UTV4-AC-999"}]` (`catalog.oracleIds` に無い)、(ii) `{kind: "oracle", id: "AT-FIXTURE-001"}` (acceptance 台帳の外だが `oracleIds` にある、基準の `S02` の出口)。期待: (i) は `RM-COND-UNKNOWN-ORACLE`、終了符号 1。(ii) と `UTV4-AC-097` は通る。反例: 実在を確かめず通る、acceptance 台帳の ID だけを許して `AT-*` を拒否する |
| `CANDIDATE-U-RMAP-004` | (c) 存在しない・種類が違う・重複する親 Issue | 入力: (i) `parent_issue: 9999` (存在しない)、(ii) `parent_issue: 2069` (PR)、(iii) `S01` の `parent_issue` を `3102` に変え、`S02` と同じにする (他の工程は基準のまま、`S03` は `2084`)。期待: (i)(ii) は `verifyParents` が `{kind: "checked"}` で `RM-PARENT-MISSING` を返す、(iii) は `checkRoadmap` が、工程の出現順で **後ろの `S02`** について `RM-PARENT-DUP` を 1 件返す (`path` は `stages[1].parent_issue`、`detail` に先の工程 `S01` を載せる)。終了符号 1。closed の親 (基準の `S01` の `3101`) は、変えない基準の入力では違反にしない。反例: PR を Issue として通す、重複を許す、存在しない番号を通す |
| `CANDIDATE-U-RMAP-005` | (d) Issue の割り当ての混入 | 入力: (i) 工程に `issues: [3001, 3002]` の key、(ii) 工程に `children: [3001]`、(iii) `title: "S02 (#3001 を含む)"`、(iv) `title` に `https://github.com/o/r/issues/3001`、(v) `command` の `argv` に `"#3001"`、(vi) 一般の未知の key `note: "x"`、(vii) `title: "工程の対象 Issue は 3001"`、(viii) `argv: ["node", "dev/scripts/fixture-check.mjs", "--issue=3001"]`、(ix) `argv: ["node", "dev/scripts/fixture-check.mjs", "--issue", "3001"]`、(x) `title: "S02 3001"`、(xi) `title: "canary.14 の工程"` (許される。2 桁以下)、(xii) (i) と (iii) が同時にある正本、(xiii) `argv: ["node", "dev/scripts/fixture-check.mjs", "工程の対象 Issue は 3001"]` (command として実在確認を通るが、番号を含む)。期待: (i)(ii) は `loadRoadmap` が `violations` で `RM-ASSIGN-KEY`、(vi) は `loadRoadmap` が `RM-SHAPE`、(iii)(iv)(v)(vii)〜(x)(xiii) は `checkRoadmap` が `RM-ASSIGN-EMBEDDED`。(xi) は違反なし。(xii) は `RM-ASSIGN-KEY` だけが報告される (L6 §4)。いずれの違反も CLI で終了符号 1。`parent_issue` の integer は違反にしない。反例: 未知 key だけを落として文字列の混入を通す (または逆)、`--issue=3001` や分離した `"3001"` や裸の番号を通す、(xi) を落とす、割り当て key が `RM-SHAPE` に埋もれる |
| `CANDIDATE-U-RMAP-006` | 正しい正本は pass | 入力: §3 の基準の fixture (3 工程。親 `3101` (closed)・`3102` (open)・`2084` (open) は全て Issue として存在し、全ての条件が正しい)。期待: `loadRoadmap` が `{kind: "ok"}`、`checkRoadmap` が空、`verifyParents` が `{kind: "checked", violations: []}`、`roadmap check` は終了符号 0。反例: 正しい正本を fail にする (過剰な検査)、`entry` が空の工程や closed の親を fail にする |
| `CANDIDATE-U-RMAP-007` | 親 Issue を確認できないとき | 入力: (i) `S02` の `parent_issue: 7777` (`Unavailable`)、`--offline` なし、(ii) 同じ正本に `--offline`、(iii) file が存在しない。期待: (i) は `verifyParents` が `{kind: "unavailable", unresolved: [7777]}` を返し (空の違反の配列ではない)、`roadmap check` は終了符号 3 (fail-close、違反 (1) とは別)、(ii) は親 Issue を確認せず、他の検査が違反なしなら終了符号 4 (pass の 0 とは別)、(iii) は `loadRoadmap` が `{kind: "unreadable"}` を返し、終了符号 3。`unavailable` と `unreadable` は CLI まで終了符号 3 として伝わる。反例: (i) を空の違反として返し pass (0) にする、(ii) を 0 にする、(i) を違反 (1) と区別しない、(iii) を違反の一覧にする |
| `CANDIDATE-U-RMAP-008` | 決定性 | 入力: 違反を複数含む同じ正本 (循環、空の出口、重複する親を含む) を 2 回 `checkRoadmap` に渡す。工程の並びを変えない。期待: 戻り値が 2 回とも完全に同一 (順序: 工程の出現順 → code の表の順 → `path` の辞書順)。反例: 実行ごとに違反の順序が変わる |
| `CANDIDATE-U-RMAP-009` | 検査は command を実行しない | 入力: `exit` に、実行すると marker file を書く実在の fixture script を呼ぶ合法な `{kind: "command", argv: ["node", "dev/scripts/fixture-marker.mjs"]}` を置いた正本 (§3 の `catalog` で実在、形は L6 §3.2 を満たす)。期待: `roadmap check` と `roadmap status` を流しても marker が作られない。形の検査だけが行われ、基準の fixture と同様に pass する。反例: command を実行して marker が作られる |
| `CANDIDATE-U-RMAP-010` | 現在地は出力だけで、導出は sub-issue から | 入力: §3 の基準の fixture と `SubIssueSource` / `IssueStateSource` の fixture で `roadmap status --json` を流す。期待: 親 `2084` の工程の子孫が `[3001, 3002, 3003]` と導かれ、状態の件数が open 2・closed 1 になる (正本 file には Issue の番号が無いまま)。出力は取得時刻を持つ。実行の前後で、tracked な file が 1 つも変わらない (`git status` が空のまま)。書いてよいのは `.ut-tdd/cache/roadmap-status.json` だけ (gitignore)。反例: 現在地を tracked な file へ書く、導出の結果を正本へ書き戻す |
| `CANDIDATE-U-RMAP-011` | CI の static job への配線 | 入力: `.github/workflows/harness-check.yml`。期待: static job が `ut-tdd roadmap check` を `--offline` なしで呼ぶ。job の `permissions` は、`contents: read` に `issues: read` が足されるだけで、他の権限と secret を足さない。反例: `--offline` で呼ぶ (CI で未検証のまま通る)、書き込み権限を足す、配線が無い。(この oracle の実装は L6 §8 の未決 1 の PO 承認が前提で、承認が出るまで Red のまま) |
| `CANDIDATE-U-RMAP-014` | CI での失敗の伝播 | 入力: `.github/workflows/harness-check.yml` と、`001`〜`007` の各 fixture での `roadmap check` の終了符号。期待: (i) `roadmap check` を呼ぶ step と job に `continue-on-error` が無い、step の `run` が失敗を握りつぶさない (`set +e` や、末尾に `true` を足して終了符号を常に成功にする記述を含まない)、step に条件付きの skip (`if:`) が無い。(ii) 集約の job `harness-check` の `needs` に static job が含まれ、集約が static job の失敗で失敗する。(iii) `001`〜`005` の各違反の fixture は終了符号 1、`007` (i) は 3、`007` (ii) は 4 で、いずれも 0 でない (CI の step が失敗する)。反例: `continue-on-error: true`、末尾に `true` を足す記述、条件付き skip、集約の `needs` から外れる、照会不能が終了符号 0 |
| `CANDIDATE-U-RMAP-015` | status の障害時 | 入力: (i) GitHub を読めない fixture で、事前に取得した保存結果 (`.ut-tdd/cache/roadmap-status.json`、取得時刻つき) がある、(ii) 読めず、保存結果が無い初回。期待: (i) は保存結果を `stale: true` と元の取得時刻つきで出し、終了符号 0、(ii) は file の内容だけ (`members: null`、`stale: true`、`snapshot: "none"`) を出し、終了符号 0。どちらも tracked な file を変えない。反例: 読めないとき終了符号が非 0、保存結果が無いのに子孫の件数を捏造する、古い結果を `stale` なしで出す |
| `CANDIDATE-U-RMAP-012` | 工程 id の重複・未定義の依存 | 入力: (i) `S02` を 2 回置く、(ii) `S03` が `depends_on: ["S99"]`。期待: (i) は `RM-ID-DUP`、(ii) は `RM-DEP-UNKNOWN`。終了符号 1。反例: 重複を許す、未定義の依存を無視する |
| `CANDIDATE-U-RMAP-016` | 宣言された検査 ID の収集 | 入力: repo の実際の文書に対して `collectDeclaredCheckIds` を流す。期待: 結果に、`UTV4-AC-097` (acceptance 台帳)、`AT-CANARY-UPGRADE-005` (L12 の表の宣言)、本書 §7 の表で宣言した工程の出口の受入、`U-RTUPD-001` (L7 の正式な宣言)、`CANDIDATE-U-RMAP-001` (本書の宣言) が全て含まれる。`U|IT|ST|P|M` の部分は `oracle-test-trace.ts` の `ORACLE_ID` の結果と一致する。`AT-*`・`CANDIDATE-*`・`UTV4-AC-NNN` のそれぞれについて、箇条書き・本文・表の 2 列目以降で触れただけのものは集めない (表の先頭のセルの宣言は集める)。反例: `AT-*` や `CANDIDATE-` を取りこぼす、`ORACLE_ID` と別の規則で `U-*` を数える、表で宣言していない `AT-*` を宣言として扱う |
| `CANDIDATE-U-RMAP-013` | 実 file の pass | 入力: repo の `dev/docs/governance/roadmap.json` (実装 Green の PR が置く、工程 ①〜⑪)。期待: `loadRoadmap` と `checkRoadmap` が違反なし (実 acceptance 台帳に対して)。各工程の `exit` は `oracle` だけで、`catalog.oracleIds` に宣言された ID を指す。L6 §3 の末尾の表の出口 (①・④・⑪) を完全一致で固定する。README の「現在地」の節が、`ut-tdd roadmap status` への参照に置き換わっている。反例: 実 file が検査に落ちる、README に手で保守する現在地の表が残る。(実 file が無い間は Red) |
| `CANDIDATE-U-RMAP-017` | `start_after` の形と既定 (L6 §3.4) | 入力: (i) 基準の正本 (`start_after` なし)、(ii) `S03` に `start_after: ["S01"]`、(iii) `S03` に `start_after: []`、(iv) `S03` に `start_after: ["S99"]`、(v) `S03` に `start_after: "S01"` (配列でない)、(vi) `S03` に `start_after: [1]`。期待: (i)〜(iii) は `loadRoadmap` が `ok`、`checkRoadmap` が違反なし。(i) の `roadmap` の `S03` に `start_after` の key は無く (省略が保たれる)、(iii) の `S03` は `start_after: []` を持つ (省略と区別される)。(iv) は `RM-DEP-UNKNOWN` を 1 件 (`path` は `stages[2].start_after[0]`)、終了符号 1。(v)(vi) は `RM-SHAPE`、終了符号 1。反例: 省略を `[]` と同じに扱う、`start_after` の未定義の工程を見落とす、`start_after` を未知の key として拒否する |
| `CANDIDATE-U-RMAP-018` | 着手と公開の 2 つのグラフの循環 (L6 §3.4) | 入力: (i) `S01` に `start_after: ["S03"]` (`S02`・`S03` は `start_after` を書かず `depends_on` を継承)。(ii) `S01` に `start_after: ["S02"]`、`S02` に `start_after: []` (着手のグラフは `S01 → S02`、公開のグラフは `S02 → S01`)。(iii) 全工程に `start_after: []` を置き、`S01` の `depends_on` を `["S03"]` にする。期待: (i) は着手のグラフの循環で `RM-CYCLE` を 1 件、`detail` は経路を `S01, S03, S02, S01` の形で 1 回だけ載せる。(ii) は違反なし (2 つのグラフを合わせると循環に見えるが、事象の順序 `S01` の完了 → `S02` の着手 → … は実行できる)。(iii) は公開のグラフの循環で `RM-CYCLE` (`start_after` で着手のグラフが空でも見落とさない)。反例: 2 つのグラフを合わせて (ii) を循環と判定する、着手のグラフで `depends_on` の継承を忘れて (i) を見落とす、`start_after` があると公開のグラフの検査を省く |
| `CANDIDATE-U-RMAP-019` | 実 file の 4 条件の値 (L6 §3.4 の工程 ②〜⑦ の表) | 入力: repo の `dev/docs/governance/roadmap.json`。期待: `loadRoadmap` と `checkRoadmap` が違反なし。`S03` の `start_after` は `["S01"]`、`S04`〜`S07` の `start_after` は `[]`。`S02` と `S08`〜`S11` は `start_after` の key を持たない。`S02`〜`S11` の `depends_on` は改訂前と同じ直列 (`S04` の `depends_on` は `["S03"]` のまま)。反例: ④ の `depends_on` から `S03` を消して公開の順序を失う、④ の着手条件に `S03` が残る、⑧ 以降の直列を崩す。(実 file を変える実装の PR までは Red) |
| `CANDIDATE-U-RMAP-020` | 入口の oracle の拒否 (L6 §3) | 入力: `S03` の `entry` に `{kind: "oracle", id: "UTV4-AC-097"}`。期待: `loadRoadmap` が `RM-SHAPE`。反例: 受け付けて、その工程を永久に選ばない実装 |

## 5. Red の順序

契約 PR (本書と対の L6) → Red (`dev/tests/roadmap-canonical-red.test.ts`、`CANDIDATE-U-RMAP-001`〜`010`、`012`、`015`、`016` は `it.fails`。`011`、`014`、`013` は実装の前提 (PO 承認、実 file の配置) が揃うまで Red のまま) → 昇格 (本書の正式宣言と Red の test-label citation を formal ID に揃える) → Green (L6 §7 の 3 つに分ける) → Refactor。`017`〜`019` (2026-12-16 の改訂) は、schema と `checkRoadmap` の実装の PR で Red → Green にする。`019` は同じ PR で `roadmap.json` に L6 §3.4 の値を入れて Green にする。

## 6. 未決 (L6 §8 と同じ)

- CI の static job への `issues: read` の追加は PO の承認が要る (`011` の前提)。
- `catalog.oracleIds` の宣言の収集に `UTV4-AC-NNN` を載せる方法 (L6 §8 の未決 2)。
- FR-082 の契約が本書の `Roadmap` 型を前提にすることの確認。

## 7. 工程の出口の受入 (2026-12-02 の改訂で追加)

ロードマップの工程の出口のうち、要件の AC (`UTV4-AC-NNN`) や既存の受入 (`AT-*`) だけでは工程全体を受けないものを、ここで宣言する。手順は人の運用を含むため、機械検証は無い。

| 受入 ID | 工程 | 手順と合格条件 | 機械検証 |
|---|---|---|---|
| `AT-RMAP-S01-001` | ① 現行のリリースパックを出す (親 #946) | README の ① の完了条件 3 点を全部確かめる。(1) canary.6 が公開されている (公開記録)。(2) その公開 tag の asset から、`L12-pack-internal-canary-test-design.md` の配布受入 (015〜019) と、SessionStart の起動性能の受入 (`L7-session-start-order-test-design.md`) が PASS している。(3) #418 が close されている。合格条件: 3 点の証跡 (公開記録、受入の記録、#418 の状態) が #946 にあり、別 tag の受入で代えていない | 無し (完了済みの工程の記録の照合。結果は #946 に記録する) |
| `AT-RMAP-S04-001` | ④ 新ディレクトリ構成へ再編 (親 #2196) | canary.14 と canary.15 の **両方** を起点にして、再編後の版へ版上げする。合格条件: 両方の起点で、更新・保持の確認・rollback が成功する。片方の起点だけの成功は不合格 | 無し (起点ごとの実行記録を #2196 に記録する) |
| `AT-RMAP-S11-001` | ⑪ 別プロジェクトの案件にチームで投入 (親 #2197) | 1.0.0 以降の Pack を、本 repo ではない別プロジェクトの repo に、2 人以上のチーム運用で導入する。Issue → PR → 非著者 family の review → `ut-tdd pr merge` の 1 周期を回す。合格条件: 導入先で setup と `doctor` が exit 0 で終わる。周期の PR に非著者の review の証跡と merge の記録が残る。導入と周期の記録が #2197 にある | 無し (運用での受入。結果は #2197 に記録する) |
| `AT-RMAP-S02-001` | ② 設計正本を凍結し PLAN を退役させる (親 #958) | README の ② の完了条件 2 点を両方確かめる。(1) `docs/plans/` を消した状態で doctor とテストが通る。(2) PLAN にだけあった未実装の契約が、設計文書の「未実装の目標契約」か open の Issue に残っている (退役の PR で確認)。合格条件: 退役 commit の SHA と 2 点の証跡が #958 にある。片方だけは不合格 | 無し (運用での受入。結果は #958 に記録する) |
| `AT-RMAP-S03-001` | ③ 自己導入と Pack 経由の版上げ・rollback (親 #961) | 最新 canary を開発ハーネス自身へ Pack consumer として導入し、次の canary へ Pack 経由で更新する。同じ consumer root で導入 → 執筆 → 独立レビュー → merge gate の E2E を、版上げと rollback の前後で実測する。さらに README の ③ の残り 2 条件を確かめる。(a) 前の版へ戻す rollback に加え、**source の CLI で動ける緊急時の退避路**が用意され、実際に退避路から `ut-tdd status` と `doctor` を実行できる。(b) **別プロジェクトの repo** へ Pack を投入し、そこで得たフィードバックが受け付けられ、blocker はその周期で直し、blocker 以外は ⑤ か ⑥ の backlog の Issue に積まれている。(c) **④ の再編版を使う経路** (2026-12-16 の改訂、#1078 の決定 1・4): canary.16 → 再編版 → canary.16 の版上げと戻しを実測し、旧構成との互換と、旧版が読めない記録を持つときの戻しが正しく拒否されることを確かめる。再編版は、④ の再編が main に合流した後の commit から作った **未公開の Pack** である (公開した canary を要件にしない。④ の公開は ③ の完了を待つので、要件にすると待ち合わせになる。L6 §3.4)。実記録を保持した正常な復旧の経路 (再編版 → ⑤ の配布版 → 再編版) は、⑤ の配布版が ③ の完了を推移的に前提とするため、本受入には含めない。合格条件: 更新・保持確認・rollback が成功し、E2E が前後とも通る。 (c) の版上げ・戻しが成功し、再編版を作った commit の SHA が記録されている。加えて、退避路の実行記録 (コマンドと exit code)、別プロジェクトの repo 名と投入した Pack の版、フィードバックの Issue 一覧 (blocker の是正 PR と backlog の積み先) が #961 にある。**不合格条件**: 退避路の実行記録が無い。別プロジェクトへの投入記録が無い、または本 repo への導入だけで代えている。(c) の実測が無い、または再編版の元の commit が記録されていない。フィードバックの仕分け (blocker / backlog) が無い。いずれか 1 点でも欠ければ不合格 | 無し (運用での受入) |
| `AT-RMAP-S05-001` | ⑤ リバースリファクタリングで責務を分割する (親 #1084) | README の ⑤ は「**実装を製本として設計を検証・修正**し、責務を分割する」である。責務の分割を終えた実装に対し、④ と同じ受入 (`AT-RMAP-S04-001` の手順) を回し、結果に差が無いことを確かめる。これに加えて、設計の検証・修正を確かめる。(a) 分割した各責務について、実装と設計文書を突き合わせた検証記録 (対象 module、設計文書と revision、ずれの有無と原因判定) が残っている。(b) ずれがあったものは、設計が古いなら設計文書を実装に合わせて修正した PR、設計の欠陥なら Redesign の PR、実装だけの欠陥なら Red / Green の修理 PR に紐づいている。(c) 分割後の module 構成が設計文書の責務の記述と一致している。合格条件: 分割の対象が全部完了し、受入の結果が分割前と一致し、(a)(b)(c) の証跡が #1084 にある。**不合格条件**: 設計文書を 1 件も直さず実装の分割だけを終えている (ずれが 0 件の場合は、全対象について突き合わせ記録で「ずれ無し」と示せなければ不合格)。ずれが残ったまま、原因判定と対応 PR が無い。分割後の構成が設計文書と食い違う | 無し (運用での受入) |
| `AT-RMAP-S06-001` | ⑥ 要件を再整理して凍結する (親 #1005) | 要件の集合を全部凍結し、版割当と trace を再計算して確定する。④ が依存する 3 点は見直さない。合格条件: 凍結の記録、版割当、trace の再計算結果が #1005 にある。一部の要件だけの凍結は不合格 | 無し (運用での受入) |
| `AT-RMAP-S07-001` | ⑦ テンプレートとスキルを補強する (親 #877) | consumer へ配るテンプレートとスキルの補強を全部終え、次の canary で配布する。合格条件: 補強の対象一覧が全部完了し、配布した版で consumer に反映されたことが #877 に記録されている | 無し (運用での受入) |
| `AT-RMAP-S08-001` | ⑧ 実装・内部デプロイ・リリースのサイクル (親 #1142) | 実装 → 内部デプロイ → リリースを 1 周回し、「版のはしご」の各版 (0.3.0 / 0.4.0 / 0.5.0) を canary で出す。README の ⑧ の残り 2 条件を確かめる。(a) **GitHub Issue を正本とする運用**と**二重着手の防止** (README の「簡易の複数人運用」のうち 0.3.0 で整える部分) が最初の版で入っており、運用の記録 (着手宣言の方法と、二重着手を検出または拒否した実例か検査) がある。tracked のチケット正本は作っていない。(b) **⑨ の対象範囲と完了条件が ⑧ の終わる前に確定**している。確定した文書 (path と revision) と確定した時点 (commit SHA または日時) が #1142 にあり、確定時点が ⑧ の最終版 (0.5.0) の公開より前である。合格条件: 各版の公開記録、周期ごとの内部デプロイの記録に加え、(a) の運用記録と (b) の確定文書・確定時点が #1142 にある。**不合格条件**: 各版の公開記録だけで (a) か (b) の証跡が無い。⑨ の対象範囲または完了条件のどちらかが未確定。確定時点が 0.5.0 の公開より後。一部の版だけの公開。いずれも不合格 | 無し (運用での受入) |
| `AT-RMAP-S09-001` | ⑨ リバース工程に入り設計と検証を行う (親 #766) | リバース工程の設計と検証を、⑧ の終わる前に決めた対象範囲と完了条件の全部について終え、1.0.0-rc を出す。**⑨ の対象範囲と完了条件が未確定の間 (`AT-RMAP-S08-001` の (b) の確定文書と確定時点が無い間) は、本受入は判定不能であり、合格にも不合格にもせず、判定を保留する** (対象が無いまま「全部終えた」と判定してはならない)。確定後の合格条件: 確定文書が列挙した対象範囲の全部の完了と rc の公開記録が #766 にある。確定した文書に無い範囲を足して合格にすることはできない | 無し (運用での受入) |
| `AT-RMAP-S10-001` | ⑩ 設計正本を直し製本してフル Pack をデプロイする (親 #1033) | README の ⑩ は「設計正本を直し、**設計・実装・仕様書を整え**、フル Pack をデプロイする。運用マニュアル (Word) と構築時の設計書 (Excel) を正本から一方向に書き出す」である。1.0.0 のフル Pack を公開し、Word / Excel を正本から書き出す。これに加えて次を確かめる。(a) **設計正本の修正**: ⑨ の検証で見つかったずれについて、設計正本を直した PR の一覧と、未修正のずれが 0 件であることの記録。(b) **設計・実装・仕様書の整備**: 設計文書、実装、仕様書の 3 者が対応していることを示す突き合わせ記録 (対象、revision、不一致の件数 0)。(c) 書き出しは正本から一方向であり、書き出し物から正本へ逆流した変更が無い (書き出しの元 revision と生成物の対応を記録する)。合格条件: 1.0.0 の公開記録と、Word / Excel の書き出しが正本の revision と対応した記録に加え、(a)(b)(c) の証跡が #1033 にある。**不合格条件**: 公開と書き出しの記録だけで (a) か (b) の証跡が無い。未修正のずれが残る。設計・実装・仕様書のいずれかが他と不一致。書き出し物を直接編集した形跡がある | 無し (運用での受入) |
