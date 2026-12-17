---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_vmodel_root_dual_candidate
pair_artifact: docs/test-design/harness/L7-vmodel-root-dual-candidate-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2237
---

> **L6 contract marker**: issue #2237 工程④ (移動) の前に、V-model の root 解決を移動前と移動後の両方の配置で正しく動かす契約である。`src/shared/design-root.ts` の候補列と、harness 分岐の判定と、path の正規化を定める。oracle (CANDIDATE-U-VROOT-001〜) は `docs/test-design/harness/L7-vmodel-root-dual-candidate-test-design.md` が固定する。実装は本書の凍結後に別 PR で行う (設計の PR と code の PR を分ける)。

# V-model root の新旧両配置対応 — 関数設計 (issue #2237)

## 1. 目的と範囲

工程④の移動表 (`docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r2.json` と、それを `base_commit` で作り直した 327 行の表) は、`docs/design/harness` と `docs/test-design/harness` を dir としては持たない。中身を 1 件ずつ `dev/docs/design/harness/...` と `dev/docs/test-design/harness/...` へ移す。このため codemod は、器の dir を指す root の文字列 (`"docs/design/harness"` など) を書き換えない。

移動後も旧 root は消えない。移動表で移らない file が残るためである (実測: `docs/design/harness` に `L10-ux/visual-design.md` の 1 件、`docs/test-design/harness` に 2 件)。現在の `resolveVModelRoots` は旧 root の実在だけで root を選ぶ。移動後は、ほぼ空の旧 root を選んで読む。検査は失敗せずに対象 0 件で通り、保護と分類が黙って無効になる。

移動の PR に手編集の commit を足すことはできない。#2238 の検証器は、最終 HEAD の tree 全体を機械生成の tree と比べるためである。そこで本書は、移動の前に root 解決を新旧両配置に対応させる。移動 PR では root 解決の code を書き換えない。

対象外:

- consumer へ配る path と file 名の決定。catalog の `authoring_source_path` を consumer の配置へ写す規則 (`resolveAuthoringSourcePath`) は本書で変えない。移動後に層番号が変わる test-design (L8→L9、L9→L10、L10→L11) を consumer にどう出すかは、別の決定とする。
- 器の root を直接読むほかの loader (`docs/governance`、`docs/templates/{github,prompts,vmodel}` など)。これらは本書と同じ「新 root 優先、旧 root へ fallback」の型で、別の契約として扱う。
- 移動後に旧 root の候補を外す片付け。移動の後の別 PR で行う。

## 2. 候補列 (決定 1)

`src/shared/design-root.ts` の候補列を次の順にする。最初に実在した root を採る規則 (`firstExistingRoot`) は変えない。

| 種類 | 候補 (先頭から順に試す) |
| --- | --- |
| design | `dev/docs/design/harness` → `docs/design/harness` → `docs/design` |
| test-design | `dev/docs/test-design/harness` → `docs/test-design/harness` → `docs/test-design` |

- 移動前の source repo には `dev/docs/...` が無いので、結果は現在と同じ `docs/design/harness` と `docs/test-design/harness` になる。
- 移動後の source repo では `dev/docs/...` が実在する。旧 root に file が残っていても、新 root が選ばれる。
- consumer の repo は `dev/docs/design/harness` を持たないので、結果は現在と同じ `docs/design` と `docs/test-design` になる。
- 新 root を旧 root より先に置く。逆の順では、移動後に旧 root の残り file だけを読む (§1 の問題が残る)。
- 候補列の正本は本関数 1 か所とする。呼び出し側に root の文字列を書き足さない。

## 3. harness 分岐の判定 (決定 2)

現在、harness 分岐は `resolveDesignRoot(repoRoot) === "docs/design/harness"` という文字列の一致で決めている (`src/gate/static.ts:318`、`:340`、`src/lint/g1-trace.ts:165`、`src/lint/g3-trace.ts:255`)。新 root が選ばれると、この一致は偽になり、harness 自身が consumer 分岐で検査される。

- `src/shared/design-root.ts` に述語 `isHarnessDesignRoot(designRoot: string): boolean` を足す。`dev/docs/design/harness` と `docs/design/harness` のときだけ真を返す。
- 上の 4 か所の文字列一致を、この述語に置き換える。移動前は `docs/design/harness` だけが現れるので、分岐の結果は変わらない。
- 分岐の規則 (root の layout だけで決め、文書の中身・PLAN の有無・profile では決めない) は `consumer-trace-gates.md` §3 のままとする。変わるのは判定の書き方だけである。

## 4. path の正規化 (決定 3)

`canonicalizeVModelPath(path)` は、harness の path を consumer の形 (`docs/design/...`、`docs/test-design/...`) へ正規化する。現在は `docs/(design|test-design)/harness` だけを外す。

- 先頭の `dev/` を任意として受け付ける。`dev/docs/design/harness/L1-x/y.md` は `docs/design/L1-x/y.md` になる。
- 旧 root の path と consumer の path の結果は変えない。
- `dev/` の後が `docs/(design|test-design)/harness` でない path は変えない (例: `dev/docs/governance/...`)。

## 5. 実 repo の非空保証 (決定 4)

root の候補を足しても、選ばれた root が空なら検査は 0 件で通る。これを防ぐため、実 repo を読む test を 1 本置く。

- `resolveVModelRoots(repoRoot)` が返す 2 つの root について、directory が実在し、配下 (再帰) の `.md` が下限以上あることを確かめる。
- 下限は design・test-design とも 150 件とする (実測: 2026-12-17 の `origin/main` で、design 208 件、test-design 207 件の `.md`。移動後の新 root は design 207 件)。下限を超えて減らす変更は、この test の改訂を伴う。
- root の文字列を test に書かない。解決した root を読むので、同じ test が移動の前後で通る。移動後に旧 root (残り 1〜2 件) を選んだ場合は、この test が失敗する。

## 6. 不変条件

- 移動前の source repo と consumer の repo で、`resolveVModelRoots`・`resolveDesignRoot`・harness 分岐・`canonicalizeVModelPath` の結果は変わらない。
- 候補列と harness root の集合の正本は `src/shared/design-root.ts` だけである。
- 新しい設定ファイル・環境変数・移動表の読み取りを足さない。

## 7. 関数の契約 (DbC)

| 関数 | signature | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- | --- |
| root の選択 | `selectVModelRoots(exists: (path: string) => boolean) => VModelRoots` | `exists` は副作用を持たない | design と test-design のそれぞれで、§2 の候補を先頭から試し、最初に `exists` が真の候補を返す。どれも無ければ最後の候補 (consumer root) を返す | 候補列は §2 の 3 件ずつで、新 harness root が先頭 | CANDIDATE-U-VROOT-001、CANDIDATE-U-VROOT-005 |
| harness 分岐 | `isHarnessDesignRoot(designRoot: string) => boolean` | `designRoot` は `selectVModelRoots` の結果 | `dev/docs/design/harness` と `docs/design/harness` のときだけ真 | 前方一致で判定しない | CANDIDATE-U-VROOT-002 |
| 正規化 | `canonicalizeVModelPath(path: string) => string` | なし | 先頭の任意の `dev/` と `docs/(design\|test-design)/harness` を外して consumer の形にする。区切りの `\` を `/` にする | それ以外の path は区切りの正規化だけ | CANDIDATE-U-VROOT-003 |
| 非空保証 | `resolveVModelRoots(repoRoot: string) => VModelRoots` | `repoRoot` は実 repo の snapshot root | 返った root は実在し、配下の `.md` が 150 件以上 | test に root の文字列を書かない | CANDIDATE-U-VROOT-004 |
