---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_old_vocabulary_boundary
pair_artifact: docs/test-design/harness/L7-old-vocabulary-boundary-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2419
---

# 旧語の語彙と一致の境界 (UTV4-AC-082 (a)、Issue #2419)

> pair-freeze 済み (PR #2438 の review r2 PASS、2026-12-09、Issue #2419)。対の L7 と組で凍結した。

## 1. 位置付けと所有境界

本書は、UTV4-AC-082 (a) (切り替えの後の tree に廃止した層番号と工程名が残らない) の検査で、何を「旧語の残り」と数えるかを定める。`docs/design/harness/L6-function-design/target-placement-registry.md` (以下 TPR 書) の §7.1 を、同書の行数の上限 (400 行) のために分けたものである。検査の範囲 (対象と対象外) は TPR 書 §7 が定める。検査器の実装は #2419 (Codex lane) が行う。

## 2. 旧語の語彙と一致の境界

検査の範囲は target-placement-registry.md §7 の (a) の項目で定める。本節は、範囲の中で何を「廃止した層番号と工程名の残り」と数えるかを定める。検査器の実装は #2419 (Codex lane) が行う。

**番号だけでは判定しない。** v3.1 と v4 では L8〜L12 の番号の意味が入れ替わる (#1791 の対応表の「意味が入れ替わる層」)。`L9` は v3.1 では総合テスト、v4 では結合テストである。そこで違反は、層の番号と工程の語の組で判定する。例外は、v4 にどの意味でも残らない旧工程名 (下の「単独の語」) で、番号が無くても違反にする。

### 2.1 語彙の出典

1. **層の registry** (`docs/process/vmodel-layer-registry.yaml`、#2338、凍結済み): `layers[].layer`・`name`・`v31_layers` と `retired_layers[].v31_layer`。番号の対応と v4 の層名はここから読む。検査器は実行のたびに registry から語彙を導き、番号の一覧を自前で持たない。
2. **旧工程名の定数 `V31_LAYER_TERMS`** (表 A): registry は v3.1 の工程名を持たない。registry の schema は未知の key を拒否する (`lr.schema_invalid`) ので、registry には足さない。出典は #1791 の対応表 (`docs/governance/candidates/ut-tdd-concept-v4-requirements.md` の「層番号の旧→新対応表」) の v3.1 の列と、base `c3bcc82b9` の v3.1 の雛形と test-design の file 名の slug (`docs/templates/vmodel/`・`docs/test-design/harness/`) である。
3. **v4 の層の別名 `V4_LAYER_ALIASES`** (表 B): registry の `name` に、短い形と英語の slug を足したもの。英語の slug は §3.4 の TPR-030〜038 の `target` の dir 名 `L<m>-<slug>/` と同じにする。

表 A と表 B の値は、対の L7 の oracle (CANDIDATE-U-TPREG-015) が本書の表と deep equal で固定する。語を足す・消すには本書の改訂が要る。

**表 A: `V31_LAYER_TERMS`** (v3.1 の層ごとの旧工程名)

| v3.1 の層 | 組の語 (層の番号と組のときだけ違反) | 単独の語 (番号が無くても違反) | 出典 |
|---|---|---|---|
| L7 | `実装`、`implementation` | なし | #1791 表の「L7 実装」。contract の role `implementation_valley` |
| L8 | `結合テスト`、`結合`、`integration` | なし | #1791 表の「L8 結合テスト」。雛形 `L8-integration-test-design.md` |
| L9 | `総合テスト`、`総合`、`system` | `総合テスト` | #1791 表の「L9 総合テスト」。雛形 `L9-system-test-design.md` |
| L10 | `UX 磨き`、`UX磨き`、`磨き`、`UX` | `UX 磨き`、`UX磨き` | #1791 表の「L10 UX 磨き」。雛形 `L10-ux-validation.md` |
| L11 | `総合レビュー`、`UAT`、`trace`、`トレース` | `総合レビュー` | #1791 表の「L11 総合レビュー + UAT」。registry の `retired_layers`。雛形 `L11-trace-uat.md` |
| L12 | `デプロイ`、`deploy` | `デプロイ + 受入`、`デプロイ+受入` | #1791 表の「L12 デプロイ + 受入」 |

**表 B: `V4_LAYER_ALIASES`** (v4 の層ごとの語。registry の `name` を含む)

| v4 の層 | registry の `name` | 別名 |
|---|---|---|
| L7 | 単体テスト | `単体`、`unit` |
| L8 | 仕様書作成 (as-built) | `仕様書`、`as-built` |
| L9 | 結合テスト | `結合`、`integration` |
| L10 | システムテスト | `システム`、`system` |
| L11 | UX 検証 | `UX` |
| L12 | 受入 (UAT を含む) | `受入`、`UAT`、`acceptance` |
| L13 | デプロイ後検証 | `post-deploy` |
| L14 | 運用検証 | `operational` |

### 2.2 語彙の導出

- **移動の辺**: registry の `layers` の行 r と、`r.v31_layers` の要素 n のうち、n ≠ `r.layer` のもの。辺は n → `r.layer` である。base では L8 → L9、L9 → L10、L10 → L11、L11 → L12 の 4 本。番号が同じ行 (L7 → L7、L12 → L12、L13 → L13、L14 → L14) は辺にしない。
- **NEW(m)**: v4 の層 m の語。registry の `name` と表 B の別名。
- **OLD(n)**: v3.1 の層 n の旧語。表 A の n の組の語に、辺 n → m があればその NEW(m) を足したもの (旧番号に新しい名前を付けた形。例: `L8 結合テスト`、`L9 システムテスト`、`L11 受入`)。番号が同じ層の NEW は足さない (`L12 受入` を旧語にしない)。
- **STANDALONE**: 表 A の単独の語の和集合。
- **検査の対象の番号**: 表 A の key (L7〜L12)。L0〜L6・L13・L14 は組を作らない。
- **語彙の整合** (検査器は走査の前に確かめる。外れたら走査の結果を出さずに `vocabulary_invalid` で失敗する):
  1. すべての辺の n と、`retired_layers` のすべての `v31_layer` が、表 A の key にある (registry に辺が増えたのに語が無い状態を止める)。
  2. 表 A の各 key の組の語は空でない。
  3. どの n についても OLD(n) と NEW(n) が交わらない (例: L12 の組の語に `受入` を足すと交わる)。
  4. STANDALONE のどの語も、どの m の NEW(m) のどの語とも同じでなく、その部分でもない (v4 の正しい名前を単独の語で拾わない)。
  5. 表 B の層の集合は registry の `layers[].layer` の集合と同じで、各 m の `name` は registry と同じ。

### 2.3 一致の単位と境界

- **単位**: 1 行。Markdown の表の行 (先頭が `|`) では、`|` で区切ったセル 1 つを単位にする。組は同じ単位の中でだけ作る (`| L8 | 結合テスト |` は組にならない)。
- **層の token**: 大文字の `L` と 10 進の番号。前の文字が英数字・`_`・`-`・`.` でなく、後ろの文字が数字でない。`L1` は `L10` に当たらない。小文字の `l9` は当たらない。`PLAN-L8-1`・`CANDIDATE-L9`・`XL10` は token ではない。
- **区切り**: 半角空白、全角空白、`-`、`_`、`:`、`：`、`(`、`（`、`「`、`[`、`/`、`・` の 0〜3 文字。助詞 `の` を 1 つ含んでよい (前後に区切りがあってよい)。
- **組の形** (2 つ):
  - 前置: token、区切り、語。例: `L8 結合テスト`、`L8 の結合`、`L8（結合）`、`L10: UX`、`L8-integration-test-design.md`。
  - 後置: 語、区切り、token。語は区切りの直前で終わる (日本語の語でも前方一致にしない)。例: `結合テスト (L8)`、`integration L8`。
- **語の比べ方**: ASCII の文字だけから成る語を英語の語、それ以外を日本語の語とする。日本語の語は前方一致とする (`結合` は `結合テスト` に当たる)。英語の語は大文字と小文字を区別せず (`UX` は `ux` に当たる)、語の直前と直後が英数字でないときだけ当てる (`integration` は `integration-test` に当たり、`integrations` に当たらない。`ux` は `ux-validation` に当たり、`uxbridge` に当たらない)。
- **判定**: token の番号 n が表 A の key で、組の語 w が OLD(n) に入れば違反 (種別 `paired`)。w が NEW(n) に入るとき、または n が表 A の key でないときは違反にしない。単位の中に STANDALONE の語が部分一致で現れれば、番号の有無によらず違反 (種別 `standalone`)。1 つの単位から複数の違反を数えてよい。同じ token の同じ向きの組で複数の語が当たるとき (`L10 UX 磨き` の `UX 磨き` と `UX`) は 1 件と数え、最も長い語を報告する。同じ位置の語を `paired` と `standalone` の両方に数えない (`paired` を優先する)。
- **範囲と列挙**: token の後に区切りを挟んで別の token が来る形 (`L8-L12`、`L8/L9`) と、区切りに入らない文字で続く形 (`L8〜L12`、`L10〜L12`) は、前の token が語を持たないので組にならない。

**当たる例** (それぞれ違反 1 件): `L8 結合テスト`、`L8-integration-test-design.md`、`結合テスト (L8)`、`L9 総合テスト`、`L9 システムテスト`、`L9-system-test-design.md`、`L10 UX 磨き`、`L10-ux-validation.md`、`L11 総合レビュー`、`L11 UAT`、`L11-trace-uat.md`、`L12 デプロイ`、`L7 実装`、番号の無い `UX 磨き`・`総合テスト`・`総合レビュー`・`デプロイ + 受入`。

**当たってはならない例**:

- v4 の正しい組: `L7 単体テスト`、`L8 仕様書作成 (as-built)`、`L9 結合テスト`、`L10 システムテスト`、`L11 UX 検証`、`L12 受入 (UAT を含む)`、`L13 デプロイ後検証`。
- v4 の dir と file 名: `L8-as-built/`、`L9-integration/L9-integration-test-design.md`、`L10-system/L10-system-test-design.md`、`L11-ux/L11-ux-validation.md`、`L12-acceptance/L12-trace-uat.md`、`L13-post-deploy/`。
- 範囲と列挙: `L8-L12`、`L8〜L12`、`L10〜L12 の受入`。
- ID と小文字: `PLAN-L8-001`、`IT-001`、`UAT-003`、`G8`、`g8-integration`、`TPR-031`、`new/l9/`。
- 組にならない語: `結合テスト` (番号なし。v4 の L9 の名前でもある)、`UX`、`システム`、`デプロイ`。
- 英語の語境界と区切り長: `L8 integrations`、`L10 uxbridge` (英語の語は前後が英数字だと当たらない)、`L8    結合テスト` (区切りが半角空白 4 文字で、3 文字を超える)。対照として、区切りが 3 文字の `L8   結合テスト` は当たる (違反 1 件)。

### 2.4 違反と許容

- **違反**: target-placement-registry.md §7 の範囲の追跡 text file の中で、§2.3 で当たったもの。UTV4-AC-082 (a) の合格は違反 0 件である。binary の file は読まない。
- **許容** (違反に数えず、理由ごとの件数を別の行で報告する):
  1. **v3.1 の引用**: 同じ単位に文字列 `v3.1` がある (大文字と小文字を区別しない)。旧語を v3.1 の語として名指す書き方で、現行の名前として使っていないことを行の中で示す。`旧` などの他の印は許容にしない (印が回避の手段になるため)。
  2. **許容 file の一覧** `OLD_VOCAB_ALLOWED_FILES` (切り替えの後の path、理由、`ownerIssue` を持つ。本書の改訂でだけ足す)。初期値は、対応表と旧語の定義そのものを持つ次の file である。
     - `dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md` (#1791 の対応表)
     - `dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md` (v3.1 の構想書)
     - 目標構造の registry の設計 (TPR 書) と対の L7 の切り替えの後の path (`dev/docs/design/harness/L6-function-design/target-placement-registry.md`、`dev/docs/test-design/harness/L7-unit/L7-target-placement-registry-test-design.md`)
     - 本書と対の L7 の切り替えの後の path (`dev/docs/design/harness/L6-function-design/old-vocabulary-boundary.md`、`dev/docs/test-design/harness/L7-unit/L7-old-vocabulary-boundary-test-design.md`)。本書は旧語を定義する文書なので許容 file に入れる
     - 層の registry の設計と対の L7 の切り替えの後の path (`dev/docs/design/harness/L6-function-design/vmodel-layer-registry.md`、`dev/docs/test-design/harness/L7-unit/L7-vmodel-layer-registry-test-design.md`)
- **許容 file と経過措置の行の重なり**: 許容 file の path が、経過措置の行の `path` の下 (TPR 書 §7 の対象外) にもあるときは、その file は走査の範囲の外とし、許容 file としても数えない (許容の件数に入れない)。重なりは失敗にせず、報告に 1 行 (重なった path の一覧) だけ書く (fatal でない)。経過措置の行が残る間は、許容 file の旧 path が表に残りうるため、順序の誤りを失敗にしない。
- **数えない字面**: gate ID (`G8`〜`G12`)、case ID の接頭辞 (`IT-` など)、oracle と test の ID、evidence の dir 名 (`g8-integration`) は、#1791 の規則 (ID は据え置き) により字面を数えない。gate と層の対応と、`vmodel-contract.yaml` の層の定義は、層の registry の検査 (#2338) の責務である。gate の説明文でも、同じ単位に層の token と旧語の組があれば本規則で数える。
- **報告**: 違反 (path・行・列・番号・語・種別)、許容の件数 (理由ごと)、`src/` の中の件数 (target-placement-registry.md §7 のとおり別の行。0 件の判定に入れない)、`.ut-tdd/audit/` と `.ut-tdd/evidence/` の中の件数 (同じく別の行。0 件の判定に入れない)、許容 file と経過措置の行の重なりの 1 行 (non-fatal)。

## 3. 設計判断の記録

1. **旧語は番号と語の組で判定し、語彙は registry から導く** (r3、#2419)。L8〜L12 は番号の意味が入れ替わるので、番号だけの grep は v4 の正しい表記を拾う (#1791 の規則)。番号の対応と v4 の層名は registry から毎回導き、registry に無い v3.1 の工程名だけを定数 (表 A) にし、registry との整合 (§2.2) で drift を止める。registry に旧名の key を足す案は、凍結した #2338 の L6 と strict な schema の改訂を要するので採らない。advisor (design、`claude-fable-5-2` の代わりに `gpt-6.1-sol` が応答、2026-12-08) は初案を refuted とし、次を取り込んだ: 番号が同じ層の新名を旧語にしない (L12 受入)、番号の無い旧工程名を単独の語で拾う、語彙の値を oracle で固定する、ID の字面は数えずに説明と対応は別の検査に任せる。L7 の「実装」は #1791 の表が同じ番号の名称の変更として明記するので、表 A に入れた。

## 4. 関数契約 (DbC)

TPR 書 §10 と同じ読み方をする (pre・post・invariant・oracle は凍結の対象で、関数名と型名は実装の PR が変えてよい)。oracle は対の L7 の番号を示す。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `findOldLayerVocabulary(input: { registry: LayerRegistry; transitional: readonly TransitionalPlacementRow[]; allowedFiles: readonly string[]; files: readonly { path: string; text: string }[] }) => OldVocabularyResult` | `registry` は層の registry を読んだ結果。`files` は切り替えの後の tree の追跡 text file | 語彙の整合 (§2.2) に外れれば `{ ok: false, code: "vocabulary_invalid", detail }` で、走査の結果を返さない。合えば `{ ok: true, violations, allowed, srcCount, recordCount, overlaps }`。`violations` は target-placement-registry.md §7 の範囲で §2.3 に当たったもの (path・行・列・番号・語・種別 `paired` | `standalone`)。`allowed` は §2.4 の許容の理由ごとの件数。`srcCount` は `src/` の下で当たった件数。`.ut-tdd/audit/`・`.ut-tdd/evidence/` の下は走査の範囲の外で、件数は別の値 `recordCount` に入れ、0 件の判定に入れない。許容 file が経過措置の行の下にもあるときは、その file を範囲の外とし、重なりの path の一覧を `overlaps` に入れる (失敗にしない) | 純関数。file system と git を読まない。`files` の並びで結果が変わらない (`violations` は path のバイト列・行・列の昇順)。表 A と表 B は定数で、入力にしない | CANDIDATE-U-TPREG-015〜020 |
