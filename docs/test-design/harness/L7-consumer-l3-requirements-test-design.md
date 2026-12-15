---
title: "L7 consumer L3 requirements and connections test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
owner: PM
updated: 2026-12-15
---

# Consumer L3 requirements and connections test design (issue #2440)

## 1. Position

The paired L6 contract is `docs/design/harness/L6-function-design/consumer-l3-requirements.md`.
This document owns A6/A7 layout, A9/A10 typed definitions and references, A11 connection rows, and A19 G2 warning/hold projection oracles. L1 selector and G1/G3 business profile remain in the prerequisite pair `consumer-l1-profile.md` and `consumer-trace-gates.md`; this pair does not duplicate their contracts.

## 2. Fixture rules

Use an injected reader with fixed in-memory document strings. Do not copy or mutate repository templates, build fixtures via setup, or trigger external side effects. The separate and bundled layout cases must carry equivalent logical rows and produce the same findings. G1/G3 T1/T3/T4 behavior is covered by the existing CTRACE pair; only its L3 input boundary is asserted here.

## 3. Candidate oracle matrix

| Candidate | Input | Expected | Mutation killed |
| --- | --- | --- | --- |
| `CANDIDATE-U-CTRACE-056` | L6 §1 A6/A7 layout: equivalent fixtures in separate layout (three typed L3 docs) and bundled layout (one `DOC-L3-FUNCTIONAL` with exactly the three specified sections); add partial, mixed, missing-section, duplicated-table, and wrong-`doc_type_id` variants. Call G2 consumer analyzer | Both valid layouts produce identical logical ID sets and findings. Each invalid variant fails closed with the missing/ambiguous layout or table finding; never union or fallback | Accept partial bundle / mixed layouts / ambiguous tables; silently fallback to old file paths; choose layout based on IDs or document content |
| `CANDIDATE-U-CTRACE-057` | L6 §1 A8 reverse coverage and A9/A10 typed declaration rules: A8 L1 table with exactly six headers and no `展開先`; non-screen F/NFR/IF rows whose `トレース元` covers each BR; add one uncovered BR, invalid typed ID, duplicate declaration ID across definition sites, and a L2 screen ID with a non-`SC-` prefix. Negative selector case includes only the legacy `functional-requirements.md` path / old `展開先` schema and no A8 table | Valid fixture passes G1/G3; each BR is covered through L3 non-screen reverse refs; uncovered BR has `l3_descent_missing:DOC-L1-REQUIREMENTS:<BR>`, malformed ID has `invalid_id:<doc_type_id>:<ID-column>:<token>`, duplicate IDs emit `connection.duplicate_definition:<ID>`. Arbitrary table-derived L2 ID remains accepted. G3 T3 checks only non-screen `トレース元` tokens against the BR set. Legacy-only input fails closed and is not unioned or used as fallback | Require an A8 `展開先` column; drop reverse coverage or T3; apply a prefix regex to L2 IDs; silently ignore new typed declaration classes; accept legacy-only input |
| `CANDIDATE-U-CTRACE-058` | L6 §1 A10/A11 reference graph: SR `画面ID` to L2 S, CN `画面要件ID` to SR, CN `非画面要件ID` to F/NFR/IF. Include one missing target of each edge and one non-screen target absent from each family. Keep G3 T4's existing R/S/F target set | Existing graph edges pass. Each absent target has its exact G2 dangling finding; L12 T4 continues to resolve R/S/F only. CN never treats BR as a direct target | Drop an edge family, accept dangling IDs, make CN define requirement bodies, expand G3 T4 to NFR/IF/SR/CN |
| `CANDIDATE-U-CTRACE-059` | L6 §1 A19 and #2303: for each warning create isolated cases for unmapped operation label, dangling SR/non-screen/label ref, empty `返るもの`, repeated definition ID, and an extra connection column containing a prohibited definition body; then feed each warning to G2 with no evidence, mismatched finding/target, empty reason, and exact finding+target+non-empty reason evidence | Analyzer emits each exact `connection.*` warning (warning severity); empty return label uses `connection.dangling_ref:<CN>:返るもの:<empty>`. A prohibited definition column emits `unexpected_table_column` plus `connection.duplicate_definition:<CN>:<column>`. G2 does not become exit-ready for absent/mismatched/empty evidence; only exact finding+target bound to a non-empty reason is a reasoned hold. Semantic meaning of `返るもの` remains for existing review; do not assume an unverified evidence storage path | Collapse warnings into generic failure, accept near-match evidence, treat A12–A14 alone as hold proof, invent semantic matching for `返るもの`, check body similarity as duplication, or assume a new hold schema/path exists |
## 4. Scope fence

- This is a docs-only contract and test-design pair. It does not add implementation, template files, document catalog rows, Pack registrations, gates, CLI commands, or evidence schema.
- Existing L2 screen IDs remain table-derived and prefix-free. The L1 table selector is owned by `consumer-l1-profile.md`; legacy-only L1 path/schema is not a fallback.
- `返るもの` is required to be nonempty. Its semantic interpretation and the existing review field that owns it remain unresolved for the 12/17 freeze; the analyzer must not infer a mapping.
- Existing G2 hold evidence storage path/shape is unresolved. Tests may inject decision evidence as an input, but must not assume a repository artifact schema.

## 5. Required evidence

The future implementation PR must add the exact focused tests for each candidate, show Red then Green, and verify analyzer read-only behavior. Before pair freeze, resolve only the noted existing-review/evidence locations; do not introduce a second ledger.
