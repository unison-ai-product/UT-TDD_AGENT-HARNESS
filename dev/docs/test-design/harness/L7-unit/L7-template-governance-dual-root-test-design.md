---
title: "L7 template governance dual root test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/template-governance-dual-root.md
status: confirmed
owner: PM
updated: 2026-12-22
issue: 2876
---

# 配布 template・asset root・governance の新旧両配置対応 テスト設計 (issue #2876 A5)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/template-governance-dual-root.md` である (未実装の目標契約)。本書はその §3 配布 template の source、§4 asset-drift の root、§6 不変条件を検証する oracle を定義する。§5 (governance) は A2・A3 の PR が持つ oracle で検証し、本書では重ねない。

この pair-freeze では候補 ID (`CANDIDATE-U-TGROOT-*`) だけを宣言する。正式 ID への昇格は、引用する test が `main` に入った後の docs PR で行う。

## 2. fixture

- 「移動後の配置」は、旧配置の各 file を `placedAuthoringSourcePath` (dir 単位は `placedRootDir`) で写した位置に置いた temp tree とする。旧 root の残り file として `docs/templates/adapter/README.md` を置き、旧 root が実在する状態にする。test に `product/parts/...` の path を手で書かない (写しの関数で作る)。
- 001〜007 と 009 は temp directory を repo root として使う。008 だけが実 repo を読み、`dev/tests/support/workspace-roots.ts` の `headSnapshotRoot()` を使う。読み取りを足すときは `src/doctor/test-repository-isolation.ts` の契約を同じ PR で実測値に合わせる。

## 3. oracle

| ID | 対象 (L6 の節) | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- | --- |
| CANDIDATE-U-TGROOT-001 | template の source (§3.1) | `selectTemplateSourcePath` に `docs/templates/vmodel/L4-data.md`、`docs/templates/vmodel/L8-integration-test-design.md` (v3.1 の番号の名前)、`docs/templates/vmodel/README.md`、`docs/governance/vmodel-document-catalog.md` を、`exists` が (a) 旧 path だけ真、(b) 写した path だけ真、(c) 両方真、(d) どちらも偽、の 4 通りで渡す | (a) と (d) は入力のまま。(b) と (c) は順に `product/parts/templates/design/L4-data.md`、`product/parts/templates/test-design/L9-integration-test-design.md`、`product/parts/templates/README.md`、`dev/docs/governance/vmodel-document-catalog.md` | 写しを使わず接頭辞だけを付け替える (L8 が L9 にならない)。旧 path を先に試す ((c) で旧 path を返す)。どちらも無いときに写した path を返す |
| CANDIDATE-U-TGROOT-002 | template の書き出し (§3.2、§6) | 旧配置の temp repo と、その移動後の配置の temp repo に、同じ README・catalog・template を置き、`writeVModelTemplates` (source 実行、`dryRun: false`) を required slot で呼ぶ | 2 つの repo で `written` の一覧が同じで、書き出した各 file の内容も同じ。件数は 1 以上 | source の読み取りに `TEMPLATE_ROOT` を直接使う (移動後に ENOENT)。catalog か README の片方だけを解決する |
| CANDIDATE-U-TGROOT-003 | build と pack の入力 (§3.2、§6) | HEAD snapshot の追跡 path の一覧 T と、T の各 path を写した一覧 T' を作り、`VMODEL_TEMPLATE_C1_NAMES` と catalog の C1 名を `resolvePackBuildInputMappings` に T と T' でそれぞれ渡す。`dev/scripts/build-node.mjs` の本文に `resolvePackBuildInputMappings` の呼び出しがあり、`"docs/templates/vmodel"` の `git ls-files` 引数が無いことも確かめる | 両方 `ok: true`。C1 名の集合と件数が同じ (C1 名の件数 + 1)。T' の `sourcePath` に `docs/templates/vmodel/` で始まるものが無い | build-node が接頭辞の `git ls-files` を残す (移動後に alias が 0 件)。片方の一覧でだけ catalog を落とす |
| CANDIDATE-U-TGROOT-004 | pack の入力は変えない (§3.2) | 003 の T と T' を `selectPackBuildInputs` に渡す | 両方 `ok: true` で件数が同じ。T' の template の source は全て写した path | pack の resolver を接頭辞の照合に変える。両方に実在するときの `pack_build_input_mapping_duplicate` を外す (両方を含む一覧で `ok: false` にならない) |
| CANDIDATE-U-TGROOT-005 | dir の写し (§4.1) | `placedRootDir` に `skills`、`docs/templates/prompts`、`docs/governance`、`docs/templates/vmodel`、`docs/adr` を渡す | 順に `product/parts/skills`、`product/parts/templates/prompts`、`dev/docs/governance`、`null` (layer-files の行だけで path 形の行が 1 つに決まらない)、`null` (行が無い) | `classifyTargetPlacement` 経由にする (`skills` が `null` になる)。行が 0 件か 2 件以上のときに 1 つを選ぶ |
| CANDIDATE-U-TGROOT-006 | asset の root (§4.2、§6) | 旧配置の temp repo (`.claude/agent-memory/a.md`、`skills/` に 3 件、`docs/templates/prompts/` に 2 件、うち skill 1 件に旧 source repo 名の残りを入れる) と、その移動後の配置の temp repo で `loadAssetDriftInput` と `analyzeAssetDrift` を呼ぶ | 2 つで `assets` の件数 (6)、`skillDocCount`、`enrolledRootCount`、違反の種類と件数が同じ。移動後の asset の `path` は写した位置 | skills の root を `skills`/`docs/skills` のままにする (移動後に `empty-docs-skills` が出る)。prompts の root を直さない (prompt が 0 件になる) |
| CANDIDATE-U-TGROOT-007 | asset の root の順 (§4.2) | temp repo に (a) `product/parts/skills/` と `skills/` の両方、(b) どの skills root も無く、agent の root (`.claude/agent-memory/a.md`) だけがある、を作って `analyzeAssetDrift(loadAssetDriftInput(repoRoot))` を呼ぶ (b は enrolled root が 1 以上なので、既存の判定規則で skills の検査に進む) | (a) は `product/parts/skills/` の file だけを skill として読む。(b) は `loadAssetDriftInput` の `skillRootExists` が偽、`enrolledRootCount` が 1 で、`analyzeAssetDrift` の違反 `empty-docs-skills` が 1 件、その `path` が `docs/skills` | 旧配置を先に試す。両方を読んで重複して数える |
| CANDIDATE-U-TGROOT-008 | 実 repo (§6) | `headSnapshotRoot()` で、`VMODEL_TEMPLATE_C1_NAMES` と catalog の各 C1 名を `resolveTemplateSourcePath` で解決し、`loadAssetDriftInput` を呼ぶ | 全ての C1 名が file として実在する (件数は C1 名の件数 + 1)。skill の件数が 60 以上 (実測: 2026-12-18 の origin/main で `skills/` 配下の `.md` は 91 件) | 解決が実 file に届かない C1 名を作る。skills の root を空の旧 root にする |
| CANDIDATE-U-TGROOT-009 | GitHub CI policy / setup template source root (§3.0) | source fixture を旧だけ、新だけ、分割、重複の各配置で作り、`loadGithubCiPolicyDocs` / `loadTemplates` を呼ぶ。加えて旧 root に無関係 file だけを残し、新 root で必須 key を1件欠落させる負例を作る。`common/pack-harness-check.yml` は builtin に無いキーとして使う。Pack consumer fixture には `product/parts/templates/github` の偽 workflow と独自 `docs/templates/github` / adapter を置く。同一 key の builtin・旧・新内容は異なる sentinel にする | 旧だけ、新だけ、分割、重複はいずれも正常に読み込む。source の期待 key・content・role/profile と `GithubWorkflowDoc.file` はテスト内の独立 literal と一致し、`file` は実配置によらず C1 識別子であること、同一 key では新配置の内容を選ぶことを確認する。欠落負例では独立期待値との差分が非空であることを assert し、必須 key の減少または builtin 内容へのすり替わりを検出する。この負例単独は正常系4 fixtureの mutation 検出を代替しない。正常 fixture では `common/pack-harness-check.yml` の内容が保持される。CI policy は両 profile で C1 path を候補とし、source のみ配置解決して Pack では `product/parts/...` を読まない。Pack consumer は偽 product tree を読まず、builtin と独自 docs override、adapter key、導入先相対 path を維持する | 旧単独を失敗扱い、新 root 全体が揃うことを loader の前提にする、旧 root 全体を無視、両 root の重複読込、期待値を実出力から作って減少を隠す、builtin すり替わりを許す、Packで偽 product template を採用、独自 docs template を builtin が上書き、出力先に `product/parts/` を漏らす |
