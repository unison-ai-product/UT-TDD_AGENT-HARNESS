---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_src_component_band_mapping
pair_artifact: docs/test-design/harness/L7-src-component-band-mapping-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2420
---

# `src/` の component を engine の帯・kernel・dev へ振り分ける対応 (Issue #2420)

状態: 草案 (2026-12-08、Issue #2420)。対の L7 (`docs/test-design/harness/L7-src-component-band-mapping-test-design.md`) と組で review する。凍結は、非著者 family の review を通って `main` に merge された時点で成立する。本書は実装済みの API を記述するものではない。

`docs/design/harness/L4-basic-design/repository-placement.md` (以下 RP) §3.1 は、`product/engine/` の 7 帯 (`b0-foundation`〜`b6-entry`)・`product/kernel/`・`dev/release/` を名前と例だけで定める。component から帯への対応は repo のどこにも無い。0.3.0 の本番の移動表 (`docs/design/harness/L6-function-design/target-placement-registry.md`、以下 TPR。PR #2416、凍結済み) は、`src/` を経過措置の行 (`ownerIssue` #2420) で表から外した (TPR §8 の O-01)。本書は、その `src/` を 1 回だけ動かすための対応を定める。

本書は 0.3.0 の切り替え (2026-12-10) の経路に入らない。TPR の表と行は変えない。

## 1. 範囲と所有境界

| 事項 | 本書での扱い |
|---|---|
| 帯の定義と、component ごとの下限の帯 (floor) | §2・§5 で定める |
| file の到達性の分類と、置き場の種類を決める規則 | §4 で定める |
| 導いた対応の表 (component → 置き場) | §5 で定める (base の実測値) |
| 判断が分かれる component の判断表 | §6 で定める |
| 対応を正しく保つ import の境界の制約 | §7 で定める |
| 対応の行の形と、TPR の行 (`TARGET_PLACEMENT_ROWS`) への足し方 | §8 で定める。TPR の行の形を変える点は §10 の未決 |
| 0.3.0 の後の移動の順序 | §9 で定める |
| 関数契約 | §12 で定める |
| 移動表の形式・直列化・検証の規則 1〜7 | RP §4.1 (凍結済み)。変えない |
| 生成器 (`rowsToMoves`) と段階 3 の `classify` | TPR §5・§6 (凍結済み)。本書は入力の行を足すだけ |
| codemod (参照の書き換え)、期待 tree の照合 | Issue #2237、#2238。触れない |
| kernel と engine の間の契約 (`product/contracts/`) の中身 | 本書の範囲外。§9 の手順 3 で別の Issue にする |

## 2. 帯の定義

帯は RP §3.1 の 7 つで、番号の小さいほうが下である。**上の帯は下の帯を import してよい。下の帯は上の帯を import しない** (RP §3.5「依存の向きの lint を path だけで判定できるようにする」)。同じ帯の中の component 同士の import は許す (§7 の I6 で循環だけを止める)。

| 帯 | path | RP §3.1 の説明 | 本書での floor の意味 |
|---|---|---|---|
| b0 | `product/engine/b0-foundation/` | 土台 (schema・shared) | 他の帯を import しない。型・ID・秘密値の判定などの末端 |
| b1 | `product/engine/b1-lib/` | 共通ライブラリ | ドメインの語を持たない部品 (git の読み出し、文書の経路、生成) |
| b2 | `product/engine/b2-domain/` | ドメイン (vmodel・trace・ticket・skill) | V モデル・文書・判定の規則。状態の保存先を知らない |
| b3 | `product/engine/b3-state/` | 状態 (JSON 正本 + SQLite 索引) | 状態を読み書きする部品 |
| b4 | `product/engine/b4-services/` | サービス (gate・feedback・memory・github・registry) | 状態とドメインを組み合わせる処理 |
| b5 | `product/engine/b5-app/` | アプリ (workflow・team・consumer の setup) | 利用者の操作の単位 (setup・doctor) |
| b6 | `product/engine/b6-entry/` | 入口 (CLI・hook の起動口) | 引数の解釈と dispatch だけ |

- **kernel** (`product/kernel/`) は帯ではない。RP §3.5 により、kernel と engine が互いに知ってよいのは `product/contracts/` だけである。
- **`src/kernel/` は RP の kernel ではない** (control の決定、2026-12-08)。中身 (`project-identity.ts`・`github-closure-receipt.ts`・`plan-alias.ts`) は ID と receipt の補助で、engine の b1 に置く (§6 の J-01)。
- **dev 側の置き場**は、RP §3.1 の `dev/release/` (リリース工場) と、TPR-041 の `dev/scripts/` の下の `dev/scripts/lib/` である (§6 の J-05)。

## 3. 実測 (base: `origin/main` の `f172e9de1`)

- `src/` の追跡 file は 514 件。直下の dir は 44、直下の file は 3 (`cli.ts`・`secret.ts`・`stable-id.ts`)。
- component の単位の import graph (静的 import・`export … from`・文字列リテラルの動的 import、`import type` を含む) の辺は 161 本。**自明でない強連結成分は 0 個** (component の間に循環が無い)。そのため、帯は component の単位で矛盾なく決められる。
- 到達性の分類 (§4 の R2) の件数: C 417、D 43、T 49、N 5 (計 514)。D の入口の内訳: `scripts/` 36、`.github/workflows/review-attestation.yml` 6、`vitest.config.ts` 1。`.claude/hooks/` からだけ到達する file は 0 件である (hook が import する `runtime/agent-guard.ts` などは、consumer の hook が `ut-tdd.mjs hook …` を経由するので、すべて C に入る)。
- 動的 import は 2 本 (`cli → roadmap`、`setup → records`) で、どちらも文字列リテラルなので辺に数えた。文字列リテラルでない動的 import は 0 本である。
- RP §2 矛盾 2 の測り方 (入口を `setup/consumer-local-runtime-admission.ts` と `setup/consumer-runtime-release.ts` にし、`setup/index.ts` を経由しない) を本 base で再現すると、名前が `pack-publication-*`・`release-*` の file の到達は RP と同じ 6 件である。R2 (入口 `src/cli.ts`) では 9 件になる。差の 3 件 (`pack-publication-adapter.ts`・`pack-publication-admission.ts`・`release-promotion-rollback-gate.ts`) は、`setup/index.ts` の re-export だけを経由して到達する (§10 の O-05)。
- 測り方: 相対 specifier を path として解決し、`src/<dir>/` を 1 つの component、直下の file をそれぞれ 1 つの component とした。`src/graph/loader.ts` の文字列 `src/src/...` は import ではないので除いた。実装の PR は `src/lint/shared.ts` の `sourceModule`・`importedSourceModule` と同じ解決を使う。

## 4. 対応の規則

**R1 component の単位**: `src/` の直下の dir と、直下の file。component の名前は dir 名、または拡張子を含む file 名である。

**R2 file の到達性の分類** (file ごと。import の辺は R4 と同じものを使う)

| 分類 | 条件 |
|---|---|
| C (consumer) | consumer の入口 `src/cli.ts` から import で到達する。`src/cli.ts` は `scripts/build-node.mjs` の唯一の `entryPoints` で、consumer の `ut-tdd.mjs` はこれだけから作られる |
| D (dev) | C でなく、dev の入口から到達する。dev の入口は、`scripts/` の下の file、`.claude/hooks/` の下の file、`vitest.config.ts`、`.github/` の YAML と `package.json` が `src/**/*.ts` を path で直接書いた箇所 |
| T (test) | C でも D でもなく、`tests/` の下の file から到達する |
| N (none) | どこからも到達しない |

- RP §4 の「CLI の consumer 向け command」は、command ごとの分類ではなく `src/cli.ts` 全体で測る。dev 用の command も `ut-tdd.mjs` に入って配られているので、到達しているのが事実である。dev 用の command を consumer の bundle から外すのは、dispatch の分割 (code の変更) が先であり、本書の範囲外とする (§10 の O-05)。

**R3 置き場の種類** (file ごとに、上から順に最初に当たったもの。ちょうど 1 つに決まる)

1. **前処理で削除** (`delete-before-base`): 追跡 file が `.gitkeep` だけの component の file。移動表の `base_commit` より前の commit で消す (RP §4.1 の「削除」)。
2. **kernel 待ち** (`kernel-pending`): §6 の J-02 の集合 K の file。表 B では動かさず、経過措置の行で `src/` に残し、表 C で `product/kernel/` へ 1 回だけ動かす。
3. **リリース工場** (`dev-release`): 次のどちらか。行き先は `dev/release/<component>/<component の中の相対 path>`。
   - D で、release の入口 (`scripts/at-canary-*.mjs`・`scripts/pack-*.mjs`・`scripts/hosted-pack-build.mjs`・`.github/workflows/release-*.yml`) のどれかから到達する。
   - T または N で、§6 の判断表が `dev-release` と定めた file (J-04)。
4. **dev の道具** (`dev-scripts-lib`): 3 に当たらない D。行き先は `dev/scripts/lib/<component>/<component の中の相対 path>`。
5. **engine** (`engine`): それ以外 (C、T、N)。行き先は `product/engine/<band(component)>/<名前>/<component の中の相対 path>`。直下の file の component は `product/engine/<band>/<file 名>`。`<名前>` は component の名前で、§5 の表が別名を定めたものだけを変える (J-01 の `kernel`)。

- T と N を engine に置くのは、T の多くが実装中の機能 (Red の後で配線前のもの) で、dev へ置くと配線した時点で engine へもう一度動かすことになるためである (RP §9 判断 5)。使われていない code の削除 (RP §3.5) は前処理の判断で行い、本書の対応では表さない (J-06)。

**R4 帯の計算**

```text
band(c) = max( floor(c), max{ band(d) | c → d は engine の file 同士の import の辺、c ≠ d } )
```

- 辺は、R3 で engine になった file 同士のものだけを数える。dev・kernel 待ち・削除の file の辺は、帯を押し上げない (それらは engine の外へ出るので、engine の帯の向きに関わらない)。
- `import type` も辺に数える。path の lint は構文で判定し、型だけの依存も path の依存だからである。
- floor は §5 の表で component ごとに 1 つ宣言する。floor を持たない component があれば、計算は失敗する (`floor_missing`、§7 の I7)。
- component の間に循環があれば、計算は失敗する (`component_cycle`)。base では 0 件である (§3)。
- **RP §3.1 の例は floor にだけ使い、上限にしない。** 例と計算が食い違うときは、計算 (import graph) を採り、§5 の表の「RP の例」の列に食い違いを記録する (J-03)。

**R5 結果の性質** (§7 と L7 の oracle で確かめる)

- **網羅と排他**: `src/` の追跡 file のそれぞれが、R3 の種類のちょうど 1 つと、行き先のちょうど 1 つを持つ。
- **行き先の重複なし**: 行き先の path は、RP §4.1 の正規形 (小文字化) で互いに同じにならない。
- **逆向きの依存 0**: engine の file 同士のどの辺 `a → b` でも `band(a) ≥ band(b)`。R4 の作り方で成り立ち、凍結した表が graph と食い違えば検査が止める。
- **product は dev を import しない**: C・T・N の file から D の file への辺は無い (C は定義で無い。T・N は検査で確かめる)。

## 5. 対応の表 (base `f172e9de1`、J-03 の前処理を済ませた後の値)

「engine」「dev」「release」「kernel 待ち」「削除」は R3 の種類ごとの file の件数である。「押し上げた依存」は、帯が floor より上がった原因の辺の先の component である。

| ID | component | file | floor | 帯 | engine の行き先 | engine | dev | release | kernel 待ち | 削除 | 押し上げた依存 | RP の例 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SBM-001 | `schema/` | 18 | b0 | b0 | `b0-foundation/schema/` | 18 | | | | | | b0 |
| SBM-002 | `shared/` | 9 | b0 | b0 | `b0-foundation/shared/` | 9 | | | | | | b0 |
| SBM-003 | `stable-id.ts` | 1 | b0 | b0 | `b0-foundation/stable-id.ts` | 1 | | | | | | |
| SBM-004 | `secret.ts` | 1 | b0 | b0 | `b0-foundation/secret.ts` | 1 | | | | | | |
| SBM-005 | `git/` | 3 | b1 | b1 | `b1-lib/git/` | 3 | | | | | | |
| SBM-006 | `kernel/` | 3 | b1 | b1 | `b1-lib/project-identity/` (別名、J-01) | 2 | | | 1 | | | |
| SBM-007 | `context/` | 1 | b1 | b1 | `b1-lib/context/` | 1 | | | | | | |
| SBM-008 | `derive/` | 4 | b1 | b1 | `b1-lib/derive/` | 4 | | | | | | |
| SBM-009 | `elicitation/` | 1 | b1 | b1 | `b1-lib/elicitation/` | 1 | | | | | | |
| SBM-010 | `export/` | 1 | b1 | b1 | `b1-lib/export/` | 1 | | | | | | |
| SBM-011 | `lint/` | 109 | b1 | b2 | `b2-domain/lint/` | 109 | | | | | `vmodel-contract` | |
| SBM-012 | `vmodel/` | 3 | b2 | b2 | `b2-domain/vmodel/` | 3 | | | | | | b2 |
| SBM-013 | `vmodel-contract/` | 4 | b2 | b2 | `b2-domain/vmodel-contract/` | 4 | | | | | | |
| SBM-014 | `disposition/` | 8 | b2 | b2 | `b2-domain/disposition/` | 8 | | | | | | |
| SBM-015 | `document-disposition/` | 10 | b2 | b2 | `b2-domain/document-disposition/` | 10 | | | | | | |
| SBM-016 | `forward/` | 20 | b2 | b2 | `b2-domain/forward/` | 19 | | | 1 | | | |
| SBM-017 | `graph/` | 1 | b2 | b2 | `b2-domain/graph/` | 1 | | | | | | |
| SBM-018 | `profile/` | 2 | b2 | b2 | `b2-domain/profile/` | 2 | | | | | | |
| SBM-019 | `records/` | 5 | b2 | b2 | `b2-domain/records/` | 5 | | | | | | |
| SBM-020 | `skill-scoring/` | 1 | b2 | b2 | `b2-domain/skill-scoring/` | 1 | | | | | | b2 |
| SBM-021 | `state-db/` | 24 | b3 | b3 | `b3-state/state-db/` | 24 | | | | | | b3 |
| SBM-022 | `projection/` | 6 | b3 | b3 | `b3-state/projection/` | 6 | | | | | | |
| SBM-023 | `memory/` | 5 | b3 | b3 | `b3-state/memory/` | 5 | | | | | | **b4** (J-03) |
| SBM-024 | `runtime/` | 52 | b1 | b3 | `b3-state/runtime/` | 46 | 6 | | | | `memory` | |
| SBM-025 | `execution/` | 2 | b3 | b3 | `b3-state/execution/` | 2 | | | | | | |
| SBM-026 | `guardrail/` | 1 | b3 | b3 | `b3-state/guardrail/` | 1 | | | | | | |
| SBM-027 | `search/` | 1 | b3 | b3 | `b3-state/search/` | 1 | | | | | | |
| SBM-028 | `trace/` | 1 | b2 | b3 | `b3-state/trace/` | 1 | | | | | `state-db` | **b2** (J-03) |
| SBM-029 | `gate/` | 6 | b4 | b4 | `b4-services/gate/` | 6 | | | | | | b4 |
| SBM-030 | `feedback/` | 28 | b4 | b4 | `b4-services/feedback/` | 18 | | | 10 | | | b4 |
| SBM-031 | `github/` | 16 | b4 | b4 | `b4-services/github/` | 10 | 6 | | | | | b4 |
| SBM-032 | `handover/` | 8 | b4 | b4 | `b4-services/handover/` | 8 | | | | | | |
| SBM-033 | `roadmap/` | 10 | b4 | b4 | `b4-services/roadmap/` | 10 | | | | | | |
| SBM-034 | `audit/` | 2 | b4 | b4 | `b4-services/audit/` | 2 | | | | | | |
| SBM-035 | `assets/` | 1 | b4 | b4 | `b4-services/assets/` | 1 | | | | | | |
| SBM-036 | `team/` | 6 | b4 | b4 | `b4-services/team/` | 6 | | | | | | **b5** (J-03) |
| SBM-037 | `workflow/` | 7 | b4 | b4 | `b4-services/workflow/` | 7 | | | | | | **b5** (J-03) |
| SBM-038 | `task/` | 9 | b2 | b4 | `b4-services/task/` | 9 | | | | | `team`・`workflow` | **b2** (J-03) |
| SBM-039 | `skill-engine/` | 2 | b2 | b4 | `b4-services/skill-engine/` | 2 | | | | | `task` | **b2** (J-03) |
| SBM-040 | `setup/` | 42 | b5 | b5 | `b5-app/setup/` | 40 | | 2 | | | | b5 |
| SBM-041 | `doctor/` | 30 | b5 | b5 | `b5-app/doctor/` | 30 | | | | | | |
| SBM-042 | `ops-controls/` | 1 | b5 | b5 | `b5-app/ops-controls/` | 1 | | | | | | |
| SBM-043 | `cli/` | 22 | b6 | b6 | `b6-entry/cli/` | 22 | | | | | | b6 |
| SBM-044 | `cli.ts` | 1 | b6 | b6 | `b6-entry/cli.ts` | 1 | | | | | | b6 |
| SBM-045 | `acceptance/` | 5 | b5 | — | (なし) | | | 5 | | | | |
| SBM-046 | `restructure/` | 20 | b1 | — | (なし) | | 20 | | | | | |
| SBM-047 | `web/` | 1 | — | — | (なし) | | | | | 1 | | |
| | **計** | **514** | | | | **462** | **32** | **7** | **12** | **1** | | |

- engine の行き先は `product/engine/` からの相対 path で書いた。帯ごとの件数: b0 29、b1 12、b2 162、b3 86、b4 79、b5 71、b6 23。
- engine の file 同士の辺について、逆向き (`band(a) < band(b)`) は 0 本である。
- **J-03 の前処理を済ませない場合** (型だけの辺 `vmodel → runtime`・`gate → runtime` が残る場合): `vmodel` は `runtime` に押し上げられて b3、`graph` は `vmodel` に押し上げられて b3 になる。他の行は変わらない。凍結する表は、表 B の `base_commit` で R4 を計算した値とする (§9)。

**dev とリリース工場の file** (engine の外へ出る 39 件)

| 種類 | component | file | 到達する入口 |
|---|---|---|---|
| `dev-release` | `acceptance/` | 5 件すべて | `scripts/at-canary-upgrade-005.mjs` |
| `dev-release` | `setup/` | `release-harness-development.ts` (N)、`pack-publication-observe.ts` (T) | J-04 の判断 |
| `dev-scripts-lib` | `restructure/` | 20 件すべて | `scripts/codemod-restructure.mjs`・`scripts/measure-path-impact.mjs`・`scripts/verify-restructure-tree.mjs` |
| `dev-scripts-lib` | `github/` | `ci-impact-graph.ts`・`ci-unit-reports.ts`・`ci-unit-selection-run.ts`・`ci-unit-selection.ts` | `scripts/ci-unit-selection.mjs` |
| `dev-scripts-lib` | `github/` | `windows-ci-shard-measurement.ts`・`windows-ci-shard-partition.ts` | `scripts/windows-ci-shard-*.mjs` |
| `dev-scripts-lib` | `runtime/` | `snapshot-runner-lock*.ts` の 4 件・`process-identity.ts` | `scripts/run-vitest-snapshot.ts` |
| `dev-scripts-lib` | `runtime/` | `vitest-worker-cap.ts` | `vitest.config.ts` |

## 6. 判断表 (判断が分かれる component)

| ID | 対象 | 分かれた点 | 決定 | 理由 |
|---|---|---|---|---|
| J-01 | `src/kernel/` (3 件) | 名前は RP の kernel と同じだが、中身は ID の補助 2 件と、review の receipt 1 件 | file ごとに決める。`project-identity.ts`・`plan-alias.ts` は engine の b1 に置き、dir の名前を `project-identity` に変える (1 回の移動の中で名前も変える)。`github-closure-receipt.ts` (review の receipt と merge の closure receipt の形と digest) は集合 K に入れる (J-02) | control の決定 (2026-12-08) で `product/kernel/` へ動かさない。engine の中に `kernel` という dir を残すと、RP §3.5 の「kernel と engine は contracts だけで知り合う」の path の lint と名前が紛れる。名前は §10 の O-03 で review する |
| J-02 | review custody の一群 (集合 K、12 件) | RP §3.1 の kernel (`review-custody/`・`admission/`) にあたる。ただし R2 では D が 6 件 (この repo の CI の `.github/workflows/review-attestation.yml` からだけ到達)、C が 5 件、T が 1 件で、R3 をそのまま当てると dev か engine になる | **kernel 待ち**。表 B では動かさず、`product/contracts/` の切り出し (§9 の手順 3) の後の表 C で `product/kernel/` へ 1 回だけ動かす | dev や engine へ動かすと、kernel へもう一度動かすことになる (RP §9 判断 5)。今の import をそのまま kernel へ動かすと、RP §3.5 の境界に反する: K の import の閉包は engine の 38 件 (`schema` 14、`runtime` 7、`workflow` 5 など)、K を import する engine の file は 13 件 (`feedback` 6、`handover` 3、`cli` 2、`forward` 1、`setup` 1)。**閉包の 38 件は表 B で engine の帯へ動かし、その後は動かさない。** 手順 5 で K の側の依存を切る (K の中へ新しい code として持つか、`product/contracts/` の JSON schema から導いた型に替える)。閉包の file を kernel へ動かす案は、engine の他の file も同じ file を使っているので採らない |
| J-03 | `memory`・`team`・`workflow`・`task`・`skill-engine`・`trace` | RP §3.1 の例 (memory は b4、workflow・team は b5、ticket・skill・trace は b2) と import graph が食い違う | **import graph を採る** (R4)。例は floor にだけ使う。食い違いは §5 の表の「RP の例」の列に記録する。型だけの辺 `vmodel → runtime/detect.ts`・`gate → runtime/detect.ts` は、前処理で型 (`ExecutionMode`) を `schema` へ移して切る | `state-db/projection-writer.ts` と `runtime/claude-memory-wake.ts` が `memory` を import するので、memory を b4 にすると state-db と runtime が b4 へ上がり、vmodel と graph も連鎖して上がる。`feedback/review-admission-check.ts` と `task/` が `team/model-policy.ts`・`workflow/contracts.ts` を import するので、team・workflow を b5 にすると feedback が b5 へ上がる。例を上限にすると、表を成り立たせるために code を大きく書き換えることになる。型だけの辺は振る舞いを変えずに切れるので、例 (vmodel は b2) を保つ |
| J-04 | `setup/` の `pack-publication-*`・`release-*` の 11 件 | 名前はリリース工場だが、9 件は `src/cli.ts` から到達する (RP §2 矛盾 2 と同じ事実) | 到達する 9 件は engine の b5 (`b5-app/setup/`)。到達しない 2 件 (`release-harness-development.ts`、`pack-publication-observe.ts`) は `dev-release` | RP §4 は「到達するものは `product/engine/` に置く」と定める。名前では分けない。到達しない 2 件は、名前と設計 (`release-harness-development.md`) がリリース工場を示し、RP §4 が `dev/release/` に置けると定める |
| J-05 | dev の入口からだけ到達する、リリース工場でない code (32 件) | RP §3.1 の dev に code の置き場は `dev/release/` しか無い | `dev/scripts/lib/<component>/` に置く | `restructure` (codemod)、CI の単位の選択、Windows の CI の分割、Vitest の snapshot の lock は、Pack の生成・公開ではない。`dev/release/` に入れると RP §3.1 の「リリース工場」の意味が崩れる。`dev/scripts/` は TPR-041 の行き先で、`dev/scripts/lib/` はその下なので、新しい行も RP §3.1 の図の改訂も要らない |
| J-06 | T・N の file (54 件。J-02・J-04・J-07 を除くと 50 件) | RP §3.5 は使われていない code を消すと定めるが、多くは実装中 (例: `runtime/worktree-lifecycle/`、`schema/file-placement.ts`)。engine に置くと Pack (= `product/` の中身) に入って配られる | engine の、その component の帯に置く (R3 の 5)。ただし表 B の凍結の PR は、engine に入る T・N の file の一覧を、file ごとに「実装中 (担当の Issue)」か「前処理で削除済み」のどちらかと組で本文に書く。担当の Issue の無い T・N の file が残れば、表 B を凍結しない | dev へ置くと、配線した時点で engine へもう一度動かすことになる。RP §2 矛盾 3 の `document-disposition/` と `execution/` は、`base_commit` より前に消せば表から消え、消さなければ R3 の 5 で動く。どちらでも網羅は崩れない |
| J-07 | `web/` (`.gitkeep` だけ) | 置き場が無い空の dir | 前処理で削除 (`delete-before-base`) | TPR §8 の O-14 (`.gitkeep` の削除) と同じ扱い。残っていれば表 B の生成が `delete_pending` で止まる |
| J-08 | `ops-controls/` (Red の stub、#1725) | 依存が無いので、floor だけで帯が決まる | floor を b5 にする | consumer の運用の制御で、setup と同じ利用者の操作の単位である (`consumer-operations-controls.md`) |
| J-09 | `runtime/` (52 件) | 中身が混ざっている (provider の検出、guard、session、memory の起床)。file の単位で帯を分けると dir が 3 つの帯に割れる | component の単位のまま b3 に置く (dev の 6 件を除く) | R4 は component の単位で循環 0 なので、分けなくても逆向きの依存は生じない。分けるのは帯の lint を入れた後の refactor の判断で、移動を 2 回にしない |

## 7. import の境界の制約 (対応を正しく保つ条件)

| ID | 制約 | 検査の時期 |
|---|---|---|
| I1 | engine の file は、自分より上の帯の file を import しない (`import type` を含む) | 表 B の生成の前 (本書の検査)、切り替えの後は path の lint |
| I2 | engine・kernel の file は、`dev/` の file を import しない (product は dev を import しない) | 同上 |
| I3 | `dev/` の file は engine を import してよい。dev から engine への辺は帯を押し上げない | (制約ではなく許可) |
| I4 | 表 C の後、kernel と engine の間の import は `product/contracts/` を経由するものだけ (RP §3.5) | 表 C の生成の前 |
| I5 | 表 B と表 C の間、engine から kernel 待ちの file への import の辺は、表 B の `base_commit` で測った辺の集合を増やさない | 表 B の後の CI (`kernel_pending_edge_added`) |
| I6 | component の間に循環を作らない | 常に (`component_cycle`) |
| I7 | `src/` に新しい component (dir または直下の file) を足すときは、同じ PR で floor の行を足す | 常に (`floor_missing`)。足さないと網羅が崩れる |

- 本書が凍結した後、表 B の `base_commit` までの間に import が変わると、R4 で計算した帯が §5 の表と変わりうる。凍結する表は R4 の計算の結果を `base_commit` で写したもので、手で書き写さない (§8)。帯が変わった行は、表 B の凍結の PR の本文に差分として書く。

## 8. 行の形と TPR の行への足し方

```ts
type EngineBand =
  | "b0-foundation" | "b1-lib" | "b2-domain" | "b3-state"
  | "b4-services" | "b5-app" | "b6-entry";

type ComponentFloorRow = {
  id: string; // "SBM-001" の形。不透明な ID
  component: string; // "src/feedback/" (dir) または "src/cli.ts" (直下の file)
  floor: EngineBand;
  rename?: string; // engine での別名 (J-01 の "project-identity" だけ)
};

type SrcFilePlacementOverride = {
  id: string; // "SBX-001" の形
  file: string; // "src/feedback/review-custody.ts"
  placement: "kernel-pending" | "dev-release"; // J-02 と J-04 だけ。他の種類は R3 の計算で決まる
  reason: string;
};
```

- 行は `src/schema/file-placement.ts` に定数 (`COMPONENT_FLOOR_ROWS`・`SRC_FILE_PLACEMENT_OVERRIDES`) として置く (RP §9 判断 3、registry は 1 つ)。帯の値と行き先は定数に書かず、R3・R4 で計算する。
- **TPR の行への足し方** (Issue #2420 の受入条件 2): 表 B の行は、R3・R4 の結果から機械で作る。
  - component の file がすべて engine のとき: form `path` の行を 1 つ (`source` `src/<c>/`、`target` `product/engine/<band>/<名前>/`)。
  - component の file の種類が混ざるとき: engine の部分は form `path` の行 1 つ、dev・リリース工場の file は file ごとの form `path` の行、kernel 待ちの file は経過措置の行 (`ownerIssue` #2420) にする。component の行の `source` は、他の行が動かす file と kernel 待ちの file を除いて運ぶ必要がある。TPR §2 の `keep` は subtree だけで、経過措置の行と同じ path を求めるので、そのままでは表せない (§10 の O-01)。
  - component の file がすべて dev・リリース工場のとき: form `path` の行を 1 つ (`target` は `dev/release/<c>/` または `dev/scripts/lib/<c>/`)。
  - 経過措置の行 `src/` は、表 B の凍結と同じ PR で kernel 待ちの file の行に置き換える。表 C の後に `src/` の経過措置の行は 0 件になり、`src/` を governed root から外す。

## 9. 0.3.0 の後の移動の順序

1. **本書と対の L7 を pair-freeze する。**
2. **code の PR** (Red → Green): `COMPONENT_FLOOR_ROWS`・`SRC_FILE_PLACEMENT_OVERRIDES`、R2〜R5 の関数 (§12)、HEAD に対する検査 (網羅・排他・逆向き 0、I5〜I7) を入れる。検査は doctor の 1 つの check として、`src/` の追跡 file の件数を UTV4-AC-082 (a) の別の行として報告する (TPR §7)。
3. **前処理** (`base_commit` より前、振る舞いを変えない commit): J-03 の型の移動、J-07 の削除、J-06 で消すと決めた code の削除。
4. **表 B**: `base_commit` を決め、R3・R4 から TPR の行を作り (§8)、TPR §5 の生成器で表を作る。凍結は RP §4.1 の「凍結の規則」に従う (用途の名前は `issue2420-move-table-src-bands.json` を提案する)。codemod (#2237) で参照を書き換え、期待 tree の照合 (#2238) を通す。表 B の後の `src/` の残りは kernel 待ちの 12 件だけ。
5. **contracts の切り出し** (別の Issue、#2420 の sub-issue にする): K の file が engine を `product/contracts/` 経由でだけ知るように、import を切る。engine から K への 13 件の import も contracts 経由にする。閉包の 38 件は動かさず、K の側の依存を切る (J-02)。
6. **表 C**: K の 12 件を `product/kernel/` の下 (`review-custody/`・`admission/` など、RP §3.1 の 3 つ) へ動かす。`src/` の追跡 file は 0 件になり、Issue #2420 の受入を満たす。

- 表 B と表 C は、それぞれの file を 1 回だけ動かす。同じ file が両方の表に入ることは無い (R3 の 2 で、K の file は表 B の対象外)。
- 表 B は、`tests/` と `scripts/` が `dev/` へ動いた後 (TPR の本番の表の後) に作る。`dev/scripts/lib/` は TPR-041 の `dev/scripts/` の下なので、表 B の時点で置き場がある。

## 10. 未決

| ID | 対象 | 不明な点 | 推奨案 |
|---|---|---|---|
| O-01 | TPR §2 の行の形 | 混ざった component (`runtime`・`github`・`setup`・`feedback`・`forward`) を、dir の move 1 つと file の move の組で表すには、`keep` を file にも広げるか、他の行が動かす file を除く欄が要る | TPR §2 に「他の選んだ行の `source` に当たる file を除く」規則を足す改訂を、§9 の手順 2 の前に TPR と対の L7 の組で行う。除く file を行に書かず、行同士の整合から導く |
| O-02 | `dev/scripts/lib/` | RP §3.1 の図に下の名前が無い | 本書の案 (J-05)。RP §3.1 の `dev/scripts/` の説明の範囲に入るので、図の改訂は要らない。review で確かめる |
| O-03 | J-01 の別名 | `project-identity` は 3 件のうち 1 件の名前 | review で決める。案: `project-identity` |
| O-04 | 表 C の K の行き先 | K の 12 件を RP §3.1 の `review-custody/`・`admission/`・`gate-verdict/` のどれに置くか | §9 の手順 5 の Issue で、contracts の切り出しと組で決める |
| O-05 | dev 用の CLI の command と `setup/index.ts` の re-export | `src/cli.ts` から到達する dev 用の command (配布の同期・リリースの計画など) も consumer に配られる。J-04 の 9 件のうち 3 件は `setup/index.ts` の re-export だけを経由して到達する (§3) | 本書は R2 を `src/cli.ts` 全体で測る。re-export を外す、または dispatch を分けるかは、表 B の `base_commit` より前に決める (RP §8 段階 3「先に consumer 側からの import を切り離し、到達しなくなったものだけを動かす」)。前に外せば、その file は R3 の 3 で `dev/release/` へ 1 回で動く。表 B の後に外すと 2 回目の移動になるので、その場合は外さずに engine に残す |
| O-06 | RP §3.1 の例の文 | J-03 の 6 件で例と表が食い違う | RP §3.1 の帯の例の括弧書きを、本書の §5 の表を指す文に改める (RP の改訂。表 B の凍結と同じ時期) |

## 11. 設計判断の記録

advisor: `claude-fable-5-2` (design、2026-12-08、Issue #2420)。前提は `f172e9de1` で実測した。advisor の判定は「条件つきで採る」で、骨格 (import graph を優先する、max の規則、到達性で配る物と配らない物を分ける) は残し、次の指摘を取り込んだ: hook からだけ到達する file の数え直し (0 件、§3)、K の閉包 38 件の行き先 (表 B で engine に置き、K の側の依存を切る、J-02)、`src/kernel/` を file ごとに判定する (J-01)、RP の 6 件との差の説明 (§3、O-05)、engine に入る T・N の file の担当の明示 (J-06)、動的 import と文字列の path の確認 (§3)。

1. **帯は component の単位で決める。** component の間に循環が無い (§3) ので、R4 の max の規則で逆向きの依存 0 が作り方から成り立つ。file の単位で決めると、1 つの dir が複数の帯に割れる (J-09)。
2. **RP §3.1 の例は floor にだけ使う。** 例を上限にすると、表を成り立たせるために振る舞いを変える書き換えが要る (J-03)。例と計算の食い違いは表に記録し、RP の文を後で改める (O-06)。
3. **配る物と配らない物は、consumer の bundle の入口 `src/cli.ts` からの到達で決める。** RP §4 の規則そのままで、名前では分けない (J-04)。
4. **dev の側は、リリース工場 (`dev/release/`) と道具 (`dev/scripts/lib/`) に分ける** (J-05)。
5. **kernel にあたる file は、行き先が決まるまで動かさない。** engine や dev を経由すると 2 回動かすことになる (J-02、RP §9 判断 5)。
6. **T・N の file は engine に置き、担当を明示させる。** dev に置くと配線した時点で 2 回目の移動になる (J-06)。
7. **文書の置き場を L6 にした。** TPR (#2416) と同じく、凍結済みの RP を改訂せずに済む L6 と、対の L7 の組にした。正本は §8 の定数で、§5 の表は定数と計算の結果を review するための設計である。

## 12. 関数契約 (DbC)

pre・post・invariant・oracle は凍結の対象である。関数名と型名は、実装の PR が変えてよい (変えたときは対応を PR の本文に書く)。oracle は対の L7 の番号を示す。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `classifySrcReachability(input: { files: readonly string[]; edges: readonly ImportEdge[]; consumerEntries: readonly string[]; devEntries: readonly string[]; testEntries: readonly string[] }) => Map<string, "C" \| "D" \| "T" \| "N">` | `edges` は R2 の規則で解決済み | `src/` の各 file に R2 の分類をちょうど 1 つ返す | 純関数。入力の並びで結果が変わらない | CANDIDATE-U-SRCBAND-001 |
| `deriveComponentBands(input: { floors: readonly ComponentFloorRow[]; edges: readonly ComponentEdge[] }) => { ok: true; bands: Map<string, EngineBand> } \| { ok: false; code: "floor_missing" \| "component_cycle"; detail: string[] }` | `edges` は engine の file 同士の辺を component の単位に縮めたもの | R4 の式で帯を返す。floor の無い component、または循環があれば失敗 | 純関数。結果のどの辺 `a → b` でも `band(a) ≥ band(b)` | CANDIDATE-U-SRCBAND-002、CANDIDATE-U-SRCBAND-003 |
| `mapSrcFiles(input: { files: readonly string[]; reachability: Map<string, Reachability>; provenance: Map<string, readonly string[]>; releaseEntries: readonly string[]; floors: readonly ComponentFloorRow[]; overrides: readonly SrcFilePlacementOverride[]; edges: readonly ImportEdge[] }) => SrcMappingResult` | なし | 成功なら、各 file に R3 の種類と行き先をちょうど 1 つ返す。失敗の code は `floor_missing`・`component_cycle`・`override_conflict` (同じ file に 2 つの override)・`override_unknown_file`・`target_collision` (行き先が正規形で重なる)・`product_imports_dev` | 純関数。同じ入力から同じ結果 | CANDIDATE-U-SRCBAND-004、CANDIDATE-U-SRCBAND-005、CANDIDATE-U-SRCBAND-006、CANDIDATE-U-SRCBAND-007 |
| `checkSrcBandMapping(input: { mapping: SrcMappingResult; frozen?: readonly FrozenBandRow[]; edges: readonly ImportEdge[]; baselineKernelPendingEdges?: readonly ImportEdge[] }) => { ok: boolean; violations: readonly { code: string; ids: readonly string[] }[] }` | `mapping` は `mapSrcFiles` の成功の結果 | `ok` は、網羅・排他・逆向き 0 (I1)・I2・I5・I7 をすべて満たし、`frozen` を与えたときは帯がそれと一致するときだけ真。違反の code は `coverage_gap`・`coverage_overlap`・`reverse_dependency`・`product_imports_dev`・`kernel_pending_edge_added`・`band_mismatch`・`delete_pending` | 純関数 | CANDIDATE-U-SRCBAND-008、CANDIDATE-U-SRCBAND-009、CANDIDATE-U-SRCBAND-010 |
