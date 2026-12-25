---
title: "L7 roadmap next test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/roadmap-next.md
parent_doc: dev/docs/design/harness/L6-function-design/roadmap-next.md
status: confirmed
updated: 2026-12-16
issue: 2082
---

# 次の作業の選定 テスト設計 (issue #2082、UTV4-AC-098)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/roadmap-next.md` (未実装の目標契約)。本書はその §2 決定、§4 選定、§5 出力、§6 予定外の PR、§7 終了コード、§8 古い結果を検証する oracle を定義する。共有の `L7-unit-test-design.md` には索引行を足さない。

候補 ID `CANDIDATE-U-RMNEXT-001`〜`033` (`033` は FR-081 §3.4 の 4 条件の改訂で追加、2026-12-16、#1078。`002b` `002c` `004b` `009b` を含む) を宣言する。oracle ファミリ ID `U-RMNEXT` は `git grep U-RMNEXT` で未使用を確認済み (2026-12-01、`bcd3eaf2f`)。正式 ID への昇格は、昇格 PR で 1:1 に行う (候補 ID の宣言だけでは正式 ID にならない)。

## 2. fixture の共通の約束

- すべて `selectNext(input)` (終了コードと出力は `renderRoadmapNext` / `exitCodeOf`) に値を直接渡す純粋関数の入力で作る。ファイルも `gh` も使わない。取得とキャッシュを使う `005` / `024` / `028` / `031` だけ、fake の `gh` と temp directory の `.ut-tdd/state/` を使う。
- 取得の層の fixture (#2125、L6 §8.1 / §8.2): 入口は `loadRoadmapNext(createRoadmapNextPorts(dir, roadmap, options), { lane, nowMs })`。fake の gh は `options.graphql` (repo の状態を持ち、呼び出しの query と timeout を記録する GraphQL の runner) で注入し、`startCheck` は全件 `free`、`runCommand` は常に終了コード 1、`clock` は固定 (予算の検査だけ呼ぶたびに進む時計) を与える。CLI の黒箱は、PATH の fake の `gh` (常に失敗し、呼び出しを記録する) で行う。snapshot の fixture は L6 §8.1 の形を literal で書く: `{ "schema_version": "roadmap-snapshot.v1", "fetchedAt": "2026-11-30T23:00:00Z", "input": <下の既定の入力から lane と nowMs を除いたもの>, "stalls": [] }`。期待値を実装の定数から組み立てない。
- `nowMs` = `2026-12-01T00:00:00.000Z`。lane = `claude`。
- 工程 (FR-081 `roadmap-canonical.md` §3 の `Roadmap`。`id` は `^S[0-9]{2,3}$`): `S01` = { `lane` `claude`、`parent_issue` 900、`depends_on` []、`entry` []、`exit` [oracle `UTV4-AC-098`] }、`S02` = { `lane` `claude`、`parent_issue` 910、`entry` [command `["ut-tdd","status"]`] で `entryStatus` は `unmet`、`exit` [oracle `UTV4-AC-097`] }、`S03` = { `lane` `codex`、`parent_issue` 920、`entry` []、`exit` [oracle `UTV4-AC-096`] }。選定の oracle は `entryStatus` を直接与える。`members` は `deriveStageMembers` の結果の fixture で、Issue の所属を与える。
- Issue の既定: OPEN、`members` で S01 に属する (`parent` = 900)、ラベルは `lane:claude` だけ (S03 の Issue は `lane:codex`)、`subIssueTotal` 0、`blockedBy` なし、`blockedByComplete` は `true`、`startStatus` は `free`、`createdAt` の既定は `2026-11-15T00:00:00Z` (fixture が書いたときだけ変える)。`entryStatus` の `S01` / `S03` は `met`、`roadmap` は `loadRoadmap` が `ok` を返したもの。fixture ごとに変えるのは書いた項目だけ。選定の入力は `selectNext`、結果の組み立ては `buildReport(selection, { fetchedAt: "2026-11-30T23:00:00Z", stale: false, stalls: [] })`。
- PR の既定: open、非 draft、ラベルなし、本文 `Refs #102`、`closingIssues` なし。
- 1 行は mutation を 1 本だけ殺す。標準出力の期待は文字列の完全一致で書く。

## 3. AC-098 との対応

| AC-098 | 内容 | oracle |
| --- | --- | --- |
| (a) | 同じ GitHub の状態で 2 回実行 | `001` |
| (b) | 依存が未解消の Issue を含む | `002` |
| (c) | 着手できる作業が無い | `003` |
| (d) | 工程に繋がる Issue を持たない PR | `004` |
| (e) | GitHub を読めない | `005` |
| (f) | 優先度の fixture (#101 P2 / #102 P0) | `006` |
| (g) | 古い順の fixture (#110 / #105 / #103、#120 / #121) | `007` |
| (h) | 着手済みの除外の fixture (#130 / #131 / #132) | `008` |
| (i) | 入口条件の fixture (#140 / #141) | `009` |
| (j) | 空の queue の fixture | `010` |

## 4. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-RMNEXT-001` (AC-098 a) | 同じ入力 (#101 P2 2026-11-01、#102 P0 2026-11-20) で、(1) `selectNext` を 2 回、(2) `issues` / `labels` / `prs` の順と object の key の順を入れ替えて 1 回、(3) text と `--json` をそれぞれ 2 回 | 3 つとも同じ結果。標準出力は `next: #102 lane=claude stage=S01 priority=P0 created=2026-11-20T00:00:00Z candidates=2 decided-by=priority runner-up=#101` で、2 回ともバイト列が同じ。`--json` もバイト列が同じ | 順序・key 順・実行回数で結果を変えない。結果に現在時刻や乱数を入れない |
| `CANDIDATE-U-RMNEXT-002` (AC-098 b) | #160 (P0、2026-11-01) の `blockedBy` が #161 (OPEN、S03 の Issue)。#162 (P2、2026-11-10) は依存なし | 選ぶのは #162。`excluded` に `{#160, dependency-unresolved}`。`candidates` は [162] | 未解消の Issue を、優先度が高いからと選ばない |
| `CANDIDATE-U-RMNEXT-002b` (AC-098 b の反例) | `002` の #161 を CLOSED にする | 選ぶのは #160 (P0)。`excluded` に #160 は無い | 依存が解消済みの Issue を除外し続けない。`blockedBy` が複数で 1 件だけ OPEN のときは除外のまま |
| `CANDIDATE-U-RMNEXT-002c` (AC-098 b の取得不完全) | `002` の #160 で `blockedBy` の取得済みの要素はすべて CLOSED だが `blockedByComplete = false` (51 件目以降が未取得) | 選ぶのは #162。`excluded` に `{#160, dependency-unresolved}`。`blockedByComplete = true` にすると #160 が選ばれる | ページが残った依存を「解消済み」と見なさない |
| `CANDIDATE-U-RMNEXT-003` (AC-098 c) | open の Issue は #170 だけで、`startStatus` が `claimed` | `outcome = none`。標準出力は `ready なし → control へ依頼` の 1 行 (完全一致)、終了コード 0 | 候補が無いのに別の Issue を選ばない。エラーにしない |
| `CANDIDATE-U-RMNEXT-004` (AC-098 d。検証は `selectNext` → `buildReport` → `renderRoadmapNext` / `exitCodeOf` の経路) | PR #301 は本文 `Refs #999` で #999 は `issues` に無い (工程に繋がらない)。PR #302 は `Refs #102` (#102 は S01)。`unplannedPrFailAfter` を (1) `2026-12-15T00:00:00Z`、`nowMs` = 12-01、(2) 同じ値で `nowMs` = `2026-12-15T00:00:00.000Z` (ちょうど)、(3) 同じ値で `nowMs` = `2026-12-14T23:59:59.999Z`、(4) `null` で `nowMs` = 2027-01-01 | `unplannedPrs` = [301]。(1) 標準エラーに `warning: unplanned-pr #301`、終了コード 0。(2) `fail: unplanned-pr #301`、終了コード 1。(3) 警告、0。(4) 警告、0。#302 はどの場合も出ない | 工程に繋がる PR を警告にしない。期間の前に fail にしない。期間の後に警告で止めない。`null` で fail にしない |
| `CANDIDATE-U-RMNEXT-004b` (AC-098 d の細目) | (a) 本文が `Closes #102`、(b) `closingIssues` = [102] で本文は空、(c) `Refs #999 #102` (複数)、(d) 引用行 `> Refs #102` と code fence の中の `Refs #102` だけ、(e) ラベル `dependencies` で参照なし、(f) draft の PR で参照なし、(g) 参照先 #103 が container (子を持つ) だが `members` で S01 に属する、(h) 参照先 #102 が CLOSED で `issues` に state を問わず含まれる (`members` で S01 に属する)、(i) 参照先 #999 が `issues` に無い | (a)(b)(c)(g)(h) は繋がる (closed の参照でも警告・fail にしない)。(i) は繋がらず警告。(d) は繋がらず警告。(e) は対象外で警告なし。(f) は draft でも警告 | 引用や fence の中の `Refs` で繋がったことにしない。`Refs` だけの契約 PR を予定外にしない |
| `CANDIDATE-U-RMNEXT-005` (AC-098 e) | `next-inputs` の取得 (fake の `gh`) が、キャッシュの中身は `001` の入力 (#101 P2 2026-11-01、#102 P0 2026-11-20、S01 / S02 / S03、`roadmap` と `members` を含む) と `fetchedAt` = `2026-11-30T23:00:00Z`。(1) キャッシュあり で失敗 (例外)、(2) キャッシュあり・10 秒の timeout、(3) キャッシュなしで失敗、(4) キャッシュあり・ページングの途中で失敗、(5) キャッシュあり・期間の後の予定外の PR あり、(6) キャッシュの後に現行の `roadmap.json` で S01 の `parent_issue` が未使用の 905 に変わっていて (`checkRoadmap` も通る正本の変更。`parent_issue` の重複にしない)、取得は失敗、(7) キャッシュが破損 (JSON でない)、`schema_version` 不一致 (`roadmap-snapshot.v0`)、または `fetchedAt` が `nowMs` より未来 (`2026-12-02T00:00:00Z`) で、取得は失敗、(8) lane = `claude` で取得に成功してキャッシュを作った後、lane = `codex` で取得に失敗 (キャッシュの S03 に #211 P0 を足した入力)、(9) 現行の `roadmap.json` が読めない (`unreadable`) または `violations` を返す状態で、取得は失敗 (キャッシュあり) | (1)(2) キャッシュの入力に `selectNext` をかけ直し、選ぶのは #102、標準出力は `next: #102 ...` の次の行が `stale: fetchedAt=2026-11-30T23:00:00Z`、終了コード 0。(3) 標準出力は `roadmap: unavailable (GitHub を読めず、取得済みの結果も無い)` の 1 行、**終了コード 0**、`ready なし` とは出さない。(4) 部分の結果を使わず、キャッシュを使う (選ぶのは #102)。(5) 警告は出るが終了コードは 0。(6) 現行の file の内容を使わず、キャッシュ内の `roadmap` と `members` で #102 を選ぶ (取得時点で一意に再生)。(7) キャッシュが無いものとして扱い、(3) と同じ `unavailable`、終了コード 0。(8) キャッシュを今回の lane (`codex`) で再選定し、選ぶのは #211 (claude の候補を出さない)。(9) `roadmap-invalid` (終了コード 3、標準出力は `roadmap: invalid (正本を読めない。ut-tdd roadmap check を実行)` の 1 行)。キャッシュで隠さない | 取得失敗で空の結果 (`ready なし`) を出さない。取得失敗で終了コードを非 0 にしない (AC-098 (e) は exit 成功)。現行の `stages` と古い入力を混ぜない。stale の結果に取得時刻を付け忘れない |
| `CANDIDATE-U-RMNEXT-006` (AC-098 f) | #101 (P2、2026-11-01)、#102 (P0、2026-11-20)、どちらも S01、着手可能 | 選ぶのは #102 のみ。`decided-by=priority`、`candidates` = [102, 101] | 作成が古い #101 を先に選ばない (優先度が最初のキー) |
| `CANDIDATE-U-RMNEXT-007` (AC-098 g) | (1) P1 の #110 (2026-11-01)、#105 (2026-11-10)、#103 (2026-11-20)。(2) P1 の #120 と #121 を `createdAt` まで同一 (2026-11-05T00:00:00Z) で置く。(3) P1 の #150 (`2026-11-05T09:00:00+09:00` = 2026-11-05T00:00:00Z) と #151 (`2026-11-05T00:30:00Z`) | (1) 選ぶのは #110 のみ (`decided-by=createdAt`)、`candidates` = [110, 105, 103]。(2) #120 のみ (`decided-by=number`)、`runner-up=#121`。(3) #150 のみ (`decided-by=createdAt`。文字列比較だと #151 が先になる) | 番号の小さい #103 を先に選ばない。`createdAt` を文字列で比べない (表記の違いで逆転しない)。tie の最後を番号の降順にしない |
| `CANDIDATE-U-RMNEXT-008` (AC-098 h) | `createdAt` は #130 = 2026-11-01、#132 = 2026-11-02、#131 = 2026-11-05。P0 の #130 は `startStatus = claimed`、P0 の #132 は `in-progress`、P1 の #131 は `free`。(2) 同じ入力で `startStatus` の key が #131 に無い。(3) #131 が `unknown` | (1) 選ぶのは #131 のみ。`excluded` に `{#130, claimed}`、`{#132, in-progress}`、`candidates` に出ない。FR-005 の検査 (fake) の結果と選定の除外が一致する。(2)(3) #131 は `{start-unknown}` で除外され、選ぶものは無い (`none`) | 着手済みの P0 を選ばない。検査の結果が無いまま着手可能と見なさない。選定の側が assignee や PR の結び付けを読み直して判定しない (`020` が静的に確かめる) |
| `CANDIDATE-U-RMNEXT-009` (AC-098 i) | `createdAt` は #140 = 2026-11-01、#141 = 2026-11-10。P0 の #140 を S02 (入口の条件が `unmet`) に、P2 の #141 を S01 (入口なし) に置く。(2) S02 の `entryStatus` が `unknown`。(3) `entryStatus` に S02 の key が無い。(4) S02 の `entryStatus` を `met` にする | (1) 選ぶのは #141 のみ、`excluded` に `{#140, entry-unmet}`。(2)(3) #140 は `entry-unknown` で除外。(4) 選ぶのは #140 (P0) | 入口の条件を満たさない P0 を選ばない。条件が評価できない (`unknown`) を満たしたと見なさない |
| `CANDIDATE-U-RMNEXT-009b` (AC-046 b) | #150 (P0、2026-11-01、`lane:claude`、ラベルに `draft` を持つ)、#151 (P2、2026-11-10、依存なし、既定の入力) を置く。(2) 同じ入力で #150 の `draft` ラベルを外す | (1) 選ぶのは #151 のみ。`excluded` に `{#150, draft}`、`candidates` = [151]。(2) 選ぶのは #150 (P0)、`candidates` = [150, 151] | 下書き (`draft`) の Issue を優先度が高いからと選ばない。人間がラベルを外すまで除外のままにする。除外は `other-lane` の後、依存の判定より前 (順 8) |
| `CANDIDATE-U-RMNEXT-009c` (AC-046 b) | #160 (P0、2026-11-01、`lane:claude`、ラベルに `draft-ready` を持つ。`draft` は持たない)、依存なし、既定の入力 | 選ぶのは #160 (`selected` = 160、`candidates` = [160])。`excluded` に 160 は載らない | `draft` は完全一致の判定。`draft-ready` のように `draft` を含むだけのラベルで下書きと見なさない (L6 順 8) |
| `CANDIDATE-U-RMNEXT-009d` (AC-046 b、順 7 と 8) | #170 (P0、2026-11-01、ラベルに `lane:codex` と `draft`。入力の lane は `claude`)、#171 (P2、2026-11-10、`lane:claude`、依存なし) | 選ぶのは #171 のみ。`excluded` に `{#170, other-lane}`。`draft` と他 lane の併存では `other-lane` | 他 lane の下書きを `draft` の理由にしない。順 7 (`other-lane`) が順 8 (`draft`) より先 |
| `CANDIDATE-U-RMNEXT-009e` (AC-046 b、順 8 と 9) | #180 (P0、2026-11-01、`lane:claude`、ラベルに `draft`、`blockedBy` に OPEN の #181)、#182 (P2、2026-11-10、依存なし) | 選ぶのは #182 のみ。`excluded` に `{#180, draft}`。`draft` と OPEN 依存の併存では `draft` | 依存が未解消でも理由は `draft`。順 8 (`draft`) が順 9 (`dependency-unresolved`) より先 |
| `CANDIDATE-U-RMNEXT-010` (AC-098 j) | (f)〜(i) の Issue を全部置き、すべて除外条件に当てる: #101 CLOSED、#102 は `blockedBy` が open の #190 (S03)、#110 `claimed`、#105 `in-progress`、#103 は子を持つ container、#120 `claimed`、#121 は S02、#130 `claimed`、#131 CLOSED、#132 `in-progress`、#140 は S02、#141 は `blockedBy` が open の #191 (S03)。孤児・予定外の PR・滞留は無い | `outcome = none`。標準出力は `ready なし → control へ依頼` の 1 行のみ (完全一致、`#` と数字を含まない)、標準エラーは空、終了コード 0。`candidates` = []、`excluded` は上の理由と一致 | 除外した Issue の番号を出力に出さない。1 行より多く出さない |
| `CANDIDATE-U-RMNEXT-011` | 孤児: (a) どの工程にも属さず `parent` が null の #201、(b) `parent` = 888 (工程に無い) で `members` にも無い #202、(c) 工程に属するが `lane:*` ラベルが無い #203、(d) 工程に属し `lane:claude` と `lane:codex` の両方を持つ #204、(e) `lane:pack` だけ (lane の値でないラベル) の #205、(f) 子を持つ (`subIssueTotal` 1) のに `parent` が null で工程にも属さない #207 | (a) `orphan:no-parent`、(b) `orphan:stage-unresolved`、(c) `orphan:no-lane`、(d) `orphan:lane-ambiguous`、(e) `orphan:no-lane`、(f) `excluded` には `container`、`orphans` には `orphan:no-parent` の両方。どれも `orphans` と `excluded` に載り、候補にならず、標準エラーに `warning: orphan #<n> <reason>`。`orphans` は lane を `codex` に替えても同じ | 親も工程も無い Issue を、優先度が高くても選ばない。孤児を黙って落とさない |
| `CANDIDATE-U-RMNEXT-012` | 子を持つ #900 自身と、#900 の子 #204 (P1)、孫のいる #205 (`subIssueTotal` 1) とその子 #206 (P2)。lane = `claude` | 容器 (#205) は候補にならず、`excluded` に `container`。#900 が工程の `parentIssue` でも、#900 自身は容器で候補にならない。選ぶのは #204。#206 は `members` で S01 に属し (#205 の子)、候補 | 親 Issue (成果目標) を着手の単位として選ばない |
| `CANDIDATE-U-RMNEXT-013` | lane = `claude` で #210 (S01、`lane:claude`、P1)、#211 (S03、`lane:codex`、P0)。lane = `codex` でも同じ入力。(2) #212 は S01 に属するが `lane:codex` を持つ (工程の lane と Issue のラベルが違う) | `claude` は #210 を選び、`excluded` に `{#211, other-lane}`。`codex` は #211 を選ぶ。(2) #212 の lane はラベルで決まり、工程の `lane` (`claude`) でなく `codex` として扱う (lane = `codex` で選ばれ、`claude` では `other-lane`) | 他の lane の Issue を、優先度が高くても選ばない |
| `CANDIDATE-U-RMNEXT-014` | 優先度ラベル: (a) なし (`none`)、(b) `priority:P0` と `priority:P2` の両方、(c) `priority:P9`、(d) `Priority:P0` (大文字小文字が違う)、(e) `priority:P3` | (a)(c)(d) は `none`、(b) は P0、(e) は P3。並びは P0 → … → P3 → none。`none` の Issue は候補にはなり、他の候補が無ければ選ばれる | ラベルの無い Issue を除外しない。P3 を `none` より後にしない。規則外のラベルを最優先にしない |
| `CANDIDATE-U-RMNEXT-015` | `createdAt` が (a) 空文字、(b) `2026-13-45`、(c) `2026-11-01` (日付だけ) | (a)(b) は `created-invalid` で除外。(c) は ISO の日付として読める (`2026-11-01T00:00:00Z`) 場合は候補 (実装は `Date.parse` が NaN でないことを条件にする) | 読めない時刻を最古として先頭に置かない |
| `CANDIDATE-U-RMNEXT-016` | 引数: `--lane` なし、`--lane Claude`、`--lane ghost` (3 つの lane のどれでもない)、`--lane claude --lane codex`、`--lane control` | 最初の 4 つは取得も `loadRoadmap` も行わず終了コード 2、標準エラーに使い方と 3 つの lane (`control` / `claude` / `codex`)、標準出力は空。`--lane control` は有効で通常の選定に進む (`stages` や取得結果に依らず lane の集合は固定) | 誤った lane で `ready なし` と答えない (typo を「仕事なし」にしない) |
| `CANDIDATE-U-RMNEXT-017` | 標準出力と標準エラーの分離: 孤児・予定外の PR・滞留が全部ある入力で選定する | 標準出力は `selected` の 1 行だけ。孤児・予定外の PR・滞留は標準エラーだけ。`--json` は全部のフィールドを持ち、標準出力に 1 つの JSON | 警告を標準出力に混ぜて、選定の行を壊さない |
| `CANDIDATE-U-RMNEXT-018` | 理由の導出: (a) 候補 1 件、(b) 優先度が違う 2 件、(c) 優先度が同じで `createdAt` が違う、(d) 優先度も `createdAt` も同じで番号だけ違う、(e) 3 件で先頭と 2 番目が `createdAt` の違い、2 番目と 3 番目は優先度の違い | (a) `only-candidate`・`runner-up=none`。(b) `priority`。(c) `createdAt`。(d) `number`。(e) `createdAt` (先頭と 2 番目の比較で決める)、`runner-up` は 2 番目の番号 | 理由に実際に決めたキー以外を出さない |
| `CANDIDATE-U-RMNEXT-019` | 排他: 任意の入力 (`001`〜`018` の全 fixture) | open の `issues` の各番号が `candidates` か `excluded` のどちらか一方にだけ現れる。`candidates` と `excluded` は互いに素。`closed` の Issue は結果に現れない。`excluded` は番号の昇順 | 除外の理由を 2 つ付けない。候補が `excluded` にも出る状態にしない |
| `CANDIDATE-U-RMNEXT-020` | 静的検査: `src/roadmap/next.ts` が (a) `assignee` / `assignees` / `closingIssues` / `body` を選定の関数 (`selectNext`) の中で読まない (予定外の PR の関数だけが `body` を読む)、(b) `child_process`、`fs`、`fetch`、`Date.now`、`new Date()` (引数なし)、`Math.random`、`src/runtime/` と `src/advisor` 系 import を含まない | (a)(b) とも真 | 二重着手の判定を選定の側で作り直さない。純粋関数に I/O と時計を入れない。LLM や agent を呼ばない |
| `CANDIDATE-U-RMNEXT-021` | 終了コードの優先順。`selectNext` → `buildReport` → `renderRoadmapNext` / `exitCodeOf` の経路で、同じ PR #301 と同じ `Envelope` のまま `nowMs` だけを期限の前後に替えると、`unplannedFail` が false / true になり、出力 (`warning:` / `fail:`) と終了コード (0 / 1) が替わる。そのうえで (`exitCodeOf`): (1) 引数の誤り、(2) `unavailable`、(3) 期間の後の予定外の PR (stale でない)、(4) 期間の後の予定外の PR で stale、(5) `none`、(6) `selected`。(7) 引数の誤りと `unavailable` が同時 | 順に 2、0、1、0、0、0。(7) は 2 | stale の入力で 1 にしない。`none` と `unavailable` を失敗にしない |
| `CANDIDATE-U-RMNEXT-022` | FR-083 との境界: 滞留を (a) 取得できる (fake の `formatStallLines` が 2 行を返す)、(b) 取得できない | (a) 2 行がそのまま標準エラーに出る。(b) `stalls: unavailable (GitHub を読めない)` の 1 行 (FR-083 stall-detection §8 と同じ文言)。どちらも選定の結果と終了コードを変えない。`next.ts` に滞留の規則 (しきい値や種別) が無い | 検出の規則を本書の側に複製しない |
| `CANDIDATE-U-RMNEXT-023` | 工程の決め方: (a) 自分が工程の `parent_issue` (#910 自身、`subIssueTotal` 0)、(b) `members` に孫が載る (親の段数が 2)、(c) 同じ Issue が 2 つの工程の `members` に載る (`S01` と `S04`。入れ子の工程) | (a)(b) は工程に属する。(c) は `id` の辞書順で先頭の `S01` に属し、結果は入力の並びに依らない | 親の段数が違うだけで孤児にしない。`members` を使わず sub-issue を選定側でたどらない |
| `CANDIDATE-U-RMNEXT-024` | `next-inputs` の取得: (1) 成功した取得で `.ut-tdd/state/roadmap-snapshot.json` が原子的に書かれる (書きかけが見えない)、(2) blockedBy が 50 件を超える Issue (`hasNextPage` = true。先頭 50 件が CLOSED、51 件目が OPEN)、(3) 取得は GraphQL のページング全体で 10 秒 | (1) 保存される中身は入力 (出力ではない) と `fetchedAt`。file の key は `schema_version`、`fetchedAt`、`input`、`stalls` の順の 4 つ、`input` の key は L6 §8.1 の順の 8 つで `lane` / `nowMs` / `candidates` を含まず、`schema_version = "roadmap-snapshot.v1"`。書き込みの後に一時 file が残らず、前の中身は全体が置き換わる。保存した snapshot だけで同じ選定が再生される。(2) 入力に `blockedByComplete = false` が載り (`002c` の経路)、`dependency-unresolved`。キャッシュにも保存される。(3) 10 秒を超えると失敗とみなし、`005` の経路になる。各 GraphQL の呼び出しの timeout は残りの予算 (10 秒以下) | 部分書き込みのキャッシュを読まない。依存の取りこぼしで着手可能にしない |
| `CANDIDATE-U-RMNEXT-027` (実ポートの接続、L6 §8.3 / §8.4) | 入口は `loadRoadmapNext(createRoadmapNextPorts(dir, roadmap, { graphql, clock }), { lane: "claude", nowMs })` で、**`startCheck` / `derive` / `runCommand` は渡さない** (実の `deriveStartStatus`、実の `deriveStageMembers`、実の `createEntryCommandRunner` が使われる)。`graphql` は fake の gh (`fakeGraphql`) で、repo の fixture は `008` と同じ: #130 (P0、`assignees` = [`bot`])、#132 (P0、assignee なし。open の PR #310 の本文に `Refs #132` の行)、#131 (P1、assignee も PR も無い)。`roadmap` は temp directory の `dev/docs/governance/roadmap.json` を `loadRoadmap` (実) で読んだもので、S01 (`entry` なし。#130 / #131 / #132 は S01 の子)、S02 (`entry` = command `["node","-e","process.exit(1)"]`。S02 の子の #140 (P0) を足す)。追加の検査: (a) #131 の応答から `assignees` の field を外す。(b) PR #311 (draft、本文 `Refs #131`) を足す。(c) #130 に assignee と open の PR (`Refs #130`) の両方を置く。 | 基本: snapshot (`.ut-tdd/state/roadmap-snapshot.json` の `input.startStatus`) が `{130: claimed, 131: free, 132: in-progress, 140: free}`、`entryStatus` が `{S01: met, S02: unmet}`、`members` が実の `deriveStageMembers` の結果。結果は `selected` = 131 のみ、`excluded` に `{#130, claimed}`、`{#132, in-progress}`、`{#140, entry-unmet}`。標準エラーに `start-status unbound` の行は出ない。(a) #131 は `unknown` で `{start-unknown}` 除外、選ぶものは無し (`none`)。(b) #131 は `in-progress` で除外 (draft も着手の証拠)、`none`。(c) #130 は `claimed` (assignee が先)。`fakeGraphql` の `calls` に、Issue の query が `assignees(first:1)` を含む記録が残る。snapshot の key と `schema_version` は §8.1 のまま変わらない | 全件 `unknown` を返す既定の port (旧実装) では基本の期待 (#131 を選ぶ) を満たせず fail する。assignee の取得を忘れた実装 (全件 `free`) と、`in-progress` を読まない実装 (#132 が `free`) が fail する。FR-005 の検査と選定の結果が一致する |
| `CANDIDATE-U-RMNEXT-028` (滞留の接続) | `roadmap next` が実の `formatStallLines` (FR-083) を呼び、滞留がある入力で実行する | 標準エラーにその行が出る。`next.ts` は `formatStallLines` の出力を加工しない。fixture は FR-083 の L7 の `allKinds()` を `options.stallPorts` (fake の `fetchGithub` と review の記録) で与え、期待は実の `formatStallLines(detectStalls(同じ入力, nowMs))` (1 行以上)。FR-083 の取得が失敗したら `stalls` は null で、`stalls: unavailable (GitHub を読めない)` の 1 行。境界 (L6 §8.2 の 5): (a) FR-083 の `fetchGithub` は失敗し、FR-083 自身のキャッシュ (180 分以内) が `loadStalls` に `stale = true` を返させる → `stalls` は null、書いた snapshot の `stalls` も null (古い滞留の行を新しい `fetchedAt` で保存しない)。(b) 注入した時計を、最後の GraphQL の後 (`derive` か `runCommand` の fake の中) で取得の予算の期限ちょうどまで進める (残り 0) → FR-083 の `fetchGithub` を 1 回も呼ばず (呼び出し記録が空)、`stalls` は null、取得そのものは成功 (`stale = false`)。(c) 同じ方法で残りを 1000 ms にする → `fetchGithub` が受け取る timeout は 1000 (`STALL_FETCH_TIMEOUT_MS` = 30000 ではなく `min(要求, 残り)`) | 滞留の表示を未接続のまま完了としない。stale の滞留を新しい取得時刻で保存しない。予算の残りが無いのに滞留を取りに行かない。残りを超える timeout を渡さない |
| `CANDIDATE-U-RMNEXT-029` (入口の評価、L6 §4.1) | `evaluateStageEntry` に fake の `deps` を与える。(a) `entry` なし・`depends_on` なし。(b) `depends_on` の工程の `parent_issue` が `CLOSED`。(c) 同 `OPEN`。(d) 同 `unknown`。(e) `entry` の command の終了コード 0 / 1。(f) command が timeout / error。(h) 条件 3 つで `unmet`・`unknown`・`met` が混在。(i) command 3 件が各 10 秒で計 30 秒を超える。(j) `depends_on` が A → B → C の連鎖で、C の `parent_issue` だけ `OPEN` (直接の依存 B の親は `CLOSED`) | (a) `met`。(b) `met`。(c) `unmet`。(d) `unknown`。(e) 0 は `met`、1 は `unmet`。(f) `unknown`。(h) `unmet` (`unknown` より優先)。(i) 30 秒を超えた後の条件は `unknown`。(j) 直接の依存 B だけを見て `met` (推移的にはたどらない)。command は shell を通さず `argv` のまま渡す (fake が argv の配列を受け取ったことを確かめる) | 条件を評価せず `met` とみなさない。`unknown` を `met` にしない。`exit` の条件を入口のたびに走らせない |
| `CANDIDATE-U-RMNEXT-030` (正本の欠陥) | `loadRoadmap` が (a) `violations`、(b) `unreadable` を返す。(c) `loadRoadmap` は `ok` だが `checkRoadmap` が違反を返す: S01 と S02 の `parent_issue` が同じ (`RM-PARENT-DUP`)、(d) `depends_on` が S01 → S02 → S01 の循環 (`RM-CYCLE`)。GitHub は読める / 読めない (キャッシュあり) の両方 | どれも `outcome = roadmap-invalid`、標準出力は `roadmap: invalid (正本を読めない。ut-tdd roadmap check を実行)` の 1 行、終了コード 3。取得は行わず、キャッシュも使わない。(c)(d) では `deriveStageMembers` と `evaluateStageEntry` に到達しない (fake の呼び出し記録で確かめる)。`verifyParents` (GitHub 照会) は呼ばない | 正本の欠陥を古いキャッシュで隠さない。GitHub の失敗と混ぜて終了コード 0 にしない |
| `CANDIDATE-U-RMNEXT-031` (取得元) | repo に open の Issue が #301 (S01 の子)、#302 (どの工程にも属さず `parent` null)、#303 (`parent` = 888) がある。取得の層は `deriveStageMembers` に工程の `parent_issue` を与え、open の Issue 全件を GraphQL で取得する (fake) | #301 は `members` に属し、#302 は `orphan:no-parent`、#303 は `orphan:stage-unresolved` で `orphans` に載る。取得の層が sub-issue を独自にたどらず (GraphQL の query に `subIssues(` が無い)、`deriveStageMembers` の戻り値を使う (`options.derive` に実の `deriveStageMembers` を包んだ記録係を渡し、1 回だけ呼ばれ、その S01 の members = [301] が snapshot の `members.S01` と一致することで確かめる)。`orphans` の取得元は open の Issue 全件であり、`members` の子孫に限らない。取得の失敗 (L6 §8.2 の 2): `options.derive` に (a) `ok = false` を返す、(b) `ok = true` だが S01 の `members = null` を返す fake を与える。それぞれ (1) 既存の snapshot がある (`005` の cache、`fetchedAt` = `2026-11-30T23:00:00Z`): `stale = true`、snapshot の `fetchedAt` と `stalls` で今回の lane を再選定し (選ぶのは #102)、snapshot の file は呼び出しの前とバイト列が同じ (上書きしない)。(2) snapshot が無い: `unavailable`、snapshot の file を作らない。(b) を空の配列に変えて `stale = false` の `none` を出す実装、fresh の snapshot を保存する実装は、いずれも fail する | 工程の子孫だけから孤児を探して取りこぼさない。FR-081 の導出を二重に持たない。導出の失敗を空の `members` にして fresh の結果や snapshot にしない |
| `CANDIDATE-U-RMNEXT-032` (startStatus の導出、L6 §8.3) | `deriveStartStatus({ open, assignees, prs })` に値を直接渡す純粋関数の検査。open = #1〜#8。(1) #1: assignees = [`bot`]、PR なし。(2) #2: assignees = []、open の PR の `closingIssues` = [2]。(3) #3: assignees = []、PR の本文に `Refs #3`。(4) #4: assignees = []、PR の本文の code fence の中だけに `Refs #4`。(5) #5: assignees = []、PR なし。(6) #6: `assignees` に key なし。(7) #7: assignees = [`bot`] かつ PR が `Refs #7`。(8) #8: assignees = []、draft の PR が `Refs #8`、ラベルは `dependencies`。(b) `prs` と `open` の順を入れ替えて 1 回 | (1) `claimed`、(2) `in-progress`、(3) `in-progress`、(4) `free` (§6 の規則: fence の中は読まない)、(5) `free`、(6) `unknown`、(7) `claimed`、(8) `in-progress` (draft とラベルは問わない)。返す key は open の全件。(b) 結果が同じ (順に依らない)。同じ入力は同じ結果 | `claimed` / `in-progress` / `free` / `unknown` の導出を、選定の側にも fake の側にも置かない。assignee を取れないものを `free` にしない |
| `CANDIDATE-U-RMNEXT-033` (着手条件の先行工程、L6 §4.1 の 1。FR-081 §3.4) | `evaluateStageEntry` に fake の `deps` を与える。工程 `S03` は `depends_on: ["S02"]`、`entry: []`。`S01` の `parent_issue` は `CLOSED`、`S02` の `parent_issue` は `OPEN`。(a) `S03` に `start_after` なし。(b) `S03` に `start_after: ["S01"]`。(c) `S03` に `start_after: []`。(d) `S03` に `start_after: ["S01"]` と、終了コード 1 の `entry` の command。(e) (b) で `S01` の `parent_issue` が `unknown`。(f) `S03` に `start_after: ["S01"]`、`entry: []` で、`S01` の `parent_issue` が `OPEN` | (a) `unmet` (`depends_on` を継承し、改訂前と同じ)。(b) `met` (`S02` の `OPEN` は着手を止めない)。(c) `met`。(d) `unmet` (`start_after` は `entry` の評価を省かない)。(e) `unknown`。(f) `unmet` (明示した先行工程が未完了なら着手できない)。(b)〜(f) は `S02` について `parentIssueState` を呼ばない | `start_after` があるのに `depends_on` も着手条件に足す、省略を `[]` と同じに扱って全工程を `met` にする、`start_after` があると `entry` を飛ばす、`start_after` の先行工程の `OPEN` を `met` とみなす |
| `CANDIDATE-U-RMNEXT-025` | `--json` のスキーマ: `outcome` ごと (`selected` / `none` / `unavailable`) | `schema_version = "roadmap-next.v1"`、型どおりの key とその順。`unavailable` は `selected` = null、`candidates` = []。`stalls` は取得できなければ null | key の欠落や順の揺れを出さない |
| `CANDIDATE-U-RMNEXT-026` (L6 §8.4) | 開始との接続: `runSessionStartRoadmapNext` (注入点 `roadmapNext(lane)` は子 process の結果 `{ status, stdout, stderr, error? }` を返す) を (1) `UT_TDD_LANE` = `claude/worker`、`status` 0 で `next: #...` の標準出力、(2)(2b)(2c) 同じ lane で `status` が 1 / 2 / 3、(3) 例外を投げる、(4) `error = timeout` (注入点の戻り値の写像)、(4b) timeout の検査を 2 つに分ける。(4b-1) スケジューリングの許容幅: 既定の `spawnRoadmapNext` に、60 秒眠る script を entry として渡し (実の子 process)、打ち切りが定数 `SESSION_START_ROADMAP_NEXT_TIMEOUT_MS` の 500 ms 手前以上、15 秒先未満で起き `error = timeout`、標準エラーが `roadmap next: skipped (timeout)` の 1 行になる (timeout を消す・極端に伸ばすと fail する。許容幅は 10 秒の値そのものは固定しない)。(4b-2) 設定値: `node:child_process` の `spawnSync` を差し替え、`spawnRoadmapNext` が渡す `timeout` が固定値 `10000` (定数の参照ではなくリテラル) であり、`SESSION_START_ROADMAP_NEXT_TIMEOUT_MS` も `10000` であることを確かめる (`dev/tests/roadmap-next-spawn-options.test.ts`。L6 §8.4(2) の 10 秒上限を 20000 に延ばすと、(4b-1) は通っても (4b-2) が fail する)、加えて実の `ut-tdd session start` を子 process で起動する黒箱 (fake の `gh` を PATH の先頭に置き、lane = `claude/worker` で `roadmap: unavailable` の行が `session-log: start` の前に出て終了コード 0、lane = `pack/x` で出ない)、(5) `UT_TDD_LANE` が未設定、(6) 値が `pack/x` (lane の値でない)、(7) `json: true` で呼ぶ | (1) 標準出力に digest の後に `next: #...` の行、`session start` は 0 で `session-log: start` を出す。(2)(2b)(2c)(3)(4) の各ケースで `session start` は続行し終了コード 0、`session-log: start` を出し、標準エラーに `roadmap next: skipped (<理由>)` が 1 行 (終了コード 1 / 2 / 3 のどれも同じ。(2)(2b)(2c) は `roadmap next` の標準出力 / 標準エラーも出す)。roadmap-invalid (3) でだけ止まる実装は (2c) で fail する。(5)(6) `loadRoadmapNext` を呼ばない (呼び出し 0 回)。(7) 呼ばない。配線は `027` が Green の後の commit にだけ入れる (`027` が `it.fails` の間は `026` も `it.fails` のまま。両方の `it.fails` を同じ PR で外すときは、`027` のテスト body が `026` より先に Green であることを PR の記録に残す) | 次の作業の選定の失敗・遅延で session の開始を止めない。lane を推測しない。FR-005 の実 port が無い間に `ready なし` を毎回出さない |

## 5. 変異 (mutation) と oracle の対応

| 変異 | 殺す oracle |
| --- | --- |
| 優先度より作成の古さを先に比べる | `006`、`018` |
| 作成の古さより番号を先に比べる | `007` |
| tie の最後が番号の降順 | `007` |
| `createdAt` を文字列で比べる | `007` |
| 依存が未解消の Issue を候補に含める | `002` |
| 依存が解消済みの Issue も除外する | `002b` |
| 候補が無いときに別の Issue (除外済みを含む) を選ぶ | `003`、`010` |
| `ready なし` の行に Issue 番号や補足を足す | `003`、`010` |
| 工程に繋がらない PR を警告しない | `004` |
| 期間の前に fail にする / 期間の後に警告だけにする / `null` で fail にする | `004`、`021` |
| `Refs` だけの PR を予定外にする / 引用や fence で繋がる | `004b` |
| 取得失敗で空の結果を出す | `005` |
| 取得失敗で終了コード非 0 にする | `005`、`021`、`026` |
| stale に取得時刻を付けない | `005` |
| 着手済み (claimed / in-progress) を選ぶ | `008` |
| 着手の検査の結果が無い Issue を `free` と見なす | `008` |
| 選定の側で assignee や PR の結び付けを読んで判定する | `020` |
| 入口の条件を満たさない Issue を選ぶ / `unknown` を `met` と見なす | `009` |
| 他の lane の Issue を選ぶ | `013` |
| 容器 (子を持つ Issue) を選ぶ | `012` |
| 孤児を選ぶ / 孤児を一覧から落とす | `011`、`031` |
| 工程の lane (ラベルでなく工程の `lane`) で Issue の lane を決める | `013` |
| 入口の評価で `unknown` を `met` と見なす / `exit` の条件を走らせる / shell を通す | `029` |
| 正本の欠陥をキャッシュで隠す | `030` |
| sub-issue を選定側で独自にたどる | `023`、`031` |
| `deriveStageMembers` の `ok = false` / `members = null` を空の `members` にして fresh の結果を出す・snapshot を上書きする | `031` |
| FR-083 の stale の滞留を `stalls` に入れる / 予算の残りが 0 でも滞留を取りに行く / 残りより長い timeout を渡す | `028` |
| 誤った lane を `ready なし` で返す | `016` |
| 警告を標準出力へ出す | `017` |
| 実行のたびに結果が変わる (時計・乱数・入力の順) | `001`、`020` |
| 滞留の規則を本書の側に複製する | `022` |
| 部分的なキャッシュを使う | `005`、`024` |

## 6. Red と Green の割り当て

- Red PR (`dev/tests/roadmap-next-red.test.ts`): `001`〜`010` を AC-098 (a)〜(j) の判定として書き、未実装なので失敗する。`020` (静的) と `021` (終了コード) も含める。
- Green PR: 残りを実装と同時に通す。ラベル `priority:P0`〜`P3` の作成、`session start` の配線 (`026`) を含む。
- FR-081 §3.4 の 4 条件の改訂 (#1078): `033` は、`evaluateStageEntry` が `start_after ?? depends_on` を読む実装の PR で Red → Green にする (FR-081 の `CANDIDATE-U-RMAP-017`〜`019` と同じ PR でよい)。
- #2125 (取得の層): `005` (cache の再生と黒箱)、`024`、`028`、`031`、`029` の実 command (`createEntryCommandRunner` が shell を通さず `argv` のまま起動し、終了コード 0 / 非 0 / timeout / 起動できない を `met` / `unmet` / `unknown` に写す) を Green にする。`026` は L6 §8.2 の 7 / §8.4 のとおり、`027` が Green になるまで配線しないので Red のまま残す。`027` は FR-005 の検査 (L6 §8.3 `deriveStartStatus`) の実装が無いので Red のまま残す (#2097 で契約を定めた。実装は #2097 の後続 PR)。
- **FR-082 の実装 Issue の完了条件には、実ポートの接続の oracle `027` (FR-005 / FR-081)、`028` (FR-083)、`029` の実の command での入口評価 を必ず含める。** FR-081 / FR-005 / FR-083 の実装が未了の間は、ポートを fake にした純粋関数の oracle (`001`〜`026`) だけで PR を通してよいが、`027` / `028` が通るまで FR-082 の実装 Issue は close しない (fake の合格を FR-082 全体の完了にしない)。

## 7. 未決

- L6 §10 の Q1〜Q4 のうち、Q2 (FR-005 の `in-progress`) は #2097 で決着した (L6 §8.3)。Q3 (`unplannedPrFailAfter` の日付)、Q4 (assignee を共有する運用) が未決。本書の oracle はポートを fake にしているので、Q1〜Q4 の決定で入力の型が変わらない限り変更不要。
