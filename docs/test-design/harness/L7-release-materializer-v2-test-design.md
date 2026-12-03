---
title: "L7 release materializer v2 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/release-materializer-v2.md
status: confirmed
updated: 2026-12-03
issue: 1897
---

# Release materializer v2 テスト設計 (Issue #1897)

## 1. 位置付けと実行状況

対になる契約は [release-materializer-v2.md](../../design/harness/L6-function-design/release-materializer-v2.md) である。本書が oracle の正本であり、共有の `L7-unit-test-design.md` や既存 PF-2/PF-3・Pack C2 pair に行を追加しない。以下は全て候補 oracle である。この pair freeze に実装、テスト登録、Red/Green 昇格、v2 採用は含まない。

commit identity が必要な fixture は author/committer と timestamp を固定する。各入力で保存された materializer version と、期待する順序付き path、bytes、canonical digest を独立に記録する。境界ごとの成功 code から集合の一致を推測せず、各境界で同じ選択 rows を観測する。

## 2. Candidate oracle matrix

| Candidate | 入力と単独変異 | 期待する観測 |
| --- | --- | --- |
| `CANDIDATE-U-RELMAT2-001` | exact source template と Pack destination の両方を含む synthetic legacy record を保存 version `"1"` で replay し、実装変更前に固定した v1 の出力または拒否結果と比較する。成功する既存 fixture では stored `artifactSetDigest` も比較する。 | 現行 PF-2/PF-3 の結果が bytes・digest・拒否理由を含めて不変である。v2 projection を適用せず、v1 fallback/rewrite も行わない。v1 の既存 allowlist が destination path を拒否する入力は、従来どおり同じ理由で拒否する。 |
| `CANDIDATE-U-RELMAT2-002` | 他の入力を同じにした v2 fixture を (a) exact source template のみ、(b) exact Pack destination のみ、(c) exact path 両方で実行する。 | それぞれ該当 exact path が consumer 集合から C2 selection、inventory、digest 導出より前に除外される。(c) は両方とも除外される。独立した Pack sync fixture は正本 source bytes を mapping 先へ変更せずコピーする。 |
| `CANDIDATE-U-RELMAT2-003` | 既存 allowlist 上で有効な control として harness-check workflow mapping とその隣接正本 source document (`docs/templates/github/common/pack-harness-check.yml`) を含める。別々の control 変異として、近隣 template 名の decoy と allowlist にない workflow path を加える。 | 有効な harness-check mapping/source は既存 plan のとおり選択される。decoy は既存 allowlist/plan のとおり拒否または非選択となり、新たに許可されない。任意の workflow を許可せず、directory/prefix/basename 単位の除外も追加しない。 |
| `CANDIDATE-U-RELMAT2-004` | exact path 両方と unrelated valid controls を含む v2 fixture を C2 manifest construction、deterministic tar、attestation generation に通し、同じ committed input で再実行する。 | 各境界で同じ順序の選択 rows と bytes を観測する。C2 `artifacts[]`、inventory と artifact-set digests、tar entries、attested paths は全て完全一致し、二つの exact path だけが含まれない。 |
| `CANDIDATE-U-RELMAT2-005` | v2 record の選択 rows が古い場合、または別 projection で保存 digest を計算した場合を与える。別実行では他フィールドを固定し stored row を 1 件変更する。 | strict parse/replay が既存の完全一致検査で拒否する。再計算して受理せず、v1 fallback せず、余剰/欠落 row を無視せず、digest と順序付き全体比較を弱めない。 |
| `CANDIDATE-U-RELMAT2-006` | 将来の planned canary.13 C2 fixture を作り、作成時の release record に `materializerVersion: "1"` を明示して replay する。 | canary.13 の production plan では明示的に v1 を選び、v1 の全集合と digest を維持する。これは将来の計画制約であり、現在観測済み canary.13 record があるとは主張しない。 |
| `CANDIDATE-U-RELMAT2-007` | 現在観測可能な Pack release record 群 (release list は canary.11 まで) を、各 record に保存された version と固定済み expected digest で replay する。 | 観測済み record は保存 version を使い既存 replay 結果を維持する。canary.13 の将来 fixture と混同しない。 |
| `CANDIDATE-U-RELMAT2-008` | tree が v1/v2 のいずれかに見える状態で、materializer version を欠落、数値、padding 付き、または未知値にする。 | replay は unavailable/unsupported として拒否する。path の有無と manifest shape で version を選ばず、coerce/fallback もしない。 |
| `CANDIDATE-U-RELMAT2-009` | 除外対象の path を持つ v2 入力に、重複した行または契約外の mode を一軸ずつ与える。 | 除外前に既存の入力検査で拒否する。不正行を除いて正常な inventory や digest を返す経路は成立しない。 |

## 3. 互換性 fixture の事実

L6 に記録した互換性 evidence は、official Pack `main` manifest blob `c3458c97cf5d5d91f496f6c8659170f727e73a1f` である。v1 release record は 5 件、artifact row は 5,406 件で、exact source/destination path の一致は 0 件。完全な pinned Pack C1 tree 5 件にも二つの exact path はない。観測済み release list は canary.11 までで、canary.13 record は観測されていない。この evidence は synthetic v1 回帰や将来 canary.13 の v1 制約の代わりにならず、v1 replay 対象を狭めない。根拠となる control decision は [#1078 comment 7366413089](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7366413089)。

## 4. 昇格規則

Candidate は、実装テストが登録され、対応する単独 mutation の Red を実装前、Green を実装後に観測し、両 paired contract に照らして review されるまで未昇格とする。skip または未実行を pass と記録しない。後続の v2 adoption では、producer、consumer、C2、tar、attestation が保存 version による replay を使い、default と履歴上の v1 動作を変更しないことを別途実証する。
