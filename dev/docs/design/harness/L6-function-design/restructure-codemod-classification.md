---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_restructure_codemod_classification
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-restructure-codemod-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2344
---

# 再編の codemod の契約分類の契約 (Issue #2344)

2026-12-10 に `restructure-codemod.md` (以下「codemod 契約」) の §5.1 を、doc-split gate (`doc-split-gate.md` §4.2、l6-topic は 400 行・16 責務) に収めるため、規範の文を変えずに本書へ移した。他の文書と L7 (`L7-restructure-codemod-test-design.md`) の「§5.1」は、本書の §1 (見出しの下位を含む) を指す。本書を実装入力にできるのは、対に含まれるすべての L6/L7 文書の `status` が `confirmed` で、その確定 revision が `main` に合流した後に限る。

本書の § 番号のうち「codemod 契約 §N」は codemod 契約の節を指し、「本書 §N」は本書の節を指す。

## 1. 解決表の行を要しない分類 (契約分類、2026-12-10 の改訂、Issue #2344。旧 codemod 契約 §5.1)

2026-12-10 の scan では、止める分類の出現が約 3,000 件 (`ambiguous` 1,533、`tail_distinctive` 1,349、`segment_split` 116) あり、`ambiguous` のうち 1,436 件が 1 要素の移動元 4 つ (`tests`→`dev/tests`、`skills`→`product/parts/skills`、`scripts`→`dev/scripts`、`vitest.config.ts`→`dev/vitest.config.ts`) の裸の一致だった。これを 1 件ずつ解決表に書くことは、切り替えの日程 (12/14) に対して現実的でない。そのため、止める分類の出現のうち、文脈から書き換えの要否が決まるものに、次の 4 つの分類 (以下「契約分類」) を定める。

- 契約分類は、codemod 契約 §5 の分類を置き換えない。codemod 契約 §5 の分類が `ambiguous`・`segment_split`・`tail_distinctive` の出現にだけ付ける、第 2 の属性である。1 つの byte 範囲は 1 つの契約分類にだけ入る。報告は codemod 契約 §5 の分類と契約分類の両方を持つ (codemod 契約 §8)。
- **重なりの規則** (1 つの出現が複数の分類に当たりうる。実測で `join_anchored` と `literal_anchored` の候補は 267 件重なる): (1) 解決表の行がある出現は、契約分類に入れず、行の `action` に従う (契約分類の件数と digest に数えない)。(2) 行が無い出現は、まず下の「評価の順序」の (a) の停止条件を評価し、当たれば止める (例: `join` の引数に当たる文字列は、起点を証明できなければ、`literal_anchored` が書き換えると判定しても (a5) で止まる)。(a) に当たらないものは、当たりうるすべての契約分類を評価し、**どれか 1 つでも「止める」と判定する分類があれば、止める** (未分類、`overlap_stop`)。(3) 自動で書き換えるには、書き換えを決める分類が 1 つあり、止めると判定する分類が 1 つも無いことが要る。書き換えを決める分類が 2 つあり、置き換える bytes が違うときは止める (同じ bytes なら 1 つの分類に数える)。(4) 報告は、出現を**決めた分類の下に 1 度だけ**数える。決めた分類の優先は `join_anchored`、`literal_anchored`、`suffix_stable`、`prose_bare` の順とする (no-op の分類どうしの重なりを数え分けるため)。(5) どの分類も決めない出現は「未分類」で、止める (`unresolved`)。
- **fail-close の条件の置き換え**: 「止める分類の出現のすべてに、解決表の行がある」を、「止める分類の出現のすべてに、解決表の行があるか、本節の契約分類のどれかに属し、その分類の件数と digest が codemod 契約 §8 の報告に記録されている」に改める。未分類の出現が 1 つでもあれば、codemod は commit を作らない。契約分類に入らなかった理由は、出現ごとに `pending_reason` として報告に残す (codemod 契約 §8)。

| 契約分類 | 動作 | 書き換え |
|---|---|---|
| `join_anchored` | 条件を満たすものを自動で書き換える。起点を証明できないものは止め、保留の件数に数える | する |
| `literal_anchored` | 条件を満たすものを自動で書き換える | する |
| `suffix_stable` | no-op。件数と digest を報告する | しない |
| `prose_bare` | no-op。件数と digest を報告する | しない |

### 評価の順序 (全候補に共通、2026-12-10 r1 の review への対応)

codemod 契約 §5 が扱う移動元に関わる**すべての候補** (`path`・`relative`・`ambiguous`・`segment_split`・`tail_distinctive` の byte 範囲) に、次の 1 つの順序で評価する。先に決まった段階が勝ち、後の段階は評価しない。`excluded_*`・`relative` は URL と import の specifier の文法で決まり、path の文字列の形に依らないので、この順序の前に codemod 契約 §5 のとおり決まる。

0. **解決表の行**: 行がある候補は、行の `action` に従う (契約分類の件数と digest に数えない。codemod 契約 §6)。(a) で `ambiguous` に移った `path` の候補には、`keep`・`replace` のどちらの行も書ける (`path` のままの候補は従来どおり `keep` だけ)。
1. **(a) 停止条件**: コードの文脈 (コメントと Markdown 以外。TS / JS の文字列、設定、script の文字列とその値) にある候補が、次のどれかに当たれば止める。**元の分類が `path` でも適用する。**
   - (a1) glob のパターン (`*`・`?`・`[`・`{` を含む)、(a2) template literal の中、(a3) `+` による連結の一部、(a4) backslash の区切りか `path.sep` を使う組み立て (以上 `pending_reason: form_not_automatic`)。
   - (a5) `join`・`resolve` の引数で、起点を束縛の追跡で証明できない (`join_anchor_unproven`)。起点を証明できても、`join_anchored` の条件 2〜4 を満たさないもの (`join_segment_unaligned`・`join_target_absent`・`context_undetermined`) も止める。
   - (a6) 値の全体が repo 相対 path の文字列で、他の基準 (含む file の dir と祖先の dir) からの相対としても T0 の tree に実在する (`literal_other_base_exists`)。
   - 設定の key の値と script の shell の文字列は、上の形を含むときだけ (a) に当たる。含まないときは従来の分類に従う。コメントと Markdown (地の文・inline の code span・fenced code block) の中の候補は (a) の対象外で、従来の分類に従う (人が読む記述で、文字列の置き換えで意味が保たれる)。
2. **(b) 自動の分類**: (a) に当たらなかった候補のうち、`relative`・`path`・`join_anchored`・`literal_anchored`。1 つの候補が `path` と `join_anchored` または `literal_anchored` の条件の両方を満たすときは、置き換える bytes が同じなので、件数と digest を持つ契約分類に数える (優先は `join_anchored`、`literal_anchored`、`path` の順)。
3. **(c) no-op の分類**: (a) に当たらなかった `ambiguous`・`tail_distinctive` の候補のうち、`suffix_stable`・`prose_bare` (この順の優先)。`tail_generic` は従来どおり書き換えず報告する。
4. **(d) 残り**: 上のどれにも決まらず、行も無い候補は未分類で、止める (`unresolved`)。

**既存の `path` 分類への影響**: 従来、移動元の path が境界つきで現れれば、文脈を見ずに `path` として自動で書き換えていた。本改訂以後は、(a) の停止条件に当たる `path` の候補は書き換えず、`ambiguous` として止める。例: `tests` → `dev/tests` の移動での設定の `"dev/tests/**/*.ts"` (a1)、移動元が `product/parts/templates/prompts` のときの `join(fixtureRoot, "product/parts/templates/prompts", "a.md")` で `fixtureRoot` の起点が証明できない場合 (a5)。起点が証明できる `join` の 1 つの文字列リテラルは、`join_anchored` として同じ bytes に書き換わる (数える分類だけが `path` から `join_anchored` に移る)。同じ入力を従来の分類と本改訂の分類に通した期待結果は、L7 の 068 が固定する。止まった `path` の候補の件数は、報告に `path_demoted` (理由別) として持つ。

### `join_anchored`

TS / JS の `join(...)`・`resolve(...)` の呼び出し (`node:path` の `join`・`resolve`、`path.join`・`path.resolve`・`posix.join`・`posix.resolve`。別名の import を含み、呼び出し先が `node:path` の関数であることは import の束縛で確かめる) で、次の 4 つをすべて満たすもの。

1. **起点の証明**: 第 1 引数 (起点) が、この repo の root を指すと**束縛の追跡で**証明できる (起点の値を作る式を辿り、repo の root である値に着く。例: 呼び出し箇所が T0 で閉じており、すべての caller が同じ repo root を渡す関数の引数、repo の root を返すと分かる関数)。引数を caller から追跡する場合は、T0 で呼び出し箇所を閉じて調べ、すべてが同じ repo root を渡すことを確かめる。1 箇所でも一時 directory、consumer root などを渡す呼び出し、または閉じて確認できない呼び出しがあれば、証明しない。file URL からの導出も、T0 の file path と式を追跡して repo root に着く場合は証明の根拠にできる (例: `src/fixture/runtime-surface.ts` 内の `dirname(dirname(dirname(fileURLToPath(import.meta.url))))`)。**識別子の名前だけでは証明しない** (`repoRoot` のように root に見える名前でも、一時の Git fixture の root を指すことがあるため、名前の allowlist は採らない)。証明できない関数引数 (caller set が閉じていない、全 caller が同じ repo root を渡すと確かめられない、または一時 directory / consumer root を渡す)、一時 directory、test が作る fixture の repo の root、consumer の導入先 project の root は、契約分類に入れず、止めて保留の件数に数える (`pending_reason: join_anchor_unproven`。起点の式の文字列を報告に残す)。追跡の規則の細部は 未確定 (下の「未確定の事項」)。

   **r2 T0 での適用**: commit `0329f8153bb06b2f3463038fb5bc7a695ed49fed` の `dev/tests/doctor.test.ts:1979–1983,1994–1999` は `mkdtempSync` で作った `root` を `checkCodexWrapperParity` の `deps.repoRoot` に渡す。この値を読む `src/doctor/runtime-surface.ts` の blob `3f92a1a841181792685f3a1920c78408fb2678ad` にある `join(deps.repoRoot, "tests", ...)` 2 件 (byte offset `4138`, `4208`) は repo root と証明できず、`join_anchor_unproven` として止める。`tests` → `dev/tests` の移動を採る場合は、これらの出現を resolution sidecar の明示行で解決する。移動元のテスト file を除外したり、`deps.repoRoot` を allowlist に入れたりしない。
2. **移動元が一意に決まる**: 起点に続く、連続した文字列リテラルの引数を `/` でつなぐと、引数の境界で、1 つの移動元の path に等しい、または `kind: dir` の移動元の下の子孫になる。移動元の途中で引数が切れる (`"docs/templates", "prompts"` で `product/parts/templates/prompts` の途中の `docs/templates` までで終わるのは、境界が移動元に当たらないので決まらない)、移動元の途中に文字列リテラルでない引数が入る、のどちらも決まらない。
3. **対象の Git path が T0 に実在する**: 起点の位置 (repo の root) と、2 の文字列リテラルの引数をつないだ path が、T0 (`base_commit`、codemod 契約 §2.1 の有効 tree があるときはその tree) の Git の tree に file または dir として実在する。
4. **形が単純**: 呼び出しの引数に、template literal、`+` による連結、`path.sep`、backslash を含む文字列リテラルが無い (本書 §1 末尾の「自動にしない形」)。

書き換え: 移動元に当たる連続した文字列リテラルの引数 (最初の引数の開始から、移動元を覆う最後の引数の終わりまで) を、移動先の path の 1 つの文字列リテラル (元の引用符) に置き換える。残りの引数 (子孫の部分) は変えない。例: 起点が repo の root の `join(root, "tests", "x.test.ts")` は `join(root, "dev/tests", "x.test.ts")` になる。

### `literal_anchored`

引用符 (`"`・`'`・`` ` `` で、`${` を含まないもの) の中の文字列で、次の 4 つをすべて満たすもの。

1. 値の**全体**が repo 相対の path である (`/`・`./`・`../`・`~` で始まらない、drive 名を持たない、backslash・glob の文字 (`*`・`?`・`[`・`{`)・変数の展開 (`$`・`%`) を含まない)。値は `/` を 1 つ以上含む。`/` を含まない 1 要素の値 (`"tests"`、`"skills"`、`"scripts"`、`"vitest.config.ts"`) は、文脈が無いと repo の path か判定できないので、この分類に入れない (`join` の引数なら `join_anchored` で扱い、それ以外は止める)。
2. 値の全体が、T0 の Git の tree に file または dir として実在し、移動元に等しい、または `kind: dir` の移動元の下の子孫になる。
3. 値が、他の基準 (その文字列を含む file の dir と、その祖先の dir。repo の root を除く) からの相対 path としては、T0 の tree に実在しない (実在すれば評価の順序の (a6) で止まる)。
4. URL の中の文字列でなく (codemod 契約 §5 の `excluded_*`・`path` の URL の部分)、import / require の specifier でない (`relative` が先に決める)。

書き換え: 値の全体を移動先の path に置き換える (子孫の部分と末尾の `/` は保つ)。

### `suffix_stable`

参照の文字列 `T` が、移動元の末尾の要素の並び (basename を含む 1 つ以上の末尾の要素) と等しく、移動先の path が同じ要素の並びで終わる (境界は `/`) だけでは、no-op にしない。実測 (2026-12-10) では、`tail_distinctive` の候補 1,349 件のうち 1,248 件は basename が変わらず、101 件は変わるが、移動の後も正しく解決することを確かめた件数は 0 である。basename の一致は「機械が解決しない」ことの証明にならない。

そのため `suffix_stable` は、**機械が解決しない参照**に限る。次の 2 つのどちらかにある出現で、上の末尾の条件を満たすものだけが、書き換えず、件数と digest を報告する対象になる。

- Markdown (M に入らない md、後述の M) の地の文
- Markdown (M に入らない md) の inline の code span

コード中の文字列、設定、script、機械読みの md (M) の出現は、末尾が同じでも `suffix_stable` に入れない。それらは、`literal_anchored`・`join_anchored` に当たらなければ止まる (解決表で解く)。範囲の中でも、次のものは入れない: (e1) `T` の前に `./`・`../`・`/` が続く、(e3) glob・pathspec・探索の対象として書かれている (`git ls-files tests` のような command を含む code span)、(e5) 文脈を字句から決められない。決められないものは入れない (fail-close)。

`tail_distinctive` は codemod 契約 §5 の字句の分類 (basename の境界の一致から、先に決まった分類と、英字だけの名前 (`tail_generic`) を除いたもの) で、参照を解決した結果ではない。そのため、報告は次の 2 つを別に持つ。

- `upper_bound`: 字句の条件だけを満たす出現の件数 (`T` が移動先の path の末尾である、`tail_distinctive` と 1 要素の移動元の裸の一致)。
- `kept`: 上の範囲と除外を適用して、実際に `suffix_stable` に残した件数。差の内訳を、範囲の外 (`out_of_scope_context`)、(e1)・(e3)・(e5)、basename が変わる、の別に持つ。

### `prose_bare`

`ambiguous` (解決できない相対参照と `segment_split` を除く、裸の一致) または `tail_distinctive` の出現で、一致の位置が次のどちらかにあるもの。書き換えず、件数と digest を報告する。

- (a) Markdown の地の文 (段落、list の項目、引用)。見出し、表の行、front matter、inline の code span、fenced code block、link の行き先は地の文に数えない (機械が構造として読む部分と、完全な path を持つ部分だから)。
- (b) code のコメント。file の種別のコメントの構文の範囲 (`//` の後、`/* */`、shell・PowerShell・yaml・toml の `#` の後、`<!-- -->`)。文字列リテラルの中の `//`・`#` はコメントでない。

**機械読みの md の集合 M (除外)**: gate・doctor の検査・test が内容を機械で読む md は、`prose_bare` にしない。M の file の出現は、ほかの契約分類に入らなければ止める。M の決め方は次の 2 つで固定し、報告に M の path の一覧とその digest を記録する。

- (M1) 固定の一覧 (閉じた一覧。足すときは本書を改訂する): `CLAUDE.md`、`AGENTS.md`、`.claude/CLAUDE.md`、`dev/docs/governance/README.md`。`rule-drift` が hooks の一覧と adapter の marker を `.claude/CLAUDE.md` から読む、などが典型である。
- (M2) 導出: T0 の tree の `src/`・`dev/tests/`・`dev/scripts/`・`.claude/hooks/` の file に、引用符の中の文字列全体として現れる md の repo 相対 path (その file が読む対象として名指しされている md)。codemod は M2 を T0 から計算し、報告に載せる。

M の範囲の外にある md を doctor の検査が読んでいた場合は、codemod 契約 §9 の検査 4・5・6 が exact head の新しい error として検出する (本節の分類は検査の代わりではない)。表の行・見出し・front matter は、M かどうかによらず地の文に数えない (上の (a))。

### 自動にしない形

次の形は、`join_anchored`・`literal_anchored`・`suffix_stable` に入れない。コメントと地の文の中にあるものだけが `prose_bare` になり、それ以外は未分類で止まる (解決表で解く)。本改訂では自動にしない。

- glob のパターン
- 設定の key の値 (`vitest` の `include`、`tsconfig` の `include`、`package.json` の `scripts` の shell の文字列など)
- template literal
- `+` による連結
- backslash の区切り (`"tests\\x"`)
- `path.sep`

### 報告と review

- 各契約分類の件数と digest を codemod 契約 §8 の報告に記録する。digest は、その分類の出現を (`file` の bytes、`offset`) の昇順に並べ、1 件を `<file>\t<blob の oid>\t<offset>\t<end>\t<text>\n` (UTF-8) として連結した bytes の sha256 (小文字の 16 進 64 桁) とする。
- **no-op の 2 分類 (`prose_bare`・`suffix_stable`) の digest は、HEAD 側の座標も束縛する** (2026-12-10、Codex lane の指摘への対応)。これらの分類の 1 件は `<file>\t<blob の oid>\t<offset>\t<end>\t<text>\t<head_file>\t<head_blob>\t<head_offset>\t<head_end>\n` とし、HEAD 側の 4 つの座標を含めて並べ、連結して sha256 を取る。review が再計算して照合する digest は、この HEAD 側の座標を含む値である。
  - `head_file` は自由な値ではなく**導出**する。その entry の `file` (T0 の側の file) の、移動表における移動先の path に等しくなければならない (移動元の file が dir の下の子孫なら、子孫の部分を保った移動先の path)。移動表に無い file は `file` と同じ path である。導出した値と一致しない entry は、検査 8 の (vi) で無効にする。
  - **一対一の対応**: 各 entry の T0 の出現と HEAD の範囲 (`head_file`・`head_offset`・`head_end`) は一対一でなければならない。2 つの entry が同じ HEAD の範囲に対応してはならない。同じ file の中に同じ文字列の出現が複数あるときも、各出現が、書き換えの規則 (codemod 契約 §8) による bytes の位置の写像で決まる 1 つの HEAD の範囲にだけ対応する。entry の HEAD の座標を、同じ文字列の別の出現に付け替えてはならない (座標が同じ bytes を指していても、写像と一致しなければ無効)。検査 6 は、no-op の出現の許可を、この一対一の HEAD の座標との照合で行い、分類器を再実行しない。
- no-op の 2 分類 (`prose_bare`、`suffix_stable`) は件数が大きく、書き換えをしないので、digest を見ないと「止まらない抜け道」になる。そのため、報告を review する非著者は、この 2 分類の digest を自分で再計算して報告と照合し、層別に抜き取った出現を目視する。照合と抜き取りの結果を review 証跡に残す。記録の無い review は PASS にならない (codemod 契約 §10)。
- 報告の digest が、一覧から再計算した値と一致しないときは、その報告は無効である (codemod 契約 §9 の検査 8)。

### 未確定の事項

- **`join_anchored` の起点の証明の追跡の規則の細部は 未確定** である。方向は決まっていて、起点は**束縛の追跡**で証明する (識別子の名前だけで証明する案は、実測で採らないと決めた。2026-12-10 の #1078 offline 試算は root に見える識別子 197 件のうち doctor の 2 件を陽性候補としたが、後続の caller 確認でその2件は覆った)。未確定なのは、追跡をどこまで行うか (同じ file の中だけか、関数の引数について呼び出し側をすべて辿るか、repo の root を返すと分かっている関数の閉じた一覧をどう決めるか) である。dump に対する offline の測定で決め、測定の前に実装で先に決めない。証明できないものは、追跡の規則がどう決まっても止める。
  - 055 の file URL 起点は、T0 の file path と式から fixture root を導くケースとして oracle に置く。実装の追跡規則でこの根拠を証明できない場合、055 の期待結果や証明規則を緩めて実装せず、対の改訂を行う。
  - L7 の 055 は、caller から注入されない root を独立 fixture 内で file URL から導出する陽性対照である。実 T0 `0329f8153bb06b2f3463038fb5bc7a695ed49fed` の `src/doctor/runtime-surface.ts` にある 2 件は `deps.repoRoot` を使うが、`dev/tests/doctor.test.ts:1981,1996` が一時 root を渡し、`dev/tests/doctor-runtime-surface.test.ts:151` も `.missing-runtime-surface-root` を渡すため、陽性ではなく `join_anchor_unproven` の停止対象である。tests → dev/tests の移動時は別の resolution sidecar で明示解決する。これは allowlist や test 除外を設ける判断ではない。L7 の 065(iv) がこの caller 関係を自己完結した fixture で検証する。
- 測定する値: 追跡の規則ごとの `join_anchored` の件数と保留の件数、対照 (055・056・065) の結果、`suffix_stable` の `upper_bound` と `kept`、M の file 数。測定の結果で決めた追跡の規則は、本節の `join_anchored` の条件 1 に追記して凍結する。

## 2. 関数契約 (DbC)

pre・post・invariant・oracle は凍結する契約で、関数名と型名は実装の PR が変えてよい (変えたときは対応を PR の本文に書く)。oracle は対の L7 の番号を示す。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `classifyContractOccurrence(input: { candidate, context, tree, resolutionRows }) => ContractClassification` | `candidate` が codemod 契約 §5 の `path`・`relative`・`ambiguous`・`segment_split`・`tail_distinctive` のいずれか。`tree` は T0 (有効 tree があるときはその tree) | 本書 §1 の評価の順序で、解決表の行、停止条件、自動の分類、no-op の分類、未分類のいずれか 1 つだけを返し、止めるときは `pending_reason` を返す。重なる分類のどれかが止めると判定すれば止める | 1 つの byte 範囲は 1 つの契約分類にだけ入る。同じ入力から同じ結果。分類器は T0 の blob だけを読む | CANDIDATE-U-RCODEMOD-053〜061、063〜068 |
| `verifyContractReport(input: { report, headTree, moveTable }) => ReportVerification` | `report` が契約分類ごとの件数・digest・一覧を持つ。分類器の module を import しない | 本書 §1 の「報告と review」の digest を一覧から再計算して照合し、no-op の 2 分類は HEAD の座標 (導出した `head_file`、一対一の対応) を照合する。外れたら無効を返す | 一覧を読むだけで分類器を再実行しない | CANDIDATE-U-RCODEMOD-063、069、070、077〜079 |
