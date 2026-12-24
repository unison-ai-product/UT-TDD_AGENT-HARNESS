---
title: "L7 release materializer v2 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/release-materializer-v2.md
status: confirmed
updated: 2026-12-03
issue: 1897
---

# Release materializer v2 テスト設計 (Issue #1897)

## 1. 位置付けと実行状況

対になる契約は [release-materializer-v2.md](../../../design/harness/L6-function-design/release-materializer-v2.md) である。本書が oracle の正本であり、共有の `L7-unit-test-design.md` や既存 PF-2/PF-3・Pack C2 pair に行を追加しない。以下は全て候補 oracle である。この pair freeze に実装、テスト登録、Red/Green 昇格、v2 採用は含まない。

commit identity が必要な fixture は author/committer と timestamp を固定する。各入力で保存された materializer version と、期待する順序付き path、bytes、canonical digest を独立に記録する。境界ごとの成功 code から集合の一致を推測せず、各境界で同じ選択 rows を観測する。

## 2. Candidate oracle matrix

| Candidate | 入力と単独変異 | 期待する観測 |
| --- | --- | --- |
| `CANDIDATE-U-RELMAT2-001` | exact source template と Pack destination の両方を含む synthetic legacy record を保存 version `"1"` で replay し、実装変更前に固定した v1 の出力または拒否結果と比較する。destination row は契約外 mode の別 fixture でも試し、raw duplicate entry は独立ケースにする。成功する既存 fixture では stored `artifactSetDigest` も比較する。 | 現行 PF-2/PF-3 の結果が bytes・digest・拒否理由を含めて不変である。v1 plan が exact Pack destination を暗黙に除外し、通常なら契約外の mode も検査せず出力しない従来動作を維持する。raw source-entry duplicate は従来どおり検出する。v1 fallback/rewrite を行わない。 |
| `CANDIDATE-U-RELMAT2-002` | `ReleaseMaterializerDependencies` の read-only `buildPlan`、`sourcePath`、`artifactPath` seams を使い、(a) exact source template が非 target destination の有効候補になる、(b)別の有効 source が exact Pack destination への有効候補になる、(c) (a)(b) の二つを別々の有効候補 row として同一 fixture に入れる。各候補は projection 前に選択されることを assert する。(b) では destination predicate だけを外した control で row が漏れることも確認する。 | v2 projection が (a) を exact `sourcePath` ルールだけで、(b) を exact `destinationPath` ルールだけで除外する。(c) は互いに異なる source/destination の二 row をそれぞれの rule で除外する。source-origin row が destination rule にも一致する、または target row が source rule にも一致する fixture にしない。read-only seam は test 計画だけを組み立て、write/network を行わない。別の Pack sync fixture は正本 source bytes を mapping 先へ変更せずコピーする。 |
| `CANDIDATE-U-RELMAT2-003` | 既存 allowlist 上で有効な control として harness-check workflow mapping とその隣接正本 source document (`product/parts/templates/github/common/pack-harness-check.yml`) を含める。別々の control 変異として、近隣 template 名の decoy と allowlist にない workflow path を加える。 | 有効な harness-check mapping/source は既存 plan のとおり選択される。decoy は既存 allowlist/plan のとおり拒否または非選択となり、新たに許可されない。任意の workflow を許可せず、directory/prefix/basename 単位の除外も追加しない。 |
| `CANDIDATE-U-RELMAT2-004` | candidate 002 と同じ version-2 selection/seam を通る fixture に二つの別 candidate row と unrelated valid controls を置き、C2 manifest construction、deterministic tar、attestation generation に通して同じ committed input で再実行する。 | 各境界が同じ version selection で導かれた順序付き rows と bytes を使う。C2 `artifacts[]`、inventory と artifact-set digests、tar entries、attested paths は全て完全一致し、二つの exact path だけが含まれない。 |
| `CANDIDATE-U-RELMAT2-005` | v2 record の選択 rows が古い場合、または別 projection で保存 digest を計算した場合を与える。別実行では他フィールドを固定し stored row を 1 件変更する。 | strict parse/replay が既存の完全一致検査で拒否する。再計算して受理せず、v1 fallback せず、余剰/欠落 row を無視せず、digest と順序付き全体比較を弱めない。 |
| `CANDIDATE-U-RELMAT2-006` | control が認めた将来の planned release C2 fixture を作り、現行の unchanged default に従う v1 materializer で作成・replay する。fixture の production plan は version `"1"` を選択する。 | 将来の計画も v1 default を使い、v1 の全集合と digest を維持する。control の [#1078 comment 7366922337](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7366922337) は canary.13 を取消し、canary.14 の計画を文脈として述べている。ここでは公開済み canary.14 record の存在を仮定しない。 |
| `CANDIDATE-U-RELMAT2-007` | 現在観測可能な Pack release record 群 (release list は canary.11 まで) を、各 record に保存された version と固定済み expected digest で replay する。 | 観測済み record は保存 version を使い既存 replay 結果を維持する。将来計画の fixture と混同しない。 |
| `CANDIDATE-U-RELMAT2-008` | tree が v1/v2 のいずれかに見える状態で、materializer version を欠落、数値、padding 付き、または未知値にする。 | replay は unavailable/unsupported として拒否する。path の有無と manifest shape で version を選ばず、coerce/fallback もしない。 |
| `CANDIDATE-U-RELMAT2-009` | projection 対象 path を持つ v2 fixture に、同じ raw source entry の重複を与える。別の単独ケースでは `ReleaseMaterializerDependencies` seam で exact target destination を通常 plan の選択候補にし、mode を契約外にする。source template が既存 plan で選択される fixture ではその mode を契約外にするケースでも確認する。 | raw duplicate は既存検査どおり拒否する。v2 で通常 plan に選択された不正 mode は projection 前に拒否されるため、除外対象 path であっても不正な選択候補を消して成功することはない。v1 の exact destination 暗黙除外に伴う mode の挙動は candidate 001 の期待どおり維持する。 |

## 3. 互換性 fixture の事実

L6 に記録した互換性 evidence は、official Pack `main` manifest blob `c3458c97cf5d5d91f496f6c8659170f727e73a1f` である。v1 release record は 5 件、artifact row は 5,406 件で、exact source/destination path の一致は 0 件。完全な pinned Pack C1 tree 5 件にも二つの exact path はない。観測済み release list は canary.11 までである。この evidence は synthetic v1 回帰や将来の production plan に対する v1 default の維持の代わりにならず、v1 replay 対象を狭めない。materializer version 分離の根拠は [#1078 comment 7366413089](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7366413089)、canary.13 取消しと canary.14 計画に関する後続判断は [#1078 comment 7366922337](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7366922337)。

## 4. 昇格規則

Candidate は、実装テストが登録され、対応する単独 mutation の Red を実装前、Green を実装後に観測し、両 paired contract に照らして review されるまで未昇格とする。skip または未実行を pass と記録しない。後続の v2 adoption では、producer、consumer、C2、tar、attestation が保存 version による replay を使い、default と履歴上の v1 動作を変更しないことを別途実証する。
