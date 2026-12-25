---
title: "L7 consumer の調査文書の参照検査テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-research-references.md
status: confirmed
updated: 2026-12-07
issue: 2270
---

# consumer の調査文書の参照検査テスト設計 (issue #2270)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/consumer-research-references.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない (shared file の直列化規律)。本書が oracle の正本であり、`CANDIDATE-U-RRF-001`〜`028` を候補として宣言する。昇格・実装は別 PR である。Red は `it.fails` で先に入れ、Green で `it` に戻す (設計書保護 gate)。
実行環境による分岐 (`skipIf` など、win32 を除く分岐) は置かない。Windows と Linux で同じ入力が同じ結果になることが、`CANDIDATE-U-RRF-011` の前提である。

## 2. fixtures

すべてメモリ上の `{ read, tracked }` と宣言 (`researchPathPrefixes`、`screenPathPrefixes`) で作る使い捨ての入力で、実 repo を対象にしない。`rrf-ok` は全ての検査を同時に満たす基準の入力で、各 oracle は `rrf-ok` に**1 つだけ**変更を加えた入力を使う。

`rrf-ok` の内容。

| 項目 | 内容 |
| --- | --- |
| 宣言 | `researchPathPrefixes = ["docs/research/"]`、`screenPathPrefixes` は未宣言 (`docs/design/L2-screen/` だけ) |
| `tracked` | `docs/research/a.md`、`docs/research/shots/s1.png`、`docs/research/shots/s2.png`、`docs/design/L2-screen/screen-list.md`、`docs/img/x.png` |
| `docs/research/a.md` | `[参考](shots/s1.png)` と `![画面](shots/s2.png)` を本文に持つ (どちらも `tracked` に在る) |
| `pr` | `changedPaths = ["docs/design/L2-screen/screen-list.md"]`、`body` に `[調査](docs/research/a.md)`、`addedLines` は空 (`{ line, text }` の配列) |

## 3. 候補の oracle

以下は契約からの転記であり、実行済み・Green・正式 oracle 昇格を主張しない。`findings` は辞書順の配列である。

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `CANDIDATE-U-RRF-001` | `rrf-ok` | 状態 `pass`、`findings` は空、`measurements.explicitRefs` は 2、`orphanImages` は空。exit 0 | 正しい入力で警告する / 状態を `pass` と出さない / `pr` の本文のリンクを検査 A の数に混ぜる |
| `CANDIDATE-U-RRF-002` | (a) `researchPathPrefixes` を未宣言にし、`docs/research/a.md` のリンク先を壊す。(b) 同じく `pr` も与える | どちらも状態 `not-applicable`、理由 `調査置き場の未宣言`、`findings` は空、未宣言の旨の 1 行が出る。exit 0 | 未宣言のとき `docs/research/` を既定として検査する (consumer の置き場の規約を新設する) / 黙って `pass` にする |
| `CANDIDATE-U-RRF-003` | `a.md` の `![画面](shots/s2.png)` の `s2.png` を `tracked` から除く | `findings` は `research.ref_missing:docs/research/a.md:docs/research/shots/s2.png` の 1 件だけ。状態 `warn`、exit 0 | 画像 (`!`) を検査せずリンクだけ見る / 存在しないのに `pass` にする / exit を 1 にする |
| `CANDIDATE-U-RRF-004` | `a.md` に、同じ存在しない `shots/none.png` を 2 回書く | `research.ref_missing` は 1 件に畳まれる (件数は 1) | 同じ (文書, path) を重複して数える |
| `CANDIDATE-U-RRF-005` | `a.md` に `[x](https://example.com/a.png)`、`[m](mailto:a@b.c)`、`[t](#top)`、`[p](//cdn.example/a.png)` を足す (どれも実在しない) | `findings` は空 | 外部 URL・アンカーを path として存在検査する / 取得を試みる |
| `CANDIDATE-U-RRF-006` | `a.md` に、(a) バッククォート 3 個のフェンス、(b) `~~~` のフェンス、(c) 4 個の空白のインデントのコードブロックを作り、それぞれの中に存在しない `[x](none.png)` を置く | `findings` は空 | 生の本文を走査し、コードの例のリンクを拾う / `~~~` を閉じ忘れて後続を全て読み飛ばす (後続の本物のリンクを落とす) |
| `CANDIDATE-U-RRF-007` | `a.md` に、backtick の `` `docs/research/none.png` ``、地の文の「画面を撮影した (docs/research/none2.png に保存)」、`` `~/.ssh` ``、`` `docs/templates/vmodel/*.md` `` を足す | `findings` は空 | backtick や自然文から path を拾う (事象を意味判定で拾おうとして誤検出を量産する) |
| `CANDIDATE-U-RRF-008` | (a) `a.md` に `[y](../img/x.png)` を足す (`docs/img/x.png` が在る)。(b) `[z](/docs/img/x.png)` (ルート基準) を足す。(c) `[w](../img/none.png)` | (a)(b) は finding なし。(c) は `research.ref_missing:docs/research/a.md:docs/img/none.png` の 1 件だけ | 解決を常に repo ルート基準にする (`../img/x.png` が missing になる) / 常にファイル基準にして `/` で始まる path を壊す |
| `CANDIDATE-U-RRF-009` | `a.md` に `[o](../../../outside.png)` を足す | `findings` は `research.ref_outside_repo:docs/research/a.md:../../../outside.png` の 1 件だけ (`ref_missing` は出ない) | repo の外を指すリンクを `tracked` に無いだけの `ref_missing` にする / 畳んだ結果が負の階層になっても検査を通す |
| `CANDIDATE-U-RRF-010` | `tracked` に `docs/research/shots/画面 1.png` を足し、`a.md` に (a) `[a](shots/%E7%94%BB%E9%9D%A2%201.png)`、(b) `[b](<shots/画面 1.png>)`、(c) `[c](shots/s1.png "題")` を足す | どれも finding なし | percent-encoding を復号せず生の文字列で比べる / `<>` と title を path に含める |
| `CANDIDATE-U-RRF-011` | `a.md` に `[c](shots/S1.png)` を足す (`tracked` には `s1.png` だけ) | `research.ref_missing:docs/research/a.md:docs/research/shots/S1.png` の 1 件だけ | 大文字小文字を無視して比べ、Windows の作業ツリーで通り Linux の CI で落ちる差を作る |
| `CANDIDATE-U-RRF-012` | (a) `s2.png` を `tracked` から除くが、`read` では存在を示す (作業ツリーには在る未追跡の file を模す)。(b) `a.md` に `[d](shots/)` を足す | (a) `ref_missing` の 1 件 (`tracked` だけが根拠)。(b) finding なし (ディレクトリへのリンクは `tracked` に `shots/` 配下があれば通る) | 作業ツリーの存在で判定し、未追跡・ignore された画像で通す (事象の再発) / ディレクトリへのリンクを missing にする |
| `CANDIDATE-U-RRF-013` | `a.md` に `[e](shots/s1.png?raw=1)`、`[f](a.md#top)`、`[g](shots/s1.png#frag)` を足す | どれも finding なし | `#` や `?` を残して存在検査する |
| `CANDIDATE-U-RRF-014` | `a.md` に、参照式の定義 `[r]: shots/none-r.png` と、HTML `<img src="shots/none-i.png">`、`<a href="shots/none-a.md">` を足す | `findings` は `research.ref_missing` の 3 件 (path は `docs/research/shots/none-r.png`、`none-i.png`、`none-a.md`) | インラインのリンクだけを拾い、参照式と HTML の記法を落とす |
| `CANDIDATE-U-RRF-015` | `rrf-ok` から `pr.body` の調査へのリンクを消す (`changedPaths` は L2 の画面一覧だけ。`screenPathPrefixes` は未宣言) | `findings` は `research.screen_pr_no_ref` の 1 件だけ。状態 `warn`、exit 0 | 画面の prefix を consumer が宣言していないと検査 B を飛ばし、L2 の変更で鳴らない / L2 だけの変更を画面の変更とみなさない |
| `CANDIDATE-U-RRF-016` | `rrf-ok` で `changedPaths` を `["src/util.ts"]` にし、`body` を空にする | finding なし (検査 B は `pass`) | 画面の変更でない PR にも参照を求める (常に警告する) |
| `CANDIDATE-U-RRF-017` | (a) `rrf-ok` の `body` に `![shot](docs/research/shots/s1.png)` だけを書く。(b) `body` に `docs/research/a.md` の生の path だけを書く (リンクの記法でない) | (a) finding なし。(b) `research.screen_pr_no_ref` の 1 件 | 画像の参照を数えない / 生の path を参照に数える (記法の規則が検査 A と食い違う) |
| `CANDIDATE-U-RRF-018` | `rrf-ok` の `body` を `[調査](docs/research/none.md)` だけにする (実在しない) | `findings` は `research.ref_missing:pr:docs/research/none.md` と `research.screen_pr_no_ref` の 2 件 | 実在しない path を参照に数えて通す / 実在しない path を黙って捨てる |
| `CANDIDATE-U-RRF-019` | `changedPaths` に `docs/design/L2-screen/screen-list.md` を置き、`body` は空。(a) `addedLines` の同 file に `{ line, text: "[調査](../../research/a.md)" }` を足す。(b) `addedLines` は空だが、`read` で返す `screen-list.md` の全体には同じリンクが既にある。(c) `read` で返す `screen-list.md` の全体の 3 行目が ` ``` ` の開き、5 行目が閉じで、`addedLines` は 4 行目 `{ line: 4, text: "[調査](../../research/a.md)" }` だけ (開閉のフェンス行は `addedLines` に無い)。(d) (c) と同じ全体で、`addedLines` を 6 行目 (フェンスの外) の同じリンクにする | (a) finding なし。(b) `research.screen_pr_no_ref` の 1 件。(c) `research.screen_pr_no_ref` の 1 件 (フェンス内の追加は参照に数えない)。(d) finding なし | 画面の文書の全体を読み、過去に 1 度貼られたリンクが以後の全 PR を通す silent pass を作る / 追加行の解決を repo ルート基準にして (a) が missing になる / `addedLines` の本文だけでフェンスを判定し、既存のフェンス内への追加を参照に数えて (c) が誤って pass する / 全体からフェンス内の行を除いた結果で行番号をずらして (d) を落とす |
| `CANDIDATE-U-RRF-020` | `rrf-ok` の `body` を `[README](docs/img/x.png)` だけにする (実在するが `researchPathPrefixes` の外) | `research.screen_pr_no_ref` の 1 件 | 実在さえすれば、調査置き場の外のリンクも参照に数える |
| `CANDIDATE-U-RRF-021` | `body` を調査の参照なしにし、(a) 行 `調査参照: なし (誤字の修正のみ)` を足す。(b) `調査参照: なし` だけ。(c) `調査参照: なし (  )` | (a) finding なし、`summary.waived` は 1。(b)(c) は `research.screen_pr_no_ref` の 1 件ずつ、`waived` は 0 | 理由の無い免除を通す / 免除の行を無視して常に警告する |
| `CANDIDATE-U-RRF-022` | `screenPathPrefixes = ["prototype/"]` を宣言し、`changedPaths = ["prototype/pages/a.html"]`、`body` は参照なし | `research.screen_pr_no_ref` の 1 件 (宣言した prefix が効く)。`prototype/` を宣言しない同じ入力では finding なし | 宣言を無視して L2 だけを見る / src の `pages` などの path を推測して既定にする |
| `CANDIDATE-U-RRF-023` | `rrf-ok` の `body` を空にし、`changedPaths` を (a) `["docs/design/L2-screen-extra/x.md"]`、(b) `["docs\\design\\L2-screen\\screen-list.md"]` (区切りが `\`)、(c) `["./docs/design/L2-screen/screen-list.md"]` にした 3 入力 (`addedLines` は空) | (a) finding なし (prefix の境界は `/` まで。画面の変更でないので検査 B は `pass`)。(b) `research.screen_pr_no_ref` の 1 件 (`\` を `/` に直して画面の変更とみなし、参照が 0 件)。(c) `research.screen_pr_no_ref` の 1 件 (先頭の `./` を捨てる) | `L2-screen` で始まる別名の directory を画面とみなして (a) が警告になる / `\` 区切りを見落として Windows の PR だけ素通りし (b) が finding なしになる / 先頭の `./` を捨てず (c) が素通りする |
| `CANDIDATE-U-RRF-024` | `tracked` に `docs/research/shots/s3.png`、`docs/research/shots/s4.png` を足し、どの文書からもリンクしない | `measurements.orphanImages` は `["docs/research/shots/s3.png","docs/research/shots/s4.png"]` (辞書順)。`findings` は空で状態は `pass` | 被参照 0 の画像を警告にして誤検出を作る / backtick の言及を参照に数えて枚数を減らす / 画像の拡張子 (`svg` `webp` など) の一部を数え落とす |
| `CANDIDATE-U-RRF-025` | 複数の違反を持つ入力 (`ref_missing` が 2 件と `screen_pr_no_ref`)。および、全て `pass` の入力 | 状態は `warn`、exit 0。出力に finding の件数が出る。`summary` は `pass` / `warn` / `not-applicable` を別々に数え、`warn` を `pass` に数えない。`findings` は辞書順 | 状態に `fail` を出す / exit を非 0 にする / `warn` を `pass` に数える (silent green) / finding があるのに件数を出さない |
| `CANDIDATE-U-RRF-026` | `rrf-ok` と各 oracle の入力を、(a) 順序を入れ替えた `tracked`・`markdownDocs` で、(b) 一時ディレクトリの実 file として置いた入力で実行する (実行の前後で全 file の内容と mtime を比べる。git と ネットワークの呼び出し (`child_process` と `fetch`) に spy を置く) | (a) 出力は同一。(b) 内容と mtime は不変、`child_process` と `fetch` は 0 回 | 入力の順序で結果が変わる / 検査の途中で file を書く・git を呼ぶ・URL を取得する |
| `CANDIDATE-U-RRF-027` | doctor の profile の登録を読む (`DOCTOR_RUN_PROFILE_IDS`、`--profiles` の出力、`consumer-design-phase` と `consumer-dor` の出力、生成する consumer workflow の本文) | `consumer-research-refs` が登録され、`audience=consumer`、`sourceOnly=false`、`invocation=registry`。`consumer-design-phase` の 4 検査と `consumer-dor` の出力は変わらず、生成する consumer workflow に本検査は無い | 生成する workflow に足して、作成中の consumer が常に警告を受ける / 既存 profile の検査を変える / profile を `sourceOnly` にして consumer から呼べなくする |
| `CANDIDATE-U-RRF-028` | 兄弟 #2269 との境界: L2 の `screen-list.md` に、プロトに存在しない画面 ID の行と、行き先の無い画面を持つ入力 (`rrf-ok` に足す) | `findings` に画面 ID や画面の母集団に関するものは出ない。出る finding の接頭辞は全て `research.` で、`dor.` は 0 件 | 画面の母集団・画面 ID・`screen-list.md` の表を読んで #2269 の差分を重複して出す / `dor.` の finding を出して DoR の契約を侵す |

## 4. 範囲と実行

- 全 oracle は純関数の fixture テストで、ネットワークなし、git なし (§2 の `read` / `tracked` を注入する)。`CANDIDATE-U-RRF-026` の (b) は一時ディレクトリの実 file を使い、`CANDIDATE-U-RRF-027` は doctor の登録の単体確認である。
- loader (`tracked` の取得、PR 入力の作成) の単体は本書の範囲外で、実装 PR で別の fixture を置く。純関数の oracle は loader に依存しない。
- 完了条件の計測 (実 consumer での finding の理由別の件数、`orphanImages` の枚数、誤検出の件数) は oracle ではない。実 consumer の実測は #2270 のコメントに記録し、relation graph の辺を足すかの判断もそこへ残す (設計 §6)。
- 各 oracle の「反例」は、それを通せば誤実装を検出できる条件を示す。Red の段階で `it.fails` にしたとき、反例の実装が緑になってはならない。
