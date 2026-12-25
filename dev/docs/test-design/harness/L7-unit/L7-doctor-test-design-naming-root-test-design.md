---
title: "doctor test-design-naming root wiring test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/doctor-test-design-naming-root.md
status: confirmed
updated: 2026-12-18
issue: 2843
---

# doctor `test-design-naming` root 配線のテスト設計 (Issue #2843)

## 1. 位置付け

対の L6 は `dev/docs/design/harness/L6-function-design/doctor-test-design-naming-root.md`。#2807 の `test-design-naming` 命名・coverage oracle は変更せず、doctor check が旧/目標配置で正しい二つの入力 (test-design root と registry) を同じ base root から読むことを検証する。本書は oracle の正本で、`CANDIDATE-U-TDNROOT-001`〜`019` は未昇格であり、実装や Green を意味しない。target 配置の成功例は、#2412/#2844 の TPR-079 が本番 placement rows と凍結 move table に反映され、旧 `dev/docs/process/` の TRN-016 が退役した後だけ有効とする。それまでは target fixtures は未準備であり、pass期待を適用しない。

## 2. 欠陥との対応

| 欠陥 | oracle |
| --- | --- |
| target tree で cwd root のまま 0 件、または root registry と dev docs を混ぜる | 001〜005 |
| pair片側の欠落や新旧混在から暗黙 fallback する | 003〜007、017 |
| 移行後に旧 root のTRN残留を旧配置と誤判定する、または未許可残留を通す | 013〜018 |
| 通常件数を固定して将来の docs 追加・退役を拒否する | 008 |
| T0の欠落/余剰件数またはpath多重集合差を見逃す | 009〜012、019 |

## 3. Fixtures

使い捨て repo fixture に同じ正常名・metadata の doc bytes と registry bytes を配置する。既存の配置判定 `resolveVModelRoots` を観測し、別に marker filesystem を制御して partial / mixed layout を作る。実 repo の全件数を fixture の期待値にコピーしない。

| fixture | 内容 |
| --- | --- |
| `legacy-pair-ok` | `<root>/docs/test-design/harness/` と `<root>` 基準の `docs` 配下の `process/vmodel-layer-registry.yaml` のみ存在。複数の正常 doc を含む |
| `target-pair-ok` | TPR-079実装後のtarget registry pathと `<root>/dev/docs/test-design/harness/` のみ存在。現行proposal pathは `<root>` 基準の `dev/docs` 配下の `process/vmodel-layer-registry.yaml`。各 doc bytes は legacy fixture と同一 |
| `legacy-docs-no-registry` / `legacy-registry-no-docs` | 旧 pair の必須要素をそれぞれ一方だけ欠く |
| `target-docs-no-registry` / `target-registry-no-docs` | 目標 pair の必須要素をそれぞれ一方だけ欠く |
| `mixed-both-pairs` | 旧と target の両 pair が存在し、双方に正常 doc と registry がある |
| `legacy-plus-target-partial` | 旧 pair が完全な状態で、target 側に test-design root または registry の片 marker のみ足す |
| `target-empty-docs` | target pair は揃うが test-design directory は空 |
| `target-only` | target pair は揃い、旧 registry と旧 test-design root は無い |
| `target-with-trn-residuals` | target pair は揃い、旧 registry は無い。旧 logical root に `TRN-013` `docs/test-design/harness/proposal-document-coverage-routing.md` と `TRN-014` `docs/test-design/harness/resource-kernel-fixture-manifest.yaml` のみ置く |
| `migration-t0` | 承認済み T0 source path multiset と凍結 move table を fixture 入力として与え、mapped expected target multiset、checked 件数、旧rootに必要なTRN残留集合を独立導出する。TPR-079/TRN-016前提を満たさないfixtureはtarget成功例にしない |

## 4. Oracle

| ID | 入力 / mutation | 期待 | 反例 |
| --- | --- | --- | --- |
| `CANDIDATE-U-TDNROOT-001` | 現行TRN-016を含むplacement rowsのまま `legacy-pair-ok` を通常doctor check `test-design-naming` に渡す | 配置resolverは旧rootを選び、両loaderに`<root>`が渡る。現行旧配置のanalyzerと一致して `ok:true`。通常実行はT0・凍結move tableを要求せず、固定件数も要求しない | target未準備条件で旧配置を拒否 / T0やmove tableを通常実行に要求 / docsとregistryを別経路で読む |
| `CANDIDATE-U-TDNROOT-002` | `target-pair-ok` を同じ check に渡す | resolver の target candidate と両 marker が一致し、両 loader に `<root>/dev` を渡す。`checked>0`、registry は target root の bytes、`ok:true` | `repoRoot` のまま読む、docsだけdev/にする、root registryへ戻る |
| `CANDIDATE-U-TDNROOT-003` | `mixed-both-pairs`。resolver が dev 側を優先する場合も実行 | `ok:false`。ambiguous/mixed root violation。どちらの pair からも読み合わせず、fallback しない | first-existing candidate を選ぶことで一方の完全pairを黙って通す |
| `CANDIDATE-U-TDNROOT-004` | `legacy-plus-target-partial` の partial marker を各側 (target docsのみ / target registryのみ) で実行 | どちらも `ok:false`。旧 pair への fallback を拒否 | partial target を無視し旧 pair で pass |
| `CANDIDATE-U-TDNROOT-005` | `legacy-docs-no-registry`、`legacy-registry-no-docs`、`target-docs-no-registry`、`target-registry-no-docs` を各々実行 | 全て `ok:false`。pair-incomplete か既存 root/registry unreadable の違反を返す | 片側欠落を他段階 root から補い pass |
| `CANDIDATE-U-TDNROOT-006` | (a) どちらの pair marker もない空 repo。(b) `target-empty-docs` のように目標 pair は揃うが test-design directory が空 | (a) `ok:false` で root-layout incomplete を識別できる violation。(b) `ok:false` で `tdn.zero_targets`。どちらも resolver fallback で pass しない | 空・未配置を成功扱いする |
| `CANDIDATE-U-TDNROOT-007` | 一意な target pair だが registry YAML 不正、または target root の file 読込不能 | `ok:false`。既存 `tdn.registry_unreadable` / root failure が出て旧 root へ移らない | target registry error 後に root registry を読む |
| `CANDIDATE-U-TDNROOT-008` | 同じ一意 root に正常 doc を1件追加、その後1件退役し通常 mode で各実行 | 両実行で actual `checked` が実列挙から1ずつ変わり、他違反が無ければ pass。通常 mode は絶対件数を固定しない | 216等の測定値を固定して doc 追加/退役を拒否 |
| `CANDIDATE-U-TDNROOT-009` | TPR-079有効化後の `migration-t0`。`H_move` と `H_final` を別々に指定。`expectedChecked` は承認T0の source docs を凍結表で写し、既存命名 allowlist を適用して独立計算 | `H_move` ではdoctor findingsがT0由来Dと完全一致する場合のみ§9検査4を通す。`H_final` ではDが空、analyzerの `checked` が `expectedChecked` と一致し `ok:true`。T0由来の旧root TRN残留集合も完全一致し、④-Bは `4C-entry` exact HEADでpassする | `H_move`のDを最終合格扱いにする、またはD/checked/residueをtarget現物から作る |
| `CANDIDATE-U-TDNROOT-010` | TPR-079有効化後の `migration-t0` target から正規名 doc を1つ欠落、または正規名 doc を1つ余分に追加 | 欠落・余分ともdoctor `ok:false` / `tdn.count_mismatch`。別family④-B verifierは束縛されたexact HEADでそれぞれmissing/extra pathとcountを出力してfail | count mismatch を無視、比較器未実装をpass扱い、または期待値をtarget現物から再計算 |
| `CANDIDATE-U-TDNROOT-011` | TPR-079有効化後の `migration-t0` target 正常 doc 1件を同じ層・規約の別 filenameに置換し、`checked`数を維持 | doctor count check単独は通り得る。④-B verifierはexpected/actual path multisetのmissing+extraを出力しfail、全体受入もfail。#2811が未合流の間はこの比較を実行可能と主張せず受入保留 | 件数一致だけで置換を受け入れる / multiset比較の実装がないのにpassを報告 |
| `CANDIDATE-U-TDNROOT-012` | TPR-079有効化後の `migration-t0` で (a) expected/actual が空、(b) move table が2 sourceを同一targetへ写す、(c) actual traversal に同一path entryを重複注入、(d) expected target 1件を欠落して別path 1件を加える | (a) doctor zero-target fail。(b)(c)④-B verifierはpath count>1のduplicateを出してfail。(d)総数一致でもmissing+extraでfail。Set化禁止。checker未実装中は④-B通過を捏造しない | 空をpass / duplicateをSet化で消す / 同数置換を件数だけでpass |
| `CANDIDATE-U-TDNROOT-013` | TPR-079有効化後の `target-with-trn-residuals` と、T0にTRN-013/014両pathがある `migration-t0`。旧registryは置かない | target pairを選ぶ。旧root残留は `TRANSITIONAL_PLACEMENT_ROWS` の正確な2pathとT0期待集合に一致する。両pathはtarget `checked`・coverage・④-B target multisetから除外され、doctor `ok:true`、#2339 readiness pass | 旧root directoryだけでlegacy扱い / TRN残留をtarget文書に混入 |
| `CANDIDATE-U-TDNROOT-014` | (a) TPR-079有効化後の `target-only` とT0期待残留が空。(b) 同じtarget-only treeでT0はTRN-013/014両pathを必要とする | (a) 旧root残留0と期待集合0が一致しtargetを選択。(b) root resolverはtarget pairを選べるが、#2339 readinessが必要な両残留の欠落を `old_prefix_transitional_mismatch` 相当で拒否 | root directoryが無いことを常に完全受入とみなし必要残留欠落を見逃す |
| `CANDIDATE-U-TDNROOT-015` | `target-with-trn-residuals` から (a) TRN-013またはTRN-014の一方を除く、(b) T0期待2pathのまま両方を除く | どちらも target pair 自体は選択候補だが、#2339の条件4で期待TRN集合との不足が識別され受入fail。空directoryも欠落を相殺しない | 実TRNの不足を黙認 / 旧root不在を残留集合一致とみなす |
| `CANDIDATE-U-TDNROOT-016` | TPR-079有効化後、target pairに加え旧rootへ (a) `proposal-document-coverage-routing-copy.md` (b) `resource-kernel-fixture-manifest-backup.yaml` (c) `retained.md` (d) 正常名の現役 `L7-extra-test-design.md` を各々1つ置く | 各mutationでdoctor自身が `ok:false` と `tdn.root_layout_residual_invalid` を返す。#2339 readinessも拒否する。許可TRNの近似名・unknown file・旧root現役docを通さない | doctorはpassでreadinessだけ失敗 / basename prefix・suffix・wildcardで許可 |
| `CANDIDATE-U-TDNROOT-017` | TPR-079有効化後のtarget pairと実TRN残留に旧 registry `dev/docs/process/vmodel-layer-registry.yaml` を加える。別mutationでTRN-016を現役のままにする | 旧registry混在ではdoctor `ok:false` / `tdn.root_layout_ambiguous`。TRN-016現役ではtarget modeを未準備としてdoctor `ok:false`。いずれもfallbackしない | target registryを選んで旧registry混在または未退役TRN-016を無視 |
| `CANDIDATE-U-TDNROOT-018` | TPR-079有効化後、TRN pathsのfixtureで旧 logical root / registry marker検査をEACCES・I/O errorにする | doctor自身が `ok:false` / `tdn.root_layout_residual_unreadable`。#2339 readinessも未読を空扱いしない | unreadableをENOENTと同じ空としてfallback |
| `CANDIDATE-U-TDNROOT-019` | `H_move` で§9 inspection4用Dを固定し、続いて別exact `H_final` のrename完了treeを検査する。④-Bは `4A-exit` と `4C-entry` を別々のHEADで実行する | `H_move` はdoctor findingsがDと一致した場合だけinspection4を通過し、これは最終greenではない。`H_final` はD空、doctor `ok:true`、expectedCheckedと#2339残留一致が必要。④-B各出力はcheckpoint/HEAD/T0/table digest/expected-tree識別子と一致し、各pathのexpected/actual count、missing/extra/duplicateを含むpassが必要 | `H_move`のDや別HEADの④-B結果を流用 / ④-B比較器未実装を成功扱い / 最終Dが残っても合格 |

## 5. 範囲と実行

- 001〜008 は resolver / check の root wiring と ordinary behavior。009〜012 は件数照合と別familyの④-B verifier、013〜018は#2339残留保護、019はDとexact-headの段階契約を扱う。
- 通常doctorのoracle 001〜008は現行配置定義とroot pair markerだけを使い、T0・凍結move tableに依存しない。T0は再編受入専用の承認入力である。#2811 PR bodyは④-B比較器を別familyに割り当てており未合流。control c7833363717ではdoctor実装をClaude、④-B比較をCodexに割り当てている。実在するcheckerが合流するまで④-Bを実行済みと主張せず、④-A/④-C受入を保留する。実装時はT0、凍結move table+digest、#2238 expected-tree識別子、checkpoint、exact HEADを入力し、target-root再帰列挙のpath multisetをcount付きで出力、expectedとのmissing/extra/duplicateを報告する。これはdoctor本体ではない。
- `H_move` のD照合は§9 inspection4の段階限定判定であり、`H_final` のdoctor `ok:true` / D空 / count+residue / ④-B passとは別ゲート。結果のHEAD束縛を検証し、別head間で流用しない。
- ④-Bが未実行または失敗なら④-C/Dのroot wiring checkがpassでも受入成功にしない。
- test-design-naming以外の doctor check が引き続き `deps.repoRoot` を受け取ることを wiring regression として観測する。
