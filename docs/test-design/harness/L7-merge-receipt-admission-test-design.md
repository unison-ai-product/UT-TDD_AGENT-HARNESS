---
title: "L7 merge receipt の admitter と自己 admission 印 テスト設計 (Issue #2473)"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: docs/design/harness/L6-function-design/merge-receipt-admission.md
created: 2026-12-10
issue: 2473
---

# merge receipt の admitter と自己 admission 印 テスト設計 (Issue #2473)

対になる設計は `docs/design/harness/L6-function-design/merge-receipt-admission.md` である。

対象 = `src/feedback/review-merge-gate.ts` の `runPrMerge` (`src/feedback/run-pr-merge.ts` へ分離)、`readAdmission` port、`deriveAdmissionMark` / `checkSelfAdmissionMark`。
実テスト = `tests/review-merge-gate-admission.test.ts`。

1 人運用で author と admitter が同一の merge は、印 (`selfAdmission: true`) を付けて記録すれば成功させる。取得できない場合は `"unknown"` で記録し、merge は止めない。印が無い自己 admission は deny する。

未実装の oracle は `CANDIDATE-*` で宣言する。実装 PR (#2488) で Red test と同時に正規 ID `U-RVMG-ADM-*` へ昇格する。

| ID | mutation / fixture | expected |
|---|---|---|
| `CANDIDATE-U-RVMG-ADM-001` | fixture の author と admitter を同一 login にし、PASS review を置く | merge は成功し、merge result receipt に `admitter` と `selfAdmission: true` を記録 |
| `CANDIDATE-U-RVMG-ADM-002` | author `alice`、admitter `bob` の fixture | merge は成功し、receipt に `admitter: "bob"`、`selfAdmission: false` を記録 |
| `CANDIDATE-U-RVMG-ADM-003` | readAdmission が未定義、または author が null の fixture | merge は成功し、`selfAdmission` は `"unknown"`、`admitter` の項目は残る |
| `CANDIDATE-U-RVMG-ADM-004` | author と admitter が大文字小文字違いで同一、印が false または unknown (negative) | `self_admission_mark_missing` で deny。印 true なら null (通過) |
| `CANDIDATE-U-RVMG-ADM-005` | gh 実行を差し替え、`pr view --json author` と `api user` の応答を与える | readAdmission は author と admitter を返す。gh 失敗時は両方 null |
| `CANDIDATE-U-RVMG-ADM-006` | 1 人運用 (author と admitter が同一) の fixture | merge result receipt の `selfAdmission` が `true` |
