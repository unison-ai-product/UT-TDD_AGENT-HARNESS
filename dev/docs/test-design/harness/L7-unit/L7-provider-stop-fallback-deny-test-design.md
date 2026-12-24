---
title: "L7 provider stop fallback deny test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/provider-stop-fallback-deny.md
status: confirmed
owner: PM
updated: 2026-12-18
issue: 902
---

# 利用上限停止記録の無い fallback の拒否 (1.0.0) テスト設計 (Issue #902)

## 1. 位置付け

対になる L6 は `dev/docs/design/harness/L6-function-design/provider-stop-fallback-deny.md`。UTV4-AC-034 (b) の negative 受入 (record なしに hybrid から fallback へ下げる操作を deny する) の単体 oracle 候補を定める。現在の実装がこれらを満たすとは主張しない。

`CANDIDATE-U-PSFD-001`〜`003` は純関数を直接呼び、検出 mode は `detectedMode` として注入する。`CANDIDATE-U-PSFD-004` は CLI 境界で、`gate` command が検出値を実際に渡すことを見る。検出器は既存の provider 実体の上書き (`UT_TDD_CLAUDE_BIN` / `UT_TDD_CODEX_BIN`) で `--version` に exit 0 を返す fake script を指して stub し、実行環境の provider CLI の有無に結果を依存させない。生ネットワーク、実 provider CLI、実 GitHub は使わない。

## 2. fixture と観測

- `evaluateGateReview` に gate、宣言 mode、`detectedMode`、review kind、合格する checklist、worker/reviewer model を渡し、`passed`、`deny_reason`、`detected_mode`、`messages[0]` を観測する。
- 合格する checklist は既存の `dev/tests/gate-review-tier.test.ts` の `passingChecklist()` と同じ形 (`REQUIRED_CHECKLIST_IDS` を全て `pass`) を使う。
- `reviewerAdmissionDenial` は author family と reviewer provider の組を渡し、戻り値の reason を観測する。provider の起動は伴わない。
- CLI 境界は一時ディレクトリを cwd にして `ut-tdd gate <id> --mode <mode> --review-kind intra_runtime_subagent --checklist <合格する YAML> --json` を子プロセスで起動する。env には fake `claude` / `codex` を指す `UT_TDD_CLAUDE_BIN` / `UT_TDD_CODEX_BIN` を入れ、検出が `hybrid` になるようにする。exit code、stdout の JSON、`.ut-tdd/gate_runs/` の evidence の `status` を観測する。fake script は `--version` 以外の起動を記録し、provider の起動が 0 回であることも見る。

## 3. oracle 候補

| ID | 対象 | 入力と期待 |
|---|---|---|
| `CANDIDATE-U-PSFD-001` | hybrid 検出下の single-runtime 宣言を拒否 | 判断ゲート `G4` と `G0.5` のそれぞれについて、`detectedMode: "hybrid"` と `mode: "claude-only"` / `"codex-only"` の各組を渡す。`reviewKind: "intra_runtime_subagent"` と合格する checklist を揃えても `passed: false`、`deny_reason: "provider_stop_record_missing"`、`detected_mode: "hybrid"`、`messages[0]` は `provider_stop_record_missing: ` で始まる。 |
| `CANDIDATE-U-PSFD-002` | 対象外の入力で既存挙動を保つ | (a) `detectedMode` 未指定で `mode: "codex-only"` と合格する checklist → `passed: true`、`deny_reason` なし。(b) `detectedMode: "codex-only"` と `mode: "codex-only"` → `passed: true`。(c) `detectedMode: "hybrid"` と `mode: "standalone"`、`reviewKind: "human"`、`humanApproved: true` → `passed: true`。(d) `detectedMode: "hybrid"` と `mode: "claude-only"` で非判断ゲート `G3` → `passed: true`、`cross_agent_review: "not-required"`。いずれも `deny_reason` を持たない。 |
| `CANDIDATE-U-PSFD-004` | CLI が検出 mode を渡し、宣言による格下げを拒否 | 検出器を stub して `hybrid` にした環境で、判断ゲート `G4` に `--mode claude-only` と `--mode codex-only` をそれぞれ宣言する。合格する checklist と `--review-kind intra_runtime_subagent` を渡しても、exit code は非 0、JSON は `passed: false`、`deny_reason: "provider_stop_record_missing"`、`detected_mode: "hybrid"`。`.ut-tdd/gate_runs/` に `status: "failed"` の evidence が 1 件残る。fake provider は `--version` の probe 以外で起動されない。CLI が `detectedMode` を渡さない変異はこの oracle で fail する。 |
| `CANDIDATE-U-PSFD-003` | custody 入口で同族 reviewer を受理しない | `authorFamily: "codex"` と `provider: "codex"`、`authorFamily: "claude"` と `provider: "claude"` の各組 (model は各 family の review 下限を満たす値) を渡す。いずれも `same_family_reviewer_denied` を返す。 |

## 4. 既存契約との関係

`dev/tests/gate-review-tier.test.ts` の UTV4-AC-032 (b) の test (hybrid で `intra_runtime_subagent` を判断ゲートの証拠にしない) は宣言 mode が `hybrid` の場合を見ており、AC-034 (b) の証跡ではない。本書の oracle はそれを置き換えない。対の admission 設計の L7 (`L7-provider-stop-fallback-admission-test-design.md`) の `CANDIDATE-U-PSFA-*` は、stop record を作れる producer が凍結されるまで `CANDIDATE` のままとする。
