---
title: "L7 ロードマップの正本 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/roadmap-canonical.md
status: draft
updated: 2026-12-01
issue: 2084
---

# ロードマップの正本 テスト設計 (issue #2084、UTV4-FR-081 / UTV4-AC-097)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/roadmap-canonical.md` である。oracle ID は `CANDIDATE-U-RMAP-001`〜`013` を、未実装の oracle の規約どおり `CANDIDATE-` 接頭辞で本書に一意に宣言する (Red の test が citation する昇格の時点で formal ID にする)。共有の `L7-unit-test-design.md` と `function-spec.md` には触れない。FR-082 (`roadmap next`、#2082) の oracle は別の文書が持ち、本書は入力の形 (L6 §3) だけを定める。

## 2. AC-097 との対応

| AC-097 の項目 | 判定する oracle |
|---|---|
| (a) 依存が循環する正本 | `CANDIDATE-U-RMAP-001` |
| (b) 出口の条件が文章だけの工程 | `CANDIDATE-U-RMAP-002`、`003` |
| (c) 存在しない親 Issue を指す工程 | `CANDIDATE-U-RMAP-004`、`007` |
| (d) 個々の Issue の割り当てを正本に書く | `CANDIDATE-U-RMAP-005` |
| 正しい正本は pass する | `CANDIDATE-U-RMAP-006` |
| 付随する契約 (決定性・副作用なし・共有の読み込み・CI の配線・実 file) | `CANDIDATE-U-RMAP-008`〜`013` |

AC-097 は、(a)〜(d) が全て fail し、正しい正本が pass するときに合格とする。FR-081 の完了条件 (`roadmap check` が CI で fail-close) は、`CANDIDATE-U-RMAP-011`、`013` で判定する。

## 3. fixture

- 正本の fixture は、テスト内で組み立てる小さな `roadmap.json` の内容 (3 工程: `S01`、`S02`、`S03`、`S02` は `S01` に、`S03` は `S02` に依存) を基準にし、各 oracle で 1 点だけ壊す。基準の fixture は全検査を通る。
- `catalog` (acceptance 台帳の ID の集合) は fixture で与える (例: `UTV4-AC-097`、`UTV4-AC-084`)。実 file は読まない (`013` を除く)。
- `IssueResolver` は fixture で与える: 番号 `2084` は Issue、`2069` は PR、`9999` は存在しない、`7777` は `Unavailable`。実ネットワークは使わない。
- `SubIssueSource` は fixture で与える (親 `2084` の子 `3001`、`3002`、さらに `3001` の子 `3003`)。

## 4. oracle

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `CANDIDATE-U-RMAP-001` | (a) 依存の循環 | 入力: (i) `S01 → S02 → S03 → S01` の循環、(ii) `S02` が自分自身に依存する自己参照。期待: どちらも `checkRoadmap` が `RM-CYCLE` を返し、`roadmap check` は終了符号 1。(i) の `detail` は経路を `S01, S02, S03, S01` の形で 1 回だけ載せる。反例: 循環を見落として pass する、自己参照を見落とす、経路が毎回違う順序で出る |
| `CANDIDATE-U-RMAP-002` | (b) 出口が文章だけ・空 | 入力: (i) `exit: ["テストが通ること"]` (文字列だけ)、(ii) `exit: []`、(iii) `exit` の key が無い、(iv) `{kind: "command", argv: []}`、(v) `{kind: "other"}`。期待: (i) は `RM-SHAPE`、(ii) は `RM-EXIT-EMPTY`、(iii)(iv)(v) は `RM-SHAPE`。いずれも終了符号 1。反例: 文字列の条件を許す、空の出口を許す、`argv` が空の command を許す |
| `CANDIDATE-U-RMAP-003` | (b) 存在しない検査 ID | 入力: `exit: [{kind: "oracle", id: "UTV4-AC-999"}]` (台帳に無い)。期待: `RM-COND-UNKNOWN-ORACLE`、終了符号 1。台帳に有る `UTV4-AC-097` は通る。反例: 実在を確かめず通る (実質が文章の ID) |
| `CANDIDATE-U-RMAP-004` | (c) 存在しない・種類が違う・重複する親 Issue | 入力: (i) `parent_issue: 9999` (存在しない)、(ii) `parent_issue: 2069` (PR)、(iii) `S01` と `S02` が同じ `parent_issue: 2084`。期待: (i)(ii) は `verifyParents` が `RM-PARENT-MISSING`、(iii) は `checkRoadmap` が `RM-PARENT-DUP`。終了符号 1。open / closed の別では違反にしない。反例: PR を Issue として通す、重複を許す、存在しない番号を通す |
| `CANDIDATE-U-RMAP-005` | (d) Issue の割り当ての混入 | 入力: (i) 工程に `issues: [3001, 3002]` の key、(ii) 工程に `children: [3001]`、(iii) `title: "S02 (#3001 を含む)"`、(iv) `title` に `https://github.com/o/r/issues/3001`、(v) `command` の `argv` に `"#3001"`、(vi) 一般の未知の key `note: "x"`。期待: (i)(ii) は `RM-ASSIGN-KEY`、(iii)(iv)(v) は `RM-ASSIGN-EMBEDDED`、(vi) は `RM-SHAPE`。いずれも終了符号 1。`parent_issue` の integer は違反にしない。反例: 未知 key だけを落として文字列の混入を通す (または逆)、`#` を含まない番号の混入 (`--issue=3001` の argv) は対象外であることを取り違える |
| `CANDIDATE-U-RMAP-006` | 正しい正本は pass | 入力: 基準の fixture (3 工程、全ての親 Issue が存在し、全ての条件が正しい)。期待: `loadRoadmap` が成功し、`checkRoadmap` と `verifyParents` が空、`roadmap check` は終了符号 0。反例: 正しい正本を fail にする (過剰な検査)、`entry` が空の工程を fail にする |
| `CANDIDATE-U-RMAP-007` | 親 Issue を確認できないとき | 入力: (i) `parent_issue: 7777` (`Unavailable`)、`--offline` なし、(ii) 同じ正本に `--offline`、(iii) file が存在しない。期待: (i) は終了符号 3 (fail-close、違反の一覧には出さない)、(ii) は親 Issue を確認せず、他の検査が違反なしなら終了符号 4 (pass の 0 とは別)、(iii) は終了符号 3。反例: (i) を pass (0) にする、(ii) を 0 にする、(i) を違反 (1) と区別しない |
| `CANDIDATE-U-RMAP-008` | 決定性 | 入力: 違反を複数含む同じ正本 (循環、空の出口、重複する親を含む) を 2 回 `checkRoadmap` に渡す。工程の並びを変えない。期待: 戻り値が 2 回とも完全に同一 (順序: 工程の出現順 → code の表の順 → `path` の辞書順)。反例: 実行ごとに違反の順序が変わる |
| `CANDIDATE-U-RMAP-009` | 検査は command を実行しない | 入力: `exit` に、実行すると marker file を書く `{kind: "command", argv: ["node", "-e", "<marker を書く>"]}` を置いた正本。期待: `roadmap check` と `roadmap status` を流しても marker が作られない。形の検査だけが行われ、基準の fixture と同様に pass する。反例: command を実行して marker が作られる |
| `CANDIDATE-U-RMAP-010` | 現在地は出力だけで、導出は sub-issue から | 入力: 基準の fixture と、`SubIssueSource` の fixture (親 `2084` の子 `3001`、`3002`、孫 `3003`) で `roadmap status --json` を流す。期待: 親 `2084` の工程の子孫が `[3001, 3002, 3003]` と導かれる (正本 file には Issue の番号が無いまま)。出力は取得時刻を持つ。実行の前後で repo の file が 1 つも変わらない (`git status` が空のまま)。GitHub を読めない fixture では `stale: true` の古い結果を出し、終了符号は 0。反例: 現在地を file へ書く、導出の結果を正本へ書き戻す、GitHub を読めないとき終了符号が非 0 になる |
| `CANDIDATE-U-RMAP-011` | CI の static job への配線 | 入力: `.github/workflows/harness-check.yml`。期待: static job が `ut-tdd roadmap check` を `--offline` なしで呼ぶ。job の `permissions` は、`contents: read` に `issues: read` が足されるだけで、他の権限と secret を足さない。反例: `--offline` で呼ぶ (CI で未検証のまま通る)、書き込み権限を足す、配線が無い。(この oracle の実装は L6 §8 の未決 1 の PO 承認が前提で、承認が出るまで Red のまま) |
| `CANDIDATE-U-RMAP-012` | 工程 id の重複・未定義の依存 | 入力: (i) `S02` を 2 回置く、(ii) `S03` が `depends_on: ["S99"]`。期待: (i) は `RM-ID-DUP`、(ii) は `RM-DEP-UNKNOWN`。終了符号 1。反例: 重複を許す、未定義の依存を無視する |
| `CANDIDATE-U-RMAP-013` | 実 file の pass | 入力: repo の `docs/governance/roadmap.json` (実装 Green の PR が置く、工程 ①〜⑪)。期待: `loadRoadmap` と `checkRoadmap` が違反なし (実 acceptance 台帳に対して)。各工程の `exit` は実在の `UTV4-AC-NNN` を指す。README の「現在地」の節が、`ut-tdd roadmap status` への参照に置き換わっている。反例: 実 file が検査に落ちる、README に手で保守する現在地の表が残る。(実 file が無い間は Red) |

## 5. Red の順序

契約 PR (本書と対の L6) → Red (`tests/roadmap-canonical-red.test.ts`、`CANDIDATE-U-RMAP-001`〜`010`、`012` は `it.fails`。`011` と `013` は実装の前提 (PO 承認、実 file の配置) が揃うまで Red のまま) → 昇格 (本書の正式宣言と Red の test-label citation を formal ID に揃える) → Green (L6 §7 の 3 つに分ける) → Refactor。

## 6. 未決 (L6 §8 と同じ)

- CI の static job への `issues: read` の追加は PO の承認が要る (`011` の前提)。
- acceptance 台帳以外の ID (L12 の `AT-*` など) を出口に書く必要が出た場合の範囲の拡張。
- FR-082 の契約が本書の `Roadmap` 型を前提にすることの確認。
