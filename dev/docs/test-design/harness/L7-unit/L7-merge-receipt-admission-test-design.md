---
title: "L7 merge receipt の admitter と自己 admission 印 テスト設計 (Issue #2473)"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/merge-receipt-admission.md
created: 2026-12-10
issue: 2473
owner: PM
---

# merge receipt の admitter と自己 admission 印 テスト設計 (Issue #2473)

対になる設計は `dev/docs/design/harness/L6-function-design/merge-receipt-admission.md` である。

対象 = `src/feedback/review-merge-gate.ts` の `runPrMerge` (`src/feedback/run-pr-merge.ts` へ分離)、`readAdmission` port、`deriveAdmissionMark` / `checkSelfAdmissionMark`。
実テスト = `dev/tests/review-merge-gate-admission.test.ts`。

1 人運用で author と admitter が同一の merge は、印 (`selfAdmission: true`) を付けて記録すれば成功させる。author または admitter を取得できない場合 (取得失敗・例外・port 欠落) は、merge の前に `admission_identity_unresolved` で deny する (fail-closed)。印が無い自己 admission も deny する。

未実装の oracle は `CANDIDATE-*` で宣言する。実装 PR (#2488) で Red test と同時に正規 ID `U-RVMG-ADM-*` へ昇格する。

| ID | mutation / fixture | expected |
|---|---|---|
| `CANDIDATE-U-RVMG-ADM-001` | fixture の author と admitter を同一 login にし、PASS review を置く | merge は成功し、merge result receipt に `admitter` と `selfAdmission: true` を記録 |
| `CANDIDATE-U-RVMG-ADM-002` | author `alice`、admitter `bob` の fixture | merge は成功し、receipt に `admitter: "bob"`、`selfAdmission: false` を記録 |
| `CANDIDATE-U-RVMG-ADM-003` | (negative) readAdmission が未定義、author が null、admitter が null、readAdmission が例外を投げる、の各 fixture。PASS review あり | いずれも `admission_identity_unresolved` で deny する。intent receipt は書かれず、merge は実行されない。deny の receipt は `selfAdmission: "unknown"` |
| `CANDIDATE-U-RVMG-ADM-004` | author と admitter が大文字小文字違いで同一、印が false または unknown (negative)。author または admitter が null (negative) | 同一で印なしは `self_admission_mark_missing` で deny。null は `admission_identity_unresolved` で deny。印 true なら null (通過) |
| `CANDIDATE-U-RVMG-ADM-005` | gh 実行を差し替え、`pr view --json author` と `api user` の応答を与える | readAdmission は author と admitter を返す。gh 失敗時は両方 null |
| `CANDIDATE-U-RVMG-ADM-006` | 1 人運用 (author と admitter が同一) の fixture | merge result receipt の `selfAdmission` が `true` |
