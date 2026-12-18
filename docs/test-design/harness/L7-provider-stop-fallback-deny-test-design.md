---
title: "L7 provider stop fallback deny test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/provider-stop-fallback-deny.md
status: draft
owner: PM
updated: 2026-12-18
issue: 902
---

# 利用上限停止記録の無い fallback の拒否 (1.0.0) テスト設計 (Issue #902)

## 1. 位置付け

対になる L6 は `docs/design/harness/L6-function-design/provider-stop-fallback-deny.md`。UTV4-AC-034 (b) の negative 受入 (record なしに hybrid から fallback へ下げる操作を deny する) の単体 oracle 候補を定める。現在の実装がこれらを満たすとは主張しない。

テストは純関数を直接呼ぶ。検出 mode は `detectedMode` として注入し、実行環境の provider CLI の有無に結果を依存させない。生ネットワーク、実 provider CLI、実 GitHub は使わない。

## 2. fixture と観測

- `evaluateGateReview` に gate、宣言 mode、`detectedMode`、review kind、合格する checklist、worker/reviewer model を渡し、`passed`、`deny_reason`、`detected_mode`、`messages[0]` を観測する。
- 合格する checklist は既存の `tests/gate-review-tier.test.ts` の `passingChecklist()` と同じ形 (`REQUIRED_CHECKLIST_IDS` を全て `pass`) を使う。
- `reviewerAdmissionDenial` は author family と reviewer provider の組を渡し、戻り値の reason を観測する。provider の起動は伴わない。

## 3. oracle 候補

| ID | 対象 | 入力と期待 |
|---|---|---|
| `CANDIDATE-U-PSFD-001` | hybrid 検出下の single-runtime 宣言を拒否 | 判断ゲート `G4` と `G0.5` のそれぞれについて、`detectedMode: "hybrid"` と `mode: "claude-only"` / `"codex-only"` の各組を渡す。`reviewKind: "intra_runtime_subagent"` と合格する checklist を揃えても `passed: false`、`deny_reason: "provider_stop_record_missing"`、`detected_mode: "hybrid"`、`messages[0]` は `provider_stop_record_missing: ` で始まる。 |
| `CANDIDATE-U-PSFD-002` | 対象外の入力で既存挙動を保つ | (a) `detectedMode` 未指定で `mode: "codex-only"` と合格する checklist → `passed: true`、`deny_reason` なし。(b) `detectedMode: "codex-only"` と `mode: "codex-only"` → `passed: true`。(c) `detectedMode: "hybrid"` と `mode: "standalone"`、`reviewKind: "human"`、`humanApproved: true` → `passed: true`。(d) `detectedMode: "hybrid"` と `mode: "claude-only"` で非判断ゲート `G3` → `passed: true`、`cross_agent_review: "not-required"`。いずれも `deny_reason` を持たない。 |
| `CANDIDATE-U-PSFD-003` | custody 入口で同族 reviewer を受理しない | `authorFamily: "codex"` と `provider: "codex"`、`authorFamily: "claude"` と `provider: "claude"` の各組 (model は各 family の review 下限を満たす値) を渡す。いずれも `same_family_reviewer_denied` を返す。 |

## 4. 既存契約との関係

`tests/gate-review-tier.test.ts` の UTV4-AC-032 (b) の test (hybrid で `intra_runtime_subagent` を判断ゲートの証拠にしない) は宣言 mode が `hybrid` の場合を見ており、AC-034 (b) の証跡ではない。本書の oracle はそれを置き換えない。対の admission 設計の L7 (`L7-provider-stop-fallback-admission-test-design.md`) の `CANDIDATE-U-PSFA-*` は、stop record を作れる producer が凍結されるまで `CANDIDATE` のままとする。
