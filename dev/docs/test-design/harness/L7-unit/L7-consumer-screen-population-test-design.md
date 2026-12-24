---
title: "L7 consumer の画面母集団の突き合わせ テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-screen-population.md
status: confirmed
updated: 2026-12-07
issue: 2269
---

# consumer の画面母集団の突き合わせ テスト設計 (issue #2269)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/consumer-screen-population.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない。本書が oracle の正本であり、`CANDIDATE-U-SCRPOP-001`〜`017` を候補として宣言する。昇格・実装は別 PR である。Red は `it.fails` で先に入れ、Green で `it` に戻す。テストは OS で skip しない (`skipIf` を `win32` で使わない)。path は常に `/` 区切りの repo 相対で扱うので、Windows でも同じ結果になる。

## 2. fixtures

すべてメモリ上の `{ read, exists, listHtml }` で作る使い捨ての入力で、実 repo を対象にしない。`pop-ok` は全ての検査を同時に満たす基準の入力で、各 oracle は `pop-ok` に**1 つだけ**変更を加えた入力を使う。

`pop-ok` の内容:

| path | 内容 |
| --- | --- |
| `docs/design/L2-screen/screen-list.md` | 第4章 画面一覧の表 (列は `画面ID` `画面名称` `概要` `関連機能` `ロール` `プロトのパス`)。`SC-001` (`proto/login.html`)、`SC-002` (`proto/home.html`)、`SC-003` (`proto/detail.html`)。`##### 5-2 主要遷移` の表 (列は `No` `遷移元` `操作` `遷移先`) に `SC-001`→`SC-002`、`SC-002`→`SC-003` の 2 行 |
| `proto/login.html` | `<a href="home.html">` のみ |
| `proto/home.html` | `<a href="detail.html">`、`<a href="https://example.com/">` |
| `proto/detail.html` | リンクなし |

`pop-ok` の期待は、finding 0 件、状態 `pass`、summary `population=3 declared=3 skipped_dynamic=0 root=unset` である。`prototypeRoot` は、使う oracle だけで `proto` を与える。HTML 側の 1 つだけの変更は、該当 path の内容を差し替えて作る。

## 3. 正式 oracle matrix (候補)

| Candidate | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-SCRPOP-001` | `pop-ok` から `プロトのパス` 列を除いた表 (`proto/` の HTML は残す) | finding は `screen_pop.key_column_missing:DOC-L2-SCREEN` の 1 件だけ。`proto_only` も `transition_*` も出ない。状態 `warn`、exit 0 | `SC-001` → `login.html` のように ID や名前から path を推測して突き合わせる / 列が無くても閉包を走らせる |
| `CANDIDATE-U-SCRPOP-002` | `SC-002` の `プロトのパス` を空にした入力と、`SC-003` の path を実在しない `proto/gone.html` にした入力 (別々) | 前者は `screen_pop.path_unset:SC-002`、後者は `screen_pop.path_unresolvable:SC-003:proto/gone.html`。2 つは別の種別 | 未記入と実在しない path を 1 つの種別に潰す / 空の path を実在しないとして数える |
| `CANDIDATE-U-SCRPOP-003` | `SC-002` の path を `../outside/home.html`、別の入力で `/etc/home.html` と `C:/x/home.html` にする。`read` / `exists` の呼び出しを記録する | いずれも `screen_pop.path_invalid:SC-002:<path>`。その path に対する `read` / `exists` の呼び出しが 0 回 | `..` を正規化して読む / 絶対 path を repo の外から読む |
| `CANDIDATE-U-SCRPOP-004` | `proto/detail.html` が `<a href="extra.html">` を持ち、`proto/extra.html` (宣言する行なし) が `<a href="deep.html">` を、`proto/deep.html` (宣言する行なし) がリンクなし。`proto/orphan.html` はどこからもリンクされず、`prototypeRoot` は未指定 | `screen_pop.proto_only:proto/extra.html` と `screen_pop.proto_only:proto/deep.html` の 2 件 (推移して辿る)。`orphan.html` は出ない。summary は `population=5 root=unset` | 宣言された seed の直接の隣だけを見る / 閉包を辿らず 1 段で止める / `proto/` を勝手に走査して `orphan.html` を足す |
| `CANDIDATE-U-SCRPOP-005` | 004 の入力に `prototypeRoot="proto"` を与える (`listHtml` は 6 つの HTML を返す) | `screen_pop.proto_only` が `extra.html` `deep.html` `orphan.html` の 3 件。summary は `population=6 root=proto` | `prototypeRoot` を無視する / 孤立 HTML を `dead_link` に数える |
| `CANDIDATE-U-SCRPOP-006` | `pop-ok` の `proto/home.html` に、`detail.html` へのリンクを残したまま次の href を 1 つ足す 6 入力 (別々): (i) `missing.html`、(ii) `/submit`、(iii) `doc.pdf`、(iv) `/abs/page.html` (`prototypeRoot` 未指定)、(v) `/abs/page.html` で `prototypeRoot="proto"` かつ `proto/abs/page.html` が実在 (どの画面も宣言しない)、(vi) `//cdn.example/page.html` を `prototypeRoot` 未指定と `prototypeRoot="proto"` の両方で (`proto/cdn.example/page.html` も実在させる) | (i) は `screen_pop.dead_link:proto/home.html->missing.html` の 1 件だけ。(ii)(iii) は finding 0 件。(iv) は finding 0 件で summary の `unresolvable=1`。(v) は `screen_pop.proto_only:proto/abs/page.html` の 1 件だけ (母集団に入る)。(vi) は `prototypeRoot` 未指定では finding 0 件で、`unresolvable` に数えず、母集団に `proto/cdn.example/page.html` が入らない (外部として除外)。`prototypeRoot="proto"` では `listHtml` が `proto/cdn.example/page.html` を列挙するため `screen_pop.proto_only:proto/cdn.example/page.html` の 1 件だけが出る (root 走査による母集団であり、リンクの閉包ではない)。どちらも `dead_link` と `unresolvable` は出ず、外部 href を辿った結果にならない | 存在しない参照をすべて dead にする / `/` 始まりを repo の root 相対として解決して dead にする / endpoint と資産を dead にする / `//host` を root 相対として扱い dead にする、または root 相対で解決して母集団に足す |
| `CANDIDATE-U-SCRPOP-007` | `proto/home.html` に次を足した入力 (別々): `<a href="mailto:a@b.c">`、`<a href="tel:123">`、`<a href="javascript:void(0)">`、`<a href="#top">`、`<!-- <a href="ghost.html"> -->`、`<script>var s='<a href="ghost.html">'</script>`、`<template><a href="ghost.html"></template>` | いずれも finding 0 件、`dead_link` を出さず母集団に `ghost.html` が入らない。`<script>` の入力では `skipped_dynamic` は 1 以上にならない (文字列に `location` が無いため) | 生の文字列を正規表現で走査してコメントと script 内の `<a>` を拾う / 外部と `javascript:` を辿る |
| `CANDIDATE-U-SCRPOP-008` | 解決の規則: (i) `proto/home.html` が `<a href="sub/">` を持ち `proto/sub/index.html` が実在、(ii) `<a href="%E8%A9%B3%E7%B4%B0.html">` で `proto/詳細.html` が実在、(iii) `<a href="Detail.html">` で実在するのは `proto/detail.html` (大文字小文字だけ違う)、(iv) `<a href="detail.html?tab=2#x">` | (i) と (ii) と (iv) は `dead_link` 0 件で、辿った先が母集団に入る。(iii) は `screen_pop.dead_link:proto/home.html->Detail.html` | ディレクトリ href を dead にする / percent-encoding を decode しない / 大文字小文字を区別せず Windows だけ通る / query と fragment を落とさずに探す |
| `CANDIDATE-U-SCRPOP-009` | `proto/home.html` が `<base href="/app/">` を持つ入力 | `screen_pop.base_href_unsupported:proto/home.html` の 1 件。この HTML の相対リンクは解決されず、`SC-002`→`SC-003` は `transition_doc_only` に数えず `indeterminate` に数える。`dead_link` は出ない | `<base>` を無視して相対解決し偽の dead を出す / `<base>` を黙って捨てる |
| `CANDIDATE-U-SCRPOP-010` | `proto/home.html` から `<a href="detail.html">` を除いた入力 (5-2 に `SC-002`→`SC-003` の行は残る) | `screen_pop.transition_doc_only:SC-002->SC-003` の 1 件。リンクがある `pop-ok` では 0 件 | 遷移の表を読まずに画面の存在だけ見る / 遷移元と遷移先を逆に突き合わせる (逆向きリンクで満たされたと判定する) |
| `CANDIDATE-U-SCRPOP-011` | 対応の粒度: (i) `SC-002` が `proto/home.html、proto/home2.html` を宣言し、リンクは `home2.html` → `detail.html` にだけある。(ii) 5-2 の 1 行の `遷移先` が `SC-003、SC-004` (`SC-004` は `proto/other.html` でリンクなし)。(iii) `遷移元` が `操作` 列の文言違いの行 | (i) は `transition_doc_only` 0 件 (いずれかの path で足りる)。(ii) は `SC-002->SC-004` の 1 件だけ (直積で組にし、`SC-003` は成り立つ)。(iii) `操作` 列の値を変えても結果が変わらない | 先頭の path だけを見る / 複数 ID のセルを 1 つの文字列として探して全て不成立にする / `操作` 列を突き合わせに使う |
| `CANDIDATE-U-SCRPOP-012` | `SC-002` と `SC-003` が同じ `proto/app.html` を `#home` `#detail` 付きで宣言する入力 (5-2 に `SC-002`→`SC-003`)。もう 1 つ、`proto/home.html` に `<a href="#section">` と `<a href="home.html">` の自己リンクだけがある入力 | 前者は `transition_doc_only` 0 件で `indeterminate` に 1 以上。後者の自己リンクは `transition_proto_only` に数えない。いずれも `path_unresolvable` を出さない | fragment を捨てて同じ path の 2 画面の遷移を未達と判定する (SPA 風プロトで全滅) / 自己リンクを遷移に数える |
| `CANDIDATE-U-SCRPOP-013` | 6 画面 (`SC-001`〜`SC-006`) を宣言し、全 HTML が共通メニューとして互いに全リンクを持つ (30 組)。5-2 には 2 行だけ | `transition_proto_only` は **1 件**で subject は `count=28` と先頭 5 組の例。個々の組を finding にしない。`操作` 列は読まない | 組ごとに finding を出して 28 件に膨らむ / 5-2 の網羅性を要求して主要遷移の意味を変える / 件数を出さずに握りつぶす |
| `CANDIDATE-U-SCRPOP-014` | 動的リンク: `proto/home.html` に `<button onclick="location.href='detail.html'">` のみ (静的リンクなし)、`proto/login.html` に `<script>window.open('x.html')</script>`、他の 1 つは静的リンクのみ | `skipped_dynamic=2`。動的なものは finding にならない。このとき summary に「母集団は下限値である」と出る。静的リンクのみの HTML は数えない。`pop-ok` では `skipped_dynamic=0` で下限値の表示が出ない | 動的を finding にして偽の欠けを警告に混ぜる / 件数を出さず黙る / `proto_only` ゼロを「漏れなし」と表示する |
| `CANDIDATE-U-SCRPOP-015` | リンクの種類: (i) `<area href="detail.html">`、(ii) `<form action="detail.html">`、(iii) `<meta http-equiv="refresh" content="0; url=detail.html">`、(iv) `href` を持たない `<a name="x">`、をそれぞれ `proto/home.html` に置く (他の 3 つは静的リンクを持たない) | (i)〜(iii) は `SC-002`→`SC-003` を満たす (`transition_doc_only` 0 件)。(iv) は何も満たさない | `<a>` だけを数えて他の 3 種を落とす / `href` 無しの `<a>` を空のリンクとして dead にする |
| `CANDIDATE-U-SCRPOP-016` | 状態と exit: (a) finding 0 件、(b) finding あり (`dead_link` と `proto_only`)、(c) 画面一覧が無い、(d) 表はあるが画面が 0 行 | (a) `pass`。(b) `warn` で exit 0、summary に種別ごとの件数。(c)(d) `not-applicable` で理由を出し exit 0。いずれも exit 1 にならず、`warn` は `pass` に数えない | finding があると exit 1 にする / `fail` 状態を持つ / `warn` を `pass` に数える / 画面が 0 件を `pass` にする |
| `CANDIDATE-U-SCRPOP-017` | 決定性と既存の検査との両立: (i) `pop-ok` の表の行と HTML の列挙の順序を入れ替えて 2 回渡す。(ii) 003 と 004 を合わせた入力 (複数の finding) を 2 回。(iii) `pop-ok` の第4章に `プロトのパス` 列を足した表を、既存の `analyzeConsumerG1Trace` / `analyzeConsumerG3Trace` と DoR の `evaluateDefinitionOfReady` にそのまま渡す | (i)(ii) は出力 (finding の並び、summary) が完全に一致し、並びは種別、subject の辞書順。入力の `read` が返した文字列は書き換えられない。(iii) は列を足す前と同じ finding 集合で、新たな `dor.required_column_missing` や `dor.trace` を増やさない | 入力の順序で出力が変わる / 結果を入力の配列に書き戻す / 列を足すと既存の表の parser が列数や順序で壊れる |

## 4. 運用

- 実装の Green の前に、各 oracle が Red だった証拠として、関数が未実装の import 失敗ではなく、期待の assertion の失敗で落ちることを確かめる (空の関数を置いた Red)。
- Green にした後、正式 ID ごとに L6 の規則を 1 本だけ殺す mutation を手元で入れ (commit しない)、該当の行が fail することを確かめ、そのログを PR の証跡に残す。
- 静的 HTML のプロトを持つ fixture での試走の件数 (種別ごと、`skipped_dynamic` の比率、`transition_proto_only` の件数) は、#2269 の完了条件であり、Green の PR で記録する。本書の oracle は合成 fixture の挙動を固定するもので、実 consumer での偽陽性の少なさを主張しない。
- 5-2 の `操作` 列と、HTML の見た目・文言は oracle の対象外である (L6 §8)。
