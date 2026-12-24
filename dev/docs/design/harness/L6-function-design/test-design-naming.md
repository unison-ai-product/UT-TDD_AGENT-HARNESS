---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_test_design_naming
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-test-design-naming-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-18
issue: 2807
---

> **L6 contract marker**: `analyzeTestDesignNaming(docs, layers, options) => TestDesignNamingResult` (test-design 文書の file 名・置き場の層 directory・frontmatter `executed_at_layer` を、層 registry から導いた許可層とcoverage必須層に突き合わせる純関数。`src/lint/test-design-naming.ts` に置く) と、`loadTestDesignDocs(repoRoot)`・`testDesignLayerSets(registry)` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `docs` は列挙した文書の配列、`layers` は registry から導いた許可層・coverage必須層の集合で、どちらも書き換えない。post: 違反は文字列の配列で返し、例外を投げない。invariant: 層一覧を本 file に固定で持たず、対象集合が空・不足のときは成功にしない (fail-close)。oracle は `dev/docs/test-design/harness/L7-unit/L7-test-design-naming-test-design.md` の `CANDIDATE-U-TDNV4-001`〜`014` が固定する (未昇格の候補 ID)。

# test-design 命名検査 (`test-design-naming`) の再編対応 — 関数設計 (Issue #2807、親 #2323)

## 1. 目的と位置付け

doctor の `test-design-naming` は、test-design 文書が右腕層の命名標準 (`L<右腕層>-<kebab>-test-design.md`、frontmatter `executed_at_layer` が file 名の層と一致) を守ることを検査する。再編 (工程 ④) の前後でこの検査が機能し続けるため、main 1dec5c11d で次の 2 つの欠陥を実測した。

1. **対象 0 件でも成功する**: 列挙が `docs/test-design/harness/` 直下だけなので、文書を層別の子 directory (`L7-unit/` など) へ移すと `checked=0` のまま `ok=true` になる (210 件 → 0 件)。旧 directory が無いときは別経路の ENOENT で落ちる。
2. **L11 を拒否する**: 許可層が固定で `L6・L7・L8・L9・L10・L12・L14` に限られ、移動表 (r2) の `L11-ux/L11-ux-validation-test-design.md` が、frontmatter を直しても違反になる。

本書は上位の `repository-placement.md` (L4、§4.1 と矛盾 9) が決めた「旧配置と目標配置を区別する」「対象 0 件は成功にしない」を、関数の契約にする。上位の凍結を変えない。

## 2. 既存との関係 (正本を増やさない)

| 既存 | 本書との関係 |
| --- | --- |
| `dev/docs/process/vmodel-layer-registry.yaml` (`vmodel-layer-registry.md`、#2338) | **許可層の正本**。本書は層の一覧を複製せず、ここから導く。読むのはこの 1 file だけ |
| `vmodel-pair-freeze.md` §3 | 命名標準の初出。本書が旧配置の規則を保ったまま目標配置へ拡張する。pair-freeze の検査 (`pair-freeze` check) とは重ならない |
| `restructure-codemod.md` §9 検査 3・4 | 移動前後の `checked` 件数と違反集合 D の照合は codemod の検査が持つ。本書は検査が単独で fail-close であることだけを保証する |

## 3. 許可層の導出 (registry から)

`testDesignLayerSets(registry)` は registry の `layers` と `retired_layers` から旧配置・目標配置の許可層と目標配置のcoverage必須層を導く。固定の層番号の一覧は持たない。

- **目標配置の許可層** = registry の `layers[].layer` から、test-design を持たない層 (`NON_TEST_DESIGN_LAYERS`、現時点は L13 のみ。gate の証跡の設計であり test-design ではない) を除いた集合。現 registry では L7・L8・L9・L10・L11・L12・L14。L8 は FR-066 の as-built 仕様書作成層で、TPR-038 が `L8-as-built/` を移動元なしの有効な置き場として定めるため許可する。この命名検査は as-built 仕様や discrepancy の内容を判定しない。L8 directory 内 Markdown の file 名・層 metadata は §4・§5 のとおり検査する。
- **旧配置の許可層** = registry の `layers[].v31_layers` の和集合から、`retired_layers[].v31_layer` (v3.1 の L11 総合レビュー) と `NON_TEST_DESIGN_LAYERS` を除いた集合。現 registry では L7・L8・L9・L10・L12・L14 で、従来の許可層と一致する。旧配置では L11 を許可しない。
- **目標配置のcoverage必須層** = 目標配置の許可層のうち `registry.layers[]` の対応 entry の `v31_layers` が空でない層。現 registry では L7・L9・L10・L11・L12・L14。L8 は新設層 (`v31_layers: []`) で既存 test-design の移動元も無いため、置き場は許可するが文書の stub や最低件数を要求しない。実 registry に対する oracle は、この6層との完全一致と各層を個別に欠落させた場合の拒否を固定する。
- 旧配置のcoverage必須層は、従来どおり旧配置の許可層全てとする。L8 の非必須扱いは、新設層の directory を持つ目標配置だけに適用する。
- `tdn.layer_uncovered:<L>` は coverage必須層だけに対して返す。許可層 (L8 を含む) とcoverage必須層を同じ集合として扱わない。
- registry が読めない・不正なときは、許可層とcoverage必須層を空にして `tdn.registry_unreadable` を返す。固定の既定値へ黙って戻さない。

## 4. 列挙と配置段階

`loadTestDesignDocs(repoRoot)` は `docs/test-design/harness/` を次のように列挙する。directory を 1 つに固定せず、どちらの配置でも同じ関数で読む。

- 直下の `.md` (大文字拡張子を含む) は **旧配置** の文書とする。
- 直下の子 directory のうち名前が `L<n>-<slug>` のものは **目標配置** の層 directory とし、その下の `.md` を再帰的に読む。各文書に directory の層を持たせる。
- `L8-as-built/` の `.md` も例外なく全て列挙する。列挙した各 file には §5 の命名・層・metadata 検査を適用し、標準外の名前は違反にする。これは L8 の任意の test-design 文書を検査する契約であり、as-built discrepancy YAML は `.md` でないため対象文書に含めない。
- 名前が `L<n>-<slug>` でない子 directory が `.md` を含むときは、`tdn.unknown_dir` の違反にする (列挙から黙って落とさない)。
- `docs/test-design/harness/` 自体が無いときは例外にせず、`tdn.root_missing` の違反にする。
- 再編後の `repoRoot` は `dev/` で、内部 path は `docs/test-design/harness/<layer-dir>/*.md` のまま (`dev/dev/` を作らない)。

## 5. 検査と違反

`analyzeTestDesignNaming` は、文書ごとに次を検査し、違反を全て集める。明示許可 2 件 (`README.md`・`proposal-document-coverage-routing.md`) は従来どおり旧配置直下でのみ対象外で、`checked` に数えない。`L8-as-built/` ではこの allowlist を適用せず、`.md` 全件を `checked` に数え、非標準名を違反にする。

| 違反 | 条件 |
| --- | --- |
| 既存の 3 種 (命名標準外・層が許可集合に無い・`executed_at_layer` 不一致) | 従来の文言と判定を保つ。許可集合だけを §3 の配置段階別の集合に替える |
| `tdn.dir_layer_mismatch` | 目標配置の文書で、directory の層・file 名の層・`executed_at_layer` の 3 つが 1 つでも食い違う (L10 の file を `L11-ux/` に置く、L11 の file を別の層 directory に置く、metadata 欠落を含む) |
| `tdn.zero_targets` | `checked` が 0 件。空の directory・誤った `repoRoot`・子 directory を読み落とした列挙で成功にしない |
| `tdn.layer_uncovered:<L>` | 配置段階のcoverage必須層のうち、対象の文書が 1 件も無い層がある。coverage必須層は §3 のとおり許可層と `v31_layers` の両方から導くため、directory の列挙とは独立に「既存対応を持つ層ごとの最低 1 件」を求められる。L8 は許可されるが新設層のため必須 coverage ではない |
| `tdn.count_mismatch` | 呼び出し側が `options.expectedChecked` を渡したとき、`checked` がそれと一致しない (移動表と `base_commit` から導いた件数との照合に使う。件数だけの一致を合格にはしない) |
| `tdn.registry_unreadable` / `tdn.root_missing` / `tdn.unknown_dir` | §3、§4 のとおり |

未知の層 (許可集合に無い層番号。例 L99) は、既存の「層が許可集合に無い」違反で拒否する。

## 6. doctor での報告

`checkTestDesignNaming(repoRoot)` (`src/doctor/plan-governance.ts`) は、loader と registry の読み込みが失敗したときも `ok: false` と違反の 1 行で報告し、pass を既定にしない。成功時は `test-design-naming - OK (checked=<n>, ...)` の形を保つ。

## 7. 範囲外

- L13 の test-design の置き場 (本改訂の対象外で従来どおり)。G11・G13 の process evidence と as-built discrepancy YAML の内容検証は対象外。本検査は YAML discrepancy の意味を扱わないが、`L8-as-built/` の Markdown は §4・§5 のとおり全て列挙・命名検査する。
- 移動の commit で出る違反の集合 D の導出と完全一致の照合 (`restructure-codemod.md` §9 検査 4 が持つ)。

## 8. 関数契約 (DbC)

| Function | pre | post | invariant | oracle |
|---|---|---|---|---|
| `testDesignLayerSets(registry)` | `registry` は YAML の parse 結果 (未検証) | `{ legacy, target, targetCoverage }`。`target` は許可層、`targetCoverage` は `v31_layers` が空でない許可層。読めない registry は各集合を空にする | 層の一覧を複製せず、入力を書き換えない | 003、004、010、013 |
| `loadTestDesignDocs(repoRoot)` | `repoRoot` が repo のルート (再編後は `dev/`) | 旧配置・目標配置の文書を配置段階つきで返す。root 欠落・未知の directory は違反の情報として返す | 例外を投げず、旧配置の列挙結果は従来と同一 | 001、002、009 |
| `analyzeTestDesignNaming(docs, layers, options)` | §3 の `layers` は許可層とcoverage必須層を含む | `{ ok, checked, violations }`。`ok` は違反が 0 件のときだけ true | 対象 0 件・coverage必須層の欠け・件数不一致を成功にしない。許可されるL8文書が無くてもL8 coverage欠落にせず、L8 directory の Markdown は allowlist 例外なしで検査する | 001〜009、011〜014 |

## 9. oracle

oracle は `dev/docs/test-design/harness/L7-unit/L7-test-design-naming-test-design.md` の `CANDIDATE-U-TDNV4-001`〜`014` が正本である。既存の `U-TDNAME-001`〜`005` は、許可層の入力方法以外は変えない。
