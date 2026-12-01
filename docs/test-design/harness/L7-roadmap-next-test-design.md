---
title: "L7 roadmap next test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/roadmap-next.md
parent_doc: docs/design/harness/L6-function-design/roadmap-next.md
status: confirmed
updated: 2026-12-01
issue: 2082
---

# 次の作業の選定 テスト設計 (issue #2082、UTV4-AC-098)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/roadmap-next.md` (未実装の目標契約)。本書はその §2 決定、§4 選定、§5 出力、§6 予定外の PR、§7 終了コード、§8 古い結果を検証する oracle を定義する。共有の `L7-unit-test-design.md` には索引行を足さない。

候補 ID `CANDIDATE-U-RMNEXT-001`〜`028` (`002b` `002c` `004b` を含む) を宣言する。oracle ファミリ ID `U-RMNEXT` は `git grep U-RMNEXT` で未使用を確認済み (2026-12-01、`bcd3eaf2f`)。正式 ID への昇格は、昇格 PR で 1:1 に行う (候補 ID の宣言だけでは正式 ID にならない)。

## 2. fixture の共通の約束

- すべて `selectNext(input)` (終了コードと出力は `renderRoadmapNext` / `exitCodeOf`) に値を直接渡す純粋関数の入力で作る。ファイルも `gh` も使わない。取得とキャッシュを使う `005` / `024` だけ、fake の `gh` runner と temp directory の `.ut-tdd/state/` を使う。
- `nowMs` = `2026-12-01T00:00:00.000Z`。lane = `claude`。
- 工程: `S-A` = { lane `claude`、`parentIssue` 900、`entry` なし (= `met`)、`exit` [`AC-098`] }、`S-B` = { lane `claude`、`parentIssue` 910、`entry` [`check:x`] で `entryStatus` は `unmet`、`exit` [`AC-097`] }、`S-C` = { lane `codex`、`parentIssue` 920、`entry` なし、`exit` [`AC-096`] }。
- Issue の既定: OPEN、`ancestors` = [900] (S-A)、ラベルなし、`subIssueTotal` 0、`blockedBy` なし、`blockedByComplete` は `true`、`startStatus` は `free`、`createdAt` の既定は `2026-11-15T00:00:00Z` (fixture が書いたときだけ変える)。`entryStatus` の `S-A` / `S-C` は `met`。fixture ごとに変えるのは書いた項目だけ。選定の入力は `selectNext`、結果の組み立ては `buildReport(selection, { fetchedAt: "2026-11-30T23:00:00Z", stale: false, stalls: [] })`。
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
| `CANDIDATE-U-RMNEXT-001` (AC-098 a) | 同じ入力 (#101 P2 2026-11-01、#102 P0 2026-11-20) で、(1) `selectNext` を 2 回、(2) `issues` / `labels` / `prs` の順と object の key の順を入れ替えて 1 回、(3) text と `--json` をそれぞれ 2 回 | 3 つとも同じ結果。標準出力は `next: #102 lane=claude stage=S-A priority=P0 created=2026-11-20T00:00:00Z candidates=2 decided-by=priority runner-up=#101` で、2 回ともバイト列が同じ。`--json` もバイト列が同じ | 順序・key 順・実行回数で結果を変えない。結果に現在時刻や乱数を入れない |
| `CANDIDATE-U-RMNEXT-002` (AC-098 b) | #160 (P0、2026-11-01) の `blockedBy` が #161 (OPEN、S-C の Issue)。#162 (P2、2026-11-10) は依存なし | 選ぶのは #162。`excluded` に `{#160, dependency-unresolved}`。`candidates` は [162] | 未解消の Issue を、優先度が高いからと選ばない |
| `CANDIDATE-U-RMNEXT-002b` (AC-098 b の反例) | `002` の #161 を CLOSED にする | 選ぶのは #160 (P0)。`excluded` に #160 は無い | 依存が解消済みの Issue を除外し続けない。`blockedBy` が複数で 1 件だけ OPEN のときは除外のまま |
| `CANDIDATE-U-RMNEXT-002c` (AC-098 b の取得不完全) | `002` の #160 で `blockedBy` の取得済みの要素はすべて CLOSED だが `blockedByComplete = false` (51 件目以降が未取得) | 選ぶのは #162。`excluded` に `{#160, dependency-unresolved}`。`blockedByComplete = true` にすると #160 が選ばれる | ページが残った依存を「解消済み」と見なさない |
| `CANDIDATE-U-RMNEXT-003` (AC-098 c) | open の Issue は #170 だけで、`startStatus` が `claimed` | `outcome = none`。標準出力は `ready なし → control へ依頼` の 1 行 (完全一致)、終了コード 0 | 候補が無いのに別の Issue を選ばない。エラーにしない |
| `CANDIDATE-U-RMNEXT-004` (AC-098 d。検証は `selectNext` → `buildReport` → `renderRoadmapNext` / `exitCodeOf` の経路) | PR #301 は本文 `Refs #999` で #999 は `issues` に無い (工程に繋がらない)。PR #302 は `Refs #102` (#102 は S-A)。`unplannedPrFailAfter` を (1) `2026-12-15T00:00:00Z`、`nowMs` = 12-01、(2) 同じ値で `nowMs` = `2026-12-15T00:00:00.000Z` (ちょうど)、(3) 同じ値で `nowMs` = `2026-12-14T23:59:59.999Z`、(4) `null` で `nowMs` = 2027-01-01 | `unplannedPrs` = [301]。(1) 標準エラーに `warning: unplanned-pr #301`、終了コード 0。(2) `fail: unplanned-pr #301`、終了コード 1。(3) 警告、0。(4) 警告、0。#302 はどの場合も出ない | 工程に繋がる PR を警告にしない。期間の前に fail にしない。期間の後に警告で止めない。`null` で fail にしない |
| `CANDIDATE-U-RMNEXT-004b` (AC-098 d の細目) | (a) 本文が `Closes #102`、(b) `closingIssues` = [102] で本文は空、(c) `Refs #999 #102` (複数)、(d) 引用行 `> Refs #102` と code fence の中の `Refs #102` だけ、(e) ラベル `dependencies` で参照なし、(f) draft の PR で参照なし、(g) 参照先 #103 が container (子を持つ) だが祖先が S-A、(h) 参照先 #102 が CLOSED で `issues` に state を問わず含まれる (祖先 [900])、(i) 参照先 #999 が `issues` に無い | (a)(b)(c)(g)(h) は繋がる (closed の参照でも警告・fail にしない)。(i) は繋がらず警告。(d) は繋がらず警告。(e) は対象外で警告なし。(f) は draft でも警告 | 引用や fence の中の `Refs` で繋がったことにしない。`Refs` だけの契約 PR を予定外にしない |
| `CANDIDATE-U-RMNEXT-005` (AC-098 e) | `next-inputs` の取得 (fake の `gh`) が、キャッシュの中身は `001` の入力 (#101 P2 2026-11-01、#102 P0 2026-11-20、S-A / S-B / S-C、`stages` を含む) と `fetchedAt` = `2026-11-30T23:00:00Z`。(1) キャッシュあり で失敗 (例外)、(2) キャッシュあり・10 秒の timeout、(3) キャッシュなしで失敗、(4) キャッシュあり・ページングの途中で失敗、(5) キャッシュあり・期間の後の予定外の PR あり、(6) キャッシュの後に現行の `stages` で S-A の `parentIssue` が 910 に変わっていて、取得は失敗、(7) キャッシュが破損 (JSON でない) または `schema_version` 不一致で、取得は失敗、(8) lane = `claude` で取得に成功してキャッシュを作った後、lane = `codex` で取得に失敗 (キャッシュの S-C に #211 P0 を足した入力)、(9) キャッシュの `stages` に無い lane `ghost` で取得に失敗 | (1)(2) キャッシュの入力に `selectNext` をかけ直し、選ぶのは #102、標準出力は `next: #102 ...` の次の行が `stale: fetchedAt=2026-11-30T23:00:00Z`、終了コード 0。(3) 標準出力は `roadmap: unavailable (GitHub を読めず、取得済みの結果も無い)` の 1 行、**終了コード 0**、`ready なし` とは出さない。(4) 部分の結果を使わず、キャッシュを使う (選ぶのは #102)。(5) 警告は出るが終了コードは 0。(6) 現行の `stages` を読まず、キャッシュ内の `stages` で #102 を選ぶ (取得時点で一意に再生)。(7) キャッシュが無いものとして扱い、(3) と同じ `unavailable`、終了コード 0。(8) キャッシュを今回の lane (`codex`) で再選定し、選ぶのは #211 (claude の候補を出さない)。(9) 終了コード 2 で、既知の lane をキャッシュの `stages` から示す | 取得失敗で空の結果 (`ready なし`) を出さない。取得失敗で終了コードを非 0 にしない (AC-098 (e) は exit 成功)。現行の `stages` と古い入力を混ぜない。stale の結果に取得時刻を付け忘れない |
| `CANDIDATE-U-RMNEXT-006` (AC-098 f) | #101 (P2、2026-11-01)、#102 (P0、2026-11-20)、どちらも S-A、着手可能 | 選ぶのは #102 のみ。`decided-by=priority`、`candidates` = [102, 101] | 作成が古い #101 を先に選ばない (優先度が最初のキー) |
| `CANDIDATE-U-RMNEXT-007` (AC-098 g) | (1) P1 の #110 (2026-11-01)、#105 (2026-11-10)、#103 (2026-11-20)。(2) P1 の #120 と #121 を `createdAt` まで同一 (2026-11-05T00:00:00Z) で置く。(3) P1 の #150 (`2026-11-05T09:00:00+09:00` = 2026-11-05T00:00:00Z) と #151 (`2026-11-05T00:30:00Z`) | (1) 選ぶのは #110 のみ (`decided-by=createdAt`)、`candidates` = [110, 105, 103]。(2) #120 のみ (`decided-by=number`)、`runner-up=#121`。(3) #150 のみ (`decided-by=createdAt`。文字列比較だと #151 が先になる) | 番号の小さい #103 を先に選ばない。`createdAt` を文字列で比べない (表記の違いで逆転しない)。tie の最後を番号の降順にしない |
| `CANDIDATE-U-RMNEXT-008` (AC-098 h) | `createdAt` は #130 = 2026-11-01、#132 = 2026-11-02、#131 = 2026-11-05。P0 の #130 は `startStatus = claimed`、P0 の #132 は `in-progress`、P1 の #131 は `free`。(2) 同じ入力で `startStatus` の key が #131 に無い。(3) #131 が `unknown` | (1) 選ぶのは #131 のみ。`excluded` に `{#130, claimed}`、`{#132, in-progress}`、`candidates` に出ない。FR-005 の検査 (fake) の結果と選定の除外が一致する。(2)(3) #131 は `{start-unknown}` で除外され、選ぶものは無い (`none`) | 着手済みの P0 を選ばない。検査の結果が無いまま着手可能と見なさない。選定の側が assignee や PR の結び付けを読み直して判定しない (`020` が静的に確かめる) |
| `CANDIDATE-U-RMNEXT-009` (AC-098 i) | `createdAt` は #140 = 2026-11-01、#141 = 2026-11-10。P0 の #140 を S-B (入口の条件が `unmet`) に、P2 の #141 を S-A (入口なし) に置く。(2) S-B の `entryStatus` が `unknown`。(3) `entryStatus` に S-B の key が無い。(4) S-B の `entryStatus` を `met` にする | (1) 選ぶのは #141 のみ、`excluded` に `{#140, entry-unmet}`。(2)(3) #140 は `entry-unknown` で除外。(4) 選ぶのは #140 (P0) | 入口の条件を満たさない P0 を選ばない。条件が評価できない (`unknown`) を満たしたと見なさない |
| `CANDIDATE-U-RMNEXT-010` (AC-098 j) | (f)〜(i) の Issue を全部置き、すべて除外条件に当てる: #101 CLOSED、#102 は `blockedBy` が open の #190 (S-C)、#110 `claimed`、#105 `in-progress`、#103 は子を持つ container、#120 `claimed`、#121 は S-B、#130 `claimed`、#131 CLOSED、#132 `in-progress`、#140 は S-B、#141 は `blockedBy` が open の #191 (S-C)。孤児・予定外の PR・滞留は無い | `outcome = none`。標準出力は `ready なし → control へ依頼` の 1 行のみ (完全一致、`#` と数字を含まない)、標準エラーは空、終了コード 0。`candidates` = []、`excluded` は上の理由と一致 | 除外した Issue の番号を出力に出さない。1 行より多く出さない |
| `CANDIDATE-U-RMNEXT-011` | 孤児: (a) `ancestors` が空で、自分も工程の `parentIssue` でない #201、(b) 親 #888 は工程に無い #202、(c) S-A の `exit` を空にした入力の #203、(d) S-A の `lane` を空にした入力、(e) `ancestors` = [900, 203] で #203 自身が `ancestors` に現れる (循環)、(f) 子を持つ (`subIssueTotal` 1) のに `ancestors` が空の #206 | (a) `orphan:no-parent`、(b) `orphan:stage-unresolved`、(c) `orphan:stage-no-exit`、(d) `orphan:stage-no-lane`、(e) `orphan:stage-unresolved`、(f) `excluded` には `container`、`orphans` には `orphan:no-parent` の両方。どれも `orphans` と `excluded` に載り、候補にならず、標準エラーに `warning: orphan #<n> <reason>`。`orphans` は lane を `codex` に替えても同じ | 親も工程も無い Issue を、優先度が高くても選ばない。孤児を黙って落とさない |
| `CANDIDATE-U-RMNEXT-012` | 子を持つ #900 自身と、#900 の子 #204 (P1)、孫のいる #205 (`subIssueTotal` 1) とその子 #206 (P2)。lane = `claude` | 容器 (#205) は候補にならず、`excluded` に `container`。#900 が工程の `parentIssue` でも、#900 自身は容器で候補にならない。選ぶのは #204。#206 は `ancestors` = [205, 900] で S-A に属し候補 | 親 Issue (成果目標) を着手の単位として選ばない |
| `CANDIDATE-U-RMNEXT-013` | lane = `claude` で #210 (S-A、P1)、#211 (S-C、P0)。lane = `codex` でも同じ入力 | `claude` は #210 を選び、`excluded` に `{#211, other-lane}`。`codex` は #211 を選ぶ | 他の lane の Issue を、優先度が高くても選ばない |
| `CANDIDATE-U-RMNEXT-014` | 優先度ラベル: (a) なし (`none`)、(b) `priority:P0` と `priority:P2` の両方、(c) `priority:P9`、(d) `Priority:P0` (大文字小文字が違う)、(e) `priority:P3` | (a)(c)(d) は `none`、(b) は P0、(e) は P3。並びは P0 → … → P3 → none。`none` の Issue は候補にはなり、他の候補が無ければ選ばれる | ラベルの無い Issue を除外しない。P3 を `none` より後にしない。規則外のラベルを最優先にしない |
| `CANDIDATE-U-RMNEXT-015` | `createdAt` が (a) 空文字、(b) `2026-13-45`、(c) `2026-11-01` (日付だけ) | (a)(b) は `created-invalid` で除外。(c) は ISO の日付として読める (`2026-11-01T00:00:00Z`) 場合は候補 (実装は `Date.parse` が NaN でないことを条件にする) | 読めない時刻を最古として先頭に置かない |
| `CANDIDATE-U-RMNEXT-016` | 引数: (構文) `--lane` なし、`--lane Claude`、`--lane claude --lane codex`。(意味) `--lane ghost` (どの工程にも無い) を、(a) 取得成功、(b) 取得失敗でキャッシュあり (現行 `stages` では ghost が既知、キャッシュでは未知)、(c) キャッシュなしで取得失敗 | 構文の誤りは取得を行わず終了コード 2、標準エラーに使い方。意味の誤りは取得の後に検証し、(a) 取得した `stages` の、(b) キャッシュの `stages` の既知の lane (`claude`、`codex`) を示して終了コード 2。(c) は検証できず `unavailable`、終了コード 0。標準出力は 2 のとき空 | 誤った lane で `ready なし` と答えない (typo を「仕事なし」にしない) |
| `CANDIDATE-U-RMNEXT-017` | 標準出力と標準エラーの分離: 孤児・予定外の PR・滞留が全部ある入力で選定する | 標準出力は `selected` の 1 行だけ。孤児・予定外の PR・滞留は標準エラーだけ。`--json` は全部のフィールドを持ち、標準出力に 1 つの JSON | 警告を標準出力に混ぜて、選定の行を壊さない |
| `CANDIDATE-U-RMNEXT-018` | 理由の導出: (a) 候補 1 件、(b) 優先度が違う 2 件、(c) 優先度が同じで `createdAt` が違う、(d) 優先度も `createdAt` も同じで番号だけ違う、(e) 3 件で先頭と 2 番目が `createdAt` の違い、2 番目と 3 番目は優先度の違い | (a) `only-candidate`・`runner-up=none`。(b) `priority`。(c) `createdAt`。(d) `number`。(e) `createdAt` (先頭と 2 番目の比較で決める)、`runner-up` は 2 番目の番号 | 理由に実際に決めたキー以外を出さない |
| `CANDIDATE-U-RMNEXT-019` | 排他: 任意の入力 (`001`〜`018` の全 fixture) | open の `issues` の各番号が `candidates` か `excluded` のどちらか一方にだけ現れる。`candidates` と `excluded` は互いに素。`closed` の Issue は結果に現れない。`excluded` は番号の昇順 | 除外の理由を 2 つ付けない。候補が `excluded` にも出る状態にしない |
| `CANDIDATE-U-RMNEXT-020` | 静的検査: `src/roadmap/next.ts` が (a) `assignee` / `assignees` / `closingIssues` / `body` を選定の関数 (`selectNext`) の中で読まない (予定外の PR の関数だけが `body` を読む)、(b) `child_process`、`fs`、`fetch`、`Date.now`、`new Date()` (引数なし)、`Math.random`、`src/runtime/` と `src/advisor` 系 import を含まない | (a)(b) とも真 | 二重着手の判定を選定の側で作り直さない。純粋関数に I/O と時計を入れない。LLM や agent を呼ばない |
| `CANDIDATE-U-RMNEXT-021` | 終了コードの優先順。`selectNext` → `buildReport` → `renderRoadmapNext` / `exitCodeOf` の経路で、同じ PR #301 と同じ `Envelope` のまま `nowMs` だけを期限の前後に替えると、`unplannedFail` が false / true になり、出力 (`warning:` / `fail:`) と終了コード (0 / 1) が替わる。そのうえで (`exitCodeOf`): (1) 引数の誤り、(2) `unavailable`、(3) 期間の後の予定外の PR (stale でない)、(4) 期間の後の予定外の PR で stale、(5) `none`、(6) `selected`。(7) 引数の誤りと `unavailable` が同時 | 順に 2、0、1、0、0、0。(7) は 2 | stale の入力で 1 にしない。`none` と `unavailable` を失敗にしない |
| `CANDIDATE-U-RMNEXT-022` | FR-083 との境界: 滞留を (a) 取得できる (fake の `formatStallLines` が 2 行を返す)、(b) 取得できない | (a) 2 行がそのまま標準エラーに出る。(b) `stalls: unavailable (GitHub を読めない)` の 1 行 (FR-083 stall-detection §8 と同じ文言)。どちらも選定の結果と終了コードを変えない。`next.ts` に滞留の規則 (しきい値や種別) が無い | 検出の規則を本書の側に複製しない |
| `CANDIDATE-U-RMNEXT-023` | 工程の決め方: (a) 自分が工程の `parentIssue` (#910 自身、`subIssueTotal` 0)、(b) 祖父母が工程の `parentIssue` (`ancestors` = [x, 900])、(c) 同じ `parentIssue` を持つ工程が 2 つ (`S-A` と `S-A2`、lane が違う) | (a)(b) は工程に属する。(c) は `id` の辞書順で先頭の `S-A` を使い、結果は入力の並びに依らない | 親の段数が違うだけで孤児にしない |
| `CANDIDATE-U-RMNEXT-024` | `next-inputs` の取得: (1) 成功した取得で `.ut-tdd/state/roadmap-snapshot.json` が原子的に書かれる (書きかけが見えない)、(2) blockedBy が 50 件を超える Issue (`hasNextPage` = true。先頭 50 件が CLOSED、51 件目が OPEN)、(3) 取得は GraphQL のページング全体で 10 秒 | (1) 保存される中身は入力 (出力ではない) と `fetchedAt`。(2) 入力に `blockedByComplete = false` が載り (`002c` の経路)、`dependency-unresolved`。キャッシュにも保存される。(3) 10 秒を超えると失敗とみなし、`005` の経路になる | 部分書き込みのキャッシュを読まない。依存の取りこぼしで着手可能にしない |
| `CANDIDATE-U-RMNEXT-027` (実ポートの接続) | fake でなく実の FR-005 の検査 (`startStatus` の供給元) と、実の FR-081 の読み込み (`stages` の供給元) を、fake の `gh` の応答に繋ぐ。fixture は `008` と同じ (#130 の assignee あり、#132 は open の PR が `Refs #132`、#131 は assignee も PR も無い) に、`009` の `entry` (S-A は条件なし、S-B は実の検査が失敗) を足す | 実ポートが返す `startStatus` で #130 が `claimed`、#132 が `in-progress`、#131 が `free`。実の入口の評価で S-A が `met`、S-B が `unmet`。選ぶのは #131 のみ。`startStatus` を全件 `unknown` にする接続、`in-progress` を `unknown` にする接続、`entryStatus` を全件 `unknown` にする接続は、いずれも fail する | 全件 `unknown` を返す接続を、fake の oracle の合格で通さない |
| `CANDIDATE-U-RMNEXT-028` (滞留の接続) | `roadmap next` が実の `formatStallLines` (FR-083) を呼び、滞留がある入力で実行する | 標準エラーにその行が出る。`next.ts` は `formatStallLines` の出力を加工しない | 滞留の表示を未接続のまま完了としない |
| `CANDIDATE-U-RMNEXT-025` | `--json` のスキーマ: `outcome` ごと (`selected` / `none` / `unavailable`) | `schema_version = "roadmap-next.v1"`、型どおりの key とその順。`unavailable` は `selected` = null、`candidates` = []。`stalls` は取得できなければ null | key の欠落や順の揺れを出さない |
| `CANDIDATE-U-RMNEXT-026` | 開始との接続: `session start` が `roadmap next` を呼ぶ経路 (配線は Green) で、`roadmap next` が終了コード 1 / 2 を返す、または 10 秒を超える | session の開始は止まらず、続行する | 次の作業の選定の失敗で session の開始を止めない |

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
| 孤児を選ぶ / 孤児を一覧から落とす | `011` |
| 誤った lane を `ready なし` で返す | `016` |
| 警告を標準出力へ出す | `017` |
| 実行のたびに結果が変わる (時計・乱数・入力の順) | `001`、`020` |
| 滞留の規則を本書の側に複製する | `022` |
| 部分的なキャッシュを使う | `005`、`024` |

## 6. Red と Green の割り当て

- Red PR (`tests/roadmap-next-red.test.ts`): `001`〜`010` を AC-098 (a)〜(j) の判定として書き、未実装なので失敗する。`020` (静的) と `021` (終了コード) も含める。
- Green PR: 残りを実装と同時に通す。ラベル `priority:P0`〜`P3` の作成、`session start` の配線 (`026`) を含む。
- **FR-082 の実装 Issue の完了条件には、実ポートの接続の oracle `027` (FR-005 / FR-081) と `028` (FR-083) を必ず含める。** FR-081 / FR-005 / FR-083 の実装が未了の間は、ポートを fake にした純粋関数の oracle (`001`〜`026`) だけで PR を通してよいが、`027` / `028` が通るまで FR-082 の実装 Issue は close しない (fake の合格を FR-082 全体の完了にしない)。

## 7. 未決

- L6 §10 の Q1〜Q4 (FR-081 の項目名、FR-005 の `in-progress`、`unplannedPrFailAfter` の日付、assignee を共有する運用) が未決。本書の oracle はポートを fake にしているので、Q1〜Q4 の決定で入力の型が変わらない限り変更不要。
