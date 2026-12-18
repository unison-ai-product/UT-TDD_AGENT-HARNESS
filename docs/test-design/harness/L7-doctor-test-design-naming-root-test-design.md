---
title: "doctor test-design-naming root wiring test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
owner: PM
pair_artifact: docs/design/harness/L6-function-design/doctor-test-design-naming-root.md
status: draft
updated: 2026-12-18
issue: 2843
---

# doctor `test-design-naming` root 配線のテスト設計 (Issue #2843)

## 1. 位置付け

対の L6 は `docs/design/harness/L6-function-design/doctor-test-design-naming-root.md`。#2807 の `test-design-naming` 命名・coverage oracle は変更せず、doctor check が旧/目標配置で正しい二つの入力 (test-design root と registry) を同じ base root から読むことを検証する。本書は oracle の正本で、`CANDIDATE-U-TDNROOT-001`〜`012` は未昇格であり、実装や Green を意味しない。

## 2. 欠陥との対応

| 欠陥 | oracle |
| --- | --- |
| target tree で cwd root のまま 0 件、または root registry と dev docs を混ぜる | 001〜005 |
| pair片側の欠落や新旧混在から暗黙 fallback する | 003〜007 |
| 通常件数を固定して将来の docs 追加・退役を拒否する | 008 |
| T0の欠落/余剰件数またはpath集合差を見逃す | 009〜012 |

## 3. Fixtures

使い捨て repo fixture に同じ正常名・metadata の doc bytes と registry bytes を配置する。既存の配置判定 `resolveVModelRoots` を観測し、別に marker filesystem を制御して partial / mixed layout を作る。実 repo の全件数を fixture の期待値にコピーしない。

| fixture | 内容 |
| --- | --- |
| `legacy-pair-ok` | `<root>/docs/test-design/harness/` と `<root>/docs/process/vmodel-layer-registry.yaml` のみ存在。複数の正常 doc を含む |
| `target-pair-ok` | `<root>/dev/docs/test-design/harness/` と `<root>/dev/docs/process/vmodel-layer-registry.yaml` のみ存在。各 doc bytes は legacy fixture と同一 |
| `legacy-docs-no-registry` / `legacy-registry-no-docs` | 旧 pair の必須要素をそれぞれ一方だけ欠く |
| `target-docs-no-registry` / `target-registry-no-docs` | 目標 pair の必須要素をそれぞれ一方だけ欠く |
| `mixed-both-pairs` | 旧と target の両 pair が存在し、双方に正常 doc と registry がある |
| `legacy-plus-target-partial` | 旧 pair が完全な状態で、target 側に test-design root または registry の片 marker のみ足す |
| `target-empty-docs` | target pair は揃うが test-design directory は空 |
| `migration-t0` | 承認済み T0 source path multiset と凍結 move table を fixture 入力として与え、mapped expected target multiset と checked 件数を独立導出する |

## 4. Oracle

| ID | 入力 / mutation | 期待 | 反例 |
| --- | --- | --- | --- |
| `CANDIDATE-U-TDNROOT-001` | `legacy-pair-ok` を既存 doctor check `test-design-naming` に渡す | 配置 resolver は旧 root を選び、`loadTestDesignDocs` と `loadTestDesignLayerSets` の双方に `<root>` が渡る。結果は旧配置の既存 analyzer と一致して `ok:true`。通常実行に件数定数を要求しない | docs は root から読むが registry は別経路、または既存 check の挙動を変える |
| `CANDIDATE-U-TDNROOT-002` | `target-pair-ok` を同じ check に渡す | resolver の target candidate と両 marker が一致し、両 loader に `<root>/dev` を渡す。`checked>0`、registry は target root の bytes、`ok:true` | `repoRoot` のまま読む、docsだけdev/にする、root registryへ戻る |
| `CANDIDATE-U-TDNROOT-003` | `mixed-both-pairs`。resolver が dev 側を優先する場合も実行 | `ok:false`。ambiguous/mixed root violation。どちらの pair からも読み合わせず、fallback しない | first-existing candidate を選ぶことで一方の完全pairを黙って通す |
| `CANDIDATE-U-TDNROOT-004` | `legacy-plus-target-partial` の partial marker を各側 (target docsのみ / target registryのみ) で実行 | どちらも `ok:false`。旧 pair への fallback を拒否 | partial target を無視し旧 pair で pass |
| `CANDIDATE-U-TDNROOT-005` | `legacy-docs-no-registry`、`legacy-registry-no-docs`、`target-docs-no-registry`、`target-registry-no-docs` を各々実行 | 全て `ok:false`。pair-incomplete か既存 root/registry unreadable の違反を返す | 片側欠落を他段階 root から補い pass |
| `CANDIDATE-U-TDNROOT-006` | (a) どちらの pair marker もない空 repo。(b) `target-empty-docs` のように目標 pair は揃うが test-design directory が空 | (a) `ok:false` で root-layout incomplete を識別できる violation。(b) `ok:false` で `tdn.zero_targets`。どちらも resolver fallback で pass しない | 空・未配置を成功扱いする |
| `CANDIDATE-U-TDNROOT-007` | 一意な target pair だが registry YAML 不正、または target root の file 読込不能 | `ok:false`。既存 `tdn.registry_unreadable` / root failure が出て旧 root へ移らない | target registry error 後に root registry を読む |
| `CANDIDATE-U-TDNROOT-008` | 同じ一意 root に正常 doc を1件追加、その後1件退役し通常 mode で各実行 | 両実行で actual `checked` が実列挙から1ずつ変わり、他違反が無ければ pass。通常 mode は絶対件数を固定しない | 216等の測定値を固定して doc 追加/退役を拒否 |
| `CANDIDATE-U-TDNROOT-009` | `migration-t0` 正常形。`expectedChecked` は承認T0の source docs を凍結表で写し、既存命名 allowlist を適用して独立計算 | analyzer の `checked` と `expectedChecked` が一致し `ok:true`。同一受入で④-B独立 path multiset check も pass する | expected count を現在の target scan から作り、欠落を自己承認する |
| `CANDIDATE-U-TDNROOT-010` | `migration-t0` target から正規名 doc を1つ欠落、または正規名 doc を1つ余分に追加 | 欠落・余分とも `tdn.count_mismatch` で受入失敗。④-B側も exact multiset 差分を報告 | count mismatch を無視、または期待値をtarget現物から再計算 |
| `CANDIDATE-U-TDNROOT-011` | `migration-t0` の target 正常 doc 1件を、同じ層・同じ規約の別 filename の正常 doc 1件で置換し、`checked` 数を維持 | count check 単独は通り得るが④-B path multisetは missing+extra の不一致で失敗し、④-C/D全体は不合格 | 件数一致だけで置換を受け入れる / path 集合比較を省く |
| `CANDIDATE-U-TDNROOT-012` | `migration-t0` で (a) expected/actual が空、(b) move table が2 sourceを同一targetへ写す、(c) actual traversal に同一path entryを重複注入、(d) expected target 1件を欠落して別path 1件を加える | (a) zero-target fail。 (b)(c) multiset duplicate を検出し fail。 (d) count が一致しても④-B exact multiset の missing+extra で fail。件数照合と④-B照合の両方が受入条件 | 空をpass / `Set` 化で重複を消す / 同数置換を件数だけでpass |

## 5. 範囲と実行

- 001〜008 は resolver / check の root wiring と ordinary behavior を扱う。009〜012 は④-C/D の受入契約と④-B独立照合とのANDを扱う。
- T0 は承認された受入入力だけを使う。移動表・期待 path 多重集合の生成器をこのテスト設計で重複実装しない。
- ④-Bが未実行または失敗なら④-C/Dのroot wiring check が pass でも受入成功にしない。
- test-design-naming以外の doctor check が引き続き `deps.repoRoot` を受け取ることを wiring regression として観測する。
