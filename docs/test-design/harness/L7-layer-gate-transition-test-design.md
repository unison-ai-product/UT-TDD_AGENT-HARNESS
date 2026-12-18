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

> draft の候補 oracle のみを定める。拒否条件と保全境界を検査し、実装済みとは主張しない。新 L8 の承認主体は Control 決定 `TL/reviewer` を使い、既存 role を変更しない。

L6 の対: `docs/design/harness/L6-function-design/layer-gate-transition.md`。既存の `L7-vmodel-layer-registry-test-design.md` は FR-066 の registry/bridge 整合を検査する。本書は正本 v3.1 contract の周辺で FR-069 の切替手順を検査する。

## 候補 oracle

| Candidate ID | 刺激 | 観測可能な期待結果 | 検出する誤実装 |
|---|---|---|---|
| CANDIDATE-U-LGTRANS-001 | #2323 の H_move を production-r2 と、TPR-079 を含む凍結 move table から各々作る。契約YAMLの path と参照の移動対象は H_move tree の値と同じ表の `from` / `to` 行から導出する。中間compiler検査は純関数だけでなく、既存 `sourceText` 引数を使う `loadCompiledRightArmRegistry` の doctor/gate 経路で行う | production-r2 の実値は test-design 5件移動・G11/G13 evidence 2件据置、TPR-079 を含む表の実値は7件移動。件数を表から算出し、対象参照と契約YAMLの読取pathを実表の行に一致させる。H_move の YAML `schema_version` は v1 のまま。旧 v1 contract の通常出力は改訂前と一致し、H_move の v1 contract を直接 compile して `dev/docs/` が拒否されるのは正しい。中間 path-only 検査では表からH_move実pathを選び、保存値を再変換せず、T0から導いた一度の期待変換と比較する。exact bytes を parse したメモリ copy の `schema_version` だけ v2 にし、表にある参照だけを変換した旧 L0-L14 / L11-L13 topology の入力を既存 `sourceText` 引数経由で `loadCompiledRightArmRegistry` / `compileRightArmContract` まで通す。入力 copy を H_move tree / codemod report に書き戻さない。逆引きは T0 と同じ move table を使う | 5+2 を後続表に固定する、表にない移動を期待する、旧固定contract pathを読む、H_move schemaをディスク上で書き換える、実pathの二重変換、v1 path制約を緩める、未移動・表外・重複参照を v2 input に混入する、層番号まで H_move で変える |
| CANDIDATE-U-LGTRANS-002 | FR-066 mapping後の L0-L14 contract v2 に全必須 field を与える。新 L8 は G8、pair `[L4,L5,L6]`、discrepancy gate。旧 integration G8 は新 L9/G9 | compile 成功。新 L8 は既存 register / doctor gate を release 前照合に使い、L8 固有 as-built 文書の生成を要求しない。compiler 必須 field `governance_artifact` は既存 L7 正本 `dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md` を参照する。この文書は production-r2 表の実移動先であり、`checkDiscrepancyRegister` と同じ gate を oracle 001〜015 で検証する。field は `role: l8_discrepancy_gate`; `required_artifacts: [discrepancy_register]`; `evidence_families: [DISCREPANCY]`; `exit_criteria: l8_discrepancy_register_ok`; `defect_routing: fix_implementation_or_backfill_design_or_escalate_design_decision`; `approval_role: TL/reviewer`; issue #2481; unique `DSR-` and `.ut-tdd/evidence/l8-discrepancy/engine-swap.json`. #2845 のとおり L8 固有 as-built 文書は必須でない。#2339 の exact frozen head は変更せず、後続 layer-cutover commit で必要なら既存 L7 正本への contract reference を更新する。旧 integration の `QA/TL`, #1579, `IT-`, unique manifest 等は L9 に保持 | L8 の必須 field 欠落、G8のregister gateを新規定義、旧 integration をL8へ誤配置、as-built生成要求や重複文書の追加 |
| CANDIDATE-U-LGTRANS-003 | 新 L8 obligation を除く、layer を重複させる、または L0-L14 のいずれかを除く | 切替を拒否し、部分結果を有効にしない。既存 compiler の各層ちょうど1件という拒否を維持する | 合計数だけを見て欠落・重複を通す |
| CANDIDATE-U-LGTRANS-004 | 新 L12/G12 top-level に旧 G12 の全 field を保持し、nested `legacy_obligations` に旧 G11 を1 objectで持つ。G11側の #1582、`docs/process/evidence/g11-uat-review-design.md`、`.ut-tdd/evidence/g11-uat/engine-swap.json`、`UAT-`、両 required artifacts、families、`PO/TL`、routing を1つずつ欠落させる | compiler v2 は正しい object を受理し、欠落/重複は拒否する。新 L12 は単一 G12 gateのまま、両方の証跡・approval・families を要求する。G11 provenance と G12 #1583/`AT-` は別々に保持 | 単一値の上書きで G11 を落とす、二つ目の L12/G12 を作る、外部台帳を追加 |
| CANDIDATE-U-LGTRANS-005 | rollback 前に移動先を欠落させる、bytes を変える、または move-table の逆引きを一意でなくする | rollback-ready を false とし切替を拒否する。T0/tree と move table が保たれる場合は元 path と参照へ戻る | 欠落・改変・曖昧な source のまま rollback 可能と扱う、独自 manifest を要求する |
| CANDIDATE-U-LGTRANS-006 | 正本 v3.1 `pair_layers: [L3]` と L3 側 reciprocal `[L12]` を保った v2 L12 contract に、旧 G11 由来 `allowed_pair_layers: [L1,L3,L4,L5,L6,L7]` exception を組み合わせて compile する | v1 の既存出力は不変。v2 は L12/L13 exception を一度ずつ compile し、L12 contract `pair_layers: [L3]` と L3 reciprocal `[L12]` を保持する。L12 exception は旧 G11 allowed set を別概念として許可する。registry `pairs: []` は contract pair_layers を上書きしない | L3-L12 の正本 pair を落とす、registry formal pairs を誤用する、旧 G11 exception を新 L11 UX に残す、または exception の別集合を拒否する |
| CANDIDATE-U-LGTRANS-007 | schema v1 正本の `governance_artifact` に正規 `docs/` と `dev/docs/` を与える。中間用 memory copy と最終 v2 に `docs/`、表で導いた `dev/docs/`、`../`、backslash、未許可 root を与える。L8 は既存 #2481 L7 test-design の移動先を使う。中間検査は実 loader/doctor/gate 経路を通す | v1 は `docs/` の既存入力/outputを保ち `dev/docs/` を拒否する。v2 は正規 `docs/` と表で許可された `dev/docs/` を受理し、traversal・非正規 separator・未許可 root を拒否する。中間 copy は v2 path-only旧 topology、最終 v2 は層切替後 topology を検査する。H_move 上の `schema_version` は v1 のまま。H_move の loader は契約pathを実表から一度だけ選び、path値を二重変換せずT0由来期待値との一致を確認してから、メモリ copy を compile する。L8 固有 as-built 文書を新設せず、compiler 必須 path field は既存の gate test-design に向ける。別 case で旧 G11/G12 の片側証跡だけを与える | v1 path 検査を弱める、v2 path root を過剰拡大、旧固定contract pathを読む、H_move の schema を改変、実pathの二重変換、必須 path 欄の検査を落とす、G11/G12 片方だけで合格 |

## 対象範囲と上流判断候補

fixture は正本 YAML のコピーと合成証跡を使う。candidate 001/007 は H_move の純粋な contract compiler と、`loadCompiledRightArmRegistry` を呼ぶ実 doctor/gate 経路の両方を検査し、片方だけの成功を認めない。repository の contract/registry を変更せず、H_move 実物や codemod report に入力 copy を書き戻さない。候補001〜007は L6/L7 凍結まで draft とする。#2323 が H_move と後続段階の4段階表を所有し、本書はその表を参照して path-only compiler 入力だけを検査する。H_move は schema v1 のまま保ち、中間 v2 contract は検証時にだけ YAML の copy から memory 上で作る。schema v1 は既存 output と `docs/` strict path を維持し、v2 は表に基づく path-only topology と最終 topology をそれぞれ扱う。H_move の実経路は契約YAMLの path を凍結表から選び、T0由来期待値と比較し、保存済みpathを二度変換しない。G8 は既存 compiler の `G${layer number}` 規則、discrepancy register の `ok` は既存 FR-067/AC-080 から導く。旧 L8/G8 integration (`QA/TL`) は新 L9 に保全し、G11/G12 の両証跡は一つの L12 entry で保持する。新 L8 は control が決めた A=tl / `approval_role: TL/reviewer` を使う。#2845 の L8固有 as-built 文書非必須と #2339 の exact frozen head 保護を守る。compiler 必須 `governance_artifact` は既存 #2481 L7 正本を参照し、新しい文書は追加しない。as-built generation、別台帳、署名は要求しない。
