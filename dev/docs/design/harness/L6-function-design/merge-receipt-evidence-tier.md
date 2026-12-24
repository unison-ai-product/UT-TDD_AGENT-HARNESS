---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_merge_receipt_evidence_tier
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-merge-receipt-evidence-tier-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_l6_function_spec: dev/docs/design/harness/L6-function-design/function-spec.md
related_l6_admission: dev/docs/design/harness/L6-function-design/merge-receipt-admission.md
next_pair_freeze: L7
created: 2026-12-14
issue: 2473
owner: PM
---

# merge receipt の evidence tier 記録 - 機能設計 (Issue #2473, AC-067 (b))

`runPrMerge` (`src/feedback/run-pr-merge.ts`) が merge 結果 receipt に evidence tier を記録する規則と、
AI blind lane で review を代えた merge (`intra_runtime_subagent`) に自己 admission の印を必須にする規則を定める。
印そのもの (`admitter` / `selfAdmission`) の取得と deny は `merge-receipt-admission.md` が正本であり、本書はその上に tier を足す。
試験 oracle は `dev/docs/test-design/harness/L7-unit/L7-merge-receipt-evidence-tier-test-design.md` (`CANDIDATE-U-RVMG-TIER-001`〜`005`) が固定する。

> **L6 contract marker**: `deriveEvidenceTier(entry) => EvidenceTier | null`、`checkEvidenceMark(tier, mark) => string | null`、`runPrMerge(input) => PrMergeResult` は unit-test 粒度の contract である。oracle は L7 の `CANDIDATE-U-RVMG-TIER-001`〜`005` が固定する。

## §0 範囲

- 対象: merge 結果 receipt (`receiptKind: "merge_result"`) の `evidenceTier` 欄、tier の導出、tier と印の組み合わせの deny。
- 対象の入力: merge gate が選んだ現在 HEAD の review entry の `authorFamily` と `reviewerFamily` (`ReviewDispatchEntry`、`src/feedback/review-dispatch.ts`)。
- 範囲外: `human` tier。機械の証跡 (request / receipt / verdict) からは人間の review を判別できないため、本書の導出は `human` を返さない。人間 review の証跡の置き場は本書では定めず、未決として残す。
- 範囲外: 参加人数の検出。機械は人数を数えない。1 人運用の判定は既存の印 (author = admitter) で代える。
- 範囲外: 承認 (PASS) の内容、CI 状態、baseline 競合 (それぞれ `merge-gate-consumer.md`、`merge-gate-check-run-selection.md`、`merge-gate-refactor-stage.md` が正本)。

## §1 入出力

- 入力: `evaluateMergeGate` が返す `MergeGateDecision` の現在 HEAD の entry。tier の導出には `authorFamily` と `reviewerFamily` を使う。
- 出力: `EvidenceTier = "cross_agent" | "intra_runtime_subagent"`、または導出できないとき `null`。
- 呼び出し位置: `runPrMerge` で admission の印を導出した後、intent receipt を書く前。tier は印と同じ判定の段で確定させる。

## §2 導出規則

- `deriveEvidenceTier(entry)`:
  - `authorFamily` または `reviewerFamily` が `claude` / `codex` のいずれでもないとき `null`。
  - 両方そろい、`authorFamily !== reviewerFamily` のとき `"cross_agent"`。
  - 両方そろい、`authorFamily === reviewerFamily` のとき `"intra_runtime_subagent"`。
- 族は大文字小文字を区別しない列挙値であり、判別できない値を別の族へ寄せない (fail-closed)。

## §3 deny 規則

- `checkEvidenceMark(tier, mark)`:
  - `tier` が `null` のとき `evidence_tier_unresolved` を返して deny する。
  - `tier` が `"intra_runtime_subagent"` で、`mark.selfAdmission` が `true` または `false` の boolean でないとき `self_admission_mark_missing` を返して deny する。
  - それ以外は `null` (通過)。
- `runPrMerge` は tier を導出できない entry を、merge の前に `evidence_tier_unresolved` で deny する。intra_runtime_subagent の merge で印が boolean でなければ、intent receipt を書く前に deny する。
- deny されたとき intent receipt は書かれず、merge も行わない。

## §4 失敗時の振る舞い

- 根拠は上位 AC (`dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の UTV4-AC-067 (b)) である。AC は「参加人数が 1 のとき、AI blind lane で代えたのに evidence tier と self-admission の印を記録しない」を deny とする。
- 1 人運用で AI blind lane (同族の reviewer) が review を代えた merge は、tier `intra_runtime_subagent` と boolean の印 (1 人運用では `true`) を receipt に残さなければ成功させない。
- 異族の reviewer (`cross_agent`) の merge は tier を記録して成功する。印は `merge-receipt-admission.md` の規則に従う。
- tier の導出不能は、印の取得失敗と同じく「確認できないものは通さない」で扱う。取得の再試行は回復手段であり、印なしの通過ではない。

## §5 evidence

- merge 結果 receipt: `evidenceTier` (`"cross_agent"` / `"intra_runtime_subagent"` / `null`)、既存の `admitter` / `selfAdmission`。
- 成功した merge の receipt の `evidenceTier` は `null` にならない。`null` は deny の receipt にだけ現れる。
- intent receipt (`merge_intent`) には tier を記録しない。
- 試験: 実装の正本は `src/feedback/merge-evidence-tier.ts` (新規、導出と deny の純粋関数) と `src/feedback/review-merge-gate.ts` / `src/feedback/run-pr-merge.ts` の配線。試験は `dev/tests/review-merge-evidence-tier.test.ts` に置く。

## §6 既存文書との関係

- `merge-receipt-admission.md` §0 の「AC-067 (b) は未実装」の記述は、本書が扱うため古くなる。本書の freeze と同じ PR で当該行を本書への参照に改める。
