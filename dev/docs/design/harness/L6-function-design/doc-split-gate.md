---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_doc_split_gate
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-doc-split-gate-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1032
---

> **L6 contract marker**: `analyzeDocSplit(input: DocSplitInput) => DocSplitResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。DbC pre/post/invariant は §9 にまとめる。oracle の詳細 (CANDIDATE-U-DOCSPLIT-001〜) は専用の `dev/docs/test-design/harness/L7-unit/L7-doc-split-gate-test-design.md` が固定する。共有の `L7-unit-test-design.md` は、肥大の当事者なので本契約では触らず、索引行も足さない (§8.3 に既存検査との衝突を記す)。

# 設計文書の肥大検査 (doc-split gate) — 関数設計 (issue #1032)

## 1. 目的

設計文書が 1 枚に集まりすぎると、複数の branch が同じ文書を同時に変更し、merge のたびに衝突と再検が起きる。2026-10-14 の実測 (issue #1032) では、設計還流 (#958) の最中に open の branch のうち 9 本が `L7-unit-test-design.md` を、7 本が `function-spec.md` を同時に変更していた。

「責務ごとに L6 文書 1 本 + 対の L7 test-design 1 本」という形は既にあるが、それを守らせる機構が無い。本設計は、文書の行数と責務の数を測り、閾値を超えて増える変更を fail-close し、分割先の形を指示する検査 (doc-split gate) を定める。既存の違反は縮小しかできない baseline に記録する。

## 2. 対象

- **走査対象**: `resolveVModelRoots` が返す design root と test-design root (本体は `docs/design/harness/` と `docs/test-design/harness/`) 配下の `.md` を再帰的に全て。新 harness root のときは、旧 root に残す登録済みの文書も加える (`vmodel-root-dual-candidate.md` §4.3、#2876)。consumer の root での動作は `consumer-doc-split.md` (#1531) が定める。`docs/archive/` など他の場所は対象外。
- **文書の種別 (class)** は path だけで決める。frontmatter は読まない。判定は**再帰的**で、子ディレクトリへ動かしても種別は変わらない。
  - `l6-topic`: `dev/docs/design/harness/L6-function-design/` 配下の `.md` (深さを問わない)。
  - `l7-topic`: `docs/test-design/harness/` 配下 (深さを問わない) で、ファイル名が `L7-` で始まる `.md`。
  - `layer-doc`: 上記以外の対象文書 (L1〜L5 の設計、L8 以降の test-design)。層ごとに 1 本の目録的な文書なので、責務の数は制限せず行数だけを制限する。
- **path の変更で種別を変えさせない**: 種別を変える rename・移動 (`L6-function-design/x.md` を L5 の dir へ、`L7-x-test-design.md` を `L7-` の無い名前へ、topic を走査対象の外へ) は `doc-split-class-changed` で fail-close する (§6)。同じ種別の中の rename・移動 (子ディレクトリへの移動を含む) は許し、その文書の baseline の行は旧 path から新 path へ引き継ぐ (§5)。rename の検出は、`git diff -M --name-status` の R 行と、文書 ID の一致による (§7 `loadRenamedDocs`、#2868)。再編は文書内の path を書き換えるので、同じ文書が git の類似度の閾値を下回り「削除 + 追加」になることがある。同じ diff の削除 (`D`) の path と追加 (`A`) の path で、文書 ID (`src/shared/dual-root-docs.ts` の `placedDocId`) が一致する組は、rename と同じに扱う。組にするのは、その文書 ID を持つ削除がちょうど 1 件、追加がちょうど 1 件のときだけである。どちらかが 2 件以上の文書 ID は、どの組も改名と扱わない (移動表は `L11-` と `L12-` の旧文書を同じ ID へ写すので (TPR-034・TPR-035)、複数の旧文書のうち値の大きい行だけを引き継げてしまう)。git が R 行にした path は R 行のとおりに扱い、文書 ID の組の候補にも件数にも数えない。類似度の閾値は下げない。移動元が残っている複製 (削除の行が無い) と、文書 ID が一致せず git も rename と検出しない削除と追加は別の文書であり、新規文書として種別の上限で評価される。組にした後の条件 (種別が同じ、値を増やさない) は git が検出した rename と同じである (§5、§6)。

## 3. 測る量

path は `/` 区切りに正規化する。内容は CRLF を LF に直してから数える。

- **行数 (`lines`)**: 内容を `\n` で分けた行の数。末尾が `\n` で終わるときは、その後ろの空要素を数えない。空のファイルは 0。`wc -l` と同じ値になる。
- **コードフェンス**: 行頭が 3 個のバッククォートの行で開閉する。フェンスの内側は、行数には含めるが、見出しと ID の抽出からは除く。
- **責務の数 (`responsibilities`)** は class ごとに定義する。書式 (見出しの階層、ID を書くセルの位置) を変えるだけでは数が減らないことが要件である。
  - `l6-topic`: フェンスの外にある見出しのうち、`#` 1 個の題名を除く、レベル 2〜6 (`##` 〜 `######`) の**全見出しの合計**。階層を問わず合計するので、全見出しを `####` に下げる、`##` と `###` に分ける、といった階層の変更では数が減らない (レベル 1 の題名だけは文書ごとに 1 個の題名として除く)。レベル 7 以上は見出しではない。見出しの文言を変えずに階層だけを動かしても、見出しの個数は保たれる。
  - `l7-topic`: oracle family の種類数。フェンスの外にある**表の行** (行頭が `|` の行) の**どのセル**でも、前後に ID の文字 (英数字と `-`) が続かない位置にある文字列が正規表現 `(?:CANDIDATE-)?[A-Z]+-([A-Z][A-Z0-9]*)(?:-[A-Z0-9]+)*-\d+` に一致したら ID とみなし、第 1 グループを family 名とする。family 名の異なり数を数える。ID を第 2 セル以降へ移す、1 セルに複数並べる、バッククォートを外す、といった書式の変更では数が減らない。例: `U-HOVER-001` は `HOVER`、`CANDIDATE-U-WHIDE-004` は `WHIDE`、`U-FR-L1-21-01` は `FR`、`U-RIGHT-ARM-ENGINE-002` は `RIGHT`。ヘッダ行の `U-ID (候補)` は一致しない。表の外 (本文・箇条書き) の ID は数えない: 表の外の ID は oracle の宣言ではなく参照であり、数えると他の文書を引用しただけで責務が増える。
  - `layer-doc`: 数えない (`null`)。
- 各 `DocMeasure` は、責務の名前を文書内の出現順に持つ。`l6-topic` は数えた見出し (レベル 2〜6) の文言、`l7-topic` は family 名。

## 4. 閾値

閾値は 2026-10-14 の `origin/main` 全文書 (対象 123 本: l6-topic 33、l7-topic 48、layer-doc 42) の実測から決めた。行数は肥大した 2 本を外れ値として分布から除き、残りの最大値に余裕を持たせて丸める。責務の数の上限 (l6-topic 16、l7-topic 4) は PO 確定値であり、数え方 (§3) を直しても動かさない。数え方を直した結果として上限を超える既存文書は、外れ値として §5 の baseline に載せる (どの文書が載るかは Green の base commit での実測で決まり、本書には書かない)。

**4.1 実測の分布** (閾値を決めた 2026-10-14 時点の根拠。baseline の初期値ではなく、凍結後に更新しない。外れ値の個別の行数・責務の数は本書に固定しない)

| class | 本数 | 行数の中央値 | 行数の p90 | 外れ値を除いた最大 | 外れ値 |
|---|---|---|---|---|---|
| `l6-topic` | 33 | 116 | 267 | 309 (`memory.md`) | 上限を超える文書は §5 の baseline (Green の base で測る) |
| `l7-topic` | 48 | 73 | 157 | 230 (`L7-pack-publication-admission-binding-test-design.md`) | 上限を超える文書は §5 の baseline (Green の base で測る) |
| `layer-doc` | 42 | 193 | 525 | 950 (`L3-functional/functional-requirements.md`) | 1200 行を超える文書は §5 の baseline (Green の base で測る) |

| class | 責務の数 | 外れ値を除いた最大 | 外れ値 |
|---|---|---|---|
| `l6-topic` (`##`〜`######` の全見出しの合計) | 中央値 9、p90 19 | 16 (上限。`handover-mechanism.md` はコードフェンス内の見出しを除くと 16 で、外れ値ではない) | 16 を超える文書は §5 の baseline (Green の base で測る) |
| `l7-topic` (表の全セルの family の数) | 中央値 1、p90 3 | 4 (上限) | 4 を超える文書は §5 の baseline (Green の base で測る) |

`layer-doc` の上位は `L3-functional/functional-requirements.md` 950 行、`physical-data.md` 895 行、`L1-requirements/screen-requirements.md` 566 行、`L8-integration-test-design.md` (v3.1 の配置の名前) 525 行と連続している。

**4.2 決めた値**

| class | 行数の上限 | 責務の数の上限 | 決め方 |
|---|---|---|---|
| `l6-topic` | 400 | 16 | 行数は外れ値を除いた最大 (309 行) のおよそ 1.3 倍を丸める。責務の数 16 は PO 確定値 |
| `l7-topic` | 400 | 4 | 行数は同 230 行のおよそ 1.7 倍。責務の数 4 は PO 確定値で、表の全セルで数えた family の分布の 90% 点 (3) の内側に収まる |
| `layer-doc` | 1200 | なし | 連続した分布の中で、950 行までを許し、1200 行を超える文書を外れ値として baseline に載せる |

この値で上限を超える既存文書は、Green の base commit での実測により §5 の baseline の行になる (本数は本書に固定しない)。閾値は `src/lint/doc-split.ts` の定数 `DOC_SPLIT_LIMITS` に置く。値を変える変更は設計の改訂 (本書の §4.2 と oracle の同時改訂) として扱い、baseline に既存違反を足して通すことはしない (§5)。この閾値は PO 確定 (2026-10-14) であり、責務の数え方 (§3) を直しても変えない。

## 5. baseline

- 既存の違反は **`dev/docs/governance/doc-split-baseline.json`** に、文書の path ごとに `{ "lines": n, "responsibilities": m }` として記録する (`layer-doc` の `responsibilities` は `null`)。1 文書を 1 行に書き、path の昇順に並べる。複数の分割 PR が別々の文書の行を縮めても、git が行単位で衝突なく merge できる。
- **置き場所を src の外にする理由**: 設計書保護 gate (`design-protection-diff-gate.md` §3 / §4 / §10) は、`src/` か `dev/scripts/` を含む PR で `docs/design/` と `docs/test-design/` の M / D / R を拒否する。baseline を `src/` に置くと、文書を縮める PR が `src/` を含むので拒否され、分割と baseline の更新を同じ PR で出せない (分割だけ先に出せば `doc-split-stale-baseline`、baseline だけ先に縮めれば `exceeds-baseline` で、どちらの中間状態も本 gate 自身が止める)。`docs/governance/` は保護 path (`docs/design/`、`docs/test-design/`) の外なので、docs だけの分割 PR が文書と baseline を同時に変えられる。閾値の定数 `DOC_SPLIT_LIMITS` は `src/` に置くままでよい (閾値の変更は設計の改訂であり、分割 PR で動かさない)。
- 初期値 (本文に数値を固定しない): 初期の baseline は、**実装 PR (Green) の base commit で、本書 §3 の測り方 (gate 自身の測定規則) により実測し**、その時点で §4.2 の上限を超えている文書だけを、path の昇順に 1 文書 1 行で `dev/docs/governance/doc-split-baseline.json` に記録して、同じ Green PR で入れる (記録する文書の集合は「Green の base commit で上限を超える文書」であり、本書は列挙しない)。理由: main は Green が入るまで育ち続けるので、本文に固定した行数・責務の数は必ず古くなり、レビューのたびに本文の改訂が要る (PR #1034 の r5 で FLAG)。記録後は §5 の規則が働き、各文書の値は**縮むだけ**で、増えれば `doc-split-baseline-grown` (比較元との差) と `exceeds-baseline` で fail-close する。Green の base 以降に main で値が育った分は、Green PR が rebase / merge した後に再測定して記録する (記録値は常に Green PR の head の実測と一致させる。食い違いは `doc-split-stale-baseline` か `exceeds-baseline` になる)。**新規文書は baseline に載せない**: 本書 (`doc-split-gate.md`) と `L7-doc-split-gate-test-design.md` は新規なので、責務の数を上限の内側に収めておく (本書は見出し 15、L7 は family 4)。`handover-mechanism.md` はコードフェンス内の見出しを数えないと 16 で、上限の内側なので載せない。
- **rename の引き継ぎ**: 同じ種別の rename・移動 (`from` → `to`) で、`to` の baseline の行を新しく置くときは、`previousBaseline` に `from` の行があり、`to` の値が `from` の値以下であることを条件に、`previousBaseline` に無い行の追加として扱わない。同じ変更で `from` の行を消す (消さないと `missing-file`)。値を増やす、`from` の行が無い、種別が変わる、のいずれかは §6 の finding になる。
- 縮小のみの比較元: baseline そのものが増やされると §6 の規則は素通りする。そこで `previousBaseline` (比較元) を入力に取り、各文書の `lines` と `responsibilities` が比較元より増えたら、または比較元に無い文書が (上の引き継ぎを除いて) baseline に足されたら `doc-split-baseline-grown` で fail-close する。比較元は、doctor と CLI が `git merge-base HEAD origin/main` の commit にある `dev/docs/governance/doc-split-baseline.json` を `git show` で読み、`JSON.parse` して得る。merge-base は解決できたがその commit にファイルが無いときは、baseline を初めて入れる PR とみなして比較を省く (`previousBaseline = null`)。merge-base を解決できない、またはファイルはあるが読めない・解釈できないときは `doc-split-baseline-base-unreadable` で fail-close する。git の起動には `windowsHide: true` を付ける (issue #693)。
- **初回記録の照合 (信頼できる実測との突き合わせ)**: `previousBaseline = null` (baseline を初めて入れる PR) では §5 の「縮小のみ」比較が働かず、head の実測が記録値と一致するだけでは、Green PR 自身が文書を育てて育てた値を記録した場合や、Green PR が新規の肥大文書を baseline に登録した場合を見分けられない (base の 500 行を Green が 600 行に育てて 600 と記録しても、head の実測は 600 で一致する)。そこで信頼できる基準を **merge-base の commit (`git merge-base HEAD origin/main`、main を取り込んだ後の base) にある文書の内容を、§3 と同じ測り方で測った値** と定める。測るのは作業木ではなく `git show <merge-base>:<path>` で読んだ内容であり、Green PR 自身の変更を含まない。adapter が、この merge-base の commit id を git で解決して入力に取り、`mergeBaseMeasures` (path → `{ lines, responsibilities }`。merge-base に文書が無い path は含めない) として純粋関数へ渡す。`previousBaseline` が `null` でないときは §5 の比較元の規則で足りるので、`mergeBaseMeasures` は `null` を渡して照合しない。`previousBaseline = null` のとき、baseline の各行を次で照合する。
  - その path が merge-base に存在しない、または merge-base の実測が class の上限(§4.2) を超えていない: `doc-split-initial-baseline-new-entry` (Green が新規文書や上限の内側の文書を登録した)。
  - 記録値 (`lines` か `responsibilities`) が merge-base の実測より大きい: `doc-split-initial-baseline-grown` (Green 自身の成長を記録した)。`layer-doc` の `responsibilities` (`null`) は比べない。
  - merge-base で上限を超えているのに baseline に行が無い文書は、これまでどおり `new-doc-over-limit` で止まる (記録が必須)。
  - merge-base の commit id を解決できない場合は `mergeBaseMeasures` を作れないので、`doc-split-baseline-base-unreadable` で fail-close する (「照合なし」で通さない)。

### 5.1 baseline の縮小追従 (#2284、#2280 D)

縮小は人の判断を要さない (§5 は縮小しか許さない) ので、`doc-split-stale-baseline` の `shrunk` / `within-limit` / `missing-file` を直すためだけの追従 PR を要らなくする (登録簿の棚卸し #2281 で、doc-split 関連の CI 失敗は 2 週間で 26 run)。増加は今までどおり人の判断で、generator は増加を書かない。code-size gate §9.1 と同じ契約で、違いは 1 行が 2 つの値 (`lines` と `responsibilities`) を持つ点だけである。

- **入口**: `ut-tdd doc-split sync`。実測 (§3) と現在の baseline から `shrinkDocSplitBaseline` で新しい baseline を作り、`dev/docs/governance/doc-split-baseline.json` だけに書く。`--dry-run` は書かず、変更の一覧だけを出す。
- **縮める規則**: baseline の各行を、同じ path の実測 (`measureDoc`) と比べる。(a) 実測の `lines` と `responsibilities` のどちらも baseline より大きくなく、どちらかが小さい (`shrunk`) なら、実測値 (`lines` と `responsibilities` の両方) に直す。(b) 実測が class の上限 (§4.2) の内側に収まった (`within-limit`) なら行を消す。(c) path が走査対象に無い (`missing-file`) なら行を消す。ただし rename の `from` に当たる path の行は触れず、`untouched` に載せる (行の付け替えは人が行う、§5)。`layer-doc` の `responsibilities` (`null`) は `null` のままで、比べない。
- **増やさない**: `lines` か `responsibilities` のどちらか 1 つでも baseline を超える行 (`exceeds-baseline`) は、もう一方が縮んでいても行ごと書き換えず、その path を `untouched` に載せる (1 つの値の縮小と別の値の増加を 1 行の中で相殺させない)。baseline に無い path は追加しない。baseline に行が無く class の上限を超える新規文書 (`new-doc-over-limit`) の path も `untouched` に載せる。種別を変える rename (`doc-split-class-changed`) の `from` と `to` も `untouched` に載せる。これらは gate の finding として残る。増加の承認は baseline の行を人が編集する PR の review で行い、generator は代行しない。
- **出力の形**: 1 文書 1 行、path の昇順で、現行ファイルと同じ書式にする (§5。並行 PR の衝突を減らし、`regenerate` と同様に決定的にする)。同じ入力へ 2 回かけても結果は同じで、`sync` の直後の `analyzeDocSplit` は、`untouched` に載った path を除いて `shrunk` / `within-limit` / `missing-file` を 1 件も出さない。`doc-split-baseline-grown` (比較元との差) は縮小だけを書くので `sync` では起きない。`untouched` の path は gate の finding として残る (rename の `from` の行は `missing-file`、その `to` は行が無ければ `new-doc-over-limit` になりうる)。
- **終了コード**: `untouched` が空なら 0、空でなければ 1 (gate がなお落ちるため)。縮小分は `untouched` があっても書く。
- **gate の指示**: stale のメッセージ (§6) の末尾に `run: ut-tdd doc-split sync` を付ける。

## 6. 判定規則と finding

文書ごとに `measureDoc` で測り、class の上限 (§4.2) と baseline を次の順で比べる。finding は `path` と `reason` を持つ。

1. **`doc-split-required`** (fail-close)。次のいずれか。
   - `exceeds-baseline`: baseline にある文書の `lines` または `responsibilities` が baseline より大きい。上限の内側でも、baseline にある文書は baseline が上限になる。
   - `new-doc-over-limit`: baseline に無い文書の `lines` または `responsibilities` が class の上限より大きい。
2. **`doc-split-stale-baseline`** (fail-close)。次のいずれか。
   - `shrunk`: baseline にある文書が baseline より小さくなった (`lines` か `responsibilities` のどちらかが小さく、どちらも大きくない)。同じ PR で baseline を減らす。
   - `within-limit`: baseline にある文書が、class の上限の内側に収まった。baseline の行を消す。
   - `missing-file`: baseline にある path の文書が走査対象に無い。baseline の行を消す。
3. **`doc-split-class-changed`** (fail-close)。`renames` の `from` → `to` で `classifyDoc(from)` と `classifyDoc(to)` が異なる (`null` を含む。ただし `from` が `null` で `to` が対象のときは新規の取り込みであり対象外)。finding の `path` は `to`。種別を変えると上限が変わるので、種別を変える path の変更は分割ではなく緩和であり、拒否する。
4. **`doc-split-baseline-grown`**、**`doc-split-initial-baseline-new-entry`**、**`doc-split-initial-baseline-grown`**、**`doc-split-baseline-base-unreadable`** (fail-close)。§5。`doc-split-initial-baseline-*` は初回記録 (`previousBaseline = null`) の merge-base 実測との照合で、前者は上限を超えていない・存在しない文書の登録、後者は記録値が merge-base の実測より大きい場合である。
5. **`doc-split-input-unreadable`** (fail-close)。走査対象の文書が 1 本も無い (`sources` が空)、または adapter が対象文書を読めなかった。入力が読めないことを「違反なし」と取り違えない。

`ok` は上の finding (5 項目) が 0 件のときだけ true。`doc-split-required` のメッセージは分割先の形を指示する。

```
<path>:doc-split-required:<reason> lines=<n>/<limit> responsibilities=<m>/<limit>
  責務 <名前1>, <名前2> を dev/docs/design/harness/L6-function-design/<topic>.md と
  docs/test-design/harness/L7-<topic>-test-design.md へ分ける
```

分ける責務の名前は、文書内の出現順の**後ろから** `k` 個とする。`k` は、責務の数が上限 (baseline にある文書は baseline) を超えた個数で、超えていないとき (行数だけが超えたとき) は 1 とし、いずれも `max(1, 超過個数)` である。後ろから選ぶのは、追記が末尾に集まる実態に合わせて、新しく足した責務を分割の候補にするためである。`<topic>` はその責務の名前を kebab-case にした候補で、指示の例にすぎず、実際の名前は分割する担当が決める。`l7-topic` の文書には L7 側だけの指示 (`L7-<topic>-test-design.md` へ分ける) を出す。`layer-doc` には「責務ごとの文書に分ける」と書き、分割先の path は指示しない (層の目録は topic の対を持たないため)。

出力は finding ごとに 1 行、末尾に `checked=<走査した文書数> over=<doc-split-required の件数> stale=<doc-split-stale-baseline の件数> baseline=<baseline の文書数>`。finding は `path`、`kind`、`reason` の順で一意に並べる。

## 7. 関数のシグネチャ (純粋関数と I/O の adapter)

純粋関数は `src/lint/doc-split.ts`、I/O は `src/lint/doc-split-inputs.ts` に分ける。純粋関数はファイルも git も読まない。

| 関数 | シグネチャ | 責務 |
|---|---|---|
| `classifyDoc` | `(path: string) => DocClass \| null` | path から class を再帰的に決める (§2)。対象外は `null` |
| `measureDoc` | `(source: DocSplitSource) => DocMeasure` | §3 の値を測る。`{ path, docClass, lines, responsibilities, names }` |
| `analyzeDocSplit` | `(input: DocSplitInput) => DocSplitResult` | §6 の規則を適用する。`{ ok, findings, summary }` |
| `parseDocSplitBaseline` | `(sourceText: string) => DocSplitBaseline \| null` | baseline の JSON を解釈する。解釈できなければ `null` |
| `loadDocSplitSources` | `(repoRoot: string) => { sources: DocSplitSource[]; unreadable: string[] }` | adapter。走査対象の `.md` を読む。読めない path は `unreadable` に積む |
| `loadPreviousDocSplitBaseline` | `(repoRoot: string) => { kind: "found"; baseline: DocSplitBaseline } \| { kind: "absent" } \| { kind: "unreadable" }` | adapter。§5 の merge-base 経路 |
| `loadMergeBaseMeasures` | `(repoRoot: string, paths: readonly string[]) => { kind: "found"; measures: DocSplitBaseline } \| { kind: "unreadable" }` | adapter。`git merge-base HEAD origin/main` の commit id を解決し、baseline の各 path を `git show <merge-base>:<path>` で読んで §3 の測り方で測る (作業木は読まない)。commit id を解決できなければ `unreadable` |
| `loadRenamedDocs` | `(repoRoot: string) => { kind: "found"; renames: DocRename[] } \| { kind: "unreadable" }` | adapter。merge-base と作業木の `git diff -M --name-status` の R 行と、D 行と A 行で `placedDocId` が 1 対 1 に一致する組 (§2) から、走査対象に関係する (`from` か `to` が対象 path の) rename を集める |
| `checkDocSplit` | `(repoRoot: string) => { messages: string[]; ok: boolean }` | adapter の合成。doctor と CLI が共有する |
| `shrinkDocSplitBaseline` | `(input: DocSplitInput) => { baseline: DocSplitBaseline; changes: ShrinkChange[]; untouched: string[] }` | §5.1 の規則で縮めた baseline、変えた行の記録 (`path`、`shrunk` か `removed`)、触れなかった行の path を返す。純粋。値を増やさない。行を足さない。入力順に依存しない。`previousBaseline` と `mergeBaseMeasures` は読まない。oracle は `CANDIDATE-U-DOCSPLIT-027`〜`030` |

`DocSplitInput` は `{ sources: readonly DocSplitSource[]; baseline: DocSplitBaseline; previousBaseline: DocSplitBaseline | null; mergeBaseMeasures: DocSplitBaseline | null; renames: readonly DocRename[] }` で、各 field の意味は §5・§6 のとおりとする (`dev/docs/governance/coding-rules.md` の `max-source-params` = 引数 3 個の上限に合わせて 1 つの object にまとめる。#1307 で検出)。`DocSplitSource` は `{ path: string; text: string }`、`DocRename` は `{ from: string; to: string }`、`DocSplitBaseline` は `Readonly<Record<string, { lines: number; responsibilities: number | null }>>`。`checkDocSplit` は例外を握りつぶさず、読めない入力は `doc-split-input-unreadable` か `doc-split-baseline-base-unreadable` の finding にして `ok: false` を返す。

## 8. 配線と分割の手順

### 8.1 doctor と CLI

- doctor: check 名 `doc-split`、CI の doctor (governance hard gates) で fail-close する。`process-quality` の `checkL6Completion` と同じ `{ messages, ok }` の形で `checkDocSplit` を呼ぶ。
- PR 前に流す軽い CLI: `ut-tdd doc-split check`。`checkDocSplit` を直接呼び、メッセージを出し、`ok` なら exit 0、そうでなければ exit 1。読み取りだけを行い、harness.db にも `.ut-tdd/` にも書かない。doctor の singleton には入らない (走査は約 120 本の `.md` と `git` 2 回なので数秒以内に終わる)。CI の往復を待たずに、作業中の worktree で分かる。
- 縮小追従の CLI: `ut-tdd doc-split sync [--dry-run]` (§5.1)。`checkDocSplit` と同じ adapter で入力を作り、`shrinkDocSplitBaseline` の結果を `dev/docs/governance/doc-split-baseline.json` だけに書く。`untouched` が空なら exit 0、空でなければ exit 1。`.ut-tdd/` と harness.db には書かない。

### 8.2 PR の順序 (設計書保護 gate と両立させる)

設計書保護 gate は、`src/` か `dev/scripts/` を含む PR で `docs/design/` と `docs/test-design/` の M / D / R を拒否する (§3 / §4)。本件は gate の実装 (src) と、設計・test-design の昇格・分割 (docs) の両方を持つので、次の順に**別々の PR** で入れる。順序は同 gate §10.3 の三段階に本件の前後の PR を足したものである。

0. **契約 PR (docs と tests のみ)**: 本書と `L7-doc-split-gate-test-design.md` (候補 ID `CANDIDATE-U-DOCSPLIT-*`)。
1. **読み先の直し PR (src のみ。docs/design・docs/test-design に触れない)**: §8.3 の読み先を、分割後の複数文書でも動く形に直す。振る舞いは変えない (分割前の現行 repo でテストが同じ結果になる)。契約 PR の直後に入れる。入れるまで、新しい L6 文書が `L7-unit-test-design.md` を指さないため doctor の `l6-completion` が赤になる (§8.3 末尾)。
2. **登録 + Red PR (§10.3 の 1)**: 020 と 021 は実 repo を読むため、`src/doctor/test-repository-isolation.ts` の `repositoryReadContracts` に登録行を足す (src の変更は登録行と、§10.3 の 1' が許す契約形 stub・`DEFERRED_LINTS` 登録だけ。stub は fail-close の値だけを返す)。Red のテストは `it.fails` で、テスト名は候補 ID `CANDIDATE-U-DOCSPLIT-*` を引用する。登録は読むテストファイルと同じ PR でしか入れられない。
3. **昇格 PR (§10.3 の 2、src/scripts を含まない)**: L7 の候補 ID を正式 ID `U-DOCSPLIT-*` へ 1:1 で昇格し、テスト名の引用を同じ PR で書き換える。
4. **実装 PR (§10.3 の 3、Green)**: `it.fails` を `it` に戻し、手順 2 の stub を実装に置き換えて `DEFERRED_LINTS` の行を撤去し、`src/lint/doc-split*.ts`、doctor と CLI の配線、`dev/docs/governance/doc-split-baseline.json` の初期値を入れる。test-design は触らない。
5. **分割 PR (docs と tests のみ、§8.4)**: 文書の移動と、`doc-split-baseline.json` の縮小を**同じ PR** で出す。`src/` を含まないので設計書保護 gate に当たらない。

### 8.3 `L7-unit-test-design.md` を名指しで読む箇所と直し方 (手順 1 の PR で直す)

2026-10-14 の `origin/main` で `L7-unit-test-design.md` を名指しで読んでいる箇所を grep で全て挙げた。`src/lint/oracle-test-trace.ts` は名指しで読んでおらず、`docs/test-design/` を再帰的に走査する (`collectOracleDeclarationSites` と `collectOracleIds`) ので、分割の影響を受けない。文中の 2 箇所 (41 行目のコメントと 428 行目のメッセージ) の文言だけを、分割後の正本に合わせて直す。

| 箇所 | 読み方 | 分割後の直し方 |
|---|---|---|
| `src/lint/l6-completion.ts` 41 行 `PAIR_ARTIFACT_RE` | L6 文書の `pair_artifact` が `L7-unit-test-design.md` であることを固定で要求する | `docs/test-design/harness/` 配下で、相手の文書が実在し、相手がこの L6 文書を指すこと、に直す。固定の path を要求しない |
| 同 189〜203 行 `loadL6CompletionInputs` / `canLoadL6CompletionInputs` | `L7-unit-test-design.md` 1 本を `l7Text` に読み、`status` と、各 L6 文書のファイル名が含まれるか (`missingL7DocRefs`) を見る | `docs/test-design/harness/L7-*.md` を全て連結して `l7Text` にし、`status` は `L7-unit-test-design.md` が残るなら従来どおり、ファイル名の参照は連結した全文で探す |
| 同 `DOC_PLAN_RE` と `missingDocPlans` | 各 L6 文書に `plan:` 欄が必須 | 本書は PLAN を持たず `issue:` で出典を指す (PO の方針: 契約の置き場は設計文書と test-design だけ)。`plan:` か `issue:` のどちらかを満たせばよい、に直す |
| `src/lint/ddd-tdd-rules.ts` 191 行 `loadDddTddInputs` と 470 行 `unitOracleSubstanceViolations` | `L7-unit-test-design.md` を `l7Text` に読み、policy の不変条件 oracle が含まれるか (`invariantTraceViolations`) と、`U-` の行の substance を見る | `docs/test-design/harness/L7-*.md` を全て連結して `l7Text` にする。substance の検査は連結後の全行に掛ける |
| `dev/tests/vmodel-source-assets.test.ts` 239〜256 行 (`U-VMSRC-009`) | `L7-unit-test-design.md` 1 本だけから `CANDIDATE-*` の ID を集めて一意性を検査し、集合が空でないこと、`CANDIDATE-P-FSM-001` が無いこと、`P-FSM-001` / `I-DISP-001` の行があること、`CANDIDATE-I-SP-001` / `CANDIDATE-M-SP-001` があることを要求する | `docs/test-design/harness/` 直下の通常ファイル `L7-*.md` 全てを対象にし、宣言箇所だけから候補 ID を収集して一意性を検査する。分割先の候補宣言も検査対象になり、集合非空・P-FSM 不在・P-FSM / I-DISP の行・I-SP / M-SP の存在条件は維持する |
| `src/doctor/runtime-surface.ts` 94 行 | 必須ファイルとして存在だけを確認する | 分割後も `L7-unit-test-design.md` は残る (縮むだけで消えない) ので変更不要。残さない場合は、必須ファイルの一覧を分割後の文書に直す |
| `dev/tests/l6-completion.test.ts` 171 行 | 実 repo の `L7-unit-test-design.md` を読む | 連結した `l7Text` に直す |
| `src/handover/index.ts` 7 行、`src/runtime/session-log.ts` 5 行、`src/setup/index.ts` 6 行、`src/runtime/forced-stop.ts` 6 行 | コメントが `§1.x` の節を指すだけ (読まない) | 節が別文書へ移ったら、コメントの path を移動先に直す (分割 PR が `src/` を含まないよう、コメントの path は手順 1 の PR で「`L7-*.md` のいずれか」の書き方に直しておく) |
| `src/task/classify-policy.ts` 72 行、`src/task/proposal-document-packs-core.ts`、`src/task/proposal-document-packs-operations.ts` | 提案文書の path 一覧に固定で書く (存在は確認しない) | 分割後も `L7-unit-test-design.md` は残るため壊れない。新しい対の文書を提案に含めたいときは一覧に足す |
| `src/setup/vmodel-template-assets.ts` 68〜69 行 | consumer 向け template の `L7-unit-test-design.md` (別の文書) | 変更不要 (本 repo の文書ではない) |

候補 ID の宣言箇所は、既存形式 `CANDIDATE-[A-Z0-9-]+-[0-9]{3}` の ID を、バッククォートの対で囲んだ形 (quoted) または囲まない形 (bare) で認識する。(1) Markdown 表の先頭セルは、ID だけ、ID に括弧書き注記 (`(...)` または `（...）`) を続けた形、または ID の後に空白・`—`・空白・説明を続けた形を宣言とする。最後の形は既存の `L7-session-start-order-test-design.md` の受入候補に使われている。(2) 1〜6 段の ATX 見出しは、その ID で始まり、その後に見出し説明が続く行を宣言とする (いずれも先頭の空白は許す)。`参照: ID` のように ID より前に文字がある先頭セル、表の他セル、本文中の引用、§3 のコードフェンス内の例、L7 以外や直下でない文書は宣言に数えない。同じ宣言 ID が同一文書内または別文書に複数あれば重複として失敗させ、集合化による重複除去や除外リストは使わない。この収集規則は U-VMSRC-009 の候補宣言一意性専用であり、§3 の `l7-topic` 責務数 (表の全セルに現れる ID family 数) は変更しない。

単一 ID の宣言と、既存宣言群を指す範囲・列挙 (`001..008`、`001〜005`、`001 / 002`) は区別し、後者は参照とする。ID の前に説明がある見出しも宣言済み ID の説明・参照であり、宣言には数えない。本検査の対象 ID は上記の末尾3桁形式を維持し、末尾に英字等を足した枝番・変異識別子は含めない。これは従来の U-VMSRC-009 の ID 形式を変える改訂ではなく、枝番の新しい一意性検査や参照先存在検査を追加しない。これらの対象外条件は、quoted / bare の書式差を理由に宣言を落とすこととは区別する。

`function-spec.md` を名指しで読む箇所も、手順 1 の PR で次のように直す。

- `src/lint/l6-fr-coverage.ts` の 72 行 (`requiresSubstanceMarker`) は、path が `function-spec.md` で終わる行だけでなく、**frontmatter が `artifact_role: fr_contract` の L6 文書**も substance (型本体と pseudocode) の要求対象にする。FR registry (`l6-fr-coverage` が読む表) の `l6_spec` が指す文書が `fr_contract` のとき、その文書が対象になる。
- 同 160 行は、`function-spec.md` 専用の structured DbC table の検査 (`function_spec_missing_structured_dbc_table`) である。substance の検査とは別の条件なので、`requiresSubstanceMarker` の一覧に移動先を足すだけでは DbC 表の欠落を検出できなくなる。この条件も `function-spec.md` に加えて `artifact_role: fr_contract` の文書に掛ける。**分割 PR が FR 契約の節を移すときは、移動先の新しい文書の frontmatter に `artifact_role: fr_contract` を付ける** (§8.4 手順 2)。DbC 表を持たない移動先、または `fr_contract` の付け忘れ (検査対象から外れる) は、表欠落の負例 (L7 の `CANDIDATE-U-DOCSPLIT-025`) で、移動先の文書から DbC 表を消した fixture が `function_spec_missing_structured_dbc_table` で赤になることを確かめる。
- `src/lint/model-id-doc-drift.ts` 21 行の `MODEL_ID_DOC_DRIFT_TARGETS` と `src/plan/lint-policy.ts` 225 行の一覧は、文書の追加ごとに足すのをやめ、`docs/design/harness/` と `docs/test-design/harness/` 配下を再帰的に走査する形に直す。分割 PR が `src/` を含まなくて済む。

**既存検査との衝突 (本書の凍結時に判明)**: 現在の `l6-completion` は、§8.3 の最初の 3 行のとおり、新しい L6 文書に (1) `pair_artifact` が `L7-unit-test-design.md` であること、(2) `plan:` 欄、(3) `L7-unit-test-design.md` 内のファイル名の参照、を要求する。本書は `L7-unit-test-design.md` を触らず、PLAN も持たないので、手順 1 の PR を入れるまで doctor の `l6-completion` は赤になる。直し方の方式 (任意の `L7-*.md` を認める) は設計判断であり、レビューで確定する。

### 8.4 既存 2 本の分割 (手順 5 の PR)

検査を入れたあと、**1 人の担当が直列に**行う。並行して分割すると、分割そのものが肥大の原因だった衝突を再現するからである。1 PR = 1 文書とし、`function-spec.md`、`L7-unit-test-design.md` の順に進める。各 PR は docs と tests だけで、`src/` を含まない (含むと設計書保護 gate が文書の M / D / R を拒否する)。

1. 節を責務ごとに分ける案を作る。1 つの責務を、L6 側は `L6/<topic>.md`、L7 側は `L7-<topic>-test-design.md` の対にする。分け方の入力は §6 の finding が指す責務の名前と、実際の見出しの並びである。
2. 節を移す。**中身は変えない**。見出しの階層と本文を一字も変えずに移し、移動元には、移動先を指す 1 行だけを残すか、節ごと削る。新しい文書の frontmatter (layer / artifact_type / status / sub_doc / artifact_role / pair_artifact) と冒頭の marker だけを足す。FR 契約の節を移す場合は `artifact_role: fr_contract` を付け、registry の `l6_spec` を移動先に更新する (§8.3)。
3. 中身が変わっていないことを機械で確かめる。移動の前後で、(移動元の全行の多重集合) と (移動先の全文書の本文行の多重集合) の差が、足した frontmatter と marker と指示行だけであること。
4. `dev/docs/governance/doc-split-baseline.json` の該当行を、同じ PR で実測値に減らす (縮んだのに更新しないと `doc-split-stale-baseline`)。上限の内側に収まったら行を消す。020 の期待値 (baseline の文書数) が変わるときは、L7 の 020 と、それを検証するテストを同じ PR で改訂する。
5. §8.3 の読み先は手順 1 の PR で直してあるので、この PR は読み先を直さない。連結の対象 (`L7-*.md` 全て、`fr_contract`) に移動先が自動で入ることを、実 repo の回帰 (`l6-completion`、`ddd-tdd-rules`、`l6-fr-coverage`、`U-VMSRC-009`) が緑のままであることで確かめる。

## 9. 不変条件 (DbC)

- Pre: 入力は走査対象の文書の path と内容の列、baseline、比較元の baseline (`previousBaseline`、無ければ `null`)、rename の列、初回記録のときの merge-base の実測 (`mergeBaseMeasures`、それ以外は `null`)。読み取りだけを行い、ファイルを書かない。
- Post: `ok` は `doc-split-required` / `doc-split-stale-baseline` / `doc-split-class-changed` / `doc-split-baseline-grown` / `doc-split-initial-baseline-new-entry` / `doc-split-initial-baseline-grown` / `doc-split-baseline-base-unreadable` / `doc-split-input-unreadable` が 0 件のときだけ true。finding は入力の順序に依存せず、一意に並ぶ。同じ入力から必ず同じ出力を返す (純粋性)。`shrinkDocSplitBaseline` の結果は、`untouched` に載らなかった行について、実測と一致するか、行が無いかのどちらかで、baseline の値を増やさず、baseline に行を足さない (§5.1)。
- Invariant: 値は §3 の定義だけで測り、frontmatter・更新日・git の履歴を推測に使わない (rename の列は adapter が git から得た入力であり、純粋関数は git を読まない)。書式 (見出しの階層、ID のセルの位置) と path (子ディレクトリ、`L7-` の prefix) の変更だけでは測定値と種別が緩まない (§2 / §3)。閾値の変更は設計の改訂であり、baseline の追記では通らない (`doc-split-baseline-grown`)。分割で文書の中身を変えない (§8.4 の手順 3)。

## 10. 範囲外

- 文書の意味的な責務の分け方の良し悪し。本検査は見出しと表の ID の数だけを数え、「どの節がどの責務か」は分割する担当が決める。同じ見出しの下に別の責務を詰める、1 つの表の ID を使い回す、といった意味的な詰め込みは、書式を変えない回避であり、機械では止まらない (review が見る)。
- `docs/plans/`、`docs/governance/`、`docs/adr/` の肥大 (対象は設計と test-design だけ)。
- 実行時間や commit の頻度 (文書の更新頻度) による判定。

## 11. 根拠

- issue #1032 (PO 指摘 2026-10-14: 「そもそも設計が 1 枚のドキュメントに依存しすぎ」「文書分割自体が機能してないのが問題。ここもルールやゲートで分割指示が出るようにすべき」)。
- 2026-10-14 の実測: 肥大した 2 本 (`function-spec.md`、`L7-unit-test-design.md`)、同日の設計還流で open の branch 9 本と 7 本が同じ文書を同時に変更。責務の数え方の再測定 (`##`〜`######` の全見出しの合計、表の全セルの family) もこの日の `origin/main` の対象 123 本で行った。
- baseline の型: `dev/docs/design/harness/L6-function-design/windows-hide-spawn-guard.md` (issue #693) §4。
- PR の順序: `dev/docs/design/harness/L6-function-design/design-protection-diff-gate.md` §3 / §4 / §10.2 / §10.3。
