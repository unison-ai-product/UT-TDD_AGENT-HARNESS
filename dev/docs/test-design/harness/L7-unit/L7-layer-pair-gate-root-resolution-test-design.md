---
title: "L7 Static layer-pair gate の L2 pair root 解決テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/layer-pair-gate-root-resolution.md
status: confirmed
updated: 2026-12-18
issue: 2876
owner: PM
---

# Static layer-pair gate の L2 pair root 解決テスト設計 (Issue #2876)

上位契約は dev/docs/design/harness/L6-function-design/layer-pair-gate-root-resolution.md。実装に対応する候補 oracle を記す。candidate は既存の dev/tests/gate-static.test.ts の fixture/helper と public evaluateStaticGate を使い、独立した仕様や root resolver を作らない。

## 1. 共通の検証方法

- 各 root layout は他の候補を含まない一時 repo に構成する。L2 fixture は confirmed の wireframe 1 本を含み、pair 側も confirmed で正しい逆参照を持つ。
- root 解決 fixture の正本は resolveVModelRoots と src/schema/file-placement-table.ts の TPR-033。r2 JSON は path の照合例だけに使い、runtime が読む入力とはしない。
- public-path 候補は evaluateStaticGate({ gate: "G2", repoRoot }) を実際に呼び、applicable=true、成功/失敗、mock=missing の有無を別々に assert する。
- analyzeLayerPairGate の直接候補では "L2" string 入力と { layer: "L2", l10PairPath } object 入力を別々に呼ぶ。既存 string API の旧 harness literal は #2237 keep として自動置換せず、互換性を残す。

## 2. 候補 oracle

| ID | 入力 | 期待 | 検出する反例 |
|---|---|---|---|
| CANDIDATE-U-LPGROOT-001 | 旧 harness のみ: docs/design/harness と docs/test-design/harness、L2 wireframe の pair_artifact: docs/test-design/harness/L10-ux-validation-test-design.md (v3.1 の配置の path) | G2 public gate が成功し mock=missing を出さない。 | 旧 harness の既存 pair を失う、または旧 string path を誤って変更する。 |
| CANDIDATE-U-LPGROOT-002 | 新 harness のみ: dev/docs/design/harness と dev/docs/test-design/harness、wireframe の pair_artifact: dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md | G2 public gate が成功する。 | 新 layout に旧 L10 path を連結する、TPR destination を使わない、または別 root を選ぶ。 |
| CANDIDATE-U-LPGROOT-003 | Consumer のみ: docs/design と docs/test-design、wireframe の pair_artifact: docs/test-design/L10-ux-validation-test-design.md (v3.1 の番号のまま届く名前) | G2 public gate が成功する。 | Consumer でも harness 専用 root/path を仮定する。 |
| CANDIDATE-U-LPGROOT-004 | 新 harness root を選択できる状態で旧 harness root も置く。新 fixture の wireframe は新TPR pathを参照し、旧 fixtureには旧 pair を残す。 | resolveVModelRoots の既存優先順位どおり新 root が選ばれ、G2 は成功する。新TPR path文字列をwireframeに残したまま新pair文書だけを欠落させ、旧pairだけを残す対照はG2がorphan pathで失敗し、`mock=missing` は出さない。`analyzePairFreeze` の理由は`ref-unresolved`。 | fallback や「どちらかのlayoutがあれば成功」で新rootの実体欠落を隠す。 |
| CANDIDATE-U-LPGROOT-005 | 新 harness 選択時、wireframe の `pair_artifact` 文字列をそれぞれ `dev/docs/test-design/harness/L10-ux-validation-test-design.md` (v3.1 の file 名)、`docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md`、`dev/docs/test-design/L11-ux/L11-ux-validation-test-design.md`、`dev/dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md` にした4 fixture。 | 各fixtureをpublic G2へ個別に通し、全て `passed=false` かつmessageに `mock=missing` を含める。対応する `analyzeLayerPairGate` result は `mockMissing=true`。 | 誤った親、旧filename、誤ったroot、`dev/` の二重接頭辞を受理する。 |
| CANDIDATE-U-LPGROOT-006 | layout ごとに正しいwireframeを置き、参照文字列だけを誤名へ変えたfixtureを個別に作る (`L10-ux-validation` は v3.1 の file 名)。旧harness: `docs/test-design/harness/L10-ux-validation.md` と `docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md`。新harness: `dev/docs/test-design/harness/L11-ux/L10-ux-validation-test-design.md` と `dev/docs/test-design/harness/L11-ux/L11-ux-validation.md`。consumer: `docs/test-design/L10-ux-validation.md` と `docs/test-design/L11-ux/L11-ux-validation-test-design.md`。 | 6 fixtureすべてをpublic G2へ個別に通し、`passed=false`、messageに `mock=missing` を含める。各 `analyzeLayerPairGate` result は `mockMissing=true`。 | layoutに応じた完全一致をせず、basename・旧filename・別layoutのfilenameを受理する。 |
| CANDIDATE-U-LPGROOT-007 | 各layoutで (a) `pair_artifact` 文字列が無いwireframe、(b) 誤った文字列のwireframe、(c) 正しい文字列を維持したまま参照先test-design文書だけを削除したwireframeを別fixtureにする。新harnessの(c)では旧pairだけを残す。pure `analyzePairFreeze` と `analyzeLayerPairGate`、public G2で分類を照合する。 | (a)(b) は `mockMissing=true` / public messageに `mock=missing` があり失敗する。(c) はwireframe pathが `ref-unresolved` orphanとなる。public G2は `passed=false` だが `mock=missing` を含まず、`analyzeLayerPairGate` は `mockMissing=false`。新harnessの(c)でも旧pairへfallbackしない。 (b) の誤値が指す文書が存在しないときは、`ref-unresolved` の orphan が併発してもよい。 | frontmatter文字列の不一致と参照先実体の欠落を混同する、またはorphan failureを成功扱いする。 |
| CANDIDATE-U-LPGROOT-008 | analyzeLayerPairGate に旧 fixture と string "L2" を渡す。別 assertion で object { layer: "L2", l10PairPath: "docs/test-design/harness/L10-ux-validation-test-design.md" } (v3.1 の配置の path) を渡す。 | 両方とも旧 harness fixtureを受理する。object API では明示した path を使い、string API の結果は既存互換を保つ。 | public用の動的path変更で string API の既存利用を壊す、または object path を無視する。 |
| CANDIDATE-U-LPGROOT-009 | 同じ root fixtureに L3 (および別の既存 pair layer 1つ) の有効な設計対を置き、L2 wireframe の pair_artifact だけを新しいTPR pathへ変更。対応する public gate G3 / もう1つの gateを個別実行する。 | 対象 gate は既存同等の結果で通り、L2専用の期待 path を使わない。G2 は L6 §3.1 に従い独立して判定される。 | L2 の pair path を全 layer に適用する、または他層を暗黙にL2候補で合格扱いする。 |
| CANDIDATE-U-LPGROOT-010 | public `evaluateStaticGate` を使うG2成功fixtureと、(a) wireframeに正しい `pair_artifact` 文字列を残し参照先fileだけを欠落させる負例、(b) 文字列を誤値にする負例、(c) frontmatterから文字列を欠落させる負例を個別に実行する。 | 成功側のみ `passed=true`。全ての負例は `applicable=true` / `passed=false`。(a) はmessageにwireframe pathのorphanを含み、`mock=missing` を含めない。(b)(c) はそれぞれmessageに `mock=missing` を含める。`mockMissing` はdirect `analyzeLayerPairGate` のresultだけで確認する。 (b) の誤値が指す文書が存在しないときは、`ref-unresolved` の orphan が併発してもよい。 | 内部 helper だけでpublic dispatchを検証しない、または文字列欠落と実体欠落の既存分類を混同する。 |

## 3. 範囲外

- L2 / 右腕側の層番号の再割当て、L10からL11への意味上の層変更、catalogの更新は本書で決めない (#2848 およびそれぞれの所有設計に従う)。
- resolver の root 候補や優先順位、TPR の内容、pair-freeze の一般規則、他の gate の trace contract を変更しない。
- 正式な U-ID への昇格や実装の Green 判定は、この候補設計だけでは宣言しない。
