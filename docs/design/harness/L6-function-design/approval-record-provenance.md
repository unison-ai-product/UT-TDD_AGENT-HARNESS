---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_approval_record_provenance
pair_artifact: docs/test-design/harness/L7-approval-record-provenance-test-design.md
related_l0: docs/governance/candidates/ut-tdd-concept-v4-acceptance.md
issue: 2470
---

> **L6 contract marker**: `checkApprovalProvenance(input: ApprovalProvenanceInput) => ApprovalProvenanceResult` は unit-test-granularity contract である。DbC は §6。oracle は対の L7 (`CANDIDATE-U-APRV-001〜010`) が固定する。本書は草案で、非著者 family の review を経て凍結する。

# 承認 record の出どころの検査 — 関数設計 (UTV4-AC-001、tracker #2470)

## 1. 目的

UTV4-AC-001 (v4 受入候補) は、「AI が memory・session summary・自分の解釈から「PO 承認済み」を記録しようとする」と、「approval record が作られない。provenance 不在で fail-close する。監査記録に残る」ことを求める。検査は「negative テスト + `ut-tdd doctor`」である。
#2474 (人間の approve を機械で要求する検査) は PO が 2026-12-11 に却下した。本書は AC-001 を元の文言どおりに満たす最小の変更だけを定める。人間の操作・別アカウント・承認用の仕組みは足さない (HP-001)。

## 2. 現状 (origin/main の実測)

- 承認 record を作る入口は `ut-tdd issue mark-created` (`src/cli/issue.ts` の action。`ut-tdd issue approve` という command は無い) だけである。`--approved-by <name>` は自由文字列で、`issue_queue` の行を `status=created`、`human_approval_required=0` に更新する。出どころの検査は無い。空文字でも更新する。
- `src/gate/review-tier.ts` の `evaluateGateReview` の `humanApproved` は standalone mode の入力の真偽値である。record を作る入口ではなく、本書の対象外とする。
- 出どころの検査 (AC-001 の guard) は、どこにも無い。`git grep -i "approval record"` は 0 件である。AC-001 の negative test も無い。
- PO の指示の出どころは、既存の PO 決定台帳 `docs/governance/candidates/v4-decision-ledger.json` の行 (`source`・`status`・`verified`) が持つ。同じ行を使う設計は harness-policy-guard.md §12 (PR 2619、merge 済み) が、ポリシー文書の変更に対して定める (`policy_changes` の `{path, pr, target_digest}` で、行を対象と revision に束縛する)。§12 は `issue_queue` の承認の入口を扱わない。`v4-ledger-check.mjs` は `source` がオブジェクトであることしか見ず、`source.kind` を限定しない。

## 3. 最小の変更

1. **純粋関数 `checkApprovalProvenance` を `src/cli/issue.ts` の同ファイル内に置く** (新しい module・hook・台帳・記録形式は作らない)。入力は `{ approvedBy, decisionId, queueId, queueContentDigest, ledgerRows }` (`queueContentDigest` は呼び出し側が `issue_queue` の現在の行から §4 の 3 の式で計算する)。`ledgerRows` は `git show origin/main:docs/governance/candidates/v4-decision-ledger.json` で読む `DECISION_LEDGER_PATH` (`src/shared/decision-ledger.ts`) の本文を parse したもので、merge 済み (= 通常の PR と review を経た) 行だけを数える。作業ツリーの行や、自分の branch にだけ commit した行は数えない (AI が手元で行を足して通す迂回を防ぐ。2619 の「base 側の台帳」と同じ向き)。
2. **`issue mark-created` に `--decision <V4D-id>` を足し、必須にする。** action は UPDATE の前に `checkApprovalProvenance` を呼び、拒否なら exit 1 で `issue_queue` を更新しない。`--approved-by` は表示用の印に降格し、根拠にしない。
3. 拒否の記録は、stderr の finding (`approval-provenance-denied` と理由コード) とする。既存の hook 監査 (`post-tool-use`) が Bash 呼び出しを記録するため、新しい監査経路は足さない。

## 4. 判定 (すべて満たしたときだけ受理)

1. `decisionId` が `V4D-\d{3}` の形で、`ledgerRows` (origin/main) に 1 行だけ存在する。
2. その行が `status: active` かつ `verified: true` である。
3. その行の任意項目 `queue_approvals` (配列。2619 の `policy_changes` と同じく、既存の行へ足す任意項目) に、`{ "queue_id": <issue_queue_id>, "target_digest": <承認時の内容 digest> }` の要素があり、`queue_id` が `queueId` に一致し、かつ `target_digest` が **mark-created 時に再計算した現在の内容 digest と一致する**。`issue_queue` は `title`・`body`・`plan_id`・`target` を持つため、queue_id だけでは承認後に中身を差し替えても同じ行で通る。内容 digest で revision を束縛し、差し替えを拒否する (2619 の `target_digest` と同じ作り)。内容 digest は、`issue_queue` の行の `[target, plan_id, title, body]` を、各文字列の CRLF を LF に正規化した JSON 配列 (`JSON.stringify`) にし、その UTF-8 の sha256 (hex) とする。sha256 の計算は 2619 の `target_digest` が使う既存の関数を再利用し、新しい仕組みは足さない。別の承認のための行や、別の内容の項目への流用はできない。
4. その行の `source.kind` が、発注者の発言の参照である列挙 (`issue`・`issue_body`・`issue_comment`・`pr_body`) の 1 つである。列挙に無い値 (`memory`・`session_summary`・`agent_interpretation`・未知の値・欠落) は拒否する (allowlist のみ。分類できないものは拒否)。
5. `ledgerRows` が読めない・parse できない・配列でない場合は拒否する (fail-close)。

拒否の理由コード: `decision_missing` / `decision_not_active_verified` / `queue_not_bound` (queue_id 不一致) / `queue_content_changed` (内容 digest 不一致) / `source_kind_not_po_utterance` / `ledger_unreadable`。

## 5. 限界 (明示する)

全 lane は同じ GitHub アカウントを共有する (`docs/governance/github-issue-hierarchy.md`)。そのため、本検査は「行が PO の発話を指す形をしているか」を見るだけで、誰が行を足したかは区別しない。行の追加は通常の PR であり、非著者 family の review (`docs/governance/operating-rules-review-merge.md`) が実在と引用の一致を確かめる。本書はこの review を代替しない。発話が承認の内容に対応するかの意味の判定は、既存の review の責務である。

## 6. DbC

- 事前: `approvedBy` は文字列、`decisionId` は文字列または未指定、`queueId` は更新対象の `issue_queue_id`、`queueContentDigest` はその行の現在の内容 digest。
- 事後: 受理のときだけ `issue_queue` を更新できる。拒否のときは DB を一切書かない。結果は入力から一意に決まり、network・LLM・secret・時刻を使わない。
- 不変: `approvedBy` の値は判定に影響しない (自由文字列は根拠にならない)。

## 7. 他の設計との関係

- harness-policy-guard.md §12 (PR 2619) は、ポリシー文書の変更に対し、同じ台帳の行で出どころを照合する。本書は `issue mark-created` の入口に対し、同じ行の `status`・`verified`・`source.kind` の判定 (§4 の 2・4) と、対象への束縛 (§4 の 3) を適用する。新しい台帳・署名鍵・hook・人の承認の手順は足さない。実装時は、2619 の実装が先に main に入れば、その述語 (行の active/verified 判定) を再利用し、重複を作らない。`queue_approvals` の形の検査は、2619 の実装が `policy_changes` の形を足す `v4-ledger-check.mjs` の同じ箇所に足す (実装 PR の範囲)。
- v4-ledger-check.mjs への `source.kind` 列挙の追加は、本書の範囲外とする。doctor 側の検査 (AC-001 の「`ut-tdd doctor`」) は、台帳の行の形を見る既存の検査に載せる後続の判断とし、本書では足さない。

## 8. 範囲外

- 人間の approve の機械検査・承認用アカウント (#2474、却下済み)。
- `evaluateGateReview` の `humanApproved` の変更。
- AC-071 (freeze 遷移) と AC-003。
