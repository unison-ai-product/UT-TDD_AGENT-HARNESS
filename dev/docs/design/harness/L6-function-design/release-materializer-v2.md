---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_release_materializer_v2
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-release-materializer-v2-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
issue: 1897
next_pair_freeze: L7
---

# Release materializer v2 契約 (Issue #1897)

## 1. 目的と範囲

本 pair は、consumer の release 集合から hosted workflow の二つの exact path を除く、新しい release materializer version を定める。この pair では実装と採用を行わない。後続の実装・採用 slice が認可するまで、現行かつ default の materializer は version `"1"` のままとする。Pack C1 の同期は独立した authoring 操作であり、正本 workflow template が用意された時点で、tracked template の bytes を Pack workflow の配置先へ変更せずコピーする。

動作を選ぶのは release record に保存された `materializerVersion` だけである。release manifest schema の version は別のフィールドであり、materializer の動作選択には使わない。

## 2. version ごとの replay 契約

| 保存された `materializerVersion` | replay 契約 |
| --- | --- |
| `"1"` | 既存 PF-2/PF-3 と C2 の動作を完全に維持する。履歴上の source entries、v1 clean distribution plan、transform、順序、byte framing を従来どおり解決する。既存 plan が Pack workflow destination を既に対象外にしている場合は、その v1 の暗黙の除外を維持する。合成 legacy input と既存の `artifactSetDigest` も対象であり、現在公開済みの Pack record に範囲を限定しない。 |
| `"2"` | §3 の exact two-path projection を適用してから consumer C2 artifacts、artifact inventory、`artifactSetDigest`、release identity、tar/gzip、attestation、consumer replay を導出する。 |
| その他の値 | unavailable/unsupported として拒否する。coerce せず、path や manifest shape から推測せず、v1 replay に retry/fallback しない。 |

どの version でも replay は決定的である。既存の manifest parse と全 equality check を維持する。保存 version が期待する materialized set を選択し、保存された release identity と各 digest、順序付き `artifacts[]`、inventory rows、tar contents、attestation paths と bytes が全て一致しなければ拒否する。subset、件数だけ、digest だけ、自己申告値だけの照合へ弱めない。

v1 の artifact-set framing と結果の digest は不変である。v2 は異なる選択集合を持ち、その集合から既存の canonical framing と厳密な検査を使って値を導出する。v2 の除外を v1 へ遡及適用せず、v1 record を書き換えず、v2 の規則で v1 digest を再計算しない。

## 3. v2 の exact projection

| 役割 | Exact path |
| --- | --- |
| 正本 source template | `product/parts/templates/github/common/pack-release-acceptance.yml` |
| Pack workflow の配置先 | `.github/workflows/release-acceptance.yml` |

v2 は、materialized artifact の exact `sourcePath` が正本 source template と一致する場合、または exact `destinationPath` が Pack workflow の配置先と一致する場合に、その artifact を consumer の選択集合から除く。path は完全一致だけで判定する。親 directory、basename、prefix、類似 workflow、隣接 template は除外しない。

通常の入力検査を維持し、既存 plan が選んだ候補 artifacts を検証してから v2 projection を適用する。projection は選択済み artifact の path、mode、重複・destination collision、unsupported kind などの既存検査を回避させない。不正な選択候補を除外して正常な結果にする経路を設けない。consumer の最終集合を確定してから C2 inventory/digest と下流の tar/attestation を導出する。残る全 entry には既存の clean distribution plan、検査、transform、sort、digest framing をそのまま適用する。

**hook の互換の入口は配布しない** (Issue #2868): 本体の tree では `scripts/git-hooks/<名前>` と `dev/scripts/git-hooks/<名前>` が同じ配布名になる。入力が `logical-path-roots.md` §4 の「互換の入口の組」を満たすときに限り、旧側の 2 本を配布の plan とコピー元の解決の候補から外し、`dev/scripts/git-hooks/` の実体だけを配る。判定は同じ 1 か所を使う。source path の重複の検査は、外した後の候補ではなく、元の入力の全 entry に対して行う。旧側の 2 本が重複した入力も `invalid_distribution_plan` で止める。転送先が 2 本とも無い入力は、移動前の配置の正規の hook と path だけでは区別できないので、ここでは止めない。移動後の本体で転送先が失われた状態は、出荷の前に、本体の CI が `logical_root_ambiguous` (`logical-path-roots.md` §4) と、入口の実物を使う試験 (CANDIDATE-U-LOGPATH-055) で止める。それ以外の配布名の衝突は、今までどおり `invalid_distribution_plan` で止める。

v1 の通常 plan では、Pack workflow の配置先は既に除外対象である。その行の mode が選択候補には許されない値でも、`materializeReleaseArtifacts` はその mode を検査せずに行を除外する。v1 は入力全体の source-entry 重複検査も従来どおり行う。v2 の projection は、plan による選択と、選択された候補の検査が完了した時点で実行する。配置先が plan で選択される場合は、候補の mode 等を検査し、検査に通過した行を配置先の完全一致で除外する。

Pack の正本 template が tracked tree にそろった時点で、`distribution sync-pack` は明示した mapping を通して正本の bytes を `.github/workflows/release-acceptance.yml` へそのままコピーする。consumer の v2 projection は、既存の resolver が選んだ固定 commit の Git tree を入力とする。Pack C1 から C2 を作る場合は、選択した C1 の committed tree を使う。sync の作業ツリーやコピー計画を release の入力に使わない。

## 4. 互換性の観測事実

control decision [#1078 comment 7366413089](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7366413089) に基づき v2 を新しい materializer version として定義し、v1 の replay 契約は変更しない。確認済みの Pack `main` v2 manifest blob `c3458c97cf5d5d91f496f6c8659170f727e73a1f` には v1 release record が 5 件、artifact row が 5,406 件あり、`sourcePath` / `destinationPath` のいずれにも二つの exact path は存在しない。完全な pinned Pack C1 tree 5 件にも二つの exact path は存在しない。これは観測した record に対する互換性の根拠に限る。合成、過去、将来の v1 input に対する replay 契約を変える根拠にはしない。

## 5. 契約の境界と既存の正本

本 pair は v2 の動作と回帰 oracle を freeze する。`MATERIALIZER_VERSION`、default selection、Pack C1 sync、manifest adoption、release publication、hosted workflow policy、authentication、permissions、provider execution は変更しない。実装と採用は、本 pair を維持し L7 oracle を示す後続 slice が必要である。

v1 の正本は既存 [release-channel-manifest.md](release-channel-manifest.md) の PF-2/PF-3 契約と [pack-c2-manifest.md](pack-c2-manifest.md) の C2 導出契約である。本書は別 version の projection を追加し、v1 契約を改訂しない。

## 6. 関数契約

| Function | Signature | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- | --- |
| PF-2 | `materializeReleaseArtifacts(input, dependencies?) => ReleaseMaterializationResult` | `input` は保存 version と固定 Git tree から読み取った source entries を持つ。 | v1 は既存の結果を返す。v2 は §3 の選択済み entries とその canonical digest を返す。検査で見つかった不正入力と未対応 version は既存の型付き失敗にする。 | 純粋な変換として入力を保ち、固定した bytes・mode・変換・順序から決定的に導出する。 | `CANDIDATE-U-RELMAT2-001`、`CANDIDATE-U-RELMAT2-002`、`CANDIDATE-U-RELMAT2-003`、`CANDIDATE-U-RELMAT2-008`、`CANDIDATE-U-RELMAT2-009` |
| PF-3 | `resolveReleaseArtifacts(input, dependencies) => Promise<ReleaseArtifactResolution>` | `input.release` は保存 version と固定した source commit を含む。 | 固定 Git object を解決し、保存 version を PF-2 に渡して計算済み entries と digest を取得する。 | 既存の全件照合は PF-4 と consumer の検証経路が担当する。PF-3 は版の推測や再試行を行わない。 | `CANDIDATE-U-RELMAT2-004`〜`CANDIDATE-U-RELMAT2-008` |
