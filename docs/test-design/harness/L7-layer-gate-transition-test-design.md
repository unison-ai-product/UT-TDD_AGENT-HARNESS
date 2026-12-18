---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: docs/design/harness/L6-function-design/layer-gate-transition.md
related_function: src/vmodel-contract/application/contract-compiler.ts
issue: 2848
owner: PM
---

# vmodel 層番号切替と gate 証跡保全 — テスト設計 (Issue #2848)

> draft の候補 oracle のみを定める。拒否条件と保全境界を検査し、実装済みとは主張しない。新 L8 の承認主体は Control 決定 `TL/reviewer` を使い、既存 role を変更しない。

L6 の対: `docs/design/harness/L6-function-design/layer-gate-transition.md`。既存の `L7-vmodel-layer-registry-test-design.md` は FR-066 の registry/bridge 整合を検査する。本書は正本 v3.1 contract の周辺で FR-069 の切替手順を検査する。

## 候補 oracle

| Candidate ID | 刺激 | 観測可能な期待結果 | 検出する誤実装 |
|---|---|---|---|
| CANDIDATE-U-LGTRANS-001 | production-r2 凍結表の7 reference hit を同表の実 `from` / `to` 行で `scanReferences` / `planReferenceRewrites` に解決する。別 fixture では #2412/#2844 TPR-079 を含む凍結表を同じ7件に適用する | production-r2 では test-design 5件だけが移動し、integration `dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md`、system `dev/docs/test-design/harness/L10-system/L10-system-test-design.md`、UX `dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md`、acceptance `dev/docs/test-design/harness/L12-acceptance/L12-acceptance-test-design.md`、operational `dev/docs/test-design/harness/L14-operational/L14-vmodel-engine-swap-operational-test-design.md` になる。G11/G13 の `docs/process/evidence/...` はこの表では据置。この 5+2 は r2 表だけの実測値である。TPR-079 を含む凍結表の fixture では G11/G13 もそれぞれ `dev/docs/process/evidence/g11-uat-review-design.md` / `dev/docs/process/evidence/g13-post-deploy-verification-design.md` へ移り、7件すべての `from` / `to` が実表と一致する。path 段階では層ID/gate ID/approval/evidence manifest/pair_layers は不変。`dev/docs/` は許可し、逆引きは T0+同じ move table を使う | 古い5+2測定を後続表へ固定する、表にない移動を期待する、層dirの欠落、path段階でのL8→L9 ID置換、参照の見落とし、G11/G13 pathの誤変換 |
| CANDIDATE-U-LGTRANS-002 | FR-066 mapping後の L0-L14 contract v2 に全必須 field を与える。新 L8 は G8、pair `[L4,L5,L6]`、discrepancy gate。旧 integration G8 は新 L9/G9 | compile 成功。新 L8 は既存 register / doctor gate を release 前照合に使い、L8 固有 as-built 文書の生成を要求しない。compiler 必須 field `governance_artifact` は既存 L7 正本 `dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md` を参照する。この文書は production-r2 表の実移動先であり、`checkDiscrepancyRegister` と同じ gate を oracle 001〜015 で検証する。field は `role: l8_discrepancy_gate`; `required_artifacts: [discrepancy_register]`; `evidence_families: [DISCREPANCY]`; `exit_criteria: l8_discrepancy_register_ok`; `defect_routing: fix_implementation_or_backfill_design_or_escalate_design_decision`; `approval_role: TL/reviewer`; issue #2481; unique `DSR-` and `.ut-tdd/evidence/l8-discrepancy/engine-swap.json`. #2845 のとおり L8 固有 as-built 文書は必須でない。#2339 の exact frozen head は変更せず、後続 layer-cutover commit で必要なら既存 L7 正本への contract reference を更新する。旧 integration の `QA/TL`, #1579, `IT-`, unique manifest 等は L9 に保持 | L8 の必須 field 欠落、G8のregister gateを新規定義、旧 integration をL8へ誤配置、as-built生成要求や重複文書の追加 |
| CANDIDATE-U-LGTRANS-003 | 新 L8 obligation を除く、layer を重複させる、または L0-L14 のいずれかを除く | 切替を拒否し、部分結果を有効にしない。既存 compiler の各層ちょうど1件という拒否を維持する | 合計数だけを見て欠落・重複を通す |
| CANDIDATE-U-LGTRANS-004 | 新 L12/G12 top-level に旧 G12 の全 field を保持し、nested `legacy_obligations` に旧 G11 を1 objectで持つ。G11側の #1582、`docs/process/evidence/g11-uat-review-design.md`、`.ut-tdd/evidence/g11-uat/engine-swap.json`、`UAT-`、両 required artifacts、families、`PO/TL`、routing を1つずつ欠落させる | compiler v2 は正しい object を受理し、欠落/重複は拒否する。新 L12 は単一 G12 gateのまま、両方の証跡・approval・families を要求する。G11 provenance と G12 #1583/`AT-` は別々に保持 | 単一値の上書きで G11 を落とす、二つ目の L12/G12 を作る、外部台帳を追加 |
| CANDIDATE-U-LGTRANS-005 | rollback 前に移動先を欠落させる、bytes を変える、または move-table の逆引きを一意でなくする | rollback-ready を false とし切替を拒否する。T0/tree と move table が保たれる場合は元 path と参照へ戻る | 欠落・改変・曖昧な source のまま rollback 可能と扱う、独自 manifest を要求する |
| CANDIDATE-U-LGTRANS-006 | 正本 v3.1 `pair_layers: [L3]` と L3 側 reciprocal `[L12]` を保った v2 L12 contract に、旧 G11 由来 `allowed_pair_layers: [L1,L3,L4,L5,L6,L7]` exception を組み合わせて compile する | v1 の既存出力は不変。v2 は L12/L13 exception を一度ずつ compile し、L12 contract `pair_layers: [L3]` と L3 reciprocal `[L12]` を保持する。L12 exception は旧 G11 allowed set を別概念として許可する。registry `pairs: []` は contract pair_layers を上書きしない | L3-L12 の正本 pair を落とす、registry formal pairs を誤用する、旧 G11 exception を新 L11 UX に残す、または exception の別集合を拒否する |
| CANDIDATE-U-LGTRANS-007 | compiler 必須の `governance_artifact` に正規 `dev/docs/`、`../`、backslash、未許可 root を与える。L8 の正例は既存 #2481 L7 test-design の移動先を参照する。別 case で旧 G11/G12 の片側証跡だけを与える | v1 input/output は不変。v2 は正規 `docs/` / `dev/docs/` を受理し、traversal・非正規 separator・未許可 root と片側 evidence を拒否する。L8 固有 as-built 文書を新設せず、必須 path field は既存の gate test-design に向ける | path 検査を迂回、許可 root を過剰拡大、必須 path 欄の検査を落とす、G11/G12 片方だけで合格 |

## 対象範囲と上流判断候補

fixture は正本 YAML のコピーと合成証跡を使う。repository の contract/registry を変更せず、doctor や移行処理を呼ばない。候補001〜007は L6/L7 凍結まで draft とする。001 は production-r2 の5+2と、TPR-079を含む表の7移動を別 fixture として検査し、後者の期待値は固定一覧だけでなく凍結表の実 `from` / `to` と照合する。G8 は既存 compiler の `G${layer number}` 規則、discrepancy register の `ok` は既存 FR-067/AC-080 から導く。旧 L8/G8 integration (`QA/TL`) は新 L9 に保全し、G11/G12 の両証跡は一つの L12 entry で保持する。新 L8 は control が決めた A=tl / `approval_role: TL/reviewer` を使う。#2845 の L8固有 as-built 文書非必須と #2339 の exact frozen head 保護を守る。compiler 必須 `governance_artifact` は既存 #2481 L7 正本を参照し、後続 layer-cutover commit で contract reference を更新する場合も新しい文書は追加しない。as-built generation、別台帳、署名は要求しない。
