---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
pair_artifact: docs/design/harness/L6-function-design/layer-gate-transition.md
related_function: src/vmodel-contract/application/contract-compiler.ts
issue: 2848
owner: PM
---

# vmodel 層番号切替と gate 証跡保全 — テスト設計 (Issue #2848)

> draft の候補 oracle のみを定める。拒否条件と保全境界を検査し、実装済みとは主張しない。承認権限そのものの変更が必要かは上流判断として扱う。

L6 の対: `docs/design/harness/L6-function-design/layer-gate-transition.md`。既存の `L7-vmodel-layer-registry-test-design.md` は FR-066 の registry/bridge 整合を検査する。本書は正本 v3.1 contract の周辺で FR-069 の切替手順を検査する。

## 候補 oracle

| Candidate ID | 刺激 | 観測可能な期待結果 | 検出する誤実装 |
|---|---|---|---|
| CANDIDATE-U-LGTRANS-001 | integration 設計を指す L8 `governance_artifact` を含む既存7参照を、placement move table に対する `scanReferences` / `planReferenceRewrites` で解決する | path-only 段階では `governance_artifact` だけを move 先 (`dev/docs/test-design/harness/L9-integration-test-design.md`) に更新する。layer/gate ID、approval、evidence manifest、pair_layers、artifact の意味は不変。既存の path 正規化・境界検査を保ち、配置先 `dev/docs/` は受理する。Git T0 と move table の逆引きで元 path を得る。移動先欠落・衝突は層番号切替前に拒否する | 一括文字列置換、path 段階での L8→L9 ID置換、参照漏れ、path 正規化の弱体化 |
| CANDIDATE-U-LGTRANS-002 | path 段階後の contract に凍結 FR-066 mapping を適用する。旧 v3.1 L8/G8 integration と `QA/TL` 承認を新 L9/G9 に置き、新 L8 に G8、`pair_layers: [L4,L5,L6]`、`dev/docs/design/harness/L8-specification-authoring.md` と as-built artifact 案を与える | L0-L14 は各1件で compile できる。旧 integration の `integration_manifest` / `integration_results` と `QA/TL` は新 L9 に保全する。L8 は独立した as-built obligation で、具体案は `required_artifacts: [as_built_specification, design_trace]`。新 L8 の承認主体は未確定で、既存 TL/QA 職責を候補に記録するだけでは承認済み扱いしない | 旧 integration を新 L8 に割当てる、旧 L9 と混同する、承認を勝手に TL と決める |
| CANDIDATE-U-LGTRANS-003 | 新 L8 obligation を除く、layer を重複させる、または L0-L14 のいずれかを除く | 切替を拒否し、部分結果を有効にしない。既存 compiler の各層ちょうど1件という拒否を維持する | 合計数だけを見て欠落・重複を通す |
| CANDIDATE-U-LGTRANS-004 | 現行 `PO/TL` 承認を伴う旧 G11 (`end_to_end_trace_review`, `po_uat_decision`) と旧 G12 (`deploy_receipt`, `acceptance_results`, `rollback_readiness`) を新 L12 に対応させ、一項目/参照/承認ずつ欠落させる | 新 L12 は両 evidence family と承認を要求する。各記録は元 gate/version と差し戻し先を識別できる。片方または参照が欠ければ完了拒否。旧証跡を新 L8 に算入しない | 片方の gate が他方を代替、evidence family の欠落、承認主体の変更 |
| CANDIDATE-U-LGTRANS-005 | rollback 前に移動先を欠落させる、bytes を変える、または move-table の逆引きを一意でなくする | rollback-ready を false とし切替を拒否する。T0/tree と move table が保たれる場合は元 path と参照へ戻る | 欠落・改変・曖昧な source のまま rollback 可能と扱う、独自 manifest を要求する |
| CANDIDATE-U-LGTRANS-006 | 移行設計の前後で正本 v3.1 を `compileRightArmContract` に渡した結果を比較し、凍結 `v31_layers` mapping も照合する | compiler 出力と v3.1 layer ID は不変。bridge は凍結 mapping と一致し、gate/artifact/approval の正本は `vmodel-contract.yaml` のまま | compiler を v4 番号へ書き換える、bridge に第二の gate 正本を作る |
| CANDIDATE-U-LGTRANS-007 | 旧 G11 または G12 の片方だけ完了した状態を試す。別 case では interim contract に `../`、backslash、未許可 root の `governance_artifact` を与える | 片側だけの evidence は保留/拒否。正規化 `dev/docs/` は受理し、traversal・非正規 separator・`docs/` と配置許可 `dev/docs/` 以外を拒否する。既存 v3.1 の compile 結果は不変 | 片側の evidence で合格、path 検査の迂回または許可 root の過剰拡大 |

## 対象範囲と上流判断候補

fixture は正本 YAML のコピーと合成証跡を使う。repository の contract/registry を変更せず、doctor や移行処理を呼ばない。候補001〜007は L6/L7 凍結まで draft とする。G8 は既存 compiler の `G${layer number}` 規則から導く。旧 L8/G8 integration (`QA/TL`) は新 L9 に保全し、旧 G11/G12 の両証跡は既存 `PO/TL` 承認を保って新 L12 に要求する。新 L8 の承認主体は現行正本に明示がないため未確定であり、既存 TL/QA 職責は候補であって承認済み結論ではない。権限変更が必要な場合のみ上流判断を要する。
