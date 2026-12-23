---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_gate_asset_override_placement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-gate-asset-override-placement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-22
issue: 2868
---

> **L6 contract marker**: `resolveUniqueDualRootDoc(repoRoot: string, path: string) => string | null` と `resolveGateAssetOverride(repoRoot: string, c1Path: string) => string | null` は unit-test 粒度の contract である。DbC は §5。oracle は `dev/docs/test-design/harness/L7-unit/L7-gate-asset-override-placement-test-design.md` の `CANDIDATE-U-GAOVR-001`〜`006` が固定する。本書は契約だけであり、実装は別の実装 PR で入れる。

# gate 文書の上書きと本体の source を分けて読む - 機能設計 (Issue #2868)

## 1. 目的と範囲

gate の判定は、次の 3 file (以下 gate asset) を読む。

| 配布名 | 移動先 | 配置表の行 |
|---|---|---|
| `dev/docs/governance/gate-design.md` | `dev/docs/governance/gate-design.md` | TPR-020 |
| `dev/docs/process/gates.md` | `dev/docs/process/gates.md` | TPR-079 |
| `dev/docs/process/vmodel-contract.yaml` | `dev/docs/process/vmodel-contract.yaml` | TPR-079 |

code はこの配布名を、次の 2 つの役割に兼用している。

- **導入先の上書き**: 導入先が同じ名前の file を置くと、同梱の内容より優先する (`U-RCDEV-026`、`U-RCDEV-029`)。
- **本体の source**: harness 自身の repo では、その file が正本である。

再編で動くのは本体の source だけである。code の path が移動先に書き換わると、導入先の `docs/` の上書きを黙って読まなくなる。逆に書き換えないだけでは、再編後の本体が自分の正本を読めない。本書は 2 つの役割を分け、それぞれの読み方を定める。

`template-governance-dual-root.md` §5 は、gate asset の path を再編の変換が書き換えるものとして対象外にしている。gate asset の読み取りは本書が定める。

範囲外:

- bundle に埋め込む asset の名前と、build の入力の選択 (`pack-build-inputs.md`)。どちらも変えない。
- 上書きの仕組みを持たない file の読み取り。oracle baseline は、同梱時には必ず埋め込みを使う。
- `hMoveCheck` で渡された contract の path と本文 (`layer-gate-transition.md`)。

## 2. 読む順

`repoRoot` の gate asset を、次の順で 1 つに決める。

1. `repoRoot` が harness の source checkout (`isHarnessSourceCheckout`) なら、配布名と移動先のうち実在する 1 か所を読む。両方にあれば例外で止める。
2. それ以外の repo は導入先である。配布名の file があれば読む。移動先の名前は見ない。導入先が自分の都合で `dev/docs/` を持っていても、上書きとは扱わない。
3. 1 と 2 で見つからなければ、同梱の build は埋め込みの asset を読む。
4. 同梱でない実行は、実行中の code が属する repo の、配布名と移動先のうち実在する 1 か所を読む。両方にあれば例外で止め、どちらにも無ければ配布名の path を読んで ENOENT をそのまま出す。

両方にあるときは、内容が同じでも止める。一方を優先すると、使われない側に古い定義が残っていても気付けないためである。

配布名と移動先の組は、既存の `dualRootPlacements` (`src/shared/dual-root-docs.ts`) で作る。新しい対応表や設定は足さない。

## 3. contract だけを読む経路

- `loadCompiledRightArmRegistry(repoRoot)` (本文を渡さない呼び出し) は、§2 の 1 と 2 で決めた path を読む。見つからなければ配布名の path を読み、ENOENT をそのまま出す。埋め込みは使わない。
- `canLoadRightLungDocGovernanceInput(repoRoot)` は、§2 の 1 と 2 で見つからなければ偽を返す。両方にある場合は、偽にせず例外で止める。偽にすると、検査の対象外として黙って通るためである。

## 4. 再編の変換での扱い

code の配布名は導入先との約束なので、再編の変換で書き換えない。解決表では keep にする。対象は、gate asset の型と埋め込みの一覧、`loadGateConfirmDocs` の引数、`VMODEL_CONTRACT_PATH` である。

## 5. DbC

| 関数 | 区分 | 内容 |
|---|---|---|
| `resolveUniqueDualRootDoc(repoRoot, path)` | pre | `path` は `dev/docs/` へ移る文書の、repo 相対の配布名。それ以外の path (`dev/scripts/`、`dev/tests/` など) は移動先の候補を作らないので渡さない。 |
| | post | 配布名と移動先のうち、実在する 1 か所の repo 相対 path を返す。どちらにも無ければ `null`。両方にあれば `dual_root_file_ambiguous` で始まる例外を投げる。 |
| | invariant | 読み取りだけを行う。一方の配置を優先しない。 |
| `resolveGateAssetOverride(repoRoot, c1Path)` | post | source checkout では `resolveUniqueDualRootDoc` と同じ。導入先では、配布名の file があれば配布名、無ければ `null`。 |
| `readGateAssetText(repoRoot, path)` (変更分) | post | §2 の順で決めた 1 file の本文を返す。 |
| | invariant | 導入先の上書きの path と、埋め込みの asset の名前は変わらない。旧配置だけの repo での結果は変わらない。 |

## 6. 採らなかった案

| 案 | 採らない理由 |
|---|---|
| 配布名を keep にするだけ | 再編後の本体が、自分の正本を読めない |
| どの repo でも配布名と移動先の両方を探す | 導入先の `dev/docs/` を上書きと取り違える。両方を持つ導入先では止まる |
| `resolveDualRootFile` を使う | 両方にあるとき、黙って旧配置を選ぶ |
