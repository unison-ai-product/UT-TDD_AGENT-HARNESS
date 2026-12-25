---
title: "L7 po directive tracking test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/po-directive-tracking.md
parent_doc: dev/docs/design/harness/L6-function-design/po-directive-tracking.md
status: confirmed
owner: PM (claude)
updated: 2026-12-23
issue: 3039
---

# PO 指示の Issue の完了と停止の検出 テスト設計 (issue #3039)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/po-directive-tracking.md` (未実装の目標契約)。候補 ID `CANDIDATE-U-PODIR-001`〜`028` を宣言する。`U-PODIR` は `git grep PODIR` で未使用を確認した (2026-12-23、`0cca9e1e2`)。正式 ID への昇格は別の PR で 1:1 に行う。

## 2. fixture

- 純粋関数には値を直接渡す。基準の時刻は `T = 2026-12-23T00:00:00Z` とし、時計を読まない。
- `gh` は注入した runner の応答で与え、実 repo を読まない。`git` の祖先の判定は、一時 dir の実 git の repo で行う。`origin/main` は `refs/remotes/origin/main` を直接作って表す。
- コメントは、断りが無ければ `authorAssociation: OWNER` とする。
- 1 行は規則を 1 つだけ殺すように、入力の違いを 1 つにする。各行は、対になる正常な入力が finding を出さないことも確かめる。

## 3. 候補行

| ID | 入力 | 期待 (oracle) | 反例 (殺す変異) |
|---|---|---|---|
| `CANDIDATE-U-PODIR-001` (§3) | 3 種の印を 1 行ずつ持つコメント。印の前後に普通の文がある | 3 件の印を `createdAt` つきで返す。`malformed` は 0 件 | 行の途中や先頭の 1 行だけを読む |
| `CANDIDATE-U-PODIR-002` (§3) | 同じ証拠の印を (a) `authorAssociation: NONE` (b) `CONTRIBUTOR` (c) `>` の引用行 (d) code fence の中 (e) `COLLABORATOR` のコメントに置く | (a)〜(d) は印 0 件、(e) は 1 件 | 書き手を見ない / 引用や code fence を読む |
| `CANDIDATE-U-PODIR-003` (§3) | 停止の印: (a) `resume=` が無い (b) `resume=未定` (c) `reason=` が空 (d) `reason=tbd` (e) 両方に実の値がある | (a)(b) は `missing: ["resume"]`、(c)(d) は `missing: ["reason"]`、(e) は `missing: []` | 項目名があれば値を見ずに通す / 欠けた印を捨てる |
| `CANDIDATE-U-PODIR-004` (§3) | (a) `main=` が 39 桁 (b) `result=` が空 (c) `by=` が自分の番号 (d) `by=後で` (e) `po-directive-evidense:` で始まる行 | 5 件とも `malformed`。報告に `mark-malformed` が 5 件出る | 綴りの違う印を黙って捨てる / 自分を後継と認める |
| `CANDIDATE-U-PODIR-005` (§4.2) | `COMPLETED` で閉じた Issue。証拠の印が無く、印の無い「完了しました」のコメントだけがある | `closed-without-evidence`、`detail: missing` | 普通のコメントを証拠に数える |
| `CANDIDATE-U-PODIR-006` (§4.2) | 証拠の印の (`onMain`, `containsMerged`) が (a) (true, true) (b) (false, true) (c) (true, false) (d) (null, true) (e) (true, null) | (a) finding なし (b) `not-on-main` (c) `older-than-merge` (d)(e) `unverifiable` | `null` を `true` として扱う (fail-open) |
| `CANDIDATE-U-PODIR-007` (§4.2) | 有効な証拠の後に reopen し、証拠を足さずに `COMPLETED` で閉じた Issue。対照は reopen の後に証拠を足したもの | 前者は `missing`、対照は finding なし | reopen の前の証拠を使い回す |
| `CANDIDATE-U-PODIR-008` (§4.2) | (a) `NOT_PLANNED` で取り下げの印なし (b) `DUPLICATE` で `by=#50` あり (c) `COMPLETED` で `by=#50` だけあり (d) `stateReason: null` で印なし | (a) `closed-without-successor` (b) finding なし (c)(d) `closed-without-evidence` | 取り下げの印で完了を通す / 未知の理由を正常とする |
| `CANDIDATE-U-PODIR-009` (§4.2) | 証拠の印が 2 件。古い方は有効、新しい方は `onMain: false`。コメントの配列の順は新しい方を先にする | `not-on-main` | どれか 1 件が有効なら通す / 配列の順を時刻の順とみなす |
| `CANDIDATE-U-PODIR-010` (§4.3 の 1) | 開いた Issue に、理由と再開条件のそろった停止の印 (T の 3 日前)。停止より前からある draft でない open の PR もある | `stopped` に理由・再開条件・経過 3 日が入る。finding なし、`moving` にも入らない | open の PR があれば停止を隠す |
| `CANDIDATE-U-PODIR-011` (§4.3 の 1) | `resume` の欠けた停止の印。対照は、その後に作られた open の PR を足したもの | 前者は `stop-incomplete` (`detail: resume`)、対照は `moving` | 欠けた停止を一覧に正常として出す / 再開しても残す |
| `CANDIDATE-U-PODIR-012` (§4.3 の 1) | 完全な停止の印の後に (a) PR の merge (b) 証拠の印 (c) 印の無いコメント (d) 2 つ目の停止の印 | (a)(b) は停止でない (c) は停止のまま (d) は 2 つ目の理由を出す | コメントだけで停止を消す / 最初の停止を出し続ける |
| `CANDIDATE-U-PODIR-013` (§4.3 の 2) | `hold` ラベルがあり、停止の印が無い。draft でない open の PR がある | `stop-incomplete` (`detail: hold-label-without-mark`) | PR があれば `hold` を見ない |
| `CANDIDATE-U-PODIR-014` (§4.3 の 4) | 印も PR も無い Issue の最後の動きが T の (a) 1,440 分前 (b) 1,440 分に 1 ms 足りない前 | (a) `silent-stop` (b) `moving` | `>` で比べる / 分に丸めてから比べる |
| `CANDIDATE-U-PODIR-015` (§4.3 の 4) | 最後の動きが 48 時間前で、1 時間前に (a) 印の無いコメント (b) 参照 commit (c) PR の merge (d) draft PR の最後の commit (e) draft PR の作成だけ (最後の commit は 48 時間前) | (a)(e) `silent-stop`、(b)(c)(d) `moving` | コメントや空の draft PR で検出を先送りする |
| `CANDIDATE-U-PODIR-016` (§4.4) | (a) 対象 0 件 (b) `createdAt` が不正 (c) 停止の印の時刻が T より未来 (d) 閉じた Issue の `closedAt` が無い | (a) `no-targets` (b)(c)(d) `data-incomplete` | 0 件や読めない時刻を正常とする |
| `CANDIDATE-U-PODIR-017` (§4.4) | finding を持つ Issue 3 件 (うち 1 件は 2 つの finding)、停止 2 件、進行中 1 件。入力の順を 2 通り入れ替える | どの順でも同じ並びで、finding 4 件・停止 2 件・進行中 1 件 | 最初の 1 件で打ち切る / 入力の順に依存する |
| `CANDIDATE-U-PODIR-018` (§5) | review は merge_ready。OPEN で `po-directive` の #10 を (a) 本文の `Closes #10` (b) `closingIssuesReferences` だけ (c) `Refs #10` (d) `Closes #10` だが #10 は CLOSED (e) `Closes #11` (label なし) で参照する | (a)(b) は `po_directive_closing:#10` で deny、`mergePullRequest` 0 回、直し方の行が出る。(c)(d)(e) は merge 1 回 | 本文だけを見る / `Refs` も止める |
| `CANDIDATE-U-PODIR-019` (§5) | (a) #10 に有効な証拠の印がある `Closes #10` (b) `po-directive` の #12 と #3 を閉じ、`hold` の #5 を参照し、PR も `hold` | (a) deny (b) `hold_issue:#5,po_directive_closing:#3,po_directive_closing:#12,hold_pr_label` | 証拠があれば通す / 最初の理由で打ち切る |
| `CANDIDATE-U-PODIR-020` (§5) | `publishHoldStatus`: 1 回目の読み取りは `closing: false`、2 回目は `closing: true` (ラベルと state は同じ) | `failure`、理由 `hold_facts_changed` | 比較に `closing` を入れない |
| `CANDIDATE-U-PODIR-021` (§6.1) | runner の応答: (a) Issue の一覧が 2 ページ (b) 古い証拠がコメントの 2 ページ目 (c) timeline が 2 ページ (d) 2 ページ目が失敗 (e) `errors` を含む応答 (f) 11 ページ (g) 予算切れ | (a)〜(c) は全件を含む。(d)〜(g) は throw し、部分の結果を返さない | 最初のページだけで判定する / 途中までの結果を返す |
| `CANDIDATE-U-PODIR-022` (§6.1) | 実 git: 証拠の commit が (a) `origin/main` の祖先 (b) 別の branch だけにある (c) 手元に無い。別に、close までに最後に merge された PR の merge commit より (d) 前 (e) 後 | `onMain` は (a) true (b) false (c) null、`containsMerged` は (d) false (e) true | 終了コード 128 を false や true にまとめる |
| `CANDIDATE-U-PODIR-023` (§6.2) | linked worktree から取得を成功させ、既定の checkout から snapshot を読む。続けて (a) 古い `fetchedAt` で書く (b) 取得を失敗させる | 既定の checkout に 1 つだけあり、読める。(a)(b) の後も中身は変わらない | worktree ごとに置く / 古い取得や失敗で上書きする |
| `CANDIDATE-U-PODIR-024` (§6.2、§7.1) | `ut-tdd github po-directives`: (a) finding なし (b) finding あり (c) 取得の失敗で、前の snapshot あり (d) snapshot の書き込みだけ失敗。`ut-tdd pr merge`: (e) merge の成功後に取得が失敗 (f) merge が deny | 終了コード (a) 0 (b)(c)(d) 1。(c) は一覧を出さない。(e) は終了コード 0 で標準エラーに `refresh failed`。(f) は取得 0 回 | 取得の失敗を 0 で終える / 取得の失敗で merge を失敗にする |
| `CANDIDATE-U-PODIR-025` (§7.2) | `formatDirectiveSection`: snapshot が (a) 無い (b) 壊れた JSON (c) 版が違う (d) `fetchedAt` が未来 (e) 24 時間ちょうど前 (f) finding 30 件と停止 30 件 (g) 改行を含む 200 文字の理由 | (a)〜(d) は「取得できなかった」の 1 行。(e) は「一覧が古い」の行を足す。(f) は 60 件とも出る。(g) は 1 行で 120 文字まで | 読めない状態を 0 件と表示する / 件数で切る |
| `CANDIDATE-U-PODIR-026` (§7.2) | 実 process の `session start`。snapshot に `stopped` 1 件と `silent-stop` 1 件を置き、`gh` の起動を記録する。もう 1 回は harness.db を開けない状態、もう 1 回は snapshot なしで起動する | 1・2 回目は 2 件の行が標準出力に出る。3 回目は「取得できなかった」。どれも終了コード 0、`session-log: start` が出て、`gh` の起動は 0 回 | 関数だけあって session start から呼ばれない / DB の失敗で一覧が消える |
| `CANDIDATE-U-PODIR-027` (§4.1、§4.2) | 実 git と `gh` の応答から取得して判定する。merge 前の main を指す証拠の印 (T の 3 時間前) → 実装 PR の merge (2 時間前) → `COMPLETED` で close (1 時間前)。(a) 証拠を足さない (b) merge の後、close の前に、merge commit を含む main の証拠を足す (c) (b) に、close の後に merge された別の PR を足す | (a) `closed-without-evidence` (`detail: older-than-merge`) (b)(c) finding なし | 証拠のコメントより前の merge だけを比べる / 閉じた後の merge まで比べる |
| `CANDIDATE-U-PODIR-028` (§4.1、§4.3) | 理由と再開条件のそろった停止の印 (T の 5 日前) → 取り下げの印と `NOT_PLANNED` の close (4 日前) → reopen (48 時間前)。以後 PR も証拠も無い。(a) そのまま (b) reopen の後 (1 時間前) に、別の理由のそろった停止の印を足す (c) (a) に `hold` ラベルを足す | (a) `silent-stop` で、`stopped` に入らない (b) `stopped` に新しい理由が入り、finding なし (c) `stop-incomplete` (`detail: hold-label-without-mark`) | 開いている Issue で reopen より前の停止の印を使う / reopen した Issue の停止の印をすべて無視する |

## 4. 受入 (実 repo)

合成の入力だけで完了としない。実装の合流後に次の 2 つを実行し、出力を #3039 に記録する。

1. `ut-tdd github po-directives` を実 repo で動かし、#2939 を含む label つきの Issue が、GitHub 上の実際の状態と一致する。
2. 運用中の checkout で session を開き、同じ一覧が出る。
