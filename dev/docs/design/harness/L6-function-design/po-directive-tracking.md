---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM (claude)
sub_doc: function-spec
artifact_role: topic_po_directive_tracking
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-po-directive-tracking-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-23
issue: 3039
---

> **L6 contract marker**: `parseDirectiveMarks(comments) => DirectiveMark[]`、`classifyDirectives(facts, nowMs) => DirectiveReport`、`formatDirectiveSection(result, nowMs) => string[]` は unit-test-granularity contract である (未実装の目標契約)。置き場は `src/github/po-directive.ts` (純粋関数。fs / network / 時計を読まない) と `src/github/po-directive-inputs.ts` (`gh` と `git` の取得、snapshot の読み書き) である。oracle は `dev/docs/test-design/harness/L7-unit/L7-po-directive-tracking-test-design.md` の候補 ID `CANDIDATE-U-PODIR-001`〜 が固定する。

# PO 指示の Issue の完了と停止の検出 — 関数設計 (issue #3039、親 #998)

## 1. 目的と範囲

2026-12-23 の監査で、継続して効くはずの PO 指示 37 件のうち 22 件が効いていなかった。別の内容で完了扱いになる、または理由と再開条件を残さずに止まることが、繰り返しの原因である。本書は次の 2 つを、GitHub の Issue と session start の表示だけで満たす契約を定める。

1. PO 指示の Issue を、main で動かした結果の記録なしに閉じたら検出する。PR の merge による自動 close は、merge の前に止める。
2. 止めている PO 指示を、理由と再開条件つきで session start に出す。理由か再開条件の無い停止と、記録の無い停止を検出する。

対象は、label `po-directive` を持つ Issue だけである。新しい台帳、DB の表、常駐 process、人が書く欄は作らない。印はすべて AI が作業の中で書く。

**保証しないこと (残るリスク)**:

- Issue にならなかった指示と、label の付け忘れは検出できない。label を外す迂回も追わない。取り下げるときは label を外さず、§3 の `po-directive-superseded` を使う。
- 記録された観測結果が本当に指示を満たすかは判定しない。機械が確かめるのは、記録があること、その commit が main にあること、実装の merge より後の main で動かしたことまでである。中身の判定は非著者の review と、記録を読む側が持つ。
- `gh issue close` の直接実行と、commit message の `Closes #N` による close は防げない。閉じた後に §4 が検出する。

## 2. 既存の仕組みとの関係 (2026-12-23、`0cca9e1e2` の実測)

| 既存 | 場所 | 本書での扱い |
| --- | --- | --- |
| `hold` ラベルによる merge の deny | `src/feedback/merge-hold.ts` の `evaluateHold`、`src/feedback/merge-hold-github.ts` | PR が参照する Issue のラベルを既に読む。§5 で deny の条件を 1 つ足す |
| commit status `merge-hold` | `src/feedback/merge-hold-status.ts` | 同じ `evaluateHold` を使うので、§5 の deny が GitHub の status にも出る |
| 滞留の検出 | `src/handover/stall-detection.ts` | PR と lane への依頼が対象。指示の Issue の完了と停止は見ない。引用と code fence を除く読み方を共有する |
| SessionStart は `gh` を起動しない | `CANDIDATE-U-SSOBS-001` | 変えない。SessionStart は §6 の snapshot だけを読む |
| Stop の detached refresh | `src/state-db/stop-refresh.ts` | 使わない。TypeScript の entry では起動しない契約 (`unsupported-refresh-entrypoint`) である |
| PO 決定台帳 | `dev/docs/governance/candidates/v4-decision-ledger.json` | Issue 番号の欄が無いので識別に使わない。形も変えない |

直近に閉じた Issue は、PR の merge の 1〜2 秒後に GitHub が自動で閉じていた。merge の後の main で動かす時間が無いので、`Closes` を使うかぎり 1 は満たせない。§5 はこれを止める。

判断の記録 (2026-12-23、advisor `fable`、`--decision design`): snapshot 方式を採る。snapshot の書き手は Stop ではなく、もともと `gh` を使う §6 の 2 つの経路に限る。再開の印、出力の code fence の必須化、label を外した履歴の走査は、過剰として採らない。

## 3. 印 (`parseDirectiveMarks`)

Issue のコメントの、**行全体**が次の形に一致する行を印として読む。

```
po-directive-evidence: main=<40 桁の小文字 16 進> result=<main で動かして観測した結果>
po-directive-stop: reason=<止めた理由> resume=<再開の条件>
po-directive-superseded: by=<#N または V4D-NNN>
```

- 読むのは `authorAssociation` が `OWNER` / `MEMBER` / `COLLABORATOR` のコメントだけとする。repo は公開で、誰でもコメントできるためである。
- 行頭が `>` の引用行と、code fence の中の行は読まない。時刻はコメントの `createdAt` を使う。
- 値は前後の空白を除く。空、または全体が `未定` / `なし` / `不明` / `TBD` / `N/A` / `-` / `?` (英字は大文字小文字を区別しない) の値は、**無い**ものとして扱う。
- `po-directive-stop` は、`reason=` か `resume=` が無くても停止の印として読み、欠けた項目を `missing` に持つ。
- `po-directive-evidence` の `main` か `result` が無い・形が違う印、`po-directive-superseded` の `by` が形に合わないか自分の Issue を指す印、上の 3 つ以外の `po-directive-` で始まる行は `malformed` とする。証拠や取り下げとして数えない。

## 4. 判定 (`classifyDirectives`)

### 4.1 入力

`DirectiveFact` は Issue 1 件の事実を持つ。

| 項目 | 内容 |
| --- | --- |
| `number` / `title` / `state` / `stateReason` / `createdAt` / `closedAt` / `labels` | Issue の値。`closedAt` は最後に閉じた時刻で、開いている Issue では `null` |
| `reopenedAt` | 最後に reopen した時刻。無ければ `null` |
| `marks` | §3 の結果。証拠の印は `onMain` と `containsMerged` (`true` / `false` / `null` = 確かめられない) を持つ |
| `prs` | 本文の `extractIssueRefs` がこの Issue を含む PR。`number`、`state`、`isDraft`、`createdAt`、`mergedAt`、`mergeCommit`、`lastCommitAt` |
| `commitRefs` | この Issue を参照した commit の時刻 (`ReferencedEvent`) |

`onMain` は、`main` の commit が `refs/remotes/origin/main` の祖先か同じかである。`containsMerged` は、`closedAt` までに merge された `prs` (開いている Issue では merge 済みの全部) のうち最後のものの `mergeCommit` を、`main` の commit が含むかである。該当する PR が無ければ `true` とする。

merge が証拠のコメントより後でも除かない。除くと、古い main の証拠を書いた後に実装を merge し、証拠を足さずに閉じたものが正常になるためである。閉じた後の merge は、その close の判定に使わない。

`reopenedAt` より前の印は、Issue が開いていても閉じていても §4.2 と §4.3 の判定に使わない。一度閉じた Issue の証拠・取り下げ・停止は、reopen で効力を失う。

### 4.2 閉じた Issue

印が複数あれば最新の 1 件で判定する。

| `stateReason` | 正常の条件 | 満たさないときの finding |
| --- | --- | --- |
| `COMPLETED` または `null` | 証拠の印があり、`onMain` と `containsMerged` がともに `true` | `closed-without-evidence`。`detail` は `missing` / `not-on-main` / `older-than-merge` / `unverifiable` |
| `NOT_PLANNED` / `DUPLICATE` / それ以外 | 取り下げの印がある | `closed-without-successor` |

`null` は `true` として扱わない (`unverifiable`)。閉じた理由を `COMPLETED` にした Issue を、取り下げの印で正常にしない。

### 4.3 開いている Issue

上から順に判定し、最初に当たったものを結果とする。

1. **停止の印が有効**: 最新の停止の印より後に、作られた PR・merge された PR・証拠の印のどれも無い。理由と再開条件がそろえば `stopped` (一覧に出す。finding ではない)、欠ければ finding `stop-incomplete` (`detail` は欠けた項目)。
2. **`hold` ラベルがあるのに、有効な停止の印が無い**: finding `stop-incomplete` (`detail` は `hold-label-without-mark`)。
3. **draft でない open の PR がある**: `moving`。PR の滞留は `stall-detection.md` が見る。
4. **最後の動きから 24 時間以上** (`DIRECTIVE_SILENT_STOP_MIN` = 1,440 分。経過 >= しきい値): finding `silent-stop`。動きは、Issue の作成と reopen、§3 の有効な印、参照 commit、PR の merge、draft PR の最後の commit の時刻のうち最も遅いものとする。印の無いコメントは動きに数えない (コメント 1 件で検出を先送りできてしまうため)。
5. それ以外は `moving`。

24 時間は仮の値である。1 日に 1 回は開店するので、止まった次の開店で見えることを根拠にした。

### 4.4 共通

- `malformed` の印は、判定と別に finding `mark-malformed` として出す。
- 時刻が欠けている、解釈できない、`nowMs` より未来のときは、落とさずに finding `data-incomplete` とする。
- 対象が 0 件のときは finding `no-targets` とする。label の消失と、指示が無いことを区別できないためである。
- 並びは、finding (§4.2、§4.3、§4.4 の表記の順) → `stopped` → `moving`。同じ種別の中は Issue 番号の昇順とする。1 件の Issue が複数の finding を持つときは全部出す。

## 5. merge の前の deny (`evaluateHold` への追加)

本節は `label-control-hold-backflow.md` §2 の deny の条件に、次の 1 つを足す差分である。それ以外の同書の規則 (取得の失敗は deny、評価の位置、receipt) はそのまま使う。

- PR の merge が閉じる Issue のうち、state が `OPEN` で label `po-directive` を持つものがあれば deny する。理由は `po_directive_closing:#N` (番号の昇順。`hold_issue` の後、`hold_pr_label` の前)。
- 閉じる Issue は、`closingIssuesReferences` と、PR 本文の `close(s|d)` / `fix(es|ed)` / `resolve(s|d)` の参照の和集合とする。`Refs` は含めない。`HoldIssueFact` に `closing: boolean` を足して運ぶ。
- 直し方は、PR 本文の `Closes` を `Refs` に変えることである。`ut-tdd pr merge` は deny の行の次に、この直し方を 1 行で出す。証拠の印があっても通さない。その PR を含む main では、まだ動かしていないためである。
- `merge-hold-status.ts` の 2 回の読み取りの比較は、`closing` も比べる。
- commit message の `Closes #N` は deny の対象にしない。push 済みの commit は書き換えられず、直せない deny になるためである。閉じた後に §4.2 が検出する。

## 6. 取得と snapshot

### 6.1 取得 (`fetchDirectiveFacts`)

- `repository.issues(labels: ["po-directive"], states: [OPEN, CLOSED])` を cursor で最後まで辿る。検索 API は索引が遅れるので使わない。
- コメントと timeline (`CROSS_REFERENCED_EVENT` / `REFERENCED_EVENT` / `REOPENED_EVENT`) は、1 ページに収まらなければ最後まで辿る。Issue の一覧、1 件のコメント、1 件の timeline のどれも 10 ページを超えたら throw する。
- 途中の失敗、GraphQL の `errors`、予算 (30 秒) 切れは throw する。部分の結果を返さない。
- `onMain` と `containsMerged` は、`git merge-base --is-ancestor` で決める。終了コード 0 は `true`、1 は `false`、それ以外 (commit が手元に無いなど) は `null` とする。shell を通さない。

### 6.2 snapshot

- path は、既定の checkout の `.ut-tdd/state/po-directives.json` とする。merge する checkout と session を開く checkout が違うので、linked worktree ごとに置かない。既定の checkout は `requireProjectMemoryRoot` の `canonicalProjectRoot` を使う。
- 中身は `schema_version` (`po-directives.v1`)、`repository`、`fetchedAt`、`facts` である。判定の結果は保存せず、読むたびに今の時刻で `classifyDirectives` にかける。
- 書き込みは、同じ dir の一意な名前の一時 file を作ってから rename する。既にある snapshot の `fetchedAt` が新しければ書かない。
- 書くのは次の 2 つだけとする。どちらも、もともと `gh` を使う同期の経路である。
  1. `ut-tdd github po-directives` の取得の成功後。
  2. `ut-tdd pr merge` の merge の成功後。失敗しても merge の結果と終了コードを変えず、標準エラーに `po-directives: refresh failed (<理由>)` を 1 行出す。
- 取得に失敗したときは、前の snapshot を消さない。

## 7. 入口

### 7.1 一覧の command (`ut-tdd github po-directives [--json]`)

取得し、snapshot を書き、一覧を出す。finding が 1 件以上、または取得できなければ終了コード 1、それ以外は 0 とする。取得できないときに snapshot の内容を今の結果として出さない。snapshot の書き込みだけが失敗したときは、一覧を出したうえで終了コード 1 とする。

### 7.2 開店時の表示 (`formatDirectiveSection`)

`session start` は snapshot を読み、次の行を標準出力に出す。`gh` を起動しない。harness.db を開けないときも出す。例外と読み取りの失敗で session を止めず、終了コードを変えない。`--json` の経路では出さない (既存の digest と同じ)。

| 状態 | 表示 |
| --- | --- |
| snapshot が無い、読めない、形か版か repository が違う、`fetchedAt` が未来 | `po-directives: 取得できなかった (<理由>)。ut-tdd github po-directives で取得する` の 1 行 |
| 読めた | 先頭に `po-directives: 要対応 <a> / 停止中 <b> / 進行中 <c> (取得 <fetchedAt>)`。続けて finding と `stopped` を 1 件 1 行で出す。`moving` は件数だけ |
| `fetchedAt` から 24 時間以上 | 上に加え、2 行目に `po-directives: 一覧が古い (<時間>h)。ut-tdd github po-directives で取り直す` |

- 行の形は、finding が `  要対応 <種別> #N <題名> (<detail>)`、停止が `  停止中 #N <題名> 理由=<reason> 再開=<resume> (<日数>d)` とする。
- finding と `stopped` は件数で切らない。切ると、隠れた停止がまた忘れられる。
- 題名・理由・再開条件は、制御文字と改行を空白に替え、1 項目 120 文字で切る。

一覧の先頭の finding は、開店した agent が作業として扱う。これが §7.1 の終了コード 1 を読む側になる。

## 8. 配線と移行 (実装 PR の範囲)

1. `src/github/po-directive.ts`、`src/github/po-directive-inputs.ts`、`src/cli/github-guards.ts` (subcommand)、`src/feedback/merge-hold.ts` と `merge-hold-github.ts` と `merge-hold-status.ts` (§5)、`src/cli/pr-merge.ts` (§6.2 の 2 と §5 の直し方の行)、`src/cli.ts` の `runSessionStartSideEffects` (§7.2)。引用と code fence を除く処理は `stall-detection.ts` から共有の関数に出し、複製しない。
2. `dev/docs/governance/github-issue-hierarchy.md` §4 に、PO 指示の Issue は label `po-directive` を付け、PR では `Refs` を使い、main で動かした証拠の印を書いてから閉じることを足す。
3. label `po-directive` を作り、監査の B〜D に対応する Issue に付ける。既に閉じた Issue は、label を付けた時点から §4.2 の対象になる。
4. session start は、session を開いた checkout の code で動く。運用中の checkout が実装より古い間は一覧が出ない。#3039 は、その checkout で実際に一覧が出た記録をもって閉じる。
