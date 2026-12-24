---
title: "L7 review request split test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/review-request-split.md
status: confirmed
updated: 2026-12-10
issue: 421
owner: PM
---

# review request の分裂の実行前拒否 テスト設計 (issue #421)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/review-request-split.md` の §2 関数契約、§3 呼び出し位置、§4 不変条件である。本書は oracle を `CANDIDATE-U-RVSPLIT-001`〜`011` として宣言する。citation する実テストが main に入った後の昇格 (正式 ID `U-RVSPLIT-*`) は、src を含まない別の docs PR で行う。実装テストは `dev/tests/review-request-split-guard.test.ts` である。

## 2. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-RVSPLIT-001` | 非終端の別 memoryId を実行前に拒否 | 入力: 同じ PR/HEAD に canonical request (memoryId A) が非終端で有り、wrapper が memoryId B で出す。期待: `review_request_split` で拒否、provider 起動 0、request 数不変。反例: mint 後に拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-002` | 別 worktree からも解決 | 入力: 同じ git common dir の別 worktree に canonical request が有る。期待: 001 と同じ拒否。反例: 呼び出し元 worktree だけを見る実装。レベル: integration。 |
| `CANDIDATE-U-RVSPLIT-003` | live 入口も実行前に拒否 | 入力: `dispatchLiveReview` に別 memoryId を渡す。期待: `issueRequest` と wake を呼ぶ前に `ok: false`。反例: live 入口だけ検査を飛ばす実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-004` | 同じ memoryId は再利用 | 入力: canonical と同じ memoryId で再入力。期待: 拒否されず、request 数が変わらない。反例: memoryId の一致を見ずに全て拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-005` | request が 1 件だけの通常経路は不変 | 入力: 既存 request が無い、または 1 件だけの通常経路。期待: 拒否されない。反例: 通常経路を巻き込んで拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-006` | 境界: 別 PR / 別 HEAD は対象外 | 入力: 別 PR または別 HEAD の非終端 request。期待: 拒否されない。反例: PR/HEAD を見ずに memoryId 差だけで拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-007` | 境界: 終端 (custody 検証済みの receipt) は対象外 | 入力: attempt の完了・verdict・receipt が custody で揃った (`hasTerminalReviewReceipt` が真の) 別 memoryId request。期待: 拒否されない。反例: receipt の有無を見ない実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-008` | fail-close: 判定不能な request (壊れた JSON) | 入力: requests に壊れた JSON のファイルが有る状態で新規 request を出す。期待: `review_request_split_unreadable:<file>` で拒否し、mint / provider 起動 / wake が 0。反例: 読めない request を読み飛ばす実装。レベル: unit (入口は delegation と live の両方)。 |
| `CANDIDATE-U-RVSPLIT-009` | fail-close: 判定不能な request (非文字列 memoryId) | 入力: 同じ PR/HEAD の request で `memoryId` が数値など非文字列。期待: 008 と同じ `review_request_split_unreadable:<file>` と副作用ゼロ。反例: 非文字列 memoryId を無視して通す実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-010` | fail-close: worktree 列挙の失敗 | 入力: `git worktree list` が timeout (`git_timeout:worktree_list`)、およびそれ以外の失敗 (`review_input_worktree_enumeration_failed`)。期待: どちらも `review_request_split_roots_failed:<元の理由>` で拒否し、呼び出し元 root への黙った退避はせず、mint / provider 起動 / wake が 0。反例: 例外を握りつぶして呼び出し元 root だけで判定する実装、または例外を型なしで伝播する実装。レベル: unit (入口は delegation と live の両方)。 |
| `CANDIDATE-U-RVSPLIT-011` | 非終端: receipt ファイルだけでは終端にならない | 入力: 未完了の別 memoryId request の `receipts/<digest>.json` に `{}` を置く、対応する audit 事象が無い孤立 receipt、digest が一致しない receipt。期待: いずれも非終端として `review_request_split:non_terminal_other_memory_for_head` で拒否し、mint / provider 起動 / wake が 0。反例: receipt ファイルの存在だけで終端とみなす実装。レベル: unit。 |
