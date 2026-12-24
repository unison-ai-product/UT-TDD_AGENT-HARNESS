---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_node_generation_input_placement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-node-generation-input-placement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-22
issue: 2868
---

> **L6 contract marker**: `selectGenerationInput(repoRoot: string, name: GenerationInputName) => GenerationInputSelection` は unit-test 粒度の contract である。DbC は §5。oracle は `dev/docs/test-design/harness/L7-unit/L7-node-generation-input-placement-test-design.md` の `CANDIDATE-U-NGINP-001`〜`006` が固定する。本書は契約だけであり、実装は別の実装 PR で入れる。

# Node generation の入力を旧・新の配置から一意に選ぶ - 機能設計 (Issue #2868)

## 1. 目的と範囲

Node generation の作成 (`buildNodeGeneration`) と再検査 (`verifyNodeGeneration`) は、repo の 2 file を固定の path で読む。

| 入力 | 旧配置 | 新配置 | 配置表の行 |
|---|---|---|---|
| `provenance` | `dev/docs/governance/node-toolchain-provenance.json` | `dev/docs/governance/node-toolchain-provenance.json` | TPR-020 |
| `builder` | `dev/scripts/build-node.mjs` | `dev/scripts/build-node.mjs` | TPR-041 |

再編の後、source repo では新配置にあるが、Pack の commit では配布名を変えないので旧配置のままである (`pack-build-inputs.md` §5.2)。同じ code が両方の repo で動くため、固定の path ではどちらかが必ず壊れる。再編を試した commit から Pack を作ると、`distribution package` が新配置の path を探して ENOENT で止まった (2026-12-22 の予行)。

本書は、この 2 file の配置の選び方だけを定める。

範囲外:

- receipt の形式 (schema v2)、digest の計算、Node / npm の照合。どれも変えない。
- `tsconfig.node.json`、`package.json`、`package-lock.json`。再編で移動しない (TRN-025 など)。
- builder が bundle に取り込む文書・skill の path (`pack-build-inputs.md` §5.2.1) と、Pack のビルド入力の選択 (同 §3)。

## 2. 選び方

入力ごとに、旧・新の 2 つの path の実在を調べる。

| 実在 | 結果 |
|---|---|
| どちらか 1 つ | その path を選ぶ |
| 両方 | `ambiguous`。内容が同じでも拒否する |
| どちらも無い | `missing` |

- 両方あるときに一方を優先しない。優先すると、使われない側の古い builder や provenance が残っていても気付けない。
- 2 つの入力は別々に決める。`builder` の配置から `provenance` の配置を推測しない。
- 旧・新の path の組は、既存の `dualRootDirs` (`src/shared/dual-root-docs.ts`) で作る。新しい対応表や設定は足さない。code に書く path が旧の形でも新の形でも、同じ 2 つの path を候補にする。再編の変換が code の文字列を書き換えても、結果を変えないためである。

## 3. 作成と再検査での使い方

作成と再検査は、どちらも `selectGenerationInput` で path を決める。別の選び方を持たない。

- **作成**: compile と lease の取得より前に 2 つの入力を選ぶ。選べなければ generation を作らない。選んだ `builder` を実行し、その repo 相対 path を receipt の `builder.path` に書く。固定の文字列は書かない。
- **再検査**: 2 つの入力を選び直す。receipt の `builder.path` は、従来どおり repo の外を指さないことを確かめた上で、選んだ path と一致しなければ拒否する。digest の照合は変えない。
- **provenance**: receipt に path の項目は無い。形式を変えないので、これまでどおり digest だけで束縛する。

## 4. 拒否の理由

`NodeBootstrapError` の code で返す。

| 場合 | code |
|---|---|
| 入力がどちらの配置にも無い | `node-bootstrap-provenance-missing` / `node-bootstrap-builder-missing` |
| 入力が両方の配置にある | `node-bootstrap-provenance-ambiguous` / `node-bootstrap-builder-ambiguous` |
| receipt の `builder.path` が、選んだ path と違う | `node-bootstrap-builder-path-mismatch` |

digest の不一致や repo の外を指す path など、既存の code は変えない。

## 5. DbC

| 関数 | 区分 | 内容 |
|---|---|---|
| `selectGenerationInput(repoRoot, name)` | pre | `repoRoot` は repo のルート。 |
| | post | §2 の表のとおり、選んだ repo 相対 path か、`missing` / `ambiguous` を返す。 |
| | invariant | 読み取りだけを行う。一方の配置を優先しない。 |
| `buildNodeGeneration` (変更分) | post | 子プロセスで実行する builder と receipt の `builder.path` は、どちらも選んだ path と一致する。選べないときは compile を呼ばず、generation も lease も残さない。 |
| `verifyNodeGeneration` (変更分) | post | 選べないとき、または `builder.path` が選んだ path と違うときは拒否する。 |
| | invariant | 旧配置だけの repo で作った既存の receipt は、同じ repo でこれまでどおり通る。 |

## 6. 関数 signature

```ts
// src/runtime/node-generation-inputs.ts (新しい source module)
export type GenerationInputName = "provenance" | "builder";
export type GenerationInputSelection =
  | { ok: true; path: string }
  | { ok: false; reason: "missing" | "ambiguous" };
export function selectGenerationInput(repoRoot: string, name: GenerationInputName): GenerationInputSelection;
```

## 7. 採らなかった案

| 案 | 採らない理由 |
|---|---|
| 旧配置の文字列を再編の変換の対象から外すだけにする | Pack では動くが、再編後の source repo で generation を作れない |
| 新配置を先に探し、無ければ旧配置を使う | 両方あるときに黙って一方を選ぶ |
| `createPackSourceMappingResolver` を使う | C1 名 (旧の形) だけを入力に取る。code の文字列が新の形に書き換わると、旧配置を候補にしない |
