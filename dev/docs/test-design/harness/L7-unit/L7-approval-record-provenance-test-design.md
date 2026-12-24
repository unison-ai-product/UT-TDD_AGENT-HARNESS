---
title: "L7 Approval Record Provenance test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/approval-record-provenance.md
issue: 2470
---

# 承認 record の出どころ テスト設計 (UTV4-AC-001、tracker #2470)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/approval-record-provenance.md` である。本書は §4 の判定と §3 の配線を検証する oracle を定義する。本書は草案で、非著者 family の review を経て凍結する。oracle の ID は、citing test が main に入るまで `CANDIDATE-` を付けて宣言する。

## 2. fixture

`checkApprovalProvenance` の行は、台帳の行の配列をメモリ上で組み立てる。network・LLM・実 git を使わない。配線の行 (006・007) は、一時 DB と一時 git repo に対し `issue mark-created` の action を呼ぶ。

## 3. oracle

| ID | 対象 | oracle |
|---|---|---|
| CANDIDATE-U-APRV-001 | `checkApprovalProvenance` | `source.kind` が `issue_comment`、`status: active`、`verified: true`、`queue_approvals` に `queueId` と現在の内容 digest (`queueContentDigest`) の要素を持つ行を `decisionId` が指す → 受理 |
| CANDIDATE-U-APRV-002 | 同 | `source.kind` が `memory`、`session_summary`、`agent_interpretation` の各行 (3 件を順序を入れ替えて検査) → いずれも `source_kind_not_po_utterance` で拒否 (AC-001 の negative) |
| CANDIDATE-U-APRV-003 | 同 | `source.kind` が未知の値、または `source` が無い → 拒否 (allowlist。分類できないものは拒否) |
| CANDIDATE-U-APRV-004 | 同 | `verified: false`、または `status: superseded` の行 → `decision_not_active_verified` |
| CANDIDATE-U-APRV-005 | 同 | `decisionId` が未指定・形が不正・台帳に無い → `decision_missing`。`approvedBy` に PO 名を入れても結果が変わらない (自由文字列は根拠にならない) |
| CANDIDATE-U-APRV-006 | `issue mark-created` の配線 | `--decision` 無し、または AI 解釈の行を指す → exit 1。`issue_queue` の行が更新前と同一 (`status`・`approved_by`・`human_approval_required` が不変)。旧実装では更新されるため落ちる |
| CANDIDATE-U-APRV-007 | `issue mark-created` の配線 | 作業ツリーにだけ有る、または自分の branch にだけ commit され origin/main に無い、受理形の行を指す → exit 1、DB 不変 (merge 済みでない行は数えない) |
| CANDIDATE-U-APRV-008 | `checkApprovalProvenance` | 台帳が読めない・parse できない・配列でない → `ledger_unreadable` で拒否 (fail-close)。同じ `decisionId` の行が 2 件ある場合も拒否する |
| CANDIDATE-U-APRV-009 | `checkApprovalProvenance` | 他の検査を全て満たす行が `queue_approvals` を持たない、または別の `queue_id` だけを持つ → `queue_not_bound` で拒否 (流用の拒否)。`queue_approvals` に複数要素があり、一致する要素が先頭でなくても受理する (最初の 1 件で止まる実装を落とす) |
| CANDIDATE-U-APRV-010 | `checkApprovalProvenance` と `issue mark-created` の配線 | 他の検査を全て満たす行があるが、承認後に `issue_queue` の `body` (別ケースで `title`・`plan_id`・`target`) を差し替えて内容 digest が変わった → `queue_content_changed` で拒否 (exit 1、DB 不変)。CRLF と LF だけの違いは同じ digest で受理する。`queue_approvals` に `queue_id` は一致するが digest が古い要素と、一致する要素が複数あり正しい要素が 2 番目以降のケースを入れる |
