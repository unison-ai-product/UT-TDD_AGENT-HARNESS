---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_consumer_screen_population
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-screen-population-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2269
---

> **L6 contract marker**: `deriveScreenPopulation(input) => ScreenPopulationResult` (consumer の静的 HTML プロトのリンクから画面の母集団を出し、L2 の画面一覧・主要遷移と両方向で突き合わせて finding の一覧を返す純関数。`src/lint/screen-population.ts` に置く) と、doctor profile `consumer-screen-population` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `input` は読み取り関数 `read` / `exists` / `listHtml` の 3 つと、任意の `prototypeRoot` で、何も書き換えない。post: 結果の状態は `pass` / `warn` / `not-applicable` の 3 つで **`fail` は無く、exit code は常に 0** である。invariant: 設計書の画面名からプロトの path を推測しない。JS で作るリンクは拾えないと明示し、件数だけ報告する。oracle は `dev/docs/test-design/harness/L7-unit/L7-consumer-screen-population-test-design.md` の `CANDIDATE-U-SCRPOP-001`〜`017` が固定する (正式 ID への昇格は src を含まない昇格 PR で行う)。

# プロトのリンクから出す画面の母集団の突き合わせ — 関数設計 (Issue #2269、親 #1927、Pack #23 の 3)

## 1. 目的と位置付け

consumer で「1 ページ = 1 チケット = 1 PR」の決まりだけがあり、全体の画面遷移図が無いまま 40 画面以上を足した結果、メニュー名と飛び先が合わない入口と、行き先の無い導線が出た (Pack #23)。DoR (#1928) の L2 screen list の行は「全画面に状態・遷移・要件 ID がある」だが、「全画面」の母集団が設計書の自己申告なので、書かれていない画面は検査の外に落ちる。

本書は、母集団をプロトの静的リンクから機械で出し、設計書の画面一覧と 5-2 主要遷移を両方向で突き合わせて**警告だけ**を出す契約を置く。判断 (advisor `claude-fable-5-2`、2026-12-07): 採る。高影響境界ではない。#1929 (DoR の警告モード) には足さない。#1928 の DoR 契約は closed で、行を足すなら改訂 (pair-freeze) が要り、#1929 は完了条件が固定されているためである。したがって別 profile とし、DoR の `consumer-design-phase` の 4 検査と exit 契約は変えない。

## 2. 入力と対応のキー

- 入力 `input`: `read(path) => string | undefined`、`exists(path) => boolean`、`listHtml(dir) => string[]` (dir 以下の `.html` / `.htm` を再帰で列挙した repo 相対 path。`prototypeRoot` を与えたときだけ呼ぶ)、設定 `prototypeRoot?: string` (repo 相対 dir。無ければ推測しない)。ネットワークも git も使わない。
- 画面一覧は DoR §3 と同じ `docs/design/L2-screen/screen-list.md` の `#### 第4章 画面一覧` の表、遷移は `##### 5-2 主要遷移` の表 (header に `遷移元` `遷移先`) を、`consumer-trace.ts` と同じ表の読み方 (header の名前で列を引く。余分な列を許す、`consumer-trace-gates.md` §6.2) で読む。
- **対応のキー**: 第4章の表に**任意列 `プロトのパス`** を足す。値は repo 相対 path で、複数は `、` `,` 空白で区切る (`consumer-trace.ts` の `REF_SEPARATOR`)。fragment (`#...`) と query (`?...`) は捨てる。絶対 path と `..` を含む path は `screen_pop.path_invalid` で、読まない。同じ path を 2 画面以上が宣言してよい (1 つの HTML に複数画面を持つプロト)。
- 列 `プロトのパス` が表に無いとき、finding は `screen_pop.key_column_missing` の 1 件だけで、以降の突き合わせは行わない。名前や ID から path を推測する規則は持たない。
- テンプレート (`product/parts/templates/design/L2-screen-list.md`) へ列を足す変更は、`状態` 列と同じ扱い (DoR §10 の O1) で、本書の範囲外である (配布は Pack の公開 tag を要する)。

## 3. 母集団の出し方

- **seed**: 第4章で宣言された path のうち、`exists` が真のもの。`prototypeRoot` が与えられたときは、`listHtml(prototypeRoot)` の全 path も母集団に足す (どこからもリンクされない孤立した HTML を見るため。指定が無ければ孤立 HTML は見えず、summary に `root=unset` と出す)。
- **閉包**: seed の HTML から静的リンクを辿り、repo 内で `exists` が真の `.html` / `.htm` を母集団に加える。繰り返しは訪問済みで止める。
- **静的リンクとして数えるもの**: `<a href>`、`<area href>`、`<form action>`、`<meta http-equiv="refresh" content="…url=…">`。
- **抽出の方法**: 新規の依存を足さない。HTML のコメント、`<script>`、`<style>`、`<template>` の内側を取り除いてから、タグの属性を字句で読む。この中の `<a>` は数えない。
- **解決の規則**: 相対 path はそのリンクを持つ HTML の dir から解決する。fragment と query を捨て、`%XX` は decode する (日本語のファイル名)。末尾が `/` なら `index.html` を補う。`exists` は**大文字小文字を区別して**問う (Windows で通り Linux の CI で dead になる差を隠さない)。`//` 始まり (scheme-relative URL、`//host/...`) は外部として、`/` 始まりの判定より先に除外する。`/` 始まりの href は、`prototypeRoot` があればその root 相対、無ければ**解決不能**として辿らず、`unresolvable` の件数に数える (dead にしない)。`<base href>` を持つ HTML は、その HTML の相対解決を行わず `screen_pop.base_href_unsupported:<path>` を 1 件返す。
- **辿らないもの**: 外部 URL (`scheme://` と `//host/...`)、`mailto:`、`tel:`、`javascript:`、`#` だけの href (自己リンク)、拡張子が `.html` / `.htm` でも `/` 終わりでもない参照 (`/submit` や `.pdf` など。サーバ endpoint や資産で、画面ではない)。これらは dead にも母集団にも数えない。

## 4. 突き合わせと finding

finding は `screen_pop.<種別>:<subject>` の文字列で、種別は次の 8 つである。

| 種別 | 条件 | subject |
| --- | --- | --- |
| `key_column_missing` | §2 の列が無い (この 1 件だけを返す) | `DOC-L2-SCREEN` |
| `path_unset` | 画面の行で `プロトのパス` が空 (未記入。着手前であることが多い) | `<画面ID>` |
| `path_unresolvable` | 宣言した path が `exists` で偽、または拡張子が HTML でない | `<画面ID>:<path>` |
| `path_invalid` | 絶対 path または `..` を含む path | `<画面ID>:<path>` |
| `proto_only` | 母集団にあり、どの画面の行も宣言していない HTML (設計書に無い画面) | `<path>` |
| `dead_link` | §3 の静的リンクのうち、解決できて、`.html` / `.htm` または `/` 終わりを指し、`exists` が偽 (行き先の無い導線) | `<元 path>-><href>` |
| `transition_doc_only` | 5-2 の 1 行 (遷移元 ID → 遷移先 ID) に対応する静的リンクが無い | `<遷移元ID>-><遷移先ID>` |
| `transition_proto_only` | 宣言済みの 2 画面の間に静的リンクがあるが、5-2 に行が無い。**集約して 1 件**だけ返す | `count=<N>` と、先頭 5 組の例 |

- `path_unset` と `path_unresolvable` は別の事象 (未着手と壊れ) なので、種別を分ける。
- **5-2 との対応の粒度**は、ID → path → リンクの 2 段である。5-2 の `遷移元` `遷移先` のセルは `REF_SEPARATOR` で分け、複数の ID があれば直積で組にする。1 組が成り立つのは、遷移元のいずれかの path の HTML から、遷移先のいずれかの path の HTML へ、静的リンクが 1 本以上あるときである。**`操作` 列は使わない**。
- 遷移元と遷移先が同じ path を共有する組 (1 つの HTML に複数画面) と、同一の HTML への自己リンクは、静的には判定できないので `transition_doc_only` にも `transition_proto_only` にも数えず、`indeterminate` の件数に数える。
- `transition_proto_only` は主要遷移の表に網羅性を要求しない。共通のメニューだけで N×(N−1) 件の finding が出て読まれなくなるのを避けるため、個々の組を finding にせず件数に畳む。

## 5. 結果の状態と summary

| 状態 | 条件 | exit |
| --- | --- | --- |
| `pass` | finding が 0 件 | 0 |
| `warn` | finding が 1 件以上 | 0 |
| `not-applicable` | 画面一覧が読めない、または画面が 0 件 (理由を出す) | 0 |

- **`fail` は無い**。JS で作るリンクは拾えず偽の欠けが出るので、fail-close にしない。fail-close へ移す変更は本書の改訂 (pair-freeze) を要する。
- summary は、種別ごとの件数、`population` (母集団の HTML 数)、`declared` (宣言された画面の数)、`skipped_dynamic`、`unresolvable`、`indeterminate`、`root=<dir または unset>` を**必ず**出す。
- `skipped_dynamic` は、リンクとして数えなかった動的な遷移の兆候の件数である。`onclick` 属性、`<script>` 内の `location` / `window.open` / `history.` の文字列を、1 つの HTML あたりの出現の有無で数える。**finding にはしない**。1 以上のとき、summary に「母集団は下限値である」と出し、`proto_only` がゼロでも「漏れなし」とは表示しない。
- `warn` を `pass` に数えない。finding があるのに exit 0 のとき、出力に件数を必ず出す (silent green を作らない、DoR §8 と同じ)。

## 6. 実装の形

- 純関数 `deriveScreenPopulation(input) => ScreenPopulationResult` を `src/lint/screen-population.ts` に置く。`ScreenPopulationResult` は `{ state, findings: string[], summary }`。出力の並びは入力の順序に依らず、種別、subject の辞書順とする。
- doctor profile `consumer-screen-population` を足す。`audience: "consumer"`、`sourceOnly: false`、`invocation: "registry"`、段は advisory に固定する (`--strict` は設けない)。`prototypeRoot` は profile の任意引数 `--prototype-root <dir>` で渡す。
- DoR (`consumer-dor`) と `consumer-design-phase` へは足さない。生成する consumer workflow へも足さない (advisory のため。足す判断は本書の改訂で行う)。
- 何も書き込まない (読み取り専用)。

## 7. 実装の順序と記録

1. 本書と L7 を pair-freeze する (非著者 family の review を経る)。
2. Red: `CANDIDATE-U-SCRPOP-*` を `it.fails` で入れる。Green: 実装し `it` に戻す。
3. 静的 HTML のプロトを持つ fixture (consumer 1 件、または同等の合成 fixture) で試走し、種別ごとの件数、`skipped_dynamic` の比率、`transition_proto_only` の件数を #2269 のコメントに記録する。実測の前に、偽陽性の少なさを主張しない。

## 8. 範囲外と不変条件

範囲外: HTML の意味の判定 (画面名とメニュー名の一致、画像や文言)、動的に作るリンクの追跡、ブラウザでの描画、プロトの画面状態 (#1945 の workflow 検出、#790)、fail-close 化。

不変条件 (DbC):

- I1: exit code は finding の有無に依らず 0 である。
- I2: 画面の ID や名前から path を推測しない。キーは `プロトのパス` 列だけである。
- I3: 動的リンクの兆候は件数だけで、finding にしない。1 以上なら母集団は下限値と明示する。
- I4: 同じ入力は、入力の順序に依らず同じ出力を返す。入力を書き換えない。
- I5: `read` / `exists` / `listHtml` 以外の I/O をしない。repo の外を読まない。

## 9. oracle

`CANDIDATE-U-SCRPOP-001`〜`017` (`dev/docs/test-design/harness/L7-unit/L7-consumer-screen-population-test-design.md`。共有の `L7-unit-test-design.md` には足さない)。
