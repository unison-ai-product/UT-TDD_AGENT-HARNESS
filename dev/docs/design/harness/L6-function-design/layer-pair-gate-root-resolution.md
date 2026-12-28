---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_layer_pair_gate_root_resolution
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-layer-pair-gate-root-resolution-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2876
owner: PM
---

> **L6 contract marker**: `evaluateLayerPairGate(gate: string, layer: string, repoRoot: string) => StaticGateResult` は既存の `resolveVModelRoots(repoRoot).testDesignRoot` と `src/schema/file-placement-table.ts` の TPR-033 から、L2 `wireframe.md` が参照すべき `pair_artifact` を layout ごとに決める。事前条件・事後条件・不変条件は §4、候補 oracle `CANDIDATE-U-LPGROOT-001`〜`010` は対の L7 が定める。r2 JSON は照合例であり、runtime input ではない。

# Static layer-pair gate の L2 pair root 解決 — 関数設計 (Issue #2876)

## 1. 目的と境界

src/gate/static.ts の evaluateLayerPairGate が L2 の wireframe.md に要求する pair_artifact を、既存の V-model root 解決と凍結済み本番移動表に従って判定する。現在の旧 harness 用固定 path のままでは、移動後 harness の wireframe が正しい移動先を参照しても G2 が mock=missing になる。

変更対象は L2 wireframe.md の pair path 解決だけである。resolveVModelRoots の優先順位、analyzePairFreeze の双方向照合、G2 の集約形式、他の layer の pair 判定は変えない。L2 から右腕層への層番号の移行や意味変更は本契約に含めず、Issue #2848 に委ねる。

## 2. 根拠となる既存データと入口

- src/shared/design-root.ts の resolveVModelRoots(repoRoot) が testDesignRoot を選ぶ。両 harness root が存在する場合は dev/docs/test-design/harness を優先し、次に docs/test-design/harness、consumer root の docs/test-design を選ぶ。
- 新 harness の path を決める実行時の正本は src/schema/file-placement-table.ts の既存 TPR-033 (cls=dev、target=dev/docs/test-design/harness/L11-ux/、sourceDir=TEST_DESIGN、from=10、to=11) である。TPR-033 の target と filename mapping に従い、L2 wireframe の pair_artifact を決める。新しい行や別の移動規則は作らない。
- docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r2.json は同じ from/to を照合するための例に限る。runtime は開発用の移動表 JSON を読まず、依存もしない。Pack に同 JSON が含まれない consumer でも、同梱済みの schema 行と既存 resolver だけで判定できる。
- public entry は evaluateStaticGate({ gate: "G2", repoRoot }) → evaluateLayerPairGate("G2", "L2", repoRoot)。evaluateLayerPairGate は既存の resolveVModelRoots を使い、読み取った PairDoc に対して analyzeLayerPairGate を呼ぶ。
- analyzeLayerPairGate(docs, gate, "L2") の既存 string API は、旧 harness の literal docs/test-design/harness/L10-ux-validation-test-design.md (v3.1 の配置の path) を使う後方互換入力として維持する。切替時にこの literal を自動置換しないことは Issue #2237 の keep 判定であり、codemod も書き換えない。layout-aware な判定は object 入力の l10PairPath を通す。

## 3. 契約

### 3.1 正しい参照先

L2 wireframe.md の参照先は、resolveVModelRoots(repoRoot).testDesignRoot が選んだ layout に従う。

| 選択された test-design root | wireframe.md の正しい pair_artifact |
|---|---|
| 新 harness の `dev/docs/test-design/harness` | dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md (上記移動表 row の destination) |
| 旧 harness の `docs/test-design/harness` | docs/test-design/harness/L10-ux-validation-test-design.md (v3.1 の配置の path) |
| consumer の `docs/test-design` | docs/test-design/L10-ux-validation-test-design.md (consumer に届く名前は v3.1 の番号のまま) |

新 harness では test-design root に旧 filename を単純連結しない。TPR-033 の既存 target mapping を使い、r2 JSON は runtime 入力にしない。旧 harness と consumer では従来どおり選択 root に旧 filename を連結する。

### 3.2 不変条件

- `mockMissing` は L2 の wireframe.md の frontmatter から読んだ `pair_artifact` 文字列と、選択 layout の期待 path の完全一致だけで決める。wireframe が無い、frontmatter 文字列が欠ける、または文字列が違えば既存どおり G2 は `mock=missing` で失敗する。別 layout の参照で代替しない。
- 期待 `pair_artifact` 文字列が正しくても、参照先の test-design 文書の実体が読込対象に無い場合は `mockMissing=false` のままにする。`analyzePairFreeze` がその wireframe を `ref-unresolved` orphan として返し、G2 は orphan により `passed=false` になる。この既存の失敗分類を `mock=missing` に置き換えない。
- L2 以外の layer では l10PairPath による wireframe 判定を行わない。
- 選択 root、pair の双方向 validity、orphan、draft / confirmed 件数、message 形式は既存契約を維持する。
- public gate の applicable、passed と message は既存の evaluateStaticGate 契約のまま。path 解決以外の gate の出力を変えない。
- 層番号・右腕対応の移行は本契約から導かない。既存 move row の destination を参照することと、層番号変更の承認は別の判断である。

## 4. 事前条件・事後条件

| 区分 | 条件 |
|---|---|
| Pre | repoRoot が読み取り可能で、resolveVModelRoots(repoRoot) が既存規則に従い root を返す。移動表 row は既存の正本として利用可能。 |
| Post | 選択 root に対応する期待 path を L2 wireframe の frontmatter `pair_artifact` 文字列と照合する。参照先の実在性と双方向性は既存 `analyzePairFreeze` が別に検査する。 |
| Invariant | 文字列の一致による `mockMissing` 判定と、実体欠落による `ref-unresolved` orphan 判定を分ける。旧 string API、G2 public entry、全ての非L2 layer、および既存の pair-freeze 結果を維持する。 |

## 5. 例外と失敗

- 新 harness root が選択され、wireframe に期待 path 文字列がある一方で移動先文書の実体が無い場合は `ref-unresolved` orphan で失敗する (`mockMissing=false`)。旧 root の pair が存在していても fallback しない。
- wireframe の `pair_artifact` 文字列が欠落または誤っている場合は `mockMissing=true` として失敗する。これは参照先文書の実体欠落とは別の状態である。
- pair path の親 directory または filename が違う場合は失敗する。dev/dev の重複、dev/docs/test-design/L11-ux/...、docs/test-design/harness/L11-ux/... のような別 layout の合成は認めない。
- root 自体の選択や file 読み取り失敗の意味は既存 resolver / loader の契約を維持し、本契約で新しい成功 fallback を設けない。
