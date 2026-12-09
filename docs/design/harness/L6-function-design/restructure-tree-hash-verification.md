---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_restructure_tree_hash_verification
pair_artifact: docs/test-design/harness/L7-restructure-tree-hash-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2238
---

# 期待 tree の再生成と tree hash の比較手順の契約 (Issue #2238)

状態: 草案。pair-freeze 前であり、実 repo の `main` への適用を許可しない。本書の関数名・コマンド名・分類名は契約候補であり、実装済みの API ではない。実装は後続の Issue で行い、本書はその受入の入力になる。

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-12-07 | 初版 (草案) | PO 決定 C' (#2196、2026-12-04) で、再編のリハーサルが工程 ④ の凍結の入口条件になった (roadmap 版 2.14、canary.16 の行)。入口条件の 3 つ目「期待 tree の tree hash が exact head と一致」を、目視ではなく手順として確かめられるようにする。移動表の凍結 (#2234) と codemod の実装 (#2235・#2237) が並行して進むため、本書は両者の契約を path で参照し、複製しない |
| 2026-12-09 | 期待 tree の再生成を、gate の有効 tree (`design-protection-restructure-move.md` §3・§4) に追従させる §4.1 を追加し、§6 に失敗の分類 4 つ、§8 に記録の項目を足す | PR #2466 (#2344) が期待 tree `TE` の対象を「`T0` に記帳の path だけ信頼済みの `B` の blob を重ねた tree `T0'`」に改めた。現行の検証手順は `base_commit` の tree だけから期待 tree を作るので、リハーサルの期待 tree が gate の `TE` と食い違う (#2238 の Codex lane の報告)。重ね合わせの実装を 2 つに増やさず、gate と同じ入口で `TE` を得る契約だけを足す |

## 1. 範囲と所有境界

06 §3.3 (`docs/governance/candidates/v4-roadmap/workstreams/06_RESTRUCTURE_AND_REVERSE_REFACTOR.md:70`) は、④-1 の切り替えを「凍結した変更前 commit から、review 済みの移動表と codemod で期待 tree を再生成し、exact head の tree 全体と一致すること」で検証すると定める。本書は、その一致確認の手順 (入力、再生成、tree hash の算出、比較、不一致の見せ方、記録) を定める。

所有の分担は次のとおりとする。本書は他の文書の規則を変えず、繰り返さない。

| 事項 | 正本 |
|---|---|
| 移動表の形式・検証の規則 1〜7・凍結の規則・置き場、「成功」と「部分成功」の定義 | `docs/design/harness/L4-basic-design/repository-placement.md` §4.1 (RP §4.1) |
| 走査・書き換え・解決表・exact head を object だけで作る方法・独立した参照検査 1〜7 | `docs/design/harness/L6-function-design/restructure-codemod.md` (以下 codemod 契約、§2・§6・§8・§9・§10) |
| tree の定義、再生成の手順、tree hash の算出と比較、不一致の見せ方、記録 | 本書 |

対象外 (本書では決めない):

- 旧 path の残存 0 と設計保護 gate が新 path で効くこと (#913) は、一致確認とは別の受入として維持する (Issue #2238 受入 4)。本書の「一致」の主張に含めない。
- 独立した参照検査 1〜7 (codemod 契約 §9) の実装。本書は、その結果を記録に取り込む形だけを定める (§8)。
- 切り替えの凍結窓、harness.db の path キーの行、設計書保護 gate が切り替えの commit をどう扱うか (codemod 契約 §11)。

## 2. 入力

入力は、RP §4.1 の「凍結の規則」と codemod 契約 §2 の 3 つに、比べる相手 (exact head) を足した 4 つとする。本書は、期待 tree を決める入力を足さない。

| 入力 | 内容 | 検査 |
|---|---|---|
| `base_commit` | 凍結した変更前 commit。移動表の `base_commit` と同じ値 (40 桁の小文字 16 進) | `git cat-file -e <sha>^{commit}` が通る。origin の `main` の祖先 (RP §4.1 規則 1)。exact head の祖先 (`git merge-base --is-ancestor`) |
| 移動表 | RP §4.1 の JSON (置き場 `docs/governance/candidates/v4-roadmap/migration/`)。path と sha256 を記録する | RP §4.1 の規則 1〜7 に合格する。表の file は codemod の commit の tree から読む |
| codemod の commit | codemod の実装と解決表 (sidecar、codemod 契約 §6) を含む commit の SHA | `git cat-file -e` が通る。解決表は 1 つに決まる (`resolution_ambiguous` で止まらない) |
| exact head | 比べる相手の commit の SHA。④-1 の切り替えの branch の head、またはリハーサルの使い捨て branch の head | commit である。branch 名・`HEAD`・相対 ref (`HEAD~1` など) は受け付けず、40 桁の SHA だけを受ける。検証の記録に SHA を残す |

- 3 つの object (`base_commit`、codemod の commit、exact head) は、すべて検証する repo の object database に存在しなければならない。無ければ fetch を促して止める。working tree・index・現在の branch は入力ではない。
- object format は SHA-1 に限る。`git rev-parse --show-object-format` が `sha1` 以外なら、`object_format_unsupported` で止める (tree hash の長さと意味が変わるため、SHA-256 は対象外。使うなら本書を改訂する)。
- exact head を、リハーサルでは codemod を実行した branch の head、本番の切り替えでは手書きの修正を含みうる branch の head とする。比べる値は tree だけなので、commit の数・author・日時・commit message は一致を求めない。

## 3. tree の定義と tree hash の算出

**比べる値** は、2 つの root tree object の SHA である。

- 期待 tree: codemod が `base_commit` から作る tree (codemod 契約 §9。一時 index に `base_commit` の tree を読み込み、移動と書き換えを適用して `git write-tree` した値)。
- 実際の tree: `git rev-parse <exact head>^{tree}`。

2 つが同じ SHA であることを「tree hash の一致」と呼ぶ。tree object の SHA は、tree の中身 (各 entry の mode、名前、blob または tree の SHA) だけで決まるので、一致は tree 全体の bytes・path・mode の一致と同値である。

**対象 path**

- repo の root tree 全体を対象とする。path による絞り込みも、「差があってよい path」の許可リストも作らない。一致か不一致かだけがある。
- 移動表の file と解決表は、`base_commit` より後の commit にあるので、期待 tree にも exact head の tree にも入らない (RP §4.1 の「置き場」)。exact head の tree にこれらが入っていれば、それは不一致であり、手書きの追加 (`outside_codemod_scope`、§6) として報告する。
- git が追跡しない物 (追跡されない file、ignore 対象、`.ut-tdd/` の実行状態、`.claude/worktrees/`、`node_modules`、build の生成物、`harness.db`) は tree に存在しないので、算出の対象外になる。どの file system も辿らない。
- 追跡されている物は、種類を問わず対象に含む。`.ut-tdd/audit/` などの追跡された証跡、追跡された生成物 (derived の文書など) も含み、書き換えから除かれた領域 (codemod 契約 §4) は「bytes 不変のまま tree に残る」ことを確かめる側に回る。除外領域の file が exact head で変わっていれば、不一致になる。
- 生成物を、一致確認の前に再生成して揃える手順は置かない。path に依存する生成物は、codemod の書き換えで再現できるか、準備の commit (codemod 契約 §10 の 1) で path に依存しない形にする。再現できない生成物は、不一致として現れるのが正しい。

**index の状態と、算出の方法**

- 一時 index (`GIT_INDEX_FILE` を repo の `.git/index` の外の path に向ける) だけを使い、repo の index と working tree を読まず、書かない。
- 期待 tree は、一時 index の全 entry が stage 0 の状態で、`git write-tree` (`--prefix` なし) した結果とする。unmerged entry があれば `git write-tree` は失敗するので、そのまま止める。
- blob は `git hash-object -w --no-filters` で作り、entry は `git update-index --cacheinfo <mode>,<sha>,<path>` (または `--index-info`) で入れる。`git add` は使わない。`git add` は `.gitattributes` の変換 (`text=auto eol=lf`、`*.ps1` などの `eol=crlf`) と `core.autocrlf` を適用して、blob の bytes を変えうるためである。
- 検証の実行は、設定の影響を受けない環境で行う: `GIT_CONFIG_NOSYSTEM=1`、`GIT_CONFIG_GLOBAL` を空の file に向ける、`-c core.autocrlf=false -c core.safecrlf=false`。経路が object だけなので設定は結果に影響しないはずであり、この指定は、影響する実装の誤りを不一致として表に出すための防御である。

**改行**

- blob は bytes のまま扱い、改行 (CRLF / LF)、BOM、末尾の改行の有無を変えない (codemod 契約 §8)。`.gitattributes` の `eol` と `core.autocrlf` は working tree と index の間の変換であり、object だけを読み書く経路には適用されない。
- exact head 側で、working tree から `git add` して作った commit は、`.gitattributes` の変換を受けて blob の bytes が変わりうる。その差は不一致として現れる。§6 の `eol_only` の注記で、原因が改行だけであることを示す。

**file の mode と種類**

- tree hash は mode を含む。`100644`、`100755`、`120000` (symlink)、`160000` (gitlink) を、`base_commit` の entry のまま移動先へ持ち越す。書き換えは blob の中身だけを変え、mode を変えない。
- 期待 tree の側は `git ls-tree` が返す mode をそのまま使う。`core.fileMode` の設定と file system の実行 bit (Windows では無い) を読まない。
- exact head の側が Windows の working tree から作られ、`100755` の file が `100644` になった場合は、mode だけが違う不一致 (`mode_only`、§6) として報告する。

**大小文字と path の byte 列**

- tree の entry 名は bytes で比べる。正規形 (RP §4.1) で同じでバイト列が違う 2 つの path が期待 tree の全体にある場合は、codemod 契約 §9 の検査で止まり、本書の比較へ進まない。

## 4. 再生成の手順

手順は 1 つの command (契約候補: `ut-tdd restructure verify`) にまとめ、人の判断を挟まない。引数は §2 の 4 つの入力と、記録の出力先である。

1. 前提の検査 (§2)。1 つでも外れたら、tree を作らずに止める (§7)。
2. **別の clean checkout** を作る。exact head を作った実行と同じ working tree を使わない (RP §4.1 の期待 tree の 3)。clean checkout の置き場は `C:\dev\` の下の使い捨ての directory (global の置き場ルール) とし、検証の後に削除する。clean とは、`git status --porcelain` が空で、追跡されない file も無いことである。
3. その checkout で、移動表の検証 (RP §4.1 の規則 1〜7) を実行する。不合格なら止める。
4. codemod を、codemod の commit の実装で、`base_commit` に対して実行し、期待 tree の SHA を得る。codemod は commit を作ってよいが、commit の SHA は比べない (author と日時が入るため)。codemod は exit 0 で、`blocked_*` と `resolution_*` で止まらない。止まったときは、codemod の分類をそのまま報告に出す。
5. 実際の tree を `git rev-parse <exact head>^{tree}` で得る。
6. 2 つの tree の SHA を比べる。一致すれば §5 の再実行へ、しなければ §6 の差分の見せ方へ進む。
7. checkout で `git status --porcelain` が空であることを確かめる (codemod 契約 §10 の 5)。Windows の checkout で、大文字と小文字・改行の差が working tree に現れないことの確認である。codemod が working tree を使わない経路なので、空でなければ実装の誤りか環境の汚染である。
8. 記録を作る (§8)。

### 4.1 有効 tree への追従 (2026-12-09、#2238)

gate (`design-protection-restructure-move.md` §3・§4・§9、codemod 契約 §2.1) の期待 tree `TE` は、`T0` (= `base_commit` の tree) に記帳の path だけ信頼済みの `B` の blob を重ねた有効 tree `T0'` から作る。検証器の期待 tree は、リハーサルでも gate の `TE` と同じ値でなければならない。本節は、そのために検証器が守ることだけを定め、重ね合わせの規則 (記帳の path の閉じた一覧、重ねてよい条件、移動元の扱い) は gate §4 を正本とし、繰り返さない。

**追加の入力 (任意)**。

| 入力 | 内容 | 検査 |
|---|---|---|
| `trusted_base` (`B`) | 信頼済みの PR の base の commit。リハーサルでは、凍結した表と記帳の変更を含む `origin/main` の commit (本番の gate が `B = H^1` として使う値と同じ役割) | 40 桁の SHA だけを受ける。commit である。`base_commit` が `B` の祖先、または `B` に等しい。codemod の commit が `B` と等しい (gate の `codemodCommit` は `B`)。外れたら `trusted_base_invalid` |

- `trusted_base` を渡すと、検証器は §4 の手順 4 を、本節の方法に置き換える。渡さないときは従来どおり `base_commit` の tree だけから期待 tree を作るが、その実行の `verdict` は `success` にならない (`partial` まで。§8)。gate の `TE` との一致を確かめていないためである。
- `base_commit` (`T0`) は論理 base のままである。入力の検査 (§2)、移動表の `base_commit` との一致 (`table_invalid`)、解決表の `move_table_sha256` の一致、exact head の親が `base_commit` であることは、`B` や `T0'` の oid ではなく `T0` について行う。有効 tree の oid を `base_commit` として渡さない。

**期待 tree を得る入口 (実装は 1 つ)**。

1. 検証器は、`T0'` を自分で作らない。記帳の path の選定、`T0` と `B` の blob の置き換え、`T0'` の tree の書き込み、codemod への内部入力の受け渡しをする実装を、検証器の側に持たない。gate が評価の中で「`B` から `T0'` を作り、codemod の port の `buildExpectedTree` へ `effectiveTree` として渡し、報告の `effective_tree` と `base_commit` を事後条件で確かめる」一連の処理を、**そのまま 1 つの関数として export し、検証器はその関数を 1 回だけ呼ぶ**。関数の名前と署名は、gate の実装 Issue が gate §9 に足す (本書は決めない)。この関数は `B` の tree から読んだ gate の module で、head 側や working tree のものを使わない。
2. 人が使う検証器の入口は、`effectiveTree` や `T0'` の oid を受け取る option を持たない。渡されたら `input_missing` (exit 2) で拒否する (codemod 契約 §2.1 の「誰が渡せるか」と同じ)。
3. 検証器は、入口が返した期待 tree の oid (`TE`)、有効 tree の oid (`T0'`)、重ねた path の一覧を記録に残す (§8)。
4. 事後条件: 入口が返した報告の `effective_tree` が、入口が返した有効 tree の oid と一致し、報告の `base_commit` が `T0` であること。外れたら `effective_tree_mismatch` で止め、比較に進まない。

**fail-close**。次のいずれも、tree を作らず (または比較に進まず) 止める。分類と exit は §6。

- 記帳の path でない path を重ねる要求、または記帳の path でも `T0` と `B` のどちらかに無い・mode が違う・blob でない (rename を含む) 重ね合わせ。gate の `restructure-bookkeeping-invalid` と同じ条件で、検証器は `bookkeeping_invalid` として持ち込む。記帳の path 以外の path が `T0` と `B` で違うことは、ここでは止めない (重ねないので `TE` は `T0` のままで、その先行の扱いは gate §7 が持つ)。
- 入力の移動表の sha256 が、`B` の tree の表の blob の sha256 (RP §4.1 の digest の定義) と違う、または解決表の sha256 が codemod の報告の値と違う。`digest_mismatch`。
- 移動表の `base_commit` が入力の `T0` と違う。既存の `table_invalid` (規則に外れた番号を含める)。
- checkout が clean でない。手順 2 の clean checkout は、手順 4 の**前**にも `git status --porcelain` が空であることを確かめる (従来は手順 7 の後だけ)。空でなければ `checkout_dirty` (exit 2)。
- `TE` と exact head の tree の SHA が違う。既存の `tree_mismatch` (exit 1) で、差分の見せ方 (§6) は変えない。

## 5. 決定性の要件

- **再実行の差分 0**: 同じ 3 つの入力 (`base_commit`、移動表、codemod の commit) で手順 4 をもう 1 回、別の一時 directory で実行し、期待 tree の SHA が 1 回目と一致する。roadmap 版 2.14 の「codemod を再実行して差分 0」は、この意味とする。06 §3.3 が方式にしないと定めた「変更後の tree で codemod を再実行して差分 0 を確かめる」ことは、ここに含まない。変更後の tree では移動元が既に存在せず、移動表の検証の規則 3 で止まる (入力が違う) ので、そもそも比較にならない。
- **再生成結果の bytes の一致**: 各実行は、§8 の「再生成結果」(`result` 文書) と「環境の証跡」(`environments` の 1 entry) を別々に出す。比べるのは `result` 文書だけで、その正規 JSON (key は辞書順、LF、末尾に改行 1 つ) の bytes の sha256 を `result_sha256` とする。同じ 3 つの入力からは、再実行 (同じ環境の 2 回) でも、環境をまたぐ実行でも、`result_sha256` が一致しなければならない。環境の証跡 (OS、git と Node の version、`core.autocrlf`、`git status --porcelain` が空か) は環境ごとに違うのが正常なので、比べない。`result` 文書にも環境の証跡にも、時刻・絶対 path・hostname・一時 directory の名前・commit の SHA (codemod が作った commit) を入れない。時刻は記録を置く commit と Issue のコメントが持つ。
- **実行環境の差**: 期待 tree の SHA は、Windows と Linux、改行の設定 (`core.autocrlf=true` と `false`)、大文字と小文字を区別する file system と区別しない file system、列挙の順序の違いに依存しない。リハーサルは少なくとも 2 つの環境 (推奨は Windows と Linux、RP §4.1) で実行し、各環境の `result_sha256` と環境の証跡を記録に残す。`result_sha256` が 1 つでも食い違えば、`nondeterministic` で失敗とする。1 つの環境だけの実行は「部分成功」とし、「成功」と書かない。
- **並びの固定**: path の列挙・報告の並びは、path の bytes の昇順とする (codemod 契約 §8)。locale、`LC_ALL`、file system の列挙順に依存しない。
- **version の固定**: 環境の証跡に git の version と Node の version を残す。version が違う環境でも、`result_sha256` は一致しなければならない。

## 6. 失敗の出力と、不一致の見せ方

**失敗の分類**。exit code は、0 = 一致、1 = tree の不一致、2 = 入力・前提の誤り、3 = 非決定 (2 つの環境または再実行で期待 tree が違う)、4 = codemod が止まった (codemod 契約の分類を `codemod_stopped` として持ち込む) とする。出力は 1 つの JSON (§8 の形) で、人が読む要約を stderr に出す。

| 分類 | 条件 | exit |
|---|---|---|
| `input_missing` | 3 つの object のどれかが repo に無い、または SHA でない | 2 |
| `base_not_ancestor_of_head` | `base_commit` が exact head の祖先でない | 2 |
| `object_format_unsupported` | SHA-1 以外 | 2 |
| `table_invalid` | 移動表が RP §4.1 の規則 1〜7 に外れる (どの規則かを含める) | 2 |
| `codemod_stopped` | codemod が `blocked_*`・`resolution_*`・`attribute_change` などで止まった | 4 |
| `tree_mismatch` | 期待 tree と実際の tree の SHA が違う | 1 |
| `nondeterministic` | 再実行または環境の間で、期待 tree が違う | 3 |
| `trusted_base_invalid` | §4.1 の `trusted_base` の検査に外れた | 2 |
| `bookkeeping_invalid` | §4.1 の重ね合わせが、gate の記帳の path の条件に外れた | 2 |
| `digest_mismatch` | §4.1 の移動表または解決表の sha256 の不一致 | 2 |
| `effective_tree_mismatch` | §4.1 の事後条件に外れた (入口の報告の `effective_tree` または `base_commit`) | 2 |
| `checkout_dirty` | 手順 2 の clean checkout が、手順 4 の前または手順 7 で clean でない | 2 |
| `checkout_dirty` | 手順 7 の `git status --porcelain` が空でない | 2 |

**不一致の差分の見せ方** (`tree_mismatch` のとき。目的は、codemod の対象外に混ざった変更の特定である):

- 差分は `git diff-tree -r --raw --no-renames -z <期待 tree> <実際の tree>` から作る。tree の SHA どうしを直接比べるので、history と rename の検出に依存しない。
- 分類は、`diff-tree` の全 entry に、次の順序で最初に当たる 1 つの規則を適用する全域な関数とする。どの entry も、ちょうど 1 つの分類になり、「分類されない entry」は無い。記号は次のとおり: 期待側 E と実際の側 A は、その path の (mode, blob SHA)、無ければ「無」。種類は mode から決める (`100644`・`100755` = file、`120000` = symlink、`160000` = gitlink)。F = 移動の `from` の集合 (`kind: dir` は、その下の追跡された file。`base_commit` の path)。M = 移動の `to` の集合 (同様に file へ展開。移動後の path)。R = 書き換えた file の集合 (移動後の path で表す。codemod の報告 (codemod 契約 §8) から作る)。

| 順 | 条件 (前の規則に当たらなかった entry に適用) | 分類 | 原因の候補 |
|---|---|---|---|
| 1 | E と A が両方ある。種類が違う | `type_change` | 手書きの変更 |
| 2 | E と A が両方ある。blob SHA が同じ (mode だけが違う) | `mode_only` | 実行 bit の喪失など。多くは環境 (Windows の `core.fileMode`) |
| 3a | E と A が両方ある。種類が同じで blob SHA が違う。path が R に入る | `rewrite_content_mismatch` | 解決表または codemod の version が、実際の head を作ったときと違う。または、書き換えた file に手書きの変更が混ざった |
| 3b | 同上。path が M に入り、R に入らない (移動しただけで書き換わらない file の中身が変わった) | `moved_content_mismatch` | 移動した file への手書きの変更。または、書き換えの対象のはずが対象から外れた (codemod の走査の違い) |
| 3c | 同上。path が M にも R にも入らない (移動も書き換えもされない file の中身が変わった) | `outside_codemod_scope` | 手書きの変更。codemod の対象外に混ざった変更 |
| 4a | E だけがある。path が M に入る (期待した移動先が実際の head に無い) | `move_mismatch` (`role: missing_destination`) | 移動表が、実際の head を作ったときと違う。または、手書きの移動 |
| 4b | A だけがある。path が F に入る (移動元が実際の head に残っている) | `move_mismatch` (`role: source_remains`) | 同上。移動の取りこぼし |
| 4c | A だけがある。path が F に入らない。かつ (mode, blob SHA) が同じ E だけの entry (4a) と対になる | `move_mismatch` (`role: unexpected_destination`) | 移動先を別の path にした手書きの移動。または、移動表が違う |
| 4d | 上記以外の、A だけの entry (手書きで足された file) | `outside_codemod_scope` | 手書きの追加 |
| 4e | 上記以外の、E だけの entry (移動先でも移動元でもない file が削除された) | `outside_codemod_scope` | 手書きの削除 |

- 規則 3 と 4 は、順序で分けるので重ならない: 規則 3 は両側にある entry、規則 4 は片側にしか無い entry だけを扱う。規則 1・2 に当たらない両側の entry は、blob SHA が違うので、3a〜3c のどれかに必ず当たる (3c が残りを全部受ける)。片側だけの entry は 4a〜4e のどれかに必ず当たる (4d と 4e が残りを全部受ける)。
- 規則 3 で mode も違うときは、3 の分類に `mode_also_differs: true` を付ける。
- 規則 4c の対応づけの候補は、A だけの entry (path が F に入らないもの) と、E だけの entry のうち path が M に入るもの (4a の entry) に限る。M に入らない E だけの entry (4e の entry。移動先でも移動元でもない file の削除) は、(mode, blob SHA) が同じでも候補に入れず、対にしない。候補のうち (mode, blob SHA) が同じものを、path の bytes の昇順に 1 対 1 で結ぶ。同じ blob の file が複数あるときも、昇順の並びで決定的に決まる。対になった A だけの entry は 4c、対になった E だけの entry は 4a のままである。対にならなかった A だけの entry は 4d、対にならなかった E だけの entry は、M に入るものが 4a、入らないものが 4e になる。
- `type_change` と `mode_only` と `outside_codemod_scope` は、集計では「手書きの変更」の候補として併記する (下の原因の切り分け)。

- 規則 3a〜3c で、2 つの blob を CRLF を LF に直して比べて一致するときは、`eol_only: true` を付ける (`.gitattributes` の変換が原因の候補)。
- 差分の一覧は path の bytes の昇順で、各 path に分類、期待側と実際の側の `mode` と blob の SHA を持つ。件数は分類ごとに集計し、一覧が長いときも省略しない (記録の file に全件を書く。stderr には先頭の 50 件と件数を出す)。
- 原因の切り分け (Issue #2238 受入 3) は、分類から次のように行う。`outside_codemod_scope` と `moved_content_mismatch` と `mode_only` と `type_change` が主なら「手書きの変更」、`move_mismatch` が主なら「移動表」、`rewrite_content_mismatch` が主なら「codemod または解決表」。複数にまたがるときは、分類ごとの件数を併記し、1 つに決めつけない。切り分けは、報告の分類を人が確認して記録する。
- 手書きの変更を、期待 tree の側に取り込んで揃える操作 (例外の許可リスト、解決表への「差を許す」entry) は作らない。揃えるなら、移動表・解決表・codemod の commit のどれかを改訂して、凍結し直す。

## 7. 一致の主張の範囲 (何を言わないか)

tree hash の一致が示すのは、「exact head の tree は、(`base_commit`、移動表、codemod の commit) から機械的に作れる tree と同じ」ことだけである。codemod の走査に漏れがあれば、漏れた参照は期待 tree にも exact head にも同じように残るので、一致しても気づけない (codemod 契約 §9)。したがって:

- 一致だけで「成功」とは書かない。RP §4.1 の 1〜4 と codemod 契約 §9 の独立した参照検査 1〜7 がすべて通ったときだけ、「成功」と記録する。
- 一致していて他が未完なら「部分成功」、不一致なら「失敗」と記録する。リハーサルの失敗は、記録して原因を切り分ける (Issue #2238 受入 3)。
- 旧 path の残存と、設計保護 gate が新 path で効くこと (#913) は別の受入である。

## 8. リハーサルの記録

- 置き場: `docs/governance/candidates/v4-roadmap/migration/issue2238-tree-hash-rehearsal-<用途>.json`。`<用途>` は、使った移動表の用途の名前 (例: `rehearsal-canary16`) とする。移動表と同じ置き場にし、新しい directory を作らない。この領域は codemod の書き換えから除かれる (codemod 契約 §4)。記録の file は `base_commit` より後の commit に置き、期待 tree にも exact head の tree にも入らない。
- 記録は 2 つの部分に分ける。**再生成結果** (`result`) は、同じ入力から必ず同じ bytes になる部分で、環境をまたいで比べる。**環境の証跡** (`environments`) は、環境ごとの測定値で、比べず、記録するだけにする (§5)。
- 集約の入力は、環境ごとの実行 1 回の出力の集合 (1 つ以上) である。各出力は、`result` 文書 1 つと、環境の証跡 1 つ (`result_sha256` を含む) からなる。集約は (1) すべての `result` 文書の正規 JSON の bytes が一致することを確かめる (一致しなければ `nondeterministic`、exit 3)。(2) 一致した 1 つの `result` を記録に採る。(3) 環境の証跡を `environments` に並べる。順序は証跡全体の tuple `(os, git, node, autocrlf, result_sha256, status_porcelain_empty)` の辞書順とし、文字列は UTF-8 bytes の辞書順、真偽値は `false` が `true` より先とする。これにより同じ `os` の複数環境も決定的に並ぶ。(4) 独立した参照検査の結果 (`independent_checks`) を取り込む。(5) `verdict` を決める。
- 記録の形 (契約候補。key は辞書順、LF、末尾に改行 1 つ。時刻・絶対 path・hostname を持たない):

```json
{
  "schema_version": 1,
  "kind": "tree_hash_verification",
  "result": {
    "inputs": {
      "base_commit": "<40 桁>",
      "move_table": { "path": "<repo 相対>", "sha256": "<64 桁>" },
      "resolution_table": { "path": "<repo 相対>", "sha256": "<64 桁>" },
      "codemod_commit": "<40 桁>",
      "exact_head": "<40 桁>",
      "object_format": "sha1"
    },
    "expected_tree": "<40 桁>",
    "actual_tree": "<40 桁>",
    "match": true,
    "rerun_expected_tree": "<40 桁>",
    "rerun_diff": 0,
    "mismatch": { "counts": {}, "entries": [] }
  },
  "result_sha256": "<64 桁。result の正規 JSON の bytes の sha256>",
  "environments": [
    { "os": "linux", "git": "<version>", "node": "<version>", "autocrlf": "false", "result_sha256": "<64 桁>", "status_porcelain_empty": true },
    { "os": "win32", "git": "<version>", "node": "<version>", "autocrlf": "true", "result_sha256": "<64 桁>", "status_porcelain_empty": true }
  ],
  "independent_checks": { "1": "pass", "2": "pass", "3": "pass", "4": "pass", "5": "pass", "6": "pass", "7": "pass" },
  "verdict": "success"
}
```

- `verdict` は `success` / `partial` / `failure` のどれかで、§7 の定義に従う。`independent_checks` は codemod 契約 §9 の 1〜7 の結果で、各値は `pass` / `fail` / `not_run` とする。1 つでも `not_run` なら `success` にしない。
- `trusted_base` を渡した実行は、`result.inputs` に `trusted_base` (`B`、40 桁)、`effective_tree` (`T0'` の tree の oid、40 桁)、`overlaid_paths` (実際に `B` の blob へ差し替えた記帳の path。path の bytes の昇順、差が無く差し替えなかった path は入れない) を足す。`base_commit` (`T0`)、移動表の sha256、`expected_tree` (`TE`) は既存の key で記録する。渡さない実行は、この 3 つの key を出さず、`result` の bytes は従来と同じである。3 つの key は環境の証跡ではなく `result` に入り、環境をまたいで一致しなければならない (§5)。`trusted_base` を渡さない実行の `verdict` は、`independent_checks` がすべて `pass` でも `success` にならず、`partial` とする。
- `result.mismatch.entries` は §6 の一覧で、一致のときは空にする。`rerun_diff` は、再実行の期待 tree が 1 回目と違った path の数ではなく、tree の SHA が違えば 1、同じなら 0 とする (SHA どうしの比較なので、path の数は持たない)。
- 環境をまたいで bytes が一致することを求めるのは `result` (と `result_sha256`) だけである。記録の file 全体は環境の証跡を含むので、環境の違う実行の間で一致を求めない。ただし、同じ集約の入力 (同じ `result` と同じ環境の証跡の集合) からは、同じ bytes の記録を作る。`status_porcelain_empty` が `false` の環境が 1 つでもあれば `checkout_dirty` (exit 2) とし、`success` にしない。
- 記録の file を `main` に merge する PR と、Issue #2196 へのコメント (一致した hash、または不一致の差分と切り分けの結果) の両方で、結果を公開する。コメントには記録の file の sha256 を添える。

## 9. 実行の順序

codemod 契約 §10 の 4〜6 に対応する。

1. 移動表 (#2234) と解決表を凍結し、codemod (#2237) を merge する。codemod の commit が決まる。
2. 使い捨ての branch で、`base_commit` から codemod を実行し、exact head を作る (リハーサル)。④-1 の本番では、切り替えの branch の head が exact head になる。
3. 本書の command を、2 つ以上の環境で実行する。
4. 独立した参照検査 1〜7 を exact head で実行する (codemod 契約 §9)。
5. §8 の記録を置く。`success` のときだけ、工程 ④ の凍結の入口条件の 1 つ (期待 tree が exact head と一致) を満たしたと書く。
6. 使い捨ての branch と clean checkout を削除する (global の置き場ルール: 役目を終えたら作った側が畳む)。

## 10. 設計判断の記録

1. **比べる値は commit ではなく root tree の SHA にする。** 理由: codemod が作る commit は author・日時で SHA が変わり、本番の head は手書きの修正で commit の数が変わりうる。tree の SHA は history に依存せず、tree 全体の bytes・path・mode と同値である。
2. **path の絞り込みも、差を許す許可リストも作らない。** 理由: 06 §3.3 は「tree 全体の一致」を方式とし、許可リストは、手書きの変更を通す抜け道になる。追跡されない物は tree に無いので、絞り込みの必要がそもそも無い。
3. **期待 tree の側も object だけで作り、`git add` を使わない。** 理由: codemod 契約 §9 と同じ。`.gitattributes` と `core.autocrlf` の変換が、期待 tree に入り込まない。
4. **「codemod の再実行で差分 0」は、`base_commit` からの再生成が同じ tree になることと読む。** 理由: 06 §3.3 が、変更後の tree での再実行を方式にしないと定めている。roadmap の文言との読み替えは、PR の「未決事項」に残す。
5. **一致だけでは「成功」としない。** 理由: 走査の漏れは tree hash では見えない (codemod 契約 §9)。独立した参照検査と RP §4.1 の 4 つの条件を合わせて、初めて「成功」とする。
6. **SHA-256 の object format は対象外とする。** 理由: この repo の git は SHA-1 であり、両方に対応する根拠が無い。必要になったときに本書を改訂する。

## 11. 関数契約 (DbC、契約候補)

関数名と型は契約候補であり、実装済みの API ではない。oracle は対の L7 (`docs/test-design/harness/L7-restructure-tree-hash-test-design.md`) の候補番号を示す。pre・post・invariant は、本書の §2〜§8 が定める内容の要約であり、新しい挙動を足さない。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `checkVerificationInputs(input: { baseCommit, codemodCommit, exactHead, moveTable }) => InputCheckResult` | 4 つの入力が渡されている。exact head は 40 桁の小文字 16 進 (branch 名・`HEAD`・相対 ref・短縮 SHA は受けない) | 3 つの object が存在し、`base_commit` が exact head の祖先で、object format が SHA-1 で、移動表が RP §4.1 の規則 1〜7 に合格するときだけ合格を返す。外れたら `input_missing` / `base_not_ancestor_of_head` / `object_format_unsupported` / `table_invalid` (exit 2) を返し、tree を作らない | working tree・index・現在の branch を読まない。同じ入力から同じ結果 | CANDIDATE-U-RTREEHASH-001〜005 |
| `computeExpectedTree(input: { baseCommit, moveTable, codemodCommit }) => ExpectedTreeResult` | 入力の検査に合格している。clean checkout が別の使い捨て directory にある | 一時 index だけで期待 tree の SHA を `git write-tree` で返す。codemod が止まったときは `codemod_stopped` (exit 4) を返し、比較に進まない | repo の `.git/index` と working tree を読まず、書かない。`git add` を使わず、blob の bytes・mode を変えない。path の列挙は bytes の昇順 | CANDIDATE-U-RTREEHASH-006、010〜020、027、028 |
| `verifyDeterminism(input: { runs }) => DeterminismResult` | 同じ 3 つの入力 (`base_commit`、移動表、codemod の commit) の実行が 1 つ以上ある。各実行は `result` 文書と環境の証跡を持つ | すべての `result` の正規 JSON の bytes が一致すれば `result` を 1 つ返す。一致しなければ `nondeterministic` (exit 3)。環境が 1 つだけなら `partial`。`status_porcelain_empty` が `false` の環境があれば `checkout_dirty` (exit 2) | `result` に時刻・絶対 path・hostname・一時 directory の名前・codemod が作った commit の SHA・環境の証跡を入れない。環境の証跡の違いは比べない | CANDIDATE-U-RTREEHASH-021〜026 |
| `classifyTreeMismatch(input: { expectedTree, actualTree, moveTable, rewrittenFiles }) => MismatchReport` | 2 つの tree の SHA が違う | `diff-tree` の全 entry を §6 の規則 1〜4e の順序で、ちょうど 1 つの分類にする。差分は path の bytes の昇順で、分類ごとの件数を集計し、全件を返す | 未分類の entry が無い (全域)。許可リストと「差を許す」entry を持たない。history と rename の検出に依存しない | CANDIDATE-U-RTREEHASH-030〜039、046〜049 |
| `buildVerificationRecord(input: { result, environments, independentChecks }) => VerificationRecord` | `result` が 1 つに決まっている。`independent_checks` の 1〜7 が `pass` / `fail` / `not_run` のどれかで渡されている | §8 の形 (key は辞書順、LF、末尾に改行 1 つ) の記録を返す。`verdict` は §7 の定義に従い、一致だけでは `success` にしない。入力の識別子が欠ければ記録を作らず失敗する | 同じ集約の入力から同じ bytes の記録を作る。記録の file は期待 tree にも exact head の tree にも入らない | CANDIDATE-U-RTREEHASH-040〜045 |
