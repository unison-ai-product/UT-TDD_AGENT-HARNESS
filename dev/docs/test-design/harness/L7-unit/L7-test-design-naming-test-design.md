---
title: "L7 test-design 命名検査の再編対応テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/test-design-naming.md
status: confirmed
updated: 2026-12-18
issue: 2807
---

# test-design 命名検査の再編対応テスト設計 (issue #2807)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/test-design-naming.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない (shared file の直列化規律)。本書が oracle の正本で、`CANDIDATE-U-TDNV4-001`〜`014` を宣言する。これらは候補 ID で、citing test が main に入った後の別の docs PR で正式 ID へ昇格する。ここは実装の Green 確認を意味しない。

## 2. 欠陥との対応

| 欠陥 (main 1dec5c11d の実測) | oracle |
| --- | --- |
| 対象が 210 件から 0 件になっても成功する | 001、002、005、006、009 |
| L11 の正当な名前を拒否する | 003、004、007 |
| L8 を許可しつつ新設層だからとcoverage stubを要求する | 003、005、013 |
| 旧配置の判定を壊さない | 008、012 |

## 3. fixtures

一時 directory に作る使い捨ての repo で、実 repo を対象にしない (012 だけが実 repo を読む)。registry は実 `dev/docs/process/vmodel-layer-registry.yaml` から作った許可層 (`testDesignLayerSets`) を使う。

| fixture | 内容 |
| --- | --- |
| `legacy-ok` | `docs/test-design/harness/` 直下に L7・L8・L9・L10・L12・L14 の文書を 1 件ずつ。`executed_at_layer` は file 名の層と一致 |
| `target-ok` | `docs/test-design/harness/` の下に `L7-unit/`・`L8-as-built/`・`L9-integration/`・`L10-system/`・`L11-ux/`・`L12-acceptance/`・`L14-operational/` の層 directory。各 1 件で、directory・file 名・metadata の層が一致。L8文書は許可されて数えられるが、coverageには必須でない |
| `target-no-asbuilt` | `target-ok` から `L8-as-built/` の文書だけを除き、coverage必須層 L7・L9・L10・L11・L12・L14 は各 1 件残す |
| `target-l8-nonstandard-md` | `L8-as-built/` に有効な標準名の Markdown と `as-built-specification.md` を置く。`discrepancy-register.yaml` も置き、Markdown列挙対象と区別する |

## 4. oracle

以下は契約からの転記であり、実行済み・Green を主張しない。

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `CANDIDATE-U-TDNV4-001` | 文書 0 件 (空の `docs/test-design/harness/`) を解析する | `ok` は false。`tdn.zero_targets` を含む | 対象 0 件を成功にする (210 → 0 の vacuous green) |
| `CANDIDATE-U-TDNV4-002` | `legacy-ok` の文書を全て層別の子 directory (`L7-unit/` など) へ移し、直下を空にして loader で読む | 目標配置の文書として 6 件以上を列挙し、`checked` は 0 でない。子 directory を読み落とさない | 直下しか列挙せず `checked=0` で成功する |
| `CANDIDATE-U-TDNV4-003` | 目標配置の許可層の導出 (実 registry) | L7・L8・L9・L10・L11・L12・L14 を含み、L13 を含まない。L8 は許可層 | 許可層を固定の一覧で持つ / L11 を落とす / TPR-038 のL8置き場を許可しない |
| `CANDIDATE-U-TDNV4-004` | `L11-ux/L11-ux-validation-test-design.md` (`executed_at_layer: L11`) を含む `target-ok` | 違反 0 件で `ok` は true | L11 を右腕層でないとして拒否する |
| `CANDIDATE-U-TDNV4-005` | `target-ok` から `L11-ux/` の文書だけを除く | `tdn.layer_uncovered:L11` を含み `ok` は false | coverage必須層ごとの最低 1 件を見ず、1 層の欠落を黙って許す |
| `CANDIDATE-U-TDNV4-006` | (a) `options.expectedChecked` を実際の件数と同じ値で渡す。(b) 1 少ない・1 多い値を渡す | (a) 違反 0 件。(b) `tdn.count_mismatch` を含む | 期待件数を無視する / 件数が違っても通す |
| `CANDIDATE-U-TDNV4-007` | 目標配置で、(a) file 名 L10・metadata L10 の文書を `L11-ux/` に置く。(b) file 名 L11 の文書を `L10-system/` に置く。(c) `L11-ux/` の文書の `executed_at_layer` が欠落 | いずれも `tdn.dir_layer_mismatch` を含む | directory の層を見ず、file 名と metadata だけで通す |
| `CANDIDATE-U-TDNV4-008` | `legacy-ok` に L11 の file 名の文書 (`executed_at_layer: L11`) を足す | 層が許可集合に無い違反を含み `ok` は false。他の 6 件は違反にならない | 旧配置でも L11 を一律に許可する |
| `CANDIDATE-U-TDNV4-009` | (a) `docs/test-design/harness/` が無い repo。(b) 名前が `L<n>-<slug>` でない子 directory (`misc/`) が `.md` を含む repo | (a) 例外を投げず `tdn.root_missing`。(b) `tdn.unknown_dir` | 欠落で別経路の例外になる / 未知の directory を黙って無視する |
| `CANDIDATE-U-TDNV4-010` | registry が読めない・不正な repo で doctor check `test-design-naming` を実行する | `ok: false` で `tdn.registry_unreadable`。固定の層一覧へ戻って pass しない | 読めないのに既定値で成功する |
| `CANDIDATE-U-TDNV4-011` | 目標配置で、(a) 許可層に無い `L99-x-test-design.md` を `L99-x/` に置く。(b) 許可層に無い名前を旧配置に置く | どちらも拒否される (層が許可集合に無い) | 未知の層を directory 名に合わせて通す |
| `CANDIDATE-U-TDNV4-012` | 実 repo (旧配置) を `repoRoot` に取る | `ok` は true、`checked` は 0 でなく、旧配置の許可層の全てが 1 件以上。従来の判定・文言と同一 | 旧配置の件数・判定を変える |
| `CANDIDATE-U-TDNV4-013` | 実 registry から `testDesignLayerSets(registry)` を導出し `target-ok` を解析する。さらに L7・L9・L10・L11・L12・L14 を1層ずつ個別に空にした6入力を解析する | target許可層は L7・L8・L9・L10・L11・L12・L14 と完全一致し、L13 を含まない。targetCoverage は L7・L9・L10・L11・L12・L14 と完全一致し、L8・L13 を含まない。各個別欠落入力は対応する `tdn.layer_uncovered:<L>` を返して `ok: false`。L8文書ありは受理・checkedに計上し、L8なしでも6必須層が揃えば `ok: true` | targetCoverageの必須層の欠落・余分・L8混入、または6層のいずれかを個別欠落させても通す / TPR-038に無いL8 stubを強制する |
| `CANDIDATE-U-TDNV4-014` | `target-l8-nonstandard-md` を loader と analyzer に渡す。`L8-as-built/` に標準名の Markdown、非標準名 `as-built-specification.md`、および `discrepancy-register.yaml` を置く | loader は両方の `.md` を列挙し、標準名は通常検査し、非標準名は命名標準違反にする。両 Markdown は `checked` 対象。YAML discrepancy は `.md` 列挙にも `checked` にも含めない | L8の Markdown を全件列挙しない / 非標準名を黙認する / YAML discrepancy を test-design 文書として扱う |

## 5. 範囲と実行

- 001、003〜008、011、013 は純関数の fixture テスト。013 は実 registry を使い、targetCoverage 完全一致と必須6層それぞれの欠落負例を含む。002、009、010、014 は一時 directory の repo を読む。012 は実 file を読む。
- 実行環境による分岐 (`skipIf` など) は置かない。
- Red の段階で `it.fails` にしたとき、反例の実装が緑になってはならない。
- 移動表と `base_commit` から導く違反集合 D の照合は `restructure-codemod` の検査 4 の範囲で、本書は持たない。
