---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_consumer_research_references
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-research-references-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-07
issue: 2270
---

> **L6 contract marker**: `evaluateResearchReferences(input) => ResearchRefsResult` (consumer の調査文書が明示したパスの実在と、画面を変える PR の調査成果物への参照を、形だけ読んで finding の一覧を返す純関数。`src/lint/consumer-research-refs.ts` に置く) と、doctor profile `consumer-research-refs` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `input` は読み取り関数 `read`、追跡済み file の集合 `tracked`、宣言された prefix、任意の PR 入力で、文書を書き換えない。post: 結果の状態は `pass` / `warn` / `not-applicable` の 3 つで、`fail` は無い (警告のみ)。invariant: 意味の判定はしない。oracle は `dev/docs/test-design/harness/L7-unit/L7-consumer-research-references-test-design.md` の `CANDIDATE-U-RRF-001`〜`028` が固定する (正式 ID への昇格は、src を含まない昇格 PR で行う)。

# consumer の調査文書の参照検査 — 関数設計 (Issue #2270、親 #1927)

## 1. 目的と位置付け

Pack #23 の 2 は、他社の参考画面の画像 164 枚が、チケットにも設計書にも 1 枚も紐づかないまま、箇条書きの文章だけで画面が作られた事象である。別の調査文書は「撮影した」と書いたのに、画像は repo に 1 枚も無かった。
本書は、その事象のうち**形だけで決定論的に確かめられる 2 つ**を、警告として検査する契約を freeze する。

1. 調査文書が**明示したパス** (リンクと画像) が、実在する (§4)。
2. 画面を変える PR に、調査成果物への参照が 1 つ以上ある (§5)。

「撮った・測った」を自然文から拾う検査は作らない (意味の判定であり、#1927 の方針に反する)。この限界は §9 に残余リスクとして書く。
advisor `claude-fable-5-2` (`--decision design`、2026-12-07 の Issue 判断と、本契約案への相談) の判断に従い、**警告だけ**、高影響境界ではない、#1929 には足さない。

## 2. 既存との関係 (重複なし、新しい仕組みは作らない)

| 既存 | 本書との関係 |
| --- | --- |
| `src/lint/` の検査 | 調査文書のリンク・画像の実在を検査するものは無い (実測。`dor.ui_mock_unresolvable` が最も近いが、対象は ADR の署名表の `モックの参照` 列で別物) |
| DoR `consumer-definition-of-ready.md` (#1928) | **兄弟の契約**であり、DoR の入力 (L0〜L3 と署名) も finding も変えない。DoR §11 (範囲外) へ 1 行の相互参照だけ足す (§10 の D2)。finding の接頭辞は `research.` で、`dor.` と混ざらない |
| `DOC_LANE_PREFIXES` (`src/shared/change-lane.ts:16`) | prefix の配列という**型**を借りる (glob は使わない。依存を足さない)。`docs/research/` はそこで harness 自身の置き場として固定されているが、consumer の置き場の規約は無い (§10 の O2) |
| `consumer-trace-gates.md` の表の読み取り | 使わない。本書は表を読まず、リンクの記法だけを読む |
| 兄弟の #2269 (画面の母集団をプロトの静的リンクから出す) | **範囲が分離**している。本書は画面の母集団、画面 ID、`screen-list.md` の表を読まない。#2269 が足す DoR の行と衝突しない |

## 3. 入力

純関数は、ファイルも git もネットワークも読まない。入力は呼び出し側 (§8 の loader) が作る。

- `read(path) => string | undefined`: repo ルート基準の相対 path の本文。
- `tracked: ReadonlySet<string>`: **追跡済みの file** の repo 相対 path の集合 (`git ls-files` 相当)。大文字小文字は区別する。`exists(p)` は「`tracked` に `p` がある、または `tracked` に `p/` で始まる path がある (ディレクトリへのリンク)」とする。作業ツリーの存在ではなく**追跡済み**で判定する理由は、事象が「repo に無い」であり、未追跡や ignore されたローカルの画像で通すと再発するためである。
- `researchPathPrefixes: readonly string[]`: 調査置き場の prefix (例 `docs/research/`)。**既定を持たない宣言制**。未宣言なら §4 と §5 の両方を評価せず、結果は `not-applicable` (理由 `調査置き場の未宣言`) とし、未宣言の旨を 1 行出す。
- `screenPathPrefixes: readonly string[]`: 画面の変更とみなす path の prefix。`docs/design/L2-screen/` は常に含み、consumer の宣言で足せる (例 静的プロトの `prototype/`)。画面のコードの置き場を推測して既定にしない。
- `markdownDocs: readonly string[]`: loader が `tracked` から列挙した `.md` の path (調査置き場の下と `docs/design/` の下)。
- `pr?: { changedPaths: string[]; body: string; addedLines: Record<string, { line: number; text: string }[]> }`: PR の入力。`addedLines` は PR が**追加した行**だけを file ごとに持ち、各行は変更後の file での行番号 (`line`、1 始まり) と本文 (`text`) の組である。行番号は §5 でフェンス内の追加を除くために必要で、`text` だけでは足りない。無ければ §5 を評価しない (理由 `PR 入力なし` を 1 行出す)。

## 4. 検査 A: 調査文書の明示パスの実在

対象は、`markdownDocs` のうち `researchPathPrefixes` のいずれかの下にある `.md` である。

**明示パスとして拾う記法**は次の 3 つだけである。フェンス (行頭が 3 個以上のバッククォートまたは `~`) の中と、4 個以上の空白で始まるインデントのコードブロックの中は読まない。

1. インラインのリンク `[文](dest)` と画像 `![文](dest)`。`dest` は `<...>` で囲んだ形、または空白の手前まで。後ろの `"title"` は捨てる。
2. 参照式の定義 `[label]: dest` (行頭から 3 つ以下の空白)。
3. HTML の `<img src="...">` と `<a href="...">`。

**拾わないもの**: backtick で囲んだ path、地の文の path、「撮影した」のような自然文。backtick は「言及」であり「参照」ではなく、時点スナップショットの調査文書は他社・他 repo・退役した path を語るのが仕事なので、構造的に誤検出する (実測: `docs/research/` の `~/.ssh`、`docs/templates/vmodel/*.md`、現存しない `src/lint/plan-body-substance.ts` などが拾われる)。

**解決の規則** (この順):

1. `^[A-Za-z][A-Za-z0-9+.-]*:` (http・https・mailto など) と `//` で始まるものと、`#` で始まるものは対象外。
2. `#` 以降と `?` 以降を捨てる。残りが空なら対象外。
3. percent-encoding を復号する (復号に失敗したら元の文字列のまま)。
4. `/` で始まるなら repo ルート基準、それ以外はその文書のあるディレクトリ基準で結合し、`.` と `..` を畳む。repo ルートの外へ出たら、finding `research.ref_outside_repo:<文書>:<dest>`。
5. 解決した path が `exists` で偽なら、finding `research.ref_missing:<文書>:<解決した path>`。同じ (文書, path) は 1 件に畳む。

## 5. 検査 B: 画面を変える PR の、調査成果物への参照

**評価する条件**: `pr` があり、`researchPathPrefixes` が宣言されているとき。

- **画面の変更**: `pr.changedPaths` の 1 つ以上が `screenPathPrefixes` のいずれかで始まる (path は `\` を `/` にし、先頭の `./` を捨てて比べる)。無ければ、検査 B は `pass` (finding なし)。
- **調査成果物への参照**: 次の場所にある明示パス (§4 と同じ記法と解決の規則) で、解決した path が `exists` で真、かつ `researchPathPrefixes` のいずれかの下にあるもの。
  1. `pr.body` (repo ルート基準で解決する)。
  2. 変更された file のうち画面の prefix の下にあるものの `addedLines` (その file のディレクトリ基準で解決する)。**文書全体のリンクは数えない**。ただし §4 のフェンス・インデントコードブロックの除外を再現するため、まず `read(file)` で得る変更後の file 全体で、行ごとにコードの中かどうかの状態を §4 の規則で求め、その後に `addedLines` の `line` で絞る (コードの中の行は拾わない)。既存のフェンスの中に追加した `[調査](../../research/a.md)` は、開閉のフェンス行が `addedLines` に無くても参照に数えない。`read(file)` が取れない file は、追加行を全て通常の本文として扱う。複数画面が 1 本の文書に載る構造で、過去に 1 度貼られたリンクが以後の全 PR を通す silent pass を避けるためである。
- 参照が 0 件なら、finding `research.screen_pr_no_ref` を 1 件出す。
- `pr.body` や `addedLines` の明示パスで、`researchPathPrefixes` の下を指すのに `exists` が偽のものは、参照に数えず、finding `research.ref_missing:pr:<解決した path>` を出す。
- **宣言による免除**: `pr.body` に、行頭から `調査参照: なし (理由)` (全角括弧も可。理由が空白だけなら不成立) の行があるとき、`research.screen_pr_no_ref` を出さず、`summary.waived` を 1 にする (誤字の修正だけの PR などで警告が鳴り続けるのを避ける。理由の妥当性は人が見る)。

## 6. 計測と、relation graph の辺の判断

結果は finding のほかに `measurements` を返す。finding にはしない (警告にすると誤検出の原因になるため)。

- `researchDocs` (検査 A の対象の文書数)、`explicitRefs` (拾った明示パスの数)、`missingRefs`。
- `orphanImages`: `tracked` の画像 (拡張子 `png` `jpg` `jpeg` `gif` `webp` `svg`) のうち `researchPathPrefixes` の下にあり、`markdownDocs` のどの明示パスからも参照されないものの path (辞書順)。164 枚の事象に直接当たる決定論的な計測である。

**relation graph に「調査 → 画面」の辺を足すかどうか**の判断は、本書では**足さない**と決め、判断の記録は #2270 のコメントに残す。足すかを再び検討する条件は、(a) 実 consumer 1 件以上で上の計測 (理由ごとの finding 数、`orphanImages` の枚数、誤検出の件数) を取った後で、(b) 画面単位の参照が必要と分かったとき。計測前に schema を増やさない。

## 7. 結果の状態と exit

| 状態 | 条件 | exit |
| --- | --- | --- |
| `pass` | 評価した検査が 1 つ以上あり、finding が 0 件 | 0 |
| `warn` | finding が 1 件以上 | 0 |
| `not-applicable` | `researchPathPrefixes` が未宣言 (理由 `調査置き場の未宣言`)、または宣言済みだが検査 A の対象の文書が 0 件で `pr` も無い (理由 `対象なし`) | 0 |

- `fail` は無い。fail-close への移行は本書の範囲外で、移すなら契約の改訂 (DoR §8 の条件と同じ型) を別に行う。
- summary は `pass` / `warn` / `not-applicable` と finding の件数を別々に数える。**`warn` を `pass` に数えない**。finding があるのに exit 0 のとき、出力に finding の件数を必ず出す (silent green を作らない)。
- `findings` は辞書順の配列である。

## 8. 実装の形

- 純関数は `src/lint/consumer-research-refs.ts`、I/O の loader (`tracked` の取得、`markdownDocs` の列挙、PR 入力の作成) は別 file `src/lint/consumer-research-refs-inputs.ts` に置く。PR 入力は loader だけが git (期間を区切った呼び出し) を使って作る。
- doctor profile `consumer-research-refs` を足す (`audience: "consumer"`、`sourceOnly: false`、`invocation: "registry"`)。prefix は反復できる flag `--research-prefix <p>` / `--screen-prefix <p>`、PR 入力は `--pr-body-file <f>` と `--base <ref>` で渡す (flag 名は実装の判断)。永続の宣言の置き場は §10 の O1。
- **生成する consumer workflow には足さない** (DoR §7 と同じ理由)。`consumer-design-phase` の 4 検査と `consumer-dor` は変えない。
- 何も書き込まない (読み取り専用)。1 PR = 新規 source_module 1 個 + 対のテスト + 最小配線 (profile 登録と loader は、同じ PR に収まらなければ分ける)。

## 9. 残余リスク (対応済みに見せない)

- **事象の後半 (「撮影した」と書いたのに画像が repo に 0 枚) は、リンクも画像も書かれていなければ、この契約では 1 件も鳴らない**。完了条件の 1 つ目を満たしても再発し得る。`orphanImages` の計測は「置いたが誰も参照しない」を数えるだけで、「撮った」の主張とは結び付かない。
- 検査 B は PR 単位で、画面単位ではない。実在する調査 `.md` を 1 本貼れば、画像に届かなくても通る (偽陰性)。画面単位化は §6 (b) の判断後。
- 画面の変更の判定は prefix で決まる。consumer が `screenPathPrefixes` を宣言しなければ、画面が `docs/design/L2-screen/` の外にある consumer では検査 B が鳴らない。
- 追跡済み集合で判定するため、commit 前のローカルの実行では、まだ add していない画像が missing になる。

## 10. 未決の点と決定済みの点

| ID | 内容 | 本書の仮の扱い |
| --- | --- | --- |
| O1 | prefix の永続の宣言の置き場 (consumer の設定ファイル) | flag で渡す形だけを契約にする。置き場は実装 PR の前に決め、本書を改訂する |
| O2 | consumer の調査文書・画像の実際の置き場と、`.md` 以外 (静的 HTML の調査) を対象にするか | 既定を持たない (宣言制)。事象の consumer の実物を 1 回実測してから、fixture と完了条件の計測に使う |
| O3 | 検査 B の画面単位化 | §6 (b) の判断後。それまで PR 単位 |
| D1 | **決定済み** (advisor、2026-12-07)。backtick を対象外にする、検査 B の参照は PR 本文と追加行に限る、置き場は宣言制、`exists` は追跡済みで判定する | 本書の §3〜§5 |
| D2 | **決定済み**。DoR の契約へは、行を足さず、§11 に 1 行の相互参照だけ足す | DoR の改訂は pair-freeze と非著者 review の対象 |

## 11. 範囲外

- 意味を判定する検査 (「撮った」「測った」の自然文、調査内容と画面の一致、画像の内容)。
- 画面の母集団を出すこと、画面一覧とプロトの差分 (#2269)。DoR の検査の行を足すこと (#1929 にも足さない)。
- relation graph への辺の追加 (§6)。fail-close への移行 (§7)。
- 外部 URL の取得 (http は取得も検査もしない)。

## 12. 不変条件 (DbC)

- 純関数であり、同じ入力に同じ出力を返す (入力の順序に依らない)。`read` 以外を呼ばず、入力を書き換えない。
- finding の接頭辞は `research.` に限る。`dor.` の finding を出さず、DoR の入力を読まない。
- 状態に `fail` を出さず、exit は常に 0 である。
- 自然文・backtick・フェンスの中から path を拾わない。

## 13. oracle

oracle は `dev/docs/test-design/harness/L7-unit/L7-consumer-research-references-test-design.md` の `CANDIDATE-U-RRF-001`〜`028` が正本である。各 oracle は、守る条件だけが崩れた入力と、検出したい誤実装を持つ。
