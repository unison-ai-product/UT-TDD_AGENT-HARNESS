---
artifact_type: test_design
layer: L7
executed_at_layer: L7
status: confirmed
plan_id: PLAN-L7-528-pack-authoring-template-scope
---

# L7 Pack authoring template scope test design

## 1. 位置付け

`PLAN-L7-528-pack-authoring-template-scope` の pair artifactとして、clean distributionの authoring
template scopeだけを検証する。docs-only pair-freeze時点では production source、test code、shared
`L7-unit-test-design.md` registry、Pack remote mutationを追加・変更しない。基準点は
`3cc0cffd`、workerは `gpt-5.6-luna` である。

## 2. 単一 inventory

テスト fixture、clean plan、materializer、tar、Pack smokeは同じ expected inventoryを入力にする。
テスト側で allowlistを複製しない。required artifactは次の3件で、L6 の source pathは artifact集合に
現れてはならない。`.ut-tdd/teams/**` の team projection は #1119 群4 (team run の退役) で外した。

L6 の雛形は `product/parts/templates/design/L6-function-spec.md` の 1 本に統合する (#2427、UTV4-AC-082 (c) の前処理。実装 PR で着地する契約)。
統合後は `docs/templates/design/` に file が無くなるため、design family の prefix 行は explicit projection の 1 行に替える。
artifact path は変えない (consumer と canary の観測面を保つ)。

| family | source path / glob | artifact path | count |
| --- | --- | --- | ---: |
| design L6 projection (explicit) | `product/parts/templates/design/L6-function-spec.md` | `docs/templates/design/L6-function-spec-template.md` | 1 |
| state | `product/parts/templates/state/**` | `product/parts/templates/state/vmodel.json` | 1 |
| prompt | `product/parts/templates/prompts/**` | `product/parts/templates/prompts/effort-classify.md` | 1 |

既存 skillsは scope deltaではない。`product/parts/skills/**` の `SKILL_MAP.md`、`review-checklist.yaml`、curated
skill docsを baseline setとして読み、今回の inventoryに混ぜず、artifact setから欠落していないこと
だけを確認する。

design L6 の explicit projection 行は、選択 revision の tracked blobを source として先に解決し、
出力側へ通常の clean allow/deny 検査を適用する。source path は artifact set に入らず、作業ツリー、
別 worktree、DB、Memory、環境変数への fallback は行わない。source 欠落・複数候補・symlink／escape・
destination 重複・bytes／mode drift は fail-close とする。`.ut-tdd/**` は allowlist に加えない。

## 3. Candidate oracle

| candidate | 単軸変異 / 実行 | 必須 oracle |
| --- | --- | --- |
| `CANDIDATE-PACKTPL-001` | `git ls-files` を clean planへ渡し、同一 inventoryで source/artifactを解決 | 3件が各 exactly once、unknown extra/duplicate/missing は `ok=false`、skills baselineは不変 |
| `CANDIDATE-PACKTPL-002` | `distribution sync-stage --json` 相当の materializerを実行 | explicit projectionを先に解決した後、source→artifact projectionが表と一致し、UTF-8/LF、mode、content bytesが保持され、`.ut-tdd` source pathを出力しない |
| `CANDIDATE-PACKTPL-003` | materialized setをrelease materializerとdeterministic tarへ通す | tar manifest、gzip、checksum、artifact digestが同じ集合を指し、順序違い・別名・重複・暗黙補完を拒否 |
| `CANDIDATE-PACKTPL-004` | clean Pack treeだけで templateを読み、source/worktree/local Pack checkoutを除去して starterを開始 | design/state/promptの読込が成功し、source外read/writeとremote mutationは0 |
| `CANDIDATE-PACKTPL-005` | required familyを1つずつ inventoryから除去（design、state、prompt） | 対応する clean plan/materializer/tar/Pack smokeが各々 Red。別familyの存在で補完しない |
| `CANDIDATE-PACKTPL-006` | `docs/templates/**` 全体許可、または `.ut-tdd/**` 直接許可へ一軸変更 | source-only corpus、runtime state、`.ut-tdd/teams` source、unmanaged templateがartifact setへ入るため deny findingで Red |
| `CANDIDATE-PACKTPL-007` | artifact/template contentへ personal/source path、Bun実行形、legacy-HELIX command/env/pathを各1軸注入 | 対応 markerだけを typed denyし、他の正常templateの parse/bytesを混同しない。vmodelの歴史的 metadata文字列は実行経路でない限り誤検出しない |

## 4. deny matrix

全 candidateは、最終 output tree、materialized entries、tar manifest/content、Pack-only smokeの各面で
次の集合を照合する。

| deny class | 例 | oracle |
| --- | --- | --- |
| source-only | `docs/plans/**`、`docs/design/harness/**`、`docs/test-design/**`、source audit corpus | artifact pathに0件、直接許可 mutationは Red |
| runtime state | `.ut-tdd/**` | source pathは0件。`.ut-tdd/teams/**` を含め、`.ut-tdd` 配下からの projection は許可しない (#1119 群4) |
| personal/source path | personal absolute、home/Temp/OneDrive、source checkout、local Pack checkout、shell home variable | content/manifest/commandに到達せず typed deny |
| Bun | `bun`/`bunx`、shebang、install/setup action、Bun command | authoring assetとPack smokeの実行面で0件、各単軸復活は Red |
| retired-framework marker | legacy runtime command/env、source-specific command prefix、source-derived runtime path | executable/env/path形は Red。単なる歴史的 provenance文字列を実行経路と扱わない |

## 5. skills

skillsの既存81 tracked filesは今回の変更対象ではなく、clean planで従来どおり出力される baseline
として検査する。`SKILL_MAP.md` と `review-checklist.yaml` から参照される authoring template pathは
inventory内で解決できることを確認する。

### 5.1 Scope decision record

`DD-PACKTPL-001` (2026-09-01) が追加した team sample の explicit projection は、#762 (team run の廃止、PO 判断 2026-09-29) と #1119 群4 で撤回する。配布する team 定義が無くなるため、projection を持たない。`L6-function-design/team-run-retirement.md` §3 D3 が根拠で、`CANDIDATE-U-TEAMRET-005` が配布面の整合を検査する。

## 6. 実装後の検証接続

実装 PR では各 candidateを `U-PACKTPL-*` へ同番号で昇格し、実テストの証拠 path、exact PLAN revision、
exact HEAD、Linux/Windows結果を記録する。必要な commandは次の順で同一 revisionへ束縛する。

1. clean plan / inventory lint
2. materializerとPack staging smoke
3. deterministic tar / manifest / checksum smoke
4. Pack-only authoring smoke（source/worktree/local Pack checkoutなし）
5. Node/npm targeted test、typecheck、Biome、PLAN/document lint、required CI

publication、version、remote Pack write、source `build`、legacy runtimeの削除はこの test designの
受入対象ではない。
