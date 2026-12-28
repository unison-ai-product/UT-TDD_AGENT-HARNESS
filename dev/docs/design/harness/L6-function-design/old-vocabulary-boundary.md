---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_old_vocabulary_boundary
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-old-vocabulary-boundary-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2419
---

# 旧語の語彙と一致の境界 (UTV4-AC-082 (a)、Issue #2419)

> 状態: pair-freeze 済み (r3 は PR #2438 の review r2 PASS)。本改訂 r4 (2026-12-09、Issue #2419・#2196)。r4 は、保留一覧 476 件の全件の分類 (#2196 のコメント 7538476527・7538630400) で規則が当たりすぎると分かった 5 点を改める: L7 の組の語は名前の位置だけ (§2.3)、経過措置の path の文字列は照合から外す (§2.3)、過去の記録の場所は範囲の外 (§2.4、範囲は TPR 書 §7)、移植元の名前の許容 (§2.4)、許容 file への要件書 v1.2 の追加とその条件 (§2.4)。§2.1・§2.2 の語彙の値と r3 のその他の規則は変えない。このPRでは L6/L7 pair revision として、許容 file の構造と契約を明記し、U-TPREG-015..020 の正式昇格と対応する期待Redテストを組み合わせる。対の L7 と組で非著者 family の review を受け、本改訂が `main` に merge された時点で r4 の凍結が成立する (#2363・#2438 と同じく、frontmatter の status は confirmed のまま改訂する)。
>
> 本改訂 r5 (2026-12-24、Issue #2419)。切り替えの後の tree で `dev/tests/` に残った旧語の扱いを定める: 試験の file での引用の書き方 (§2.4 の 1) と、許容 file 3 件の追加 (§2.4 の 2)。判断は §3 の 3。語彙・一致の境界・検査の範囲・合格の基準 (違反 0 件) は変えない。対の L7 と組で非著者 family の review を受け、`main` に merge された時点で r5 の凍結が成立する。
>
> 本改訂 r6 (2026-12-24、Issue #2419)。文書の catalog の、導入先へ届く名前の列に残る旧語の扱いを足す (§2.4 の 5)。判断は §3 の 4。語彙・一致の境界・許容 file の一覧・合格の基準 (違反 0 件) は変えない。非著者 family の review を受けるまで、対の L7 と共に frontmatter の status を draft とし、review の後に confirmed へ戻す。

## 1. 位置付けと所有境界

本書は、UTV4-AC-082 (a) (切り替えの後の tree に廃止した層番号と工程名が残らない) の検査で、何を「旧語の残り」と数えるかを定める。`dev/docs/design/harness/L6-function-design/target-placement-registry.md` (以下 TPR 書) の §7.1 を、同書の行数の上限 (400 行) のために分けたものである。検査の範囲 (対象と対象外) は TPR 書 §7 が定める。検査器の実装は #2419 (Codex lane) が行う。

## 2. 旧語の語彙と一致の境界

検査の範囲は target-placement-registry.md §7 の (a) の項目で定める。本節は、範囲の中で何を「廃止した層番号と工程名の残り」と数えるかを定める。検査器の実装は #2419 (Codex lane) が行う。

**番号だけでは判定しない。** v3.1 と v4 では L8〜L12 の番号の意味が入れ替わる (#1791 の対応表の「意味が入れ替わる層」)。`L9` は v3.1 では総合テスト、v4 では結合テストである。そこで違反は、層の番号と工程の語の組で判定する。例外は、v4 にどの意味でも残らない旧工程名 (下の「単独の語」) で、番号が無くても違反にする。

### 2.1 語彙の出典

1. **層の registry** (`dev/docs/process/vmodel-layer-registry.yaml`、#2338、凍結済み): `layers[].layer`・`name`・`v31_layers` と `retired_layers[].v31_layer`。番号の対応と v4 の層名はここから読む。検査器は実行のたびに registry から語彙を導き、番号の一覧を自前で持たない。
2. **旧工程名の定数 `V31_LAYER_TERMS`** (表 A): registry は v3.1 の工程名を持たない。registry の schema は未知の key を拒否する (`lr.schema_invalid`) ので、registry には足さない。出典は #1791 の対応表 (`dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md` の「層番号の旧→新対応表」) の v3.1 の列と、base `c3bcc82b9` の v3.1 の雛形と test-design の file 名の slug (`docs/templates/vmodel/`・`docs/test-design/harness/`) である。
3. **v4 の層の別名 `V4_LAYER_ALIASES`** (表 B): registry の `name` に、短い形と英語の slug を足したもの。英語の slug は §3.4 の TPR-030〜038 の `target` の dir 名 `L<m>-<slug>/` と同じにする。

表 A と表 B の値は、対の L7 の oracle (`U-TPREG-015`) が本書の表と deep equal で固定する。語を足す・消すには本書の改訂が要る。

**表 A: `V31_LAYER_TERMS`** (v3.1 の層ごとの旧工程名)

| v3.1 の層 | 組の語 (層の番号と組のときだけ違反) | 単独の語 (番号が無くても違反) | 出典 |
|---|---|---|---|
| L7 | `実装`、`implementation` (名前の位置だけ、§2.3) | なし | #1791 表の「L7 実装」。contract の role `implementation_valley` |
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
- **L7 の組の語は名前の位置だけ** (r4): L7 は番号の意味が変わらない (#1791 の表、L7 → L7) ので、`実装`・`implementation` は「L7 で行う実装」という地の文に多く現れる。これは層の名前ではないので、L7 の組の語は層の名前の位置にあるときだけ当てる。他の層の語には本項を当てない。
  - 前置の形では、語の直後 (半角空白・全角空白を挟んでよい) が次のどれかのときだけ当てる: 単位の終わり、`スプリント`、`Sprint` (大文字と小文字を区別しない)、`工程`、`層`、閉じ括弧 (`)`・`）`・`」`・`]`)、`*`、`|`、`、`、`,`、`/`、`→`、`←`、`+`。
  - 後置の形では、語の前が、単位の先頭・`|`・見出しや箇条書きや引用の記号 (`#`・`-`・`*`・`>`・`数字.`)・空白だけのときだけ当てる。
  - 当てる: `| G7 | L7 実装 |`、`# 谷: L7 実装スプリント`、`**L7 (実装)**`、`→ L7 実装 /`、`L7-implementation`、行頭の `実装 (L7)`。当てない: `L7 実装済み`、`L7 実装時に`、`L7 実装前`、`L7 実装着手`、`L7 実装の負担`、`L7 implementation entry`、`src/web 実装 (L7、PLAN-L7-141)`。当てないものは違反にも許容にも数えない (旧語ではない)。
  - 語の直後の `の` は名前の位置に入れない (`L7 実装の負担` は地の文として当てない)。名前の後に助詞が続く書き方 (`L7 実装の gate`) を拾えなくなる限界は §3 の 2 に記録する。
- **経過措置の path の文字列は照合から外す** (r4): 経過措置の行 (TPR 書 §4・§8) の `path` の文字列 (例 O-08 の `docs/design/harness/L10-ux/`) で始まり、path に使う文字 (空白・`` ` ``・`|`・`(`・`)`・`[`・`]`・`"`・`'`・`,`・`、`・`。` 以外) が続く部分を、単位の中で語の照合から外す。経過措置の行は切り替えの後も動かないので、その path は旧番号を持ったまま実在する。行の `path` との比べ方は文字列の完全な前方一致で、`docs/design/harness/L10-ux-x/` は外さない。外した部分に当たった件数は、許容の理由 `transitional_path` として別に数える (§2.4)。同じ単位の外した部分の外にある組 (`L10 UX 磨き` など) は今までどおり数える。
  - 本番の移動表の move の `from` の path の文字列 (例 `docs/test-design/harness/L8-integration-test-design.md`) は外さない。この文字列は codemod (#2237) が切り替えの commit の列で書き換える。AC-082 (a) の判定は、凍結した本番の表と codemod を通したリハーサルの exact head (切り替えの後の tree) で測る。そこに残る旧 path は codemod の漏れであり、違反に数える。切り替えの前の tree に path の対応 (`docs` → `dev/docs` など) を当てて測った結果は参考の値で、(a) の判定に使わない。

**当たる例** (それぞれ違反 1 件): `L8 結合テスト`、`L8-integration-test-design.md`、`結合テスト (L8)`、`L9 総合テスト`、`L9 システムテスト`、`L9-system-test-design.md`、`L10 UX 磨き`、`L10-ux-validation.md`、`L11 総合レビュー`、`L11 UAT`、`L11-trace-uat.md`、`L12 デプロイ`、`L7 実装`、`L7 実装スプリント`、`L7 (実装)`、番号の無い `UX 磨き`・`総合テスト`・`総合レビュー`・`デプロイ + 受入`。

**当たってはならない例**:

- v4 の正しい組: `L7 単体テスト`、`L8 仕様書作成 (as-built)`、`L9 結合テスト`、`L10 システムテスト`、`L11 UX 検証`、`L12 受入 (UAT を含む)`、`L13 デプロイ後検証`。
- v4 の dir と file 名: `L8-as-built/`、`L9-integration/L9-integration-test-design.md`、`L10-system/L10-system-test-design.md`、`L11-ux/L11-ux-validation.md`、`L12-acceptance/L12-trace-uat.md`、`L13-post-deploy/`。
- 範囲と列挙: `L8-L12`、`L8〜L12`、`L10〜L12 の受入`。
- ID と小文字: `PLAN-L8-001`、`IT-001`、`UAT-003`、`G8`、`g8-integration`、`TPR-031`、`new/l9/`。
- 組にならない語: `結合テスト` (番号なし。v4 の L9 の名前でもある)、`UX`、`システム`、`デプロイ`。
- L7 の地の文 (§2.3 の L7 の項): `L7 実装済み`、`L7 実装時に`、`L7 implementation entry`。
- 英語の語境界と区切り長: `L8 integrations`、`L10 uxbridge` (英語の語は前後が英数字だと当たらない)、`L8    結合テスト` (区切りが半角空白 4 文字で、3 文字を超える)。対照として、区切りが 3 文字の `L8   結合テスト` は当たる (違反 1 件)。

### 2.4 違反と許容

- **違反**: target-placement-registry.md §7 の範囲の追跡 text file の中で、§2.3 で当たったもの。UTV4-AC-082 (a) の合格は違反 0 件である。binary の file は読まない。
- **許容** (違反に数えず、理由ごとの件数を別の行で報告する):
  1. **v3.1 の引用**: 同じ単位に文字列 `v3.1` がある (大文字と小文字を区別しない)。旧語を v3.1 の語として名指す書き方で、現行の名前として使っていないことを行の中で示す。`旧` などの他の印は許容にしない (印が回避の手段になるため)。
     - **試験の file での扱い** (r5): `dev/tests/` も検査の範囲であり、dir ごと外さない。残った旧語は次の順に扱う。
       1. 旧語でなくても試験の刺激と期待結果が成り立つものは、v4 の語に書き換える。引用で残さない。
       2. 旧語そのものが刺激か期待値であるもの (旧配置と新配置の対応、Pack の C1 名、v3.1 の番号のまま実在する導入先と経過措置の path、v3.1 の契約と記録の写し、拒否を確かめる誤った名前) は、旧語と同じ行の comment に `v3.1` と、何の名前かを書く。例 `const old = "…/L8-integration-test-design.md"; // v3.1 の配置の path`。同じ旧語を 1 つの file で繰り返すときは、定数 1 つにまとめて引用を 1 行にする。
       3. 行の comment を書けない file と、旧語の一覧そのものを試験する file だけを、2 の許容 file に登録する。
     - 旧語を文字列の分割や連結で隠して検査を通す書き方は、引用にも書き換えにも当たらない。
  2. **許容 file の一覧** `OLD_VOCAB_ALLOWED_FILES`。本書の改訂でだけ足す。各登録は型 `{ path: string; reason: string; ownerIssue: number; retirementCondition: string; requiresHeaderNote: boolean }` を持つ。`reason` と `retirementCondition` は空でなく、`ownerIssue` は正の整数、`requiresHeaderNote` は boolean とする (r4 で撤去の条件と注記の要否を足した)。path は完全一致だけで照合し、glob・dir の前方一致・正規表現を使わない (`*`・`?`・`[` を含む登録や `/` で終わる登録は語彙の整合と同じく `vocabulary_invalid` で失敗にする)。全フィールドの値を次の表の 12 件で固定する (r5 で末尾の 3 件を足した)。

     | path (切り替えの後) | 理由 | `ownerIssue` | 撤去の条件 | 冒頭の注記 |
     |---|---|---|---|---|
     | `dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md` | #1791 の層番号の旧→新対応表を持つ | #1791 | なし (対応表は旧語を持たないと成り立たない) | 不要 |
     | `dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md` | 版の付いた v3.1 の構想書。改訂しない | #2419 | なし (版の付いた記録) | 要 |
     | `dev/docs/governance/ut-tdd-agent-harness-requirements_v1.2.md` | 版の付いた v3.1 期の要件書。層の表・gate の表・テストの種類の表を v3.1 の番号で持つ。v4 の要件は `candidates/ut-tdd-concept-v4-requirements.md` が持つ (r4、control の決定 2026-12-09、#2196 のコメント 7538630400) | #1005 | 工程 ⑥ (要件の再整理と凍結。`dev/docs/governance/roadmap.json` の S06、親 Issue #1005) で本書が置き換わった時点で登録を消す | 要 |
     | `dev/docs/design/harness/L6-function-design/target-placement-registry.md` | 目標構造の registry の設計。旧 path と旧番号を移動の元として持つ | #2412 | なし | 不要 |
     | `dev/docs/test-design/harness/L7-unit/L7-target-placement-registry-test-design.md` | 同上の対の L7 | #2412 | なし | 不要 |
     | `dev/docs/design/harness/L6-function-design/old-vocabulary-boundary.md` | 本書。旧語を定義する | #2419 | なし | 不要 |
     | `dev/docs/test-design/harness/L7-unit/L7-old-vocabulary-boundary-test-design.md` | 本書の対の L7 | #2419 | なし | 不要 |
     | `dev/docs/design/harness/L6-function-design/vmodel-layer-registry.md` | 層の registry の設計。v3.1 の層と `retired_layers` を定義する | #2338 | なし | 不要 |
     | `dev/docs/test-design/harness/L7-unit/L7-vmodel-layer-registry-test-design.md` | 同上の対の L7 | #2338 | なし | 不要 |
     | `dev/tests/ac082-vocabulary-red.test.ts` | 本検査器の試験。旧語の一覧と当たる例を刺激と期待値に持つ (r5) | #2419 | なし (検査器がある間は旧語を持たないと成り立たない) | 不要 |
     | `dev/tests/fixtures/layer-gate-transition-consumer/docs/test-design/L9-system-test-design.md` | v3.1 の番号の配置を持つ導入先の文書の写し。表題と本文に旧工程名を持つ (r5) | #2848 | 導入先の v3.1 の番号の配置を gate が受け付けなくなり、この fixture を消す時点で登録を消す | 不要 |
     | `dev/tests/fixtures/team-suggest-design-docs-pre-retirement.json` | `team suggest` の出力の写し。`src/` の定数が返す旧 path を値に持ち、JSON なので引用を書けない (r5) | #2420 | `src/` の旧語の残りを 0 件にし、写しの path も改める時点で登録を消す | 不要 |

     **冒頭の注記の検査 (fail-close)**: 注記が「要」の登録は、file の冒頭 (最初の `## ` 見出しの行より前。frontmatter と H1 と前文を含む) に文字列 `層名と層番号は v3.1 のもの` があるときだけ許容になる。無いとき、または最初の `## ` より後にしか無いときは、その file の当たりをすべて違反に数え、path を `headerMissing` に入れる。注記の文面の推奨は「本書の層名と層番号は v3.1 のもの。v4 は層の registry (`vmodel-layer-registry.yaml`) を見る」である。2 本の governance 文書 (構想書 v3.1 と要件書 v1.2) へ注記を書き足すのは本書の改訂ではなく別の PR で行い、AC-082 (a) の測定の前に `main` に入れる。
  3. **移植元の名前** (r4、許容の理由 `source_name`): 外部の移植元 (ZIP) の文書名に埋め込まれた名前で、現行の層の名前として使っていないものを許容する。許容は行ではなく、次の「名前の範囲」(文字の範囲) に限る。`standalone` の語の当たりのうち、その文字の範囲がすべて名前の範囲の中にあるものだけを許容にし、範囲から 1 文字でもはみ出す当たりと、同じ行の範囲の外の当たりは今までどおり違反に数える。`paired` の違反 (`ZIP-DOC-008 L9 総合テスト` など) は、名前の範囲の中でも許容にしない。
     - **表の行で、あるセルの値 (前後の空白を除く) が `ZIP-DOC-` と数字だけのとき**: そのセルのすぐ右のセル 1 つの値を名前の範囲にする。例 `| ZIP-DOC-008 | 総合テスト設計書 | merge |` では `総合テスト設計書` のセルだけで、3 つ目より右のセルは範囲の外である。
     - **`zip_entry:` を持つ行**: `zip_entry:` の後の引用符 (`"` または `'`) で囲んだ値を名前の範囲にする。引用符が無いときは、`zip_entry:` の後の空白を除いた残りの最初の空白までとする。例 `zip_entry: "vmodel-docgen-clean/templates/08_総合テスト設計書.yaml"` では引用符の中だけ。
     - **表の行でも `zip_entry:` の行でもなく、`ZIP-DOC-` と数字の token を持つ行**: token の直後の空白 1 つの後から、次の空白 (または行の終わり) までの 1 語を名前の範囲にする。例 `### 移植元: ZIP-DOC-008 総合テスト設計` では `総合テスト設計` だけ。
     - 表の行の中のセルに `ZIP-DOC-` が他の文字と混ざって現れるとき (例 `ZIP-DOC-008 総合テスト設計書` が 1 つのセルにある) は、そのセルの中で 3 つ目の規則を当てる。
     - 例: 行 `| ZIP-DOC-008 | 総合テスト設計書 | 総合レビューを必須とする |` は、`総合テスト設計書` の `総合テスト` が許容 (`source_name` 1 件) で、3 つ目のセルの `総合レビュー` は `standalone` の違反 1 件である。
  4. **経過措置の path の文字列** (r4、許容の理由 `transitional_path`): §2.3 で照合から外した部分に当たったもの。
  5. **導入先へ届く名前の列** (r6、許容の理由 `consumer_path`): 文書の catalog は、導入先へ届く名前を機械が読む列に持つ。その名前は v3.1 の番号のままで (`vmodel-root-dual-candidate.md` §4.1)、値の中に引用を書くと path が壊れる。次の 3 つがそろうセルの中の当たりだけを許容にする。
     - file が `dev/docs/governance/vmodel-document-catalog.md` と完全に一致する。
     - セルが、見出しの行と、それと同じ列数の区切りの行を持つ表の、見出し `authoring_source_path` (前後の空白と `` ` `` を除く) の列にある。
     - セルの値 (前後の空白を除く) が、`` ` `` で囲んだ `docs/test-design/harness/L<番号>-<英小文字・数字・ハイフン>.md` の path 1 つだけである。

     同じ行のほかの列、値に地の文が混ざったセル、同じ file の表の外、ほかの file の同じ名前の列は、今までどおり違反に数える。所有は #2419、撤去の条件は、導入先へ届く名前を v4 の番号に改め、この列から v3.1 の番号が無くなった時点とする。
- **許容 file と経過措置の行の重なり**: 許容 file の path が、経過措置の行の `path` の下 (TPR 書 §7 の対象外) にもあるときは、その file は走査の範囲の外とし、許容 file としても数えない (許容の件数に入れない)。重なりは失敗にせず、報告に 1 行 (重なった path の一覧) だけ書く (fatal でない)。経過措置の行が残る間は、許容 file の旧 path が表に残りうるため、順序の誤りを失敗にしない。
- **数えない字面**: gate ID (`G8`〜`G12`)、case ID の接頭辞 (`IT-` など)、oracle と test の ID、evidence の dir 名 (`g8-integration`) は、#1791 の規則 (ID は据え置き) により字面を数えない。gate と層の対応と、`vmodel-contract.yaml` の層の定義は、層の registry の検査 (#2338) の責務である。gate の説明文でも、同じ単位に層の token と旧語の組があれば本規則で数える。
- **記録の場所** (r4): TPR 書 §7 が範囲の外とする過去の時点の記録 (`.ut-tdd/audit/`、`.ut-tdd/evidence/`、`docs/handover/`・`docs/migration/`・`docs/research/` とその切り替えの後の `dev/docs/<同じ名前>/`、`docs/improvement-backlog.md` と `dev/docs/improvement-backlog.md`、`docs/governance/candidates/v4-decision-ledger.json` と `dev/docs/governance/candidates/v4-decision-ledger.json`) の下で当たった件数は、`recordCount` に入れ、0 件の判定に入れない。記録の場所の判定は、経過措置の行の判定より先に行う (`docs/handover/` などは今は経過措置の行 O-10 の下にあるが、動いた前後で数え方を変えない)。照合は dir なら dir の前方一致 (`dev/docs/handover-x/` は当たらない)、file なら完全一致とする。
- **報告**: 違反 (path・行・列・番号・語・種別)、許容の件数 (理由ごと)、`src/` の中の件数 (target-placement-registry.md §7 のとおり別の行。0 件の判定に入れない)、`.ut-tdd/audit/` と `.ut-tdd/evidence/` の中の件数 (同じく別の行。0 件の判定に入れない)、許容 file と経過措置の行の重なりの 1 行 (non-fatal)、`headerMissing` の path の一覧。許容 file の件数は file ごとにも出す。**「違反 0 件」と報告するときは、同じ報告に、除外した件数 (許容の理由ごとの件数、許容 file ごとの件数と path、`recordCount`、`srcCount`) を必ず並べて書く** (r4、control の決定 2026-12-09)。0 件だけを書いた報告は AC-082 (a) の証跡にしない。

## 3. 設計判断の記録

1. **旧語は番号と語の組で判定し、語彙は registry から導く** (r3、#2419)。L8〜L12 は番号の意味が入れ替わるので、番号だけの grep は v4 の正しい表記を拾う (#1791 の規則)。番号の対応と v4 の層名は registry から毎回導き、registry に無い v3.1 の工程名だけを定数 (表 A) にし、registry との整合 (§2.2) で drift を止める。registry に旧名の key を足す案は、凍結した #2338 の L6 と strict な schema の改訂を要するので採らない。advisor (design、`claude-fable-5-2` の代わりに `gpt-6.1-sol` が応答、2026-12-08) は初案を refuted とし、次を取り込んだ: 番号が同じ層の新名を旧語にしない (L12 受入)、番号の無い旧工程名を単独の語で拾う、語彙の値を oracle で固定する、ID の字面は数えずに説明と対応は別の検査に任せる。L7 の「実装」は #1791 の表が同じ番号の名称の変更として明記するので、表 A に入れた。
2. **当たりすぎを、受入を弱めずに規則で絞る** (r4、#2196・#2419)。r3 の規則で数えた保留一覧 476 件 (98 file) を全件分けると、146 件は測り方の誤り (仮の path の対応、経過措置の dir の中の file、許容 file の path の取り違え)、116 件は規則が当たりすぎていた (L7 の地の文 51、過去の記録 58、経過措置の path の文字列 7) (#2196 のコメント 7538476527)。UTV4-AC-082 (a) を弱めないために、外すものを次に限った。記録の場所は、§7 がすでに定める「過去の時点の記録は数えない」を同じ理由で広げるだけで、件数は `recordCount` に残す。経過措置の path の文字列は `ownerIssue` を持つ行に紐づき、外すのは path の部分だけで同じ単位の地の文は数える。L7 は番号の意味が変わらず、外すのは名前の位置にない「実装」だけである。移植元の名前の許容は、名前の範囲 (セル・引用符の中・1 語) の中の `standalone` の語だけで、同じ行の範囲の外の当たりと番号との組は違反のままにする (r4 の review r1 の FLAG で、行の全体の許容から絞った)。語の直後の `の` を名前の位置に入れない判断は、`L7 実装の負担` などの地の文を拾わない代わりに、`L7 実装の gate` のように名前の後へ助詞が続く書き方を拾えない。要件書 v1.2 を許容 file に足す判断は、control が advisor (design、`claude-fable-5-2`) に相談して決めた (#2196 のコメント 7538630400)。32 か所の書き換えは版の付いた要件書の本文の改訂になり、工程 ⑥ で置き換わる文書でもあるので見送る。今も読まれる文書を範囲から外すことになるので、冒頭の注記を許容の条件にして機械で検査し (無ければ違反に戻る)、撤去の条件を登録に持たせ、0 件の報告に除外した件数を並べる。範囲を 1 file 広げる判断なので、control が PO への報告事項にする。
3. **試験の旧語は、書き換え・行の引用・許容 file の順で扱う** (r5、#2419)。切り替えの後の tree (仮移動の commit `00855658b`) で測ると、`dev/tests/` に 185 件 (41 file) が残った。大半は、旧配置と新配置の両方を読めること、Pack の C1 名を変えないこと、誤った名前を拒否することを確かめる試験で、旧語を v4 の語に替えると刺激が無くなり検出力が落ちる。次の案は採らない。(ア) `dev/tests/` を範囲から外す: 書き換えられる旧語と、後から混ざる旧語を見逃す。(イ) 旧語を持つ file をすべて許容 file にする: 2,000 行を超える試験の file が丸ごと見えなくなる。既にある行の引用 (§2.4 の 1) なら、許容は 1 行で済み、同じ file のほかの行は違反のまま残る。(ウ) 文字列を分割して旧語を隠す: 件数に出ないので、許容した件数を報告する決まりを破る。行の引用は `allowed.v31`、許容 file は `allowedByFile` に数えられ、0 件の報告に並ぶ。引用の comment が事実かどうか (旧語が本当に v3.1 の名前を指すか、書き換えられないか) は機械では決まらないので、review で確かめる。
4. **catalog の旧語は、file ではなく列と値で許容する** (r6、#2419)。残りの違反は `vmodel-document-catalog.md` の `authoring_source_path` の 3 セルだけである。この値は導入先へ届く名前で、変えないことを凍結済みの設計が定める。表の strict な読み手はセルの値をそのまま path として使うので、行の引用 (§2.4 の 1) も書けない。次の案は採らない。(ア) file を許容 file に登録する: 同じ file の説明文や別の列に後から混ざる旧語を見逃す。(イ) catalog の値を移動後の path に替える: 導入先の名前の出所が無くなり、C1 名を変えない決定に反する。検査器は表をセルの単位で見るので、列と値の形の 2 つで絞れる。

## 4. 関数契約 (DbC)

TPR 書 §10 と同じ読み方をする (pre・post・invariant・oracle は凍結の対象で、関数名と型名は実装の PR が変えてよい)。oracle は対の L7 の番号を示す。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `findOldLayerVocabulary(input: { registry: LayerRegistry; transitional: readonly TransitionalPlacementRow[]; allowedFiles: readonly OldVocabAllowedFile[]; files: readonly { path: string; text: string }[] }) => OldVocabularyResult` | `registry` は層の registry を読んだ結果。`files` は切り替えの後の tree (本番の表と codemod を通したリハーサルの exact head) の追跡 text file。`allowedFiles` は §2.4 の全フィールドを持つ structured records | 語彙の整合 (§2.2) に外れるか、`allowedFiles` の path が完全一致の形でない (`*`・`?`・`[` を含む、`/` で終わる)、`reason` または `retirementCondition` が空、`ownerIssue` が正の整数でない、または `requiresHeaderNote` が boolean でなければ `{ ok: false, code: "vocabulary_invalid", detail }` で、走査の結果を返さない。合えば `{ ok: true, violations, allowed, allowedByFile, headerMissing, srcCount, recordCount, overlaps }`。`violations` は target-placement-registry.md §7 の範囲で §2.3 に当たったもの (path・行・列・番号・語・種別 `paired` | `standalone`)。L7 の組の語は名前の位置のものだけ。経過措置の行の `path` の文字列に当たったものは `violations` に入れず `allowed.transitional_path` に数える。`allowed` は §2.4 の許容の理由 (`v31`・`allowed_file`・`source_name`・`transitional_path`・`consumer_path`) ごとの件数、`allowedByFile` は許容 file ごとの件数。冒頭の注記が要る許容 file に注記が無ければ、その file の当たりは `violations` に入り、path を `headerMissing` に入れる。`srcCount` は `src/` の下で当たった件数。記録の場所 (§2.4、TPR 書 §7) の下は走査の範囲の外で、件数は `recordCount` に入れ、0 件の判定に入れない。許容 file が経過措置の行の下にもあるときは、その file を範囲の外とし、重なりの path の一覧を `overlaps` に入れる (失敗にしない) | 純関数。file system と git を読まない。`files` の並びで結果が変わらない (`violations` は path のバイト列・行・列の昇順、`headerMissing` と `overlaps` は path のバイト列の昇順)。表 A・表 B・許容 file の一覧は定数で、入力の既定値にする | `U-TPREG-015..020`; `CANDIDATE-U-TPREG-021..025`; `CANDIDATE-U-TPREG-030`・`CANDIDATE-U-TPREG-031` |
