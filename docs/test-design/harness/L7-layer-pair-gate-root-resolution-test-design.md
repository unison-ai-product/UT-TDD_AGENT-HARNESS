---
title: "L7 Static layer-pair gate の L2 pair root 解決テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/layer-pair-gate-root-resolution.md
status: draft
updated: 2026-12-18
issue: 2876
owner: PM
---

# Static layer-pair gate の L2 pair root 解決テスト設計 (Issue #2876)

上位契約は docs/design/harness/L6-function-design/layer-pair-gate-root-resolution.md。実装に対応する候補 oracle を記す。candidate は既存の tests/gate-static.test.ts の fixture/helper と public evaluateStaticGate を使い、独立した仕様や root resolver を作らない。

## 1. 共通の検証方法

- 各 root layout は他の候補を含まない一時 repo に構成する。L2 fixture は confirmed の wireframe 1 本を含み、pair 側も confirmed で正しい逆参照を持つ。
- root 解決 fixture の正本は resolveVModelRoots と src/schema/file-placement-table.ts の TPR-033。r2 JSON は path の照合例だけに使い、runtime が読む入力とはしない。
- public-path 候補は evaluateStaticGate({ gate: "G2", repoRoot }) を実際に呼び、applicable=true、成功/失敗、mock=missing の有無を別々に assert する。
- analyzeLayerPairGate の直接候補では "L2" string 入力と { layer: "L2", l10PairPath } object 入力を別々に呼ぶ。既存 string API の旧 harness literal は #2237 keep として自動置換せず、互換性を残す。

## 2. 候補 oracle

| ID | 入力 | 期待 | 検出する反例 |
|---|---|---|---|
| CANDIDATE-U-LPGROOT-001 | 旧 harness のみ: docs/design/harness と docs/test-design/harness、L2 wireframe の pair_artifact: docs/test-design/harness/L10-ux-validation-test-design.md | G2 public gate が成功し mock=missing を出さない。 | 旧 harness の既存 pair を失う、または旧 string path を誤って変更する。 |
| CANDIDATE-U-LPGROOT-002 | 新 harness のみ: dev/docs/design/harness と dev/docs/test-design/harness、wireframe の pair_artifact: dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md | G2 public gate が成功する。 | 新 layout に旧 L10 path を連結する、TPR destination を使わない、または別 root を選ぶ。 |
| CANDIDATE-U-LPGROOT-003 | Consumer のみ: docs/design と docs/test-design、wireframe の pair_artifact: docs/test-design/L10-ux-validation-test-design.md | G2 public gate が成功する。 | Consumer でも harness 専用 root/path を仮定する。 |
| CANDIDATE-U-LPGROOT-004 | 新 harness root を選択できる状態で旧 harness root も置く。新 fixture の wireframe は新TPR pathを参照し、旧 fixtureには旧 pair を残す。 | resolveVModelRoots の既存優先順位どおり新 root が選ばれ、G2 は成功する。新 pair を欠落させ旧 pairだけを残した対照は失敗する。 | fallback や「どちらかの layout があれば成功」で新 root の欠落を隠す。 |
| CANDIDATE-U-LPGROOT-005 | 新 harness 選択時、wireframe の参照先をそれぞれ dev/docs/test-design/harness/L10-ux-validation-test-design.md、docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md、dev/docs/test-design/L11-ux/L11-ux-validation-test-design.md にした各 fixture。 | 3 fixture を個別に G2 へ通し、全て passed=false かつ mock=missing。 | 間違った親・旧filename・二重/誤ったrootを受理する。 |
| CANDIDATE-U-LPGROOT-006 | 各 layout を個別に用意し、その layout の正しい親のまま filename だけ L10-ux-validation.md、L11-ux-validation-test-design.md (旧 root) または別名へ変更した fixture。 | 誤った各 filename を個別に拒否し mock=missing。 | basename の部分一致や層名だけの比較で誤った file を通す。 |
| CANDIDATE-U-LPGROOT-007 | 各 layout で、正しい wireframe.md の pair_artifact を削除するか pair 文書を欠落させる。新 harness では旧 pair だけを残す負例も含む。 | 各欠落を個別に G2 failure とし、mock=missing を含める。 | 片側欠落、または違う layout の残存 pair を成功として扱う。 |
| CANDIDATE-U-LPGROOT-008 | analyzeLayerPairGate に旧 fixture と string "L2" を渡す。別 assertion で object { layer: "L2", l10PairPath: "docs/test-design/harness/L10-ux-validation-test-design.md" } を渡す。 | 両方とも旧 harness fixtureを受理する。object API では明示した path を使い、string API の結果は既存互換を保つ。 | public用の動的path変更で string API の既存利用を壊す、または object path を無視する。 |
| CANDIDATE-U-LPGROOT-009 | 同じ root fixtureに L3 (および別の既存 pair layer 1つ) の有効な設計対を置き、L2 wireframe の pair_artifact だけを新しいTPR pathへ変更。対応する public gate G3 / もう1つの gateを個別実行する。 | 対象 gate は既存同等の結果で通り、L2専用の期待 path を使わない。G2 は L6 §3.1 に従い独立して判定される。 | L2 の pair path を全 layer に適用する、または他層を暗黙にL2候補で合格扱いする。 |
| CANDIDATE-U-LPGROOT-010 | public evaluateStaticGate を使う G2 成功fixtureと、同じfixtureのpair filename/pathを一か所ずつ壊した負例。 | 成功側だけ passed=true。各mutationは passed=false、applicable=true、mock=missing。他の message/detail を必要以上に固定しない。 | 内部 helper だけのテストで public dispatch を通らない、またはaggregateの状態を誤る。 |

## 3. 範囲外

- L2 / 右腕側の層番号の再割当て、L10からL11への意味上の層変更、catalogの更新は本書で決めない (#2848 およびそれぞれの所有設計に従う)。
- resolver の root 候補や優先順位、TPR の内容、pair-freeze の一般規則、他の gate の trace contract を変更しない。
- 正式な U-ID への昇格や実装の Green 判定は、この候補設計だけでは宣言しない。
