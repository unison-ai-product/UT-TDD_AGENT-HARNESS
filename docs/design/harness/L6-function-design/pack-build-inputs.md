---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_pack_build_inputs
pair_artifact: docs/test-design/harness/L7-pack-build-inputs-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
issue: 1882
---

> **L6 contract marker**: `selectPackBuildInputs(treePaths, exists?) => PackBuildInputSelection` (tagged source の Git tree の path 一覧から Pack のビルド入力を選ぶ純粋関数。`src/setup/pack-build-inputs.ts` に置く) は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `treePaths` は `git ls-tree -r` 相当の tracked path (index を読まない)。post: 固定の 3 file と V-model テンプレート (§3) が全て tree に在るときだけ `ok: true` とその path の昇順の一覧を返し、1 件でも欠ければ書き出し前に止める理由コード (§4) を返す。invariant: ビルド入力の選択規則は repo 全体でこの 1 関数だけが持ち、`sync-pack` / `package` / テストの補助は同じ関数を呼ぶ。oracle は `docs/test-design/harness/L7-pack-build-inputs-test-design.md` の `CANDIDATE-U-PKBIN-001`〜`017` と `020`〜`027` が固定する (正式 ID `U-PKBIN-*` への昇格は、src を含まない昇格 PR で行う)。

# Pack のビルド入力の一覧と検査 (Issue #1882)

新しい PC・新しい clone でも同じ Pack を作れることが必達条件である (PO 2026-11-20)。本書は、tagged source のビルド入力を
`src/` の 1 か所で持ち、`sync-pack` と `package` がそれを取り込んで検査する方式を freeze する。実装・テストは本書を
oracle の正本として別 PR で行う。PLAN は凍結中 (#1166) のため、方式判断はここへ置く。公開手順は
`docs/reference/pack-release-runbook.md` が持つ。

## 1. 実測した事実 (main `c45be126`)

| 事実 | 根拠 |
| --- | --- |
| ビルド入力を選ぶ処理は、テストの補助にしか無い。固定 2 file (`node-toolchain-provenance.json`、`tsconfig.node.json`) と、`vmodel-document-catalog.md` と `docs/templates/vmodel/*.md` (`review-examples/` 除く) の選択 | `tests/support/pack-internal-canary.ts:126-150` |
| `src/` の `sync-pack` / `package` にこの入力を扱う処理は無い。`sync-pack` は `exportPlan.artifactPaths` だけを copy し、`--prune-local` は artifact でない既存 file を消す | `src/cli/distribution.ts` の `sync-pack` (`existingBefore`、prune、copy の各 block) |
| `package` の producer は、Pack checkout の `artifactSourceCommit` (C1) を `git clone --shared` + `checkout --detach` した snapshot で動く。build は snapshot の root から固定 2 file を読み、無ければ `node-bootstrap-provenance-missing` / `node-bootstrap-tsconfig-missing` で止まる (canary.8 の ENOENT) | `src/cli/distribution.ts:336-351` (snapshot)、`:575`、`src/runtime/node-bootstrap.ts:724-731` |
| `package` は C2 (tag) が C1 から `release/` だけを変えることを要求する (外の diff は `consumer_runtime_release_diff_outside_release`)。したがって build 入力は C1 に在る必要があり、C2 の差分には入らない | `src/cli/distribution.ts:325-331` |
| canary.7 では C1 に build 入力 52 件 (固定 3 + テンプレート 49) を人が足した。現行 main の tracked テンプレートも 49 件 (合計 52 件) | #1879 コメント、`git ls-files docs/templates/vmodel` の実測 |
| `collectDistributionCandidatePaths` は `git ls-tree -r HEAD` の tracked path を返す (Git が無いときだけ filesystem を歩く) | `src/cli/distribution.ts:120-139` |

## 2. 採択

1. **一覧は新しい小さな module `src/setup/pack-build-inputs.ts` が持つ**。`src/setup/distribution.ts` は肥大が進んでおり (code-size gate)、
   artifact の一覧 (`buildCleanDistributionPlan`) とは別の概念なので同居させない。module は定数 2 個と関数 1 個だけにする
   (層・class・registry を足さない、最小実装原則)。
2. **ビルド入力は Pack の artifact ではない**。`buildCleanDistributionPlan` の `artifactPaths`、release manifest の inventory、公開 tar には入れない
   (入れると公開物が変わり、既存の契約に触れる)。C1 に置くだけで、`package` が snapshot から読む。同じ path が artifact にも入っている場合は artifact を優先して 1 回だけ copy する (変換後の bytes が C1 に入り、build 入力としての bytes 同一の照合は行わない)。
3. **検査は書き出しの前に行う**。`sync-pack` は prune / copy の前、`package` は依存の install と asset の stage の前に、`selectPackBuildInputs` を呼び、
   `ok: false` なら何も書かずに止まる (§5)。
4. **テストの補助は同じ関数を読む**。`tests/support/pack-internal-canary.ts` の独自の選択 (path の文字列 literal) を削除し、`selectPackBuildInputs` の結果を copy する。
   一覧が 2 か所に残ると今回の再発になる。
5. **棄却**: (a) 一覧を JSON / YAML の宣言 file にする案 (3 件 + 1 規則の定数に比べ、読み込みと検証の層が増えるだけ)。
   (b) build 入力を artifact に昇格して tar に入れる案 (公開物の変更。必要なら別 Issue)。
   (c) `sync-pack` が `--prune-local` で入力を除外するだけの案 (`package` 側の検査が無く、C1 を手で作る経路で再発する)。

## 3. 選択規則

`treePaths` は `/` 区切りに正規化する。選ぶ path は次の和集合で、昇順・重複なしで返す。

| 種別 | 規則 | 欠けたとき |
| --- | --- | --- |
| 固定 file | `docs/governance/node-toolchain-provenance.json`、`tsconfig.node.json`、`docs/governance/vmodel-document-catalog.md` の 3 件。tree に完全一致で在ること | 1 件ごとに `pack_build_input_missing` |
| テンプレート | `docs/templates/vmodel/` で始まり、`.md` で終わり、`docs/templates/vmodel/review-examples/` で始まらない path。子 directory は含む | 0 件なら `pack_build_input_template_set_empty` |

- テンプレートは glob ではなく**接頭辞 + 接尾辞 + 除外接頭辞**で判定する (現行 helper の判定と同一。件数は固定しない。canary.7 の 52 件は例であって契約ではない)。
- 固定 file が tree に無く、`exists(path)` が真 (working tree に在る) のときは `pack_build_input_untracked` とする。commit し忘れを `missing` と区別して示すためである。
  `exists` を渡さない呼び出し (`package` の snapshot) は常に `missing` になる。

## 4. 関数のシグネチャと理由コード

```ts
export const PACK_BUILD_INPUT_FILES: readonly string[]; // 固定 3 件
export const PACK_BUILD_INPUT_TEMPLATE_RULE: { prefix: string; suffix: string; excludePrefix: string };
export type PackBuildInputReason =
  | { code: "pack_build_input_missing" | "pack_build_input_untracked"; path: string }
  | { code: "pack_build_input_template_set_empty" }
  | { code: "pack_build_input_mapping_missing" | "pack_build_input_mapping_duplicate"; path: string }; // §5.2 (#2234)
export type PackBuildInputSelection =
  | { ok: true; mappings: readonly { sourcePath: string; c1Name: string }[]; paths: readonly string[] } // paths は mappings の c1Name の昇順 (§5.2)
  | { ok: false; reasons: readonly PackBuildInputReason[] };
export function selectPackBuildInputs(
  treePaths: readonly string[],
  exists?: (path: string) => boolean,
): PackBuildInputSelection;
```

理由コードは `reasons` に path の昇順で全て並べる (最初の 1 件で止めない。足りない物を一度で直せるようにする)。出力に出すのは理由コードと path だけで、file の内容は出さない。

## 5. `sync-pack` と `package` の配線

- **`sync-pack`**: `collectDistributionCandidatePaths(repoRoot)` の結果を `selectPackBuildInputs(sourcePaths, existsInWorkTree)` に通す。
  - `ok: false`: `output.ok = false` (exit 1)、prune・copy を行わず、JSON に `pack.buildInputs: { ok: false, reasons }` を出す。`repoDir` を一切変えない。
  - `ok: true`: artifact の copy に続けて、ビルド入力を **bytes を変えずに** 同じ相対 path で `repoDir` へ copy する (`transformCleanDistributionArtifact` を通さない)。
    `plannedArtifacts` と同じ保護集合に含めるので、`--prune-local` で消えず、`unmanagedExistingPaths` にも出ない (canary.8 の原因)。
    `nextCommands` の `git add` の pathspec に含め、`pack.buildInputs: { ok: true, count, paths }` を copy evidence に記録する。
  - secret-scan / privacy-scan (`privacy-scan.md` §5、denylist 必須) の入力にもビルド入力を加える。Pack に入る file は全て同じ検査を通す。
- **`package`**: `createTaggedSourceSnapshot` の後、`collectDistributionCandidatePaths(sourceRoot)` を `selectPackBuildInputs` に通す。`ok: false` なら
  `ConsumerRuntimeReleaseProducerError("pack_build_input_<code>", paths)` で、`installDependencies` と asset の stage より前に止める (`outDir` は空のまま)。
  snapshot は C1 の checkout なので、C1 からのビルド入力の欠落を、ENOENT より前に理由コード付きで検出する。
- どちらも `selectPackBuildInputs` の戻り値以外から path を作らない。`package` が source repo を読み戻して補う経路は作らない (Pack 単独で再現できなくなる)。

### 5.1 公開の照合 (`pack-exec-mode.md` §4.3) が期待する C1 の集合

本書は `pack-exec-mode.md` §4.3 の「期待 entry の集合」を次のとおり**改訂する** (§4.3 の他の規則は変えない)。ビルド入力を C1 に置くので、照合の期待集合へ入れないと、
正しく作った C1 を `commit_entries_mismatch` で拒否する。

- **期待集合** = artifact (`release.artifacts`) + **ビルド入力** + C2 の `release/manifest.yaml` (control manifest の sidecar)。この集合と C1 の全 entry / 全 blob を `exactCommitEntries` が完全に比べる。
- **ビルド入力の entry**: path は `selectPackBuildInputs` の `paths` (§3 と同じ単一の正本。照合側に独自の一覧を持たない)。mode は `100644` 固定。bytes は**固定した source commit** の同じ path の blob と一致する
  (変換しない。§5 の `sync-pack` が bytes を変えずに copy するのと対)。entry の種別は artifact / control manifest とは別の `build-input` とする。
  artifact と同じ path のときは artifact の entry だけを期待し、`build-input` の entry は足さない。
- **責務**: 期待集合を作るのは `packCommitEntries` (`src/setup/pack-publication-staging.ts`) である。呼び出し側が、固定した source commit の `git ls-tree -r` を `selectPackBuildInputs` に通し、
  その `paths` の blob を `git cat-file` で読んだ `{ path, bytes }` の列を渡す。`packCommitEntries` は選択をしない (選択の正本は 1 つ)。`ok: false` (§4) のときは、期待集合を作らず公開を止める。
  期待集合の外の entry を 1 件でも観測すれば、従来どおり拒否する。
- **`package` の照合での期待 bytes (#1894 で改訂)**: `package` は source repo を読まない (§5)。そのため `package` の中の照合 (`pack-publication-audit-wiring.md`) では、ビルド入力の期待 bytes を **C1 の blob** とする。
  この照合が保証するのは、path・mode・extra・欠落の完全一致と、C1 と C2 の間で bytes が変わっていないことである。ビルド入力の bytes が source commit の blob と一致することは保証しない。
  source commit との一致は `sync-pack` が bytes を変えずに copy すること (`CANDIDATE-U-PKBIN-007`) が保証する。`sync-pack` の後、C1 の commit の前に人がビルド入力を書き換える場合は、どちらでも検出できない (残余リスク)。
  上の「bytes は固定した source commit の blob と一致する」は `sync-pack` の出力についての規則であり、`package` の照合の oracle ではない。`CANDIDATE-U-PKBIN-013` の「source commit の blob と一致」は、fixture の C1 を source から作るときの前提として読む。
- **公開物は変えない**: ビルド入力は公開 tar と manifest の `artifacts[]` に入らない (§2.2)。増えるのは C1 の期待集合だけである。
- **実測 (本書の根拠)**: 現行の `packCommitEntries` (`pack-publication-staging.ts:223-256`) は `release.artifacts` と control manifest だけから期待集合を作る。
  `auditPackPublication` の呼び出し元は `src/` に無く (テストだけ)、`exactCommitEntries` に実 C1 を読ませる配線は未実装である (`pack-exec-mode.md` §4.3 の「公開の必須条件」)。
  canary.7 は C1 に 52 件のビルド入力を人が足して公開されたが、この照合を通っていない。照合を配線すると、期待集合を改訂しないままでは同じ C1 を拒否する。

### 5.2 source path と C1 名の分離 (#2234、#2237 の dev 側 path 移動に備える)

§3・§5・§5.1 は、ビルド入力を source と**同じ相対 path** で C1 へ置くと読める。#2237 の再構成で、harness 自身の docs と vmodel テンプレートの source path が dev 側の新 path へ動くと、この読みは成り立たない。
本節は、**source path** (tagged source 上の path) と **C1 名** (C1 に置く path) を別の概念として分ける。Pack は既存の出力配置を保ち、C1 の配布名は変えない (PO 決定)。§3・§5・§5.1 の「同じ相対 path」は、source path と C1 名が一致する現行の配置についての記述と読み替える。

- **写像の契約**: 選択 (§3) の結果は、`{ sourcePath, c1Name }` の組の列 (以下 写像) として返す。`paths` (§4) は写像の `c1Name` の昇順の一覧とする。`sync-pack` は `sourcePath` の bytes を `c1Name` へ copy し、§5.1 の照合は `c1Name` を期待 entry の path とする。
- **前方解決**: `c1Name` を source path の接頭辞から**逆算しない**。TPR-071 (`L11-` → `L12-`) と TPR-072 (`L12-` → `L12-`) は、どちらも新しい層番号が L12 になるので、新 path から旧名は一意に戻せない。
  解決は前方に行う。出発点は既存の consumer が持つ C1 名 (`src/setup/vmodel-template-assets.ts` が `require` する `L11-trace-uat.md`・`L12-acceptance-test-design.md` など) である。
  それぞれを `target-placement-registry.md` の TPR の行 (配置規則。vmodel の雛形は TPR-060〜078) に通して `sourcePath` を求め、全ての名前を 1 件ずつ確かめる。
  例: source `L12-trace-uat.md` は C1 の旧 L11 名 `L11-trace-uat.md` に、source `L12-acceptance-test-design.md` は C1 の旧 L12 名 `L12-acceptance-test-design.md` に対応する。
- **fail-closed**: 次のどれかは写像を作らず `ok: false` とし、書き出し前に止める。理由は `reasons` に全て並べる (§4)。
  - **重複**: 2 つ以上の `sourcePath` が同じ `c1Name` に解決される、または 1 つの `sourcePath` が 2 つ以上の `c1Name` に解決される (`pack_build_input_mapping_duplicate`。多対 1 と 1 対多の両方を独立に検査する)。
  - **欠落**: consumer が持つ C1 名のうち、配置規則を通した `sourcePath` が tree に無い、または解決先が無い (`pack_build_input_mapping_missing`)。欠落した名前を黙って落とさない。
- **不変**: `sourcePath` の bytes は変換しない。C1 名は現行の配布名のまま変えない (名前の変更は本契約の範囲外)。
- **受入**: 同じ計画 (plan) で、`missingRequired` が 0、意図しない削除 (unintended deletions) が 0 であること。`sync-pack --prune-local` は、`c1Name` の集合を保護集合に入れる (§5)。

### 5.2.1 Node builder の asset alias と source path (#2234)

`scripts/build-node.mjs` は source tree の文書・skill を esbuild の alias として bundle に取り込む。alias の左辺は C1 consumer が要求する識別名、右辺は現在の source tree にある物理 path であり、同じ値として扱わない。再編後も alias の左辺とその集合を維持し、右辺だけを配置表から解決する。

- **識別名の正本**: gate 文書は `ut-tdd-gate-assets/<C1 path>`、oracle baseline と bun allowlist はそれぞれ既存の単一 alias 名を維持する。skills は TPR-001 の source root `skills/` と target root `product/parts/skills/` の両方から、tracked path の相対名を抽出する。相対名を `ut-tdd-skills/<relative-name>` の論理 alias にし、物理 root prefix は alias key に含めない。TPR-001 の source と target のいずれから抽出しても同じ相対名になることを要求する。gate-design、oracle baseline、bun allowlist は既存 consumer の C1 名を TPR-020 に逆引きして source path を求める。配置規則が無い `docs/process/gates.md` と `docs/process/vmodel-contract.yaml` は現在の source path を使う。
- **既存 resolver の利用**: §5.2 の source 解決と同じ resolver に tracked source path 集合と各 C1 名を渡し、得られた `sourcePath` だけを build input とする。resolver の関数名は固定しない。gate/oracle/allowlist alias key は resolver の結果で変更しない。skills の相対名抽出は TPR-001 の2 root に限定し、他の手書き物理 prefix や source path からの alias key 生成を追加しない。移動規則の唯一の正本は `target-placement-registry.md` の TPR 行である。
- **維持する集合**: alias は skills、gate 3 assets、oracle baseline、bun allowlist をそれぞれ全件解決する。skills は現行どおり拡張子 `.md`・`.yaml`・`.yml` (大文字小文字不問) の tracked file を対象とする。現在の 92 skills / 合計 97 alias は監査時点の観測値であり、件数を契約に固定しない。skills が 0 件、必須 alias の source が欠落、同じ skill 相対名に TPR-001 の複数実体がある、又は C1 名に複数 source が対応する場合は build を開始せず失敗する。consumer が要求する C1 名と異なる source を選ぶ誤配線は、独立した alias-plan oracle で検出する (同じ検査を runtime に重複実装しない)。非ゼロの将来の skills 集合は C1 名と source の全件対応が確認できれば受理する。
- **layout**: 旧配置だけ、TPR 移動後だけ、各 asset が旧・新どちらかに置かれた混在 tree を扱う。TPR の逆引きで各 C1 名の source を一つだけ求める。同じ C1 名に対応する旧 path と移動先の両方が tree にある場合 (skills では同じ相対名の二重実体) は重複として拒否し、どちらかを優先して隠さない。alias の key に旧 path と新 path の両方を追加してはならない。欠落・同名重複・誤配線は、後勝ちや静かな省略で処理せず fail-closed とする。
- **Pack 選択との境界**: alias の C1 名集合と `selectPackBuildInputs` の C1 `paths` 集合を維持する。`sourcePath` は §5.2 の source/C1 resolver の解決値に限り、C1 名・artifact path・公開 tar / manifest inventory を変えない。`missingRequired` と意図しない削除はともに 0 であることを同一 plan で確認する。
- **実 build の確認**: unit fixture では全 alias 計画を独立の期待集合と比較する。旧・移動後・混在の各 tracked tree で `scripts/build-node.mjs` も実行し、metafile では実際の consumer が使った input source を確認し、生成 bundle から consumer が読み取る値を復号して期待値と照合する。未使用 alias が metafile に現れることは要求しない。build-node の alias 計画を誤配線する変異は unit oracle が検出し、実 runtime に同じ問題を検出する重複機構を加えない。欠落・重複など契約上拒否する不正入力では bundle を作らない。C1 の選択集合に増減がないことも別途確認する。
- **実装順序**: #2234 の source/C1 写像が使える状態になってから、build-node の alias source 解決を実装する。後続の設計先行実装で alias 側だけを先に出さない。

## 6. 不変条件 (DbC)

- Pre: 入力は tracked path の一覧のみ。選択は読み取りだけで、file を書かない。
- Post: `ok: true` のとき、`mappings` の `sourcePath` は全て source の tree に在り (§5.2 の移動後の path)、`c1Name` は C1 の出力名で tree の path とは限らない。`paths` は `c1Name` の昇順で、固定 3 件とテンプレート 1 件以上を含む。`ok: false` のとき、`reasons` は欠けた全ての固定 file と、必要ならテンプレート空の理由を含む。
- Invariant (単一の正本): ビルド入力を**選ぶ**規則 (固定 3 件の一覧とテンプレート規則) は `src/setup/pack-build-inputs.ts` にだけ在る。`sync-pack` / `package` / `tests/support/` は、ビルド入力を選ぶために独自の一覧や規則を持たず、この関数を呼ぶ。入力の**中身を読む**ための既存の参照 (例: `src/runtime/node-bootstrap.ts` の provenance の検証と読込み、`src/setup/vmodel-template-writer.ts` の catalog の読込み) は選択の重複ではないので対象外とする。
- Invariant (非破壊): ビルド入力の検査が失敗した `sync-pack` は `repoDir` を変えず、`package` は `outDir` に何も書かない。
- Invariant (artifact と別): `plan.artifactPaths`、release manifest、tar inventory は本契約の前後で変わらない。照合の期待集合だけが §5.1 のとおり広がる。
- Invariant (出力の語彙): 出力は理由コード、path、件数だけ。`nextCommands` は引き続き `git add` / `commit` / `push` を実行しない (`localGitMutationExecuted: false`)。

## 7. oracle

`CANDIDATE-U-PKBIN-001..017` と、§5.2 の `CANDIDATE-U-PKBIN-020`〜`023`、§5.2.1 の `CANDIDATE-U-PKBIN-024`〜`027` (`docs/test-design/harness/L7-pack-build-inputs-test-design.md`。共有の `L7-unit-test-design.md` には足さない)。012 は L12 の受入
(新しい clone での再現の実測。再現性の範囲は §7.1) である。013〜017 は §5.1 の期待集合の oracle、020〜023 は §5.2 の写像の oracle、024〜027 は §5.2.1 の alias 計画と build の oracle である。unit の oracle は path 区切りや実行 bit に依らず、tracked path だけを観測する。

### 7.1 再現性の定義

「同じ C1 / C2 から同じ Pack を作れる」を、5 asset ごとに次のとおり定義する (コードの読みによる。実測は 012)。

| asset | 同一になる条件 | 理由 |
| --- | --- | --- |
| `<tag>.tar.gz`、`<tag>.tar.gz.sha256` | **PC・checkout・Node の path に依らず byte 同一** | C2 の sealed な entry だけから作り、Node の path を入力に持たない |
| `<tag>.ut-tdd.mjs` | **同上 (path 非依存の期待)** | esbuild は `absWorkingDir` 相対のコメントだけを出し、sourcemap は無く、banner は定数 (`scripts/build-node.mjs`)。012 の実測で崩れたら本表を改訂する |
| `<tag>.consumer-runtime.json`、`<tag>.consumer.sha256` | **Node / npm の install path が同一のときだけ** byte 同一 | receipt の `node.path` / `npm.cli_path` (絶対 path) と、それを含む `generation_id` が runtime json に base64 のまま入り (`src/runtime/node-bootstrap.ts:796-827`、`src/setup/consumer-runtime-release.ts:531`)、`consumer.sha256` は runtime json の digest を持つ (`src/cli/distribution.ts:668-671`) |

- **比べ方**: 同じ PC の 2 つ目の checkout (Node の path が同じ) では 5 asset 全てが一致する。別の PC では、Node / npm の install path が同一なら 5 asset 全て、異なるなら上の 3 asset だけを必須とする。
  後者で `consumer-runtime.json` が違うときは、receipt を base64 から戻し、`node.path`、`npm.cli_path`、`generation_id`、`receipt_digest` 以外が一致することを確かめて、差が path だけであることを示す。
- **範囲外 (別 Issue で扱う)**: receipt から絶対 path を除く (または path に依らない形で `generation_id` を作る) こと。receipt 形式 (schema v2) と consumer の検証 (`verifyToolchain`) に触れる契約変更であり、本書では行わない。
- 本書が保証するのは「ビルド入力の不足で作れない」を無くすことであり、path 非依存の byte 同一は保証しない。

## 8. 範囲外

C2 の `release/manifest.yaml` の生成 (materializer の呼び出し) の自動化、公開 (`gh release`) の自動化、`sync-pack` の mode 保持 (`pack-exec-mode.md`)。
運用手順 (`pack-release-runbook.md`) は、これらを自動化されていない手順として明記する。
