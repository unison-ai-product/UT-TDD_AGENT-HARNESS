---
title: "L7 label control hold backflow test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/label-control-hold-backflow.md
parent_doc: dev/docs/design/harness/L6-function-design/label-control-hold-backflow.md
status: confirmed
updated: 2026-12-10
issue: 2477
owner: PM
---

# label による merge の制御 (hold) と backflow の重複検査 テスト設計 (issue #2477、UTV4-AC-049 (b) / AC-060 / AC-046 (c))

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/label-control-hold-backflow.md` (未実装の目標契約)。本書はその §2 hold、§3 Issue Form の lint、§4 backflow の重複検査を検証する oracle を定義する。共有の `L7-unit-test-design.md` には索引行を足さない。

候補 ID `CANDIDATE-U-LBLCTL-001`〜`016` を宣言する。oracle ファミリ ID `U-LBLCTL` は `git grep U-LBLCTL` で未使用を確認済み (2026-12-10、`c5f578c89`)。正式 ID への昇格は、昇格 PR で 1:1 に行う。`hold` の解釈 (影響下のチケットか PR に付ける) の文言改訂は #2471 で追う。

## 2. fixture

- `evaluateHold` / `extractIssueRefs` / `lintIssueForm` / `findBackflowDuplicates` は値を直接渡す純粋関数の入力で作る。
- `runPrMerge` の fixture は注入した `GhPrMergePorts` だけを使い、review は `merge_ready` になる既存の fixture (`dev/tests/review-merge-gate.test.ts` と同じ) を使う。`gh` と実 repo は読まない。`mergePullRequest` の呼び出し回数を記録する。
- form は `.github/ISSUE_TEMPLATE/*.yml` の実ファイルを parse して使う (`005`〜`007`)。他は literal の値。
- 1 行は規則を 1 本だけ殺すように、入力の書き方を 1 つだけ変える。

## 3. 候補行

| ID | 入力 | 期待 (oracle) | 反例 (殺す変異) |
|---|---|---|---|
| `CANDIDATE-U-LBLCTL-001` (AC-049 b) | review は merge_ready。(a) PR 自身が `hold` ラベル (b) PR が `Closes #10`、#10 は OPEN で `hold` (c) PR が `Refs #11`、#11 は OPEN で `hold` | (a) `hold_pr_label` (b) `hold_issue:#10` (c) `hold_issue:#11` で deny。いずれも `mergePullRequest` 0 回 | 本文の `Refs` を見ない、PR 自身のラベルを見ない |
| `CANDIDATE-U-LBLCTL-002` (AC-049 b) | review は merge_ready。PR は `hold` を持たず、参照 Issue #12 にも `hold` が無い (incident ラベルの Issue を Closes) | merge する (`mergePullRequest` 1 回)。hotfix の例外を作っていないので、修正 PR は通る | `incident` / `backflow` ラベルだけで deny する (全体を止める読み) |
| `CANDIDATE-U-LBLCTL-003` (AC-049 b) | 参照 Issue #10 が `hold` を持つが state が CLOSED | merge する | 閉じた Issue の `hold` で deny する |
| `CANDIDATE-U-LBLCTL-004` (AC-049 b) | (a) `readHoldFacts` が例外 (b) 参照 Issue 2 件のうち 1 件が `unreadable` (他の 1 件は `hold` なし) (c) `labelsReadable = false` | すべて `hold_labels_unreadable` で deny、`mergePullRequest` 0 回。review が merge_ready でも覆らない | 読めないラベルを「hold なし」として通す |
| `CANDIDATE-U-LBLCTL-005` (AC-060 a) | `backflow.yml` の実ファイル | `lintIssueForm(form, { labels: ["backflow"], requiredInputs: ["design_path"] })` が空。`design_path` の `required` を false にした複製では `form_input_not_required:design_path`、`design_path` を除いた複製では `form_input_missing:design_path`、labels から `backflow` を除くと `form_label_missing:backflow`。`hold` を labels に持たない | `required` を見ない |
| `CANDIDATE-U-LBLCTL-006` (AC-046 c) | `forward.yml` の実ファイル | `lintIssueForm(form, { labels: ["forward"], requiredInputs: ["upstream_design"] })` が空。`upstream_design` の `required` を false にした複製では `form_input_not_required:upstream_design` | 起草元の欄を任意にする |
| `CANDIDATE-U-LBLCTL-007` (AC-060 a) | open の `backflow` が #20 (`### Design path` = `dev/docs/design/harness/L6-function-design/a.md`) と #21 (同じ path を `./` と `\` 区切りで書く) | `[{ path, canonical: 20, duplicate: 21 }]`。path の正規化後に比べる | 書き方の違いで別 path と見なす |
| `CANDIDATE-U-LBLCTL-008` (AC-060 a) | (a) #20 が open、#21 が同じ path で closed (b) #20 と #22 が別の path (c) #21 が `backflow` ラベルを持たない | いずれも重複なし | closed / 別 path / 非 backflow を数える |
| `CANDIDATE-U-LBLCTL-009` (AC-060 a) | open の `backflow` #23 の body に `### Design path` 節が無い、#24 が `../x.md`、#25 が `/abs.md`、#26 が空 | `backflow_design_path_invalid:#23` 〜 `#26` を返す。重複には数えない | 読めない path を通す |
| `CANDIDATE-U-LBLCTL-010` (AC-060 b) | `hold` を持つ下流 PR を、backflow の Issue (`hold` なし) を参照する別の PR と並べる | 下流 PR だけが deny、backflow の修正 PR は通る (AC-049 の判定をそのまま共用) | backflow 用に別の hold 判定を持つ |
| `CANDIDATE-U-LBLCTL-011` | `extractIssueRefs`: (a) `Closes #5, #6 and #7` (b) `refs #8` / `FIXES #9` (c) 本文に `#30` だけ (d) `acme/other#31` を `Refs` する (e) fenced code block 内の `Closes #32` | (a) [5,6,7] (b) [8,9] (c) [] (d) [] (e) []。昇順・重複なし | 素の `#N` を拾う、他 repo を拾う |
| `CANDIDATE-U-LBLCTL-012` | `evaluateHold`: ラベルが `Hold` / `on-hold` / `hold ` の PR と Issue | deny しない (完全一致 `hold` だけ) | 部分一致・大文字小文字を無視する |
| `CANDIDATE-U-LBLCTL-013` | `evaluateHold`: PR `hold` と Issue #10 / #3 の `hold` を併せ持つ | reasons は `["hold_issue:#3", "hold_issue:#10", "hold_pr_label"]` (固定の並び)。deny は 1 回の `receipt` に全理由を残す | 最初の 1 件で打ち切る |
| `CANDIDATE-U-LBLCTL-014` | `createGhPrMergePorts` に注入した `execFileSync` で、`gh pr view --json labels,body,closingIssuesReferences` と `gh issue view N --json state,labels` を返す | `HoldFacts` に変換する。JSON が不正、`labels` が配列でない、Issue の取得が非 0 のときは `unreadable` に入る (例外にせず、deny へ) | 不正な応答を空のラベルとして扱う |
| `CANDIDATE-U-LBLCTL-015` (AC-049 b) | review は merge_ready。PR の本文は空、`closingIssuesReferences` = [#10]、#10 は OPEN で `hold`、PR 自身は `hold` なし。`createGhPrMergePorts` に注入した `gh` の応答から `readHoldFacts` を得る | `hold_issue:#10` で deny、`mergePullRequest` 0 回 | `closingIssuesReferences` を捨てて本文だけ解析する |
| `CANDIDATE-U-LBLCTL-016` (AC-049 b) | review は merge_ready。`readHoldFacts` を持たない ports を注入する (型を迂回) | `hold_labels_unreadable` で deny、`mergePullRequest` 0 回 | ポートの省略を「hold なし」として通す (fail-open) |
| `CANDIDATE-U-LBLCTL-017` (AC-060 a) | `runBackflowCheck` に注入した port: open の `backflow` #20 と #21 と #22 が同じ path。`listIssueComments(20)` は初回 `[]`、2 回目は `["backflow-duplicate: #21, #22"]` を返す fixture | `commentOnIssue` が #20 へ 1 回だけ、本文 `backflow-duplicate: #21, #22`。finding を返し exit 非 0。2 回目の実行 (#20 に同コメント済み) では再投稿 0 回で、finding は返す | 重複ごとに別コメントを付ける、冪等でない |
| `CANDIDATE-U-LBLCTL-018` (AC-060 a) | `runBackflowCheck`: 重複のない open の `backflow` (別 path が 2 件) | `commentOnIssue` 0 回、finding なし、exit 0 | 重複なしでコメントや finding を出す |
| `CANDIDATE-U-LBLCTL-019` (AC-060 a) | `runBackflowCheck`: (a) `gh issue list` が非 0 (b) JSON 不正 (c) JSON が配列でない | いずれも `backflow_issue_list_unreadable`、exit 非 0、`commentOnIssue` 0 回 | 取得失敗を重複なしとして exit 0 にする (fail-open) |
| `CANDIDATE-U-LBLCTL-020` (AC-060 a) | `runBackflowCheck`: (a) `gh issue list` が上限 1000 件ちょうどを返す (b) `listIssueComments` が失敗する | (a) `backflow_issue_list_truncated` (b) `backflow_comments_unreadable`、いずれも exit 非 0、`commentOnIssue` 0 回 | 切れた一覧や読めないコメントを重複なし・未投稿として扱う (fail-open) |
