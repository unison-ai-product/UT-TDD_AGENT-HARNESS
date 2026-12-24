---
title: "L7 merge receipt の evidence tier 記録 テスト設計 (Issue #2473, AC-067 (b))"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/merge-receipt-evidence-tier.md
created: 2026-12-14
issue: 2473
owner: PM
---

# merge receipt の evidence tier 記録 テスト設計 (Issue #2473, AC-067 (b))

対になる設計は `dev/docs/design/harness/L6-function-design/merge-receipt-evidence-tier.md` である。

対象 = `src/feedback/merge-evidence-tier.ts` の `deriveEvidenceTier` / `checkEvidenceMark` (新規、純粋関数)、`runPrMerge` (`src/feedback/run-pr-merge.ts`) の tier 配線。
実テスト = `dev/tests/review-merge-evidence-tier.test.ts` (新規)。

authorFamily と reviewerFamily が異なる merge は tier `cross_agent` を記録して成功させる。同族 (AI blind lane による代替) の merge は tier `intra_runtime_subagent` と boolean の印を記録しなければ deny する。tier を導出できない entry は merge の前に deny する (fail-closed)。

未実装の oracle は `CANDIDATE-*` で宣言する。実装 PR で Red test と同時に CANDIDATE ID を引用し、正規 ID への昇格は citing test が main に入った後の docs PR で行う。

| ID | mutation / fixture | expected |
|---|---|---|
| `CANDIDATE-U-RVMG-TIER-001` | author family `claude`、reviewer family `codex` の PASS review。author `alice`、admitter `bob` | merge は成功し、merge result receipt に `evidenceTier: "cross_agent"`、`selfAdmission: false` を記録 |
| `CANDIDATE-U-RVMG-TIER-002` | (純粋関数) author family と reviewer family が同族 (`claude`/`claude`、`codex`/`codex`) の entry。印 `selfAdmission: true` | `deriveEvidenceTier` は `"intra_runtime_subagent"` を返す。`checkEvidenceMark("intra_runtime_subagent", {selfAdmission: true})` は `null` (通過)。同族 reviewer の merge は既存の `same_family_reviewer` deny のままで、end-to-end の成功は本 oracle の対象外 (gate を緩めない) |
| `CANDIDATE-U-RVMG-TIER-003` | (negative) author family または reviewer family が未定義、または `claude` / `codex` 以外の値の entry | `deriveEvidenceTier` は `null` を返す。`checkEvidenceMark(null, mark)` は `evidence_tier_unresolved` を返す (runPrMerge はこの値で merge 前に deny する) |
| `CANDIDATE-U-RVMG-TIER-004` | (negative) tier `intra_runtime_subagent` で印 `selfAdmission: "unknown"`、および印が未定義 | `checkEvidenceMark` は `self_admission_mark_missing` を返す。tier `cross_agent` の同じ印は `null` (通過) |
| `CANDIDATE-U-RVMG-TIER-005` | tier `cross_agent` の PASS review。attemptMerge が失敗する fixture | merge_failed の receipt も `evidenceTier: "cross_agent"` を持つ。intent receipt は tier を持たない |
| `CANDIDATE-U-RVMG-TIER-006` | (純粋関数) 大文字小文字混在の family 入力。`Claude`/`CODEX`、`cOdEx`/`claude`、`Claude`/`CLAUDE`、`CODEX`/`codex`、`Claude`/`Gemini` | 順に `cross_agent` / `cross_agent` / `intra_runtime_subagent` / `intra_runtime_subagent` / `null` (L6 §2 の大文字小文字を区別しない規則) |
