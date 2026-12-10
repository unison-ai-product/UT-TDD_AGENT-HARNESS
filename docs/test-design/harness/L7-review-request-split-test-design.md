---
title: "L7 review request split test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/review-request-split.md
status: confirmed
updated: 2026-12-10
issue: 421
---

# review request の分裂の実行前拒否 テスト設計 (issue #421)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/review-request-split.md` の §2 関数契約、§3 呼び出し位置、§4 不変条件である。本書は oracle を `CANDIDATE-U-RVSPLIT-001`〜`007` として宣言する。citation する実テストが main に入った後の昇格 (正式 ID `U-RVSPLIT-*`) は、src を含まない別の docs PR で行う。実装テストは `tests/review-request-split-guard.test.ts` である。

## 2. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-RVSPLIT-001` | 非終端の別 memoryId を実行前に拒否 | 入力: 同じ PR/HEAD に canonical request (memoryId A) が非終端で有り、wrapper が memoryId B で出す。期待: `review_request_split` で拒否、provider 起動 0、request 数不変。反例: mint 後に拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-002` | 別 worktree からも解決 | 入力: 同じ git common dir の別 worktree に canonical request が有る。期待: 001 と同じ拒否。反例: 呼び出し元 worktree だけを見る実装。レベル: integration。 |
| `CANDIDATE-U-RVSPLIT-003` | live 入口も実行前に拒否 | 入力: `dispatchLiveReview` に別 memoryId を渡す。期待: `issueRequest` と wake を呼ぶ前に `ok: false`。反例: live 入口だけ検査を飛ばす実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-004` | 同じ memoryId は再利用 | 入力: canonical と同じ memoryId で再入力。期待: 拒否されず、request 数が変わらない。反例: memoryId の一致を見ずに全て拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-005` | request が 1 件だけの通常経路は不変 | 入力: 既存 request が無い、または 1 件だけの通常経路。期待: 拒否されない。反例: 通常経路を巻き込んで拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-006` | 境界: 別 PR / 別 HEAD は対象外 | 入力: 別 PR または別 HEAD の非終端 request。期待: 拒否されない。反例: PR/HEAD を見ずに memoryId 差だけで拒否する実装。レベル: unit。 |
| `CANDIDATE-U-RVSPLIT-007` | 境界: 終端 (receipt 有り) は対象外 | 入力: receipt 作成済みの別 memoryId request。期待: 拒否されない。反例: receipt の有無を見ない実装。レベル: unit。 |
