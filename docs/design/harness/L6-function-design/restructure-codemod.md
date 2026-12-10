---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_restructure_codemod
pair_artifact: docs/test-design/harness/L7-restructure-codemod-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2237
---

# 再編の codemod と影響範囲の計測の契約 (Issue #2237)

状態: pair-freeze (2026-12-07、Issue #2237)。本改訂が非著者 family の review を通って `main` に merge された時点で、対の L7 と組で凍結する。凍結の対象は、本書の入力と出力、走査の母集合、file と出現の分類、解決表の形式と探し方、consumer の path を残す規則、書き換えの規則と報告、止める理由の閉じた一覧、exact head の作り方、独立した参照検査、実行の順序、関数契約 (§13) である。Issue #2235 (計測) と #2237 (codemod) の実装は本書に従い、契約に無い方式が要るときは実装を止めて本書の改訂へ戻る。本書を変えるときは、対の L7 と組で改訂し、非著者 family の review を通す。本書は実装済みの API を記述するものではない。§11 の事項のうち設計書保護 gate は本書で決めず (#913・#2344)、残りの 3 つ (Issue #2323) は 2026-12-08 の改訂で決めた。draft PR #2246 (`[spike]`) は本書の設計入力であり、本書の実装ではない。

2026-12-10 の改訂 (Issue #2344・#2196、§5.1・§6・§8・§9・§10・§12 の判断 12・§13) は draft である。対の L7 の同日の改訂 (053〜067) と組で、非著者 family の review が PASS した後にだけ、凍結 (confirmed) に戻す。それまで、本改訂の §5.1 を実装 (#2344 の分類器) の入力にしない。§5.1 の `join_anchored` の起点の証明の追跡の規則の細部は 未確定 である (名前だけの証明は採らない)。

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-12-04 | 初版 (草案) | PO 決定 C' (2026-12-04) で、再編のリハーサルを canary.15 の出口から外し、工程 ④ の凍結の入口条件にした。2026-12-07 (月) の移動表の凍結 (repository-placement.md §4.1) と同時に review できる codemod の契約を置く。spike (PR #2246) の実測 (Issue #2196 のコメント 7403420191) で見つかった 5 つの論点 (履歴の記録、固定 commit の URL、末尾名の誤検知、独立した参照検査、Windows と git filter) をここで決める |
| 2026-12-07 | r1 の review (PR #2254) の FLAG への対応 | (1) 解決表を独立した 4 つ目の入力にせず、codemod の commit の tree から読む形にして、RP §4.1 の 3 つの入力の契約に合わせた (§2・§6・§8・§10・§12 の判断 4・§13)。(2) Markdown の相対の参照を `./`・`../` に限らず、接頭辞の無い行き先を含めた (§5)。(3) 除外と特殊 blob (symlink・テキストでない blob) の判定の優先順位を決めた (§3) |
| 2026-12-07 | r3 の review (PR #2254) の FLAG への対応 | (1) 解決表の改訂で旧版を残すと `resolution_ambiguous` で必ず止まる矛盾を、`supersedes` (旧版の sha256) で改訂の連鎖の先頭を 1 つに選ぶ形で解いた (§6)。(2) 他 repo の `raw.githubusercontent.com` の URL を `excluded_foreign_repo` に含めた (§5、§12 の判断 8) |
| 2026-12-07 | pair-freeze (Issue #2237) | 実装 (#2235・#2237) と期待 tree の手順 (#2238、PR #2322) が参照する前に、草案に残っていた未定義を閉じて凍結した。(1) sha256 は git blob の内容 bytes で求め、移動表も codemod の commit の tree から読む (§2・§6、RP §4.1 の digest と同じ定義)。(2) 止める理由の閉じた一覧と終了コード (§8)。(3) 解決表の entry の不正の境界と `resolution_malformed` (§6)。(4) 報告に入れるのは tree の oid で、commit の oid は入れない (§2・§8)。(5) `git check-attr` を `base_commit` の tree で評価する (§9)。(6) 層番号が変わる移動を含む表は本書の対象外とし、検査 4 に例外を作らない。検査 4 は隔離した checkout で行う (§9・§11)。(7) 入口は `scripts/` の script とし、公開 CLI にしない (§13)。(8) §11 の事項に追跡先の Issue (#913、#2323) を付けた。§12 の判断 10 |
| 2026-12-07 | r1 の review (PR #2328) の FLAG への対応 | `--source` だけでは `info/attributes`・`core.attributesFile`・system の `gitattributes` が属性に入り、3 つの入力から結果が決まらない。属性を `base_commit` の tree の `.gitattributes` だけで評価する実行の形 (一時の git dir、`GIT_ATTR_NOSYSTEM=1`、空の `core.attributesFile`) と、対象外の読み先を定めた (§9)。§9 の検査 4 と RP §4.1 (PR #2324) の層番号の例外の関係を明記した |
| 2026-12-08 | Issue #2336 の pair 改訂 | system 属性の除外を失う変異が見つかるよう、L7 §5 の対照を `x.docx` → `y/x.txt` に改め、Windows の属性差を明記した。Linux WSL Ubuntu / Git 2.53.0 での `GIT_ATTR_NOSYSTEM` の実測を §9 に追加した |
| 2026-12-08 | 工程 ④-1 の入口条件の決定 (Issue #2323) | 使い捨ての branch のリハーサル (2026-12-07) の観測に基づき、(1) 層番号が変わる移動の検査 4 を、exact head と振り直しの head の 2 点で評価し、例外を導出集合 D との完全一致で定めた。`pair-freeze` は例外にせず、`checked` 件数と pair 数の不変を検査 3 に加えた (§9)。(2) 凍結済みの文書の digest は現状反応しないことを契約にし、digest の検査の導入時の規則と review の取り直しを定めた (§9)。(3) `harness.db` の再投影は main の merge 後に main で行い、`refactor_candidates` の旧 key を失効として残す (§10 の 7)。§11 を決定の表へ改めた。§12 の判断 11 |
| 2026-12-09 | 有効 tree (内部入力) の追加 (Issue #2344、§2.1・§3・§6・§8・§9・§13)。confirmed の本書への in-place の改訂で、`status` は confirmed のまま | 設計書保護 gate (`design-protection-restructure-move.md` §3) は、移動表が `T0` (`base_commit`) の SHA を持つため `T0` より後になる記帳の path (3 path の閉じた一覧) の blob を、信頼済みの `B` から重ねた tree を期待 tree の対象にする。論理 base は `T0` のままで、凍結済みの移動表の検査 (一致・実 commit・`origin/main` の祖先) は変えない。レビュー時の合意だけでは受入条件にならない (PR #2466 の r2) ので、codemod の実行契約に、有効 tree を任意の内部入力として足す。入力 3 つの契約と、有効 tree が無いときの挙動は変えない。人が開ける CLI の入口は増やさない |
| 2026-12-10 | 解決表の行を要しない分類 (契約分類) の追加 (Issue #2344・#2196、§5.1・§6・§8・§9・§10・§12 の判断 12・§13)。`status` を confirmed から draft に戻す | 工程 ④ の codemod の scan で、解決表の行が要る出現が約 3,000 件 (`ambiguous` 1,533、`tail_distinctive` 1,349、`segment_split` 116) あり、`ambiguous` のうち 1,436 件が 1 要素の移動元 4 つの裸の一致だった。12/14 の切り替えまでに 1 件ずつ解決表に書くことはできない。commit の条件を「すべての出現に解決表の行がある」から「行があるか、契約で定めた分類に属し、件数と digest が報告に記録されている」に改め、4 つの契約分類 (`prose_bare`・`join_anchored`・`literal_anchored`・`suffix_stable`) と、機械読みの md の除外 (M)、no-op 分類の digest の検証 (検査 8)、review の義務を定めた。未分類は従来どおり止める (fail-close を保つ)。glob・設定 key の値・template literal・`+` 連結・backslash・`path.sep` は自動にしない。`join_anchored` の起点の証明は束縛の追跡で行い (名前だけの証明は採らない)、追跡の規則の細部は 未確定 で、offline の測定で決める。`suffix_stable` は basename の一致だけでは no-op にせず、機械が解決しない md の地の文と inline の code span に限る。重なる分類は、止めると判定する分類が 1 つでもあれば止める |
| 2026-12-10 | r1 の review (cross-family) の FLAG への対応 (Issue #2344、§5・§5.1・§8・§9 の検査 6・8・§12 の判断 12・§13)。`status` は draft のまま | (1) tests→dev/tests で M 外の md の地の文に `tests` を残す no-op と、検査 6 の旧 path の残存の拒否が矛盾していた。検査 6 の許可に、検査 8 を通った報告の no-op の一覧の座標に一致する残存を足し、未記録の残存は拒否のままにした。(2) 安全条件が `ambiguous` 等にだけ及び、先に `path` と決まる出現 (`"tests/**/*.ts"`、起点が証明できない `join(fixtureRoot, "docs/templates/prompts", "a.md")`) が迂回していた。停止条件 → 自動 → no-op → 解決表の 1 つの評価の順序を全候補に定め、停止条件に当たる `path` は止める形に改めた |

## 1. 範囲と所有境界

本書は、移動表 (`docs/design/harness/L4-basic-design/repository-placement.md` §4.1、以下 RP §4.1) を入力に、参照を機械的に書き換えて exact head を作る codemod と、その影響範囲を計測する走査 (Issue #2235) の契約を定める。RP §4.1 が「codemod の設計文書に委ねる事項」とした 3 つ (書き換えから除く領域、consumer の path を表す文字列、区切りごとに分けた参照) は本書が決める。

所有の分担は次のとおりとする。

- 移動表の形式・検証の規則 1〜7・凍結の規則・置き場: RP §4.1。本書は変えない。
- 走査の規則、書き換えの規則、除外、手作業の解決 (§6 の sidecar)、出力の報告: 本書。
- 期待 tree の再生成と tree hash の比較の手順: Issue #2238 (本書 §9 は、その手順が使う codemod 側の性質だけを定める)。
- 影響範囲の計測 script (Issue #2235): 本書 §3〜§5 の走査を、書き換えをせずに件数と一覧だけ出す形で使う。走査の規則を 2 つ持たない。

対象外 (本書では決めない。§11 で入口条件として扱う):

- 実行時に path を解決する src を registry 経由にすること (06 §3.2 B2)。registry (RP §4) が無い間、codemod は文字列を書き換えるだけで、付け替えの API を作らない。
- code-size baseline の再キー (06 §3.2 B4)、`harness.db` の path キーの行 (B7)、切り替えの凍結窓 (B8)。
- 設計書保護 gate (`design-protection-diff-gate.md`) などの既存 gate が、切り替えの commit をどう扱うか (§11)。

## 2. 入力と出力

入力は RP §4.1 の「凍結の規則」と同じ次の 3 つで、すべて凍結した file または commit である。期待 tree はこの 3 つで決まる。本書は入力を足さない。

| 入力 | 内容 |
|---|---|
| `base_commit` | 移動表の `base_commit` (論理 base)。走査も書き換えもこの commit の object だけを読む。ただし §2.1 の有効 tree が与えられたときは、blob の読み取り元だけが有効 tree に替わる |
| 移動表 | RP §4.1 の JSON。引数は表の path と期待する sha256 の組とする。表の bytes は codemod の commit の tree から読み、sha256 が期待値と一致することを確かめる。同一性は sha256 で決まり、path は報告に記録するだけである |
| codemod の commit | codemod を実行した commit の SHA。codemod の実装と、移動表と、§6 の解決表 (sidecar) をこの commit の tree から読む |

- **sha256 の定義**: 本書の sha256 (移動表、解決表の `move_table_sha256` と `supersedes`、報告の値) は、すべて `git cat-file blob <commit>:<path>` が返す内容の bytes (object の header を含まず、`.gitattributes` の filter と改行の変換を通さない) の sha256 を、小文字の 16 進 64 桁で表した値とする。RP §4.1 の digest と同じ定義である。blob の oid (git の object 名) ではない。working tree の file から求めない (Windows の checkout では改行が変わりうるため)。
- 移動表の path が codemod の commit の tree に無いとき、または sha256 が一致しないときは、`table_invalid` で止める (§8)。
- 移動表の `schema_version` が RP §4.1 の定める値 (1) でないときも、`table_invalid` で止める。

- 解決表は独立した入力ではない。RP §4.1 は「参照の書き換えの範囲は表に無いので、codemod の commit が決める」としており、解決表は書き換えの範囲の一部である。そのため解決表は codemod の commit の tree の中の file として読み (working tree を読まない)、codemod の commit が決まれば解決表の内容も 1 つに決まる。解決表の内容を変えると、それを含む commit が変わるので、codemod の commit も変わる。同じ 3 つの入力のまま解決表だけが違う、という状態は作れない。
- そのため、RP §4.1 の手順 (別の clean checkout で同じ 3 つの入力から作り直す、CANDIDATE-PLACE-013) は、解決表を含めてそのまま再現できる。解決表の path と sha256 は、3 つの入力から導いた値として §8 の報告に記録する (入力としては数えない)。
- 解決表の探し方は §6 で決める。

### 2.1 有効 tree (任意の内部入力、2026-12-09)

3 つの入力に加えて、任意の内部入力 `effectiveTree` (tree の oid) を受け取れる。設計書保護 gate が、期待 tree の対象を「`base_commit` の tree に、記帳の path だけ信頼済みの `B` の blob を重ねた tree」にするために使う (`design-protection-restructure-move.md` §3・§4・§9)。入力 3 つの数え方 (RP §4.1) は変えない。有効 tree は期待 tree を決める追加の入力であり、報告に記録する (§8)。

- **論理 base は `base_commit` のまま**: 移動表の `base_commit` との一致 (`table_invalid`)、`base_commit` が実際の commit であること、`origin/main` の祖先であること (`input_missing`)、解決表の `move_table_sha256` の一致 (§6) は、有効 tree の有無にかかわらず `base_commit` について行う。有効 tree の oid を `base_commit` として渡さない。exact head の親も `base_commit` である。
- **有効 tree があるとき**: 母集合の列挙 (§3)、参照の走査と位置 (`offset`)、解決表の entry の `blob` の照合 (§6)、書き換えの対象の bytes (§8)、exact head の tree の作成 (§9) は、`base_commit` の tree の代わりに有効 tree の entry と blob を読む。移動は移動表のとおりで、移動表・codemod の commit・解決表の探し方 (§6) は変えない。有効 tree が無いときの挙動は、本節の追加の前と同じである (報告の bytes も同じ)。
- **codemod が検査すること**: 有効 tree の oid が tree の object でない、または `base_commit` の tree と path の集合・mode が一致しない (blob の置き換え以外の差がある) ときは、`input_missing` で止める (commit を作らない)。blob の oid の違いは検査しない。
- **codemod が検査しないこと**: どの path の blob が違ってよいか (記帳の path の閉じた一覧) は codemod は知らない。**この検査は gate が、codemod を起動する前に行う** (`design-protection-restructure-move.md` §4 と §3。違う path が `restructure-bookkeeping-invalid`)。両文書は、codemod が path の集合と mode を、gate が違ってよい path を、それぞれ検査すると分担する。
- **誰が渡せるか**: 有効 tree を渡せるのは、設計書保護 gate の port (隔離した codemod の実行 module) だけである。人が使う入口 (§13 の `scripts/` の入口) は、`--base-commit`・`--move-table`・`--move-table-sha256`・`--codemod-commit`・`--report-file` の 5 つの option だけを受け付け、有効 tree を渡す option を持たない。それ以外の option (有効 tree を意図したものを含む) は `input_missing` (終了コード 2) で拒否する。有効 tree は、gate の port が使う別の内部の入口 (人が使う入口の file とは別で、§13) か、module の関数の引数 `effectiveTree` だけで渡す。
- **由来の保証**: codemod は有効 tree の由来を確かめられない。保証は gate が持つ。gate は有効 tree を自分で `B` から作り、報告が記録した有効 tree の oid が自分の作った oid と一致することを事後条件にする (§8 の報告)。手で作った有効 tree で codemod を実行しても、gate の評価の入力にならない。

出力は次の 2 つとする。

- 成功のとき: `base_commit` を親にした 1 つの commit (exact head) と、§8 の報告。報告は exact head の tree の oid を持ち、commit の oid を持たない。commit の oid は author と時刻で変わり、報告の bytes の決定性 (§8) と両立しないためである。commit の oid は、報告の外 (§13 の関数の戻り値) で渡す。script の入口 (§13) は、報告の file とは別に commit の oid を出力する。
- 失敗のとき: commit を作らず、§8 の報告 (止めた理由と出現の一覧)。

## 3. 走査の母集合

- 母集合は `git ls-tree -r -z <base_commit>` が列挙する blob に固定する (§2.1 の有効 tree があるときは、その tree を同じ形で列挙する。path の集合と mode は `base_commit` と同じなので、母集合の path は変わらない)。file system を辿らない。
  - 理由: `.claude/worktrees/` などの入れ子の worktree や、追跡されない file を数えないためである。fs を辿ると同じ内容を二重に数える (advisor の実測では、fs の grep で 1,010 file・4,223 件になった)。
- symlink (mode `120000`) と gitlink (mode `160000`) は書き換えない。内容に移動元の path を含む symlink は `blocked_link` として止める。
- 内容は blob の bytes をそのまま読む。working tree・`.gitattributes` の変換・`core.autocrlf` を通さない。
- NUL byte を含む blob、または UTF-8 として正しくない blob は「テキストでない」とする。テキストでない blob は書き換えない。その blob に移動元の path の bytes が現れたら `blocked_binary` として止め、現れなければ件数だけ報告する。
- **判定の優先順位**: blob ごとに、次の順で 1 回だけ決める。
  1. §4 の file の分類を、blob の path (`base_commit` での path) だけで決める。内容と mode は見ない。
  2. 除外 (excluded) の blob は、mode と内容にかかわらず、ここで扱いが決まる。書き換えず、移動元の path の bytes の出現を除外の件数として報告し、止めない。`blocked_link`・`blocked_binary` は除外の blob には適用しない。理由: 2 つの block は「安全に書き換えられない」ことを理由に止める規則であり、除外の blob はそもそも書き換えないからである。
  3. 書き換えの対象の blob だけに、mode の判定 (symlink → `blocked_link`、gitlink → 書き換えない) を適用する。
  4. 残った通常の blob に、テキストかどうかの判定 (テキストでない → `blocked_binary` または件数の報告) を適用する。
  5. テキストの blob だけを §5 で走査する。
  - 例: `docs/archive/x.bin` が NUL を含み、移動元の path の bytes を含む場合、手順 2 で除外の件数として報告し、止めない。同じ内容の blob が `src/x.bin` にあれば、手順 4 で `blocked_binary` として止める。

## 4. file の分類 (全域を 2 つに分ける)

母集合のすべての blob を、次のどちらか 1 つに分ける。分類されない blob は作らない。

- **除外 (excluded)**: 下の表の path の下にある blob。参照を書き換えない。出現の件数を分類ごとに報告するが、止めない。
- **書き換えの対象 (rewrite)**: 除外でない、すべての blob。

対象を root の allowlist で列挙する案は採らない (§12 の判断 1)。

除外の表 (閉じたリスト。足すときは本書を改訂する):

| path | 理由 | 実測 (HEAD `17c1be22b`) |
|---|---|---|
| `docs/archive/` | 過去の版の保管 | 647 blob |
| `docs/governance/candidates/v4-roadmap/migration/` | 移行の証跡 JSON。移動表・解決表の置き場でもある | spike で JSON の参照 2,503 件のほぼすべて |
| `.ut-tdd/` | 実行状態と記録 (audit・memory・evidence・handover・review)。RP §4.1 規則 7 の保護領域 | 追跡 223 blob (audit 131、memory 46、evidence 22、handover 12、review 7、ほか `.gitkeep` と例示の team 定義)。例示の team 定義と `.gitkeep` に移動元の候補の path は 0 件 |
| `docs/handover/` | 過去の session の引き継ぎ記録 | — |
| `docs/migration/` | 旧 framework からの移行の証跡 | — |

- 除外の中で移動される file (表の `from` が除外の下にある場合) は、RP §4.1 規則 7 で `.ut-tdd/` を除き動かしうる。その file は移動するが、内容は書き換えない。
- 除外の中の参照は過去の時点の記録であり、移動後に解決しなくなってよい。§9 の独立検査はリンク切れを除外の外だけで数える。

## 5. 出現の分類

書き換えの対象の blob を行ごとに走査し、移動元に関わる出現を次の分類に分ける。1 つの byte 範囲は 1 つの分類にだけ入る (先に決まった範囲と重なる一致は捨てる)。判定の順序は表の上から下である。ただし、分類の表より先に働く安全条件があり、全候補に通す評価の順序は §5.1 の「評価の順序」が定める (表の `path` も、その順序の (a) に当たれば止まる)。

| 分類 | 条件 | 扱い |
|---|---|---|
| `excluded_pinned` | URL や command の中で、内容が変わらない参照 (下記) | 書き換えない。件数を報告する。止めない |
| `excluded_foreign_repo` | この repo 以外の `github.com/<owner>/<repo>/...` と `raw.githubusercontent.com/<owner>/<repo>/...` の URL (Pack repo など)。ref が `main` かどうかを問わない。「この repo」かどうかは `<owner>/<repo>` を大文字と小文字を区別せずに比べる (GitHub の名前は大文字と小文字を区別しないため) | 書き換えない。件数を報告する。止めない |
| `relative` | 下の「相対の参照」に当たる参照で、参照元か参照先の少なくとも一方が移動する。**移動する file から移動しない file への外向きの参照を含む**。byte 範囲は参照の path の部分全体 (`#` 以降の fragment と `?` 以降の query を除く) | 移動の前後で相対 path を計算し直して置き換える。fragment と query は変えない。参照元が移動し、解決先が `base_commit` に無い参照は `ambiguous` |
| `path` | 移動元の path 全体が、前後を path の境界で区切って現れる (dir は `from/` に続く子孫を含む)。この repo の `main` を指す URL の path 部分を含む | 移動先へ置き換える。ただし §5.1 の評価の順序 (a) の停止条件に当たるものは、`path` として書き換えず、`ambiguous` に移して止める |
| `segment_split` | 移動元の path の要素を、区切りごとの文字列に分けた参照。(a) 連続する文字列リテラルの並び (`join(repoRoot, "docs", "templates", "prompts")`、`["docs", "templates"]` の配列)、(b) 区切りを escape した形 (`docs\/templates`、`docs\\templates`) | 書き換えない。`ambiguous` として止める。ただし §5.1 の `join_anchored` (起点が repo の root と証明できる `join`・`resolve` の呼び出し) に当たるものは、自動で書き換える |
| `ambiguous` | 上のどれにも決まらない一致 (前が `/` の一致、1 要素の `from` の裸の一致、解決できない相対参照、`segment_split`) | 止める (fail-close)。ただし §5.1 の契約分類 (`join_anchored`・`literal_anchored`・`suffix_stable`・`prose_bare`) に属するものは、その分類の扱いに従う。どれにも属さないものは止める |
| `tail_distinctive` | 移動元の末尾の名前 (basename) だけが単独で現れ、その名前が「特徴的」(下記) | 止める (fail-close)。解決表 (§6) で解く。ただし §5.1 の契約分類 (主に `suffix_stable`・`prose_bare`) に属するものは、その分類の扱いに従う。`tail_distinctive` は字句の分類であり、参照を解決した結果ではない (§5.1) |
| `tail_generic` | 末尾の名前だけが単独で現れ、その名前が「一般語」(下記) | 書き換えない。件数と一覧を報告する。止めない |

「相対の参照」の条件 (`relative` の母集合。接頭辞の有無で決めない):

- **Markdown** (`*.md`): inline の link と画像の行き先 (`[t](dest)`、`![t](dest)`)、参照定義の行き先 (`[id]: dest`)、HTML の `href="dest"`・`src="dest"`。`dest` のうち、scheme を持つもの (`/^[A-Za-z][A-Za-z0-9+.-]*:/`、例: `https:`・`mailto:`)、`//` で始まるもの、`/` で始まるもの、`#` で始まるもの (同じ file の中の anchor) を除く、**すべて**を相対の参照とする。`./`・`../` で始まるものに限らず、`b.md`・`sub/b.md` のような接頭辞の無い行き先を含む。`<dest>` の形は `<`・`>` を除いた部分を行き先とする。
- **TS / JS** (`*.ts`・`*.tsx`・`*.js`・`*.mjs`・`*.cjs`): `import`・`export ... from`・`import()`・`require()` の specifier のうち、`./`・`../` で始まるもの。接頭辞の無い specifier は package の名前として解決されるので、相対の参照にしない。拡張子の省略と `index` の省略は、TS の解決の順 (`.ts`・`.tsx`・`.js`・`/index.ts` など) で `base_commit` の blob に当てて解決する。
- 解決は、参照元の file の dir を起点に POSIX の規則で行う。「参照先が移動する」は、解決した path が移動元の path と同じか、`kind: dir` の移動元の下にあることをいう。
- 例: `docs/a.md` → `dev/a.md` の移動で、`docs/a.md` の `[b](b.md)` (移動しない `docs/b.md` を指す) は、参照元が移動するので `relative` になり、`../docs/b.md` に置き換わる。
- 参照元も参照先も移動しない相対の参照は `relative` に入らない (範囲を取らない)。
- `relative` を `path` より先に判定するのは、行き先が移動元の path の文字列を含む相対の参照 (例: `src/x/README.md` の `[t](../../docs/templates/prompts/a.md)`) を、文字列の置き換えではなく、解決先で計算し直すためである。`path` の置き換えは参照元の位置を見ないので、参照元も移動する場合に誤った行き先を作る。

`excluded_pinned` の条件:

- `github.com/<この repo>/(blob|tree|raw|blame|commits)/<ref>/...` と `raw.githubusercontent.com/<この repo>/<ref>/...` で、`<ref>` が `main` 以外のもの。7〜40 桁の 16 進 (短縮 SHA を含む) と tag は、どちらも内容が変わらない参照として扱う。branch 名と tag を文字列から区別できないので、書き換えるのは `main` だけとする。
- `git show <ref>:<path>`、`git cat-file -p <ref>:<path>` の `<ref>:` に続く path。
- 実測 (HEAD `17c1be22b`): 16 進の ref の URL を含む file は 3 件 (`docs/archive/` の 1、`docs/governance/candidates/v4-roadmap/SOURCES.md`、`tests/fixtures/pack-canary-11-publication.json`)。

末尾の名前の「特徴的」と「一般語」は、手書きの stoplist で決めない。名前だけから機械的に決め、どちらに分けたかを報告に残す。

- **一般語**: 名前が ASCII の英字だけからなる (`/^[A-Za-z]+$/`)。例: `templates`、`prompts`、`state`。
- **特徴的**: それ以外 (数字・`-`・`_`・`.` を含む)。例: `L6-function-design`、`vmodel.json`。
- 理由: spike の unresolved 406 件のうち 319 件は `templates` という一般語で、誤検知だった。残りの 87 件は `L6-function-design` の単独の出現 (tree 図など) で、本当に解く必要がある。`base_commit` の tree の中の名前の重複の数で分ける案は使えない (実測で `templates` も `prompts` も tree の中で 1 つだけである)。
- 一般語の名前を使った本当の参照 (例: `join(repoRoot, "docs", "templates")`) は、`segment_split` が先に拾う。末尾の名前の規則は、本当の参照を通すための規則ではない。

### 5.1 解決表の行を要しない分類 (契約分類、2026-12-10 の改訂、Issue #2344)

2026-12-10 の scan では、止める分類の出現が約 3,000 件 (`ambiguous` 1,533、`tail_distinctive` 1,349、`segment_split` 116) あり、`ambiguous` のうち 1,436 件が 1 要素の移動元 4 つ (`tests`→`dev/tests`、`skills`→`product/parts/skills`、`scripts`→`dev/scripts`、`vitest.config.ts`→`dev/vitest.config.ts`) の裸の一致だった。これを 1 件ずつ解決表に書くことは、切り替えの日程 (12/14) に対して現実的でない。そのため、止める分類の出現のうち、文脈から書き換えの要否が決まるものに、次の 4 つの分類 (以下「契約分類」) を定める。

- 契約分類は、§5 の分類を置き換えない。§5 の分類が `ambiguous`・`segment_split`・`tail_distinctive` の出現にだけ付ける、第 2 の属性である。1 つの byte 範囲は 1 つの契約分類にだけ入る。報告は §5 の分類と契約分類の両方を持つ (§8)。
- **重なりの規則** (1 つの出現が複数の分類に当たりうる。実測で `join_anchored` と `literal_anchored` の候補は 267 件重なる): (1) 解決表の行がある出現は、契約分類に入れず、行の `action` に従う (契約分類の件数と digest に数えない)。(2) 行が無い出現は、まず下の「評価の順序」の (a) の停止条件を評価し、当たれば止める (例: `join` の引数に当たる文字列は、起点を証明できなければ、`literal_anchored` が書き換えると判定しても (a5) で止まる)。(a) に当たらないものは、当たりうるすべての契約分類を評価し、**どれか 1 つでも「止める」と判定する分類があれば、止める** (未分類、`overlap_stop`)。(3) 自動で書き換えるには、書き換えを決める分類が 1 つあり、止めると判定する分類が 1 つも無いことが要る。書き換えを決める分類が 2 つあり、置き換える bytes が違うときは止める (同じ bytes なら 1 つの分類に数える)。(4) 報告は、出現を**決めた分類の下に 1 度だけ**数える。決めた分類の優先は `join_anchored`、`literal_anchored`、`suffix_stable`、`prose_bare` の順とする (no-op の分類どうしの重なりを数え分けるため)。(5) どの分類も決めない出現は「未分類」で、止める (`unresolved`)。
- **fail-close の条件の置き換え**: 「止める分類の出現のすべてに、解決表の行がある」を、「止める分類の出現のすべてに、解決表の行があるか、本節の契約分類のどれかに属し、その分類の件数と digest が §8 の報告に記録されている」に改める。未分類の出現が 1 つでもあれば、codemod は commit を作らない。契約分類に入らなかった理由は、出現ごとに `pending_reason` として報告に残す (§8)。

| 契約分類 | 動作 | 書き換え |
|---|---|---|
| `join_anchored` | 条件を満たすものを自動で書き換える。起点を証明できないものは止め、保留の件数に数える | する |
| `literal_anchored` | 条件を満たすものを自動で書き換える | する |
| `suffix_stable` | no-op。件数と digest を報告する | しない |
| `prose_bare` | no-op。件数と digest を報告する | しない |

#### 評価の順序 (全候補に共通、2026-12-10 r1 の review への対応)

§5 が扱う移動元に関わる**すべての候補** (`path`・`relative`・`ambiguous`・`segment_split`・`tail_distinctive` の byte 範囲) に、次の 1 つの順序で評価する。先に決まった段階が勝ち、後の段階は評価しない。`excluded_*`・`relative` は URL と import の specifier の文法で決まり、path の文字列の形に依らないので、この順序の前に §5 のとおり決まる。

0. **解決表の行**: 行がある候補は、行の `action` に従う (契約分類の件数と digest に数えない。§6)。(a) で `ambiguous` に移った `path` の候補には、`keep`・`replace` のどちらの行も書ける (`path` のままの候補は従来どおり `keep` だけ)。
1. **(a) 停止条件**: コードの文脈 (コメントと Markdown 以外。TS / JS の文字列、設定、script の文字列とその値) にある候補が、次のどれかに当たれば止める。**元の分類が `path` でも適用する。**
   - (a1) glob のパターン (`*`・`?`・`[`・`{` を含む)、(a2) template literal の中、(a3) `+` による連結の一部、(a4) backslash の区切りか `path.sep` を使う組み立て (以上 `pending_reason: form_not_automatic`)。
   - (a5) `join`・`resolve` の引数で、起点を束縛の追跡で証明できない (`join_anchor_unproven`)。起点を証明できても、`join_anchored` の条件 2〜4 を満たさないもの (`join_segment_unaligned`・`join_target_absent`・`context_undetermined`) も止める。
   - (a6) 値の全体が repo 相対 path の文字列で、他の基準 (含む file の dir と祖先の dir) からの相対としても T0 の tree に実在する (`literal_other_base_exists`)。
   - 設定の key の値と script の shell の文字列は、上の形を含むときだけ (a) に当たる。含まないときは従来の分類に従う。コメントと Markdown (地の文・inline の code span・fenced code block) の中の候補は (a) の対象外で、従来の分類に従う (人が読む記述で、文字列の置き換えで意味が保たれる)。
2. **(b) 自動の分類**: (a) に当たらなかった候補のうち、`relative`・`path`・`join_anchored`・`literal_anchored`。1 つの候補が `path` と `join_anchored` または `literal_anchored` の条件の両方を満たすときは、置き換える bytes が同じなので、件数と digest を持つ契約分類に数える (優先は `join_anchored`、`literal_anchored`、`path` の順)。
3. **(c) no-op の分類**: (a) に当たらなかった `ambiguous`・`tail_distinctive` の候補のうち、`suffix_stable`・`prose_bare` (この順の優先)。`tail_generic` は従来どおり書き換えず報告する。
4. **(d) 残り**: 上のどれにも決まらず、行も無い候補は未分類で、止める (`unresolved`)。

**既存の `path` 分類への影響**: 従来、移動元の path が境界つきで現れれば、文脈を見ずに `path` として自動で書き換えていた。本改訂以後は、(a) の停止条件に当たる `path` の候補は書き換えず、`ambiguous` として止める。例: `tests` → `dev/tests` の移動での設定の `"tests/**/*.ts"` (a1)、移動元が `docs/templates/prompts` のときの `join(fixtureRoot, "docs/templates/prompts", "a.md")` で `fixtureRoot` の起点が証明できない場合 (a5)。起点が証明できる `join` の 1 つの文字列リテラルは、`join_anchored` として同じ bytes に書き換わる (数える分類だけが `path` から `join_anchored` に移る)。同じ入力を従来の分類と本改訂の分類に通した期待結果は、L7 の 068 が固定する。止まった `path` の候補の件数は、報告に `path_demoted` (理由別) として持つ。

#### `join_anchored`

TS / JS の `join(...)`・`resolve(...)` の呼び出し (`node:path` の `join`・`resolve`、`path.join`・`path.resolve`・`posix.join`・`posix.resolve`。別名の import を含み、呼び出し先が `node:path` の関数であることは import の束縛で確かめる) で、次の 4 つをすべて満たすもの。

1. **起点の証明**: 第 1 引数 (起点) が、この repo の root を指すと**束縛の追跡で**証明できる (起点の値を作る式を辿り、repo の root である値に着く。例: 呼び出し側がすべて repo の root を渡す関数の引数、repo の root を返すと分かっている関数)。**識別子の名前だけでは証明しない** (`repoRoot` のように root に見える名前でも、一時の Git fixture の root を指すことがあるため、名前の allowlist は採らない)。証明できないもの (関数の引数、一時 directory、test が作る fixture の repo の root、consumer の導入先 project の root) は、契約分類に入れず、止めて保留の件数に数える (`pending_reason: join_anchor_unproven`。起点の式の文字列を報告に残す)。追跡の規則の細部は 未確定 (下の「未確定の事項」)。
2. **移動元が一意に決まる**: 起点に続く、連続した文字列リテラルの引数を `/` でつなぐと、引数の境界で、1 つの移動元の path に等しい、または `kind: dir` の移動元の下の子孫になる。移動元の途中で引数が切れる (`"docs/templates", "prompts"` で `docs/templates/prompts` の途中の `docs/templates` までで終わるのは、境界が移動元に当たらないので決まらない)、移動元の途中に文字列リテラルでない引数が入る、のどちらも決まらない。
3. **対象の Git path が T0 に実在する**: 起点の位置 (repo の root) と、2 の文字列リテラルの引数をつないだ path が、T0 (`base_commit`、§2.1 の有効 tree があるときはその tree) の Git の tree に file または dir として実在する。
4. **形が単純**: 呼び出しの引数に、template literal、`+` による連結、`path.sep`、backslash を含む文字列リテラルが無い (§5.1 末尾の「自動にしない形」)。

書き換え: 移動元に当たる連続した文字列リテラルの引数 (最初の引数の開始から、移動元を覆う最後の引数の終わりまで) を、移動先の path の 1 つの文字列リテラル (元の引用符) に置き換える。残りの引数 (子孫の部分) は変えない。例: 起点が repo の root の `join(root, "tests", "x.test.ts")` は `join(root, "dev/tests", "x.test.ts")` になる。

#### `literal_anchored`

引用符 (`"`・`'`・`` ` `` で、`${` を含まないもの) の中の文字列で、次の 4 つをすべて満たすもの。

1. 値の**全体**が repo 相対の path である (`/`・`./`・`../`・`~` で始まらない、drive 名を持たない、backslash・glob の文字 (`*`・`?`・`[`・`{`)・変数の展開 (`$`・`%`) を含まない)。値は `/` を 1 つ以上含む。`/` を含まない 1 要素の値 (`"tests"`、`"skills"`、`"scripts"`、`"vitest.config.ts"`) は、文脈が無いと repo の path か判定できないので、この分類に入れない (`join` の引数なら `join_anchored` で扱い、それ以外は止める)。
2. 値の全体が、T0 の Git の tree に file または dir として実在し、移動元に等しい、または `kind: dir` の移動元の下の子孫になる。
3. 値が、他の基準 (その文字列を含む file の dir と、その祖先の dir。repo の root を除く) からの相対 path としては、T0 の tree に実在しない (実在すれば評価の順序の (a6) で止まる)。
4. URL の中の文字列でなく (§5 の `excluded_*`・`path` の URL の部分)、import / require の specifier でない (`relative` が先に決める)。

書き換え: 値の全体を移動先の path に置き換える (子孫の部分と末尾の `/` は保つ)。

#### `suffix_stable`

参照の文字列 `T` が、移動元の末尾の要素の並び (basename を含む 1 つ以上の末尾の要素) と等しく、移動先の path が同じ要素の並びで終わる (境界は `/`) だけでは、no-op にしない。実測 (2026-12-10) では、`tail_distinctive` の候補 1,349 件のうち 1,248 件は basename が変わらず、101 件は変わるが、移動の後も正しく解決することを確かめた件数は 0 である。basename の一致は「機械が解決しない」ことの証明にならない。

そのため `suffix_stable` は、**機械が解決しない参照**に限る。次の 2 つのどちらかにある出現で、上の末尾の条件を満たすものだけが、書き換えず、件数と digest を報告する対象になる。

- Markdown (M に入らない md、後述の M) の地の文
- Markdown (M に入らない md) の inline の code span

コード中の文字列、設定、script、機械読みの md (M) の出現は、末尾が同じでも `suffix_stable` に入れない。それらは、`literal_anchored`・`join_anchored` に当たらなければ止まる (解決表で解く)。範囲の中でも、次のものは入れない: (e1) `T` の前に `./`・`../`・`/` が続く、(e3) glob・pathspec・探索の対象として書かれている (`git ls-files tests` のような command を含む code span)、(e5) 文脈を字句から決められない。決められないものは入れない (fail-close)。

`tail_distinctive` は §5 の字句の分類 (basename の境界の一致から、先に決まった分類と、英字だけの名前 (`tail_generic`) を除いたもの) で、参照を解決した結果ではない。そのため、報告は次の 2 つを別に持つ。

- `upper_bound`: 字句の条件だけを満たす出現の件数 (`T` が移動先の path の末尾である、`tail_distinctive` と 1 要素の移動元の裸の一致)。
- `kept`: 上の範囲と除外を適用して、実際に `suffix_stable` に残した件数。差の内訳を、範囲の外 (`out_of_scope_context`)、(e1)・(e3)・(e5)、basename が変わる、の別に持つ。

#### `prose_bare`

`ambiguous` (解決できない相対参照と `segment_split` を除く、裸の一致) または `tail_distinctive` の出現で、一致の位置が次のどちらかにあるもの。書き換えず、件数と digest を報告する。

- (a) Markdown の地の文 (段落、list の項目、引用)。見出し、表の行、front matter、inline の code span、fenced code block、link の行き先は地の文に数えない (機械が構造として読む部分と、完全な path を持つ部分だから)。
- (b) code のコメント。file の種別のコメントの構文の範囲 (`//` の後、`/* */`、shell・PowerShell・yaml・toml の `#` の後、`<!-- -->`)。文字列リテラルの中の `//`・`#` はコメントでない。

**機械読みの md の集合 M (除外)**: gate・doctor の検査・test が内容を機械で読む md は、`prose_bare` にしない。M の file の出現は、ほかの契約分類に入らなければ止める。M の決め方は次の 2 つで固定し、報告に M の path の一覧とその digest を記録する。

- (M1) 固定の一覧 (閉じた一覧。足すときは本書を改訂する): `CLAUDE.md`、`AGENTS.md`、`.claude/CLAUDE.md`、`docs/governance/README.md`。`rule-drift` が hooks の一覧と adapter の marker を `.claude/CLAUDE.md` から読む、などが典型である。
- (M2) 導出: T0 の tree の `src/`・`tests/`・`scripts/`・`.claude/hooks/` の file に、引用符の中の文字列全体として現れる md の repo 相対 path (その file が読む対象として名指しされている md)。codemod は M2 を T0 から計算し、報告に載せる。

M の範囲の外にある md を doctor の検査が読んでいた場合は、§9 の検査 4・5・6 が exact head の新しい error として検出する (本節の分類は検査の代わりではない)。表の行・見出し・front matter は、M かどうかによらず地の文に数えない (上の (a))。

#### 自動にしない形

次の形は、`join_anchored`・`literal_anchored`・`suffix_stable` に入れない。コメントと地の文の中にあるものだけが `prose_bare` になり、それ以外は未分類で止まる (解決表で解く)。本改訂では自動にしない。

- glob のパターン
- 設定の key の値 (`vitest` の `include`、`tsconfig` の `include`、`package.json` の `scripts` の shell の文字列など)
- template literal
- `+` による連結
- backslash の区切り (`"tests\\x"`)
- `path.sep`

#### 報告と review

- 各契約分類の件数と digest を §8 の報告に記録する。digest は、その分類の出現を (`file` の bytes、`offset`) の昇順に並べ、1 件を `<file>\t<blob の oid>\t<offset>\t<end>\t<text>\n` (UTF-8) として連結した bytes の sha256 (小文字の 16 進 64 桁) とする。
- no-op の 2 分類 (`prose_bare`、`suffix_stable`) は件数が大きく、書き換えをしないので、digest を見ないと「止まらない抜け道」になる。そのため、報告を review する非著者は、この 2 分類の digest を自分で再計算して報告と照合し、層別に抜き取った出現を目視する。照合と抜き取りの結果を review 証跡に残す。記録の無い review は PASS にならない (§10)。
- 報告の digest が、一覧から再計算した値と一致しないときは、その報告は無効である (§9 の検査 8)。

#### 未確定の事項

- **`join_anchored` の起点の証明の追跡の規則の細部は 未確定** である。方向は決まっていて、起点は**束縛の追跡**で証明する (識別子の名前だけで証明する案は、実測で採らないと決めた。起点の識別子の名前が repo の root に見える候補 197 件のうち、証明できたのは 2 件 (doctor の 2 件) だった)。未確定なのは、追跡をどこまで行うか (同じ file の中だけか、関数の引数について呼び出し側をすべて辿るか、repo の root を返すと分かっている関数の閉じた一覧をどう決めるか) である。dump に対する offline の測定で決め、測定の前に実装で先に決めない。証明できないものは、追跡の規則がどう決まっても止める。
  - L7 の 055 の陽性の対照 (`src/doctor/runtime-surface.ts` の `deps.repoRoot`、T0 `95e88314`) は証明され、056 の非変換の対照 (起点が一時の Git fixture) と 065 (名前だけが root に見える起点) は証明されない。測定の結果、追跡の規則のどれでも 055 を証明できないと分かったときは、本書の改訂に戻る。
- 測定する値: 追跡の規則ごとの `join_anchored` の件数と保留の件数、対照 (055・056・065) の結果、`suffix_stable` の `upper_bound` と `kept`、M の file 数。測定の結果で決めた追跡の規則は、本節の `join_anchored` の条件 1 に追記して凍結する。

## 6. 解決表 (sidecar)

機械で決められない出現は、手作業で解決し、その結果を codemod が機械的に適用する。解決表は移動表と同じ置き場 (RP §4.1) に置き、名前は `issue<番号>-move-resolutions-<用途>.json` とする。凍結の規則は移動表と同じである (merge で凍結、変えるときは用途の名前を変えた新しい file)。

**解決表の探し方** (§2 の 3 つの入力から 1 つに決める):

- codemod は、codemod の commit の tree (working tree ではない) の上の置き場で、名前が上の形に合う file をすべて読み、`move_table_sha256` が入力の移動表の sha256 と一致するものを選ぶ。
- 一致した解決表のうち、一致した別の解決表の `supersedes` に sha256 を挙げられたものを除く。残り (改訂の連鎖の先頭) が 1 つならそれを使う。一致が 0 なら解決表は空とみなす (止める分類の出現が 1 つでもあれば、下の規則で commit を作らない)。残りが 2 つ以上なら `resolution_ambiguous` で止め、commit を作らない。
- `supersedes` は、同じ移動表に対する解決表を改訂するときに、凍結済みの旧版を残したまま新版を有効にするための field である。値は旧版の file の sha256 (内容で決まるので、旧版を書き換えずに指せる)。`supersedes` が、codemod の commit の tree の上で `move_table_sha256` が一致する解決表のどれの sha256 とも一致しないときは、`resolution_supersedes_invalid` で止め、commit を作らない。1 つの旧版を 2 つの新版が `supersedes` に挙げると、残りが 2 つになるので `resolution_ambiguous` で止まる (改訂は 1 本の連鎖に限る)。
- 改訂の手順: 凍結済みの旧版は削除も書き換えもせず、用途の名前を変えた新しい file (例: `...-rehearsal-canary15-r2.json`) に、旧版の sha256 を `supersedes` に入れて置く。新版を merge した commit で codemod を実行し直すと、新版だけが選ばれる。
- 選んだ解決表の path と sha256 を §8 の報告に記録する。これは 3 つの入力から導いた値であり、入力ではない。
- 解決表を codemod の commit より後に merge しても、その codemod の commit からは見えない。解決表を足したり変えたりしたら、それを含む commit で codemod を実行し直す (codemod の commit が変わる)。

```json
{
  "schema_version": 1,
  "move_table_sha256": "<移動表の sha256>",
  "supersedes": "<改訂する旧版の解決表の file の sha256。初版は null>",
  "resolutions": [
    {
      "file": "<repo 相対 path (base_commit での path)>",
      "blob": "<base_commit での blob の oid>",
      "offset": 0,
      "text": "<base_commit でその位置にある bytes (UTF-8)>",
      "action": "keep|replace",
      "replacement": "<action が replace のときだけ>"
    }
  ]
}
```

- 出現は (`file`、`blob`、`offset`) で 1 つに決まる。`base_commit` が凍結しているので、byte offset は変わらない。§2.1 の有効 tree があるときの `blob` と `offset` は、有効 tree の blob の oid と bytes に対する値である (下の `resolution_stale` の `base_commit` の blob の oid も、有効 tree の blob の oid に読み替える)。
- **形式の不正** (`resolution_malformed`): 置き場で名前が上の形に合う file のうち、JSON として読めない、`schema_version` が 1 でない、必須の field (`move_table_sha256`、`supersedes`、`resolutions`、各 entry の `file`・`blob`・`offset`・`text`・`action`) が無いか型が違う、`action` が `keep`・`replace` 以外、`replace` なのに `replacement` が無い、`keep` なのに `replacement` がある、`resolutions` が (`file` の bytes、`offset`) の昇順でない、重複する、範囲が重なる、のどれかに当たるもの。形式の不正は、`move_table_sha256` が入力の移動表と一致するかどうかを見る前に判定し、1 つでもあれば無条件に止める。読めない file は `move_table_sha256` を読めず、「別の移動表のための file だから無視する」と判定できないためである。
- **entry の食い違い** (`resolution_stale`): 選んだ解決表の entry の `file` が `base_commit` に無い、`blob` が `base_commit` のその path の blob の oid と違う、または `offset` から始まる bytes が `text` と一致しない。1 つでもあれば表全体を不正として止める。
- **不要な entry** (`resolution_not_needed`): bytes は一致するが、(`file`、`offset`、`text` の長さ) が §5 で分類した出現の byte 範囲のどれとも完全には一致しない entry と、一致した出現の分類が `excluded_*` または `tail_generic` である entry。解決表を、除外の規則の抜け道にしない。
- 解決表で解けるのは `ambiguous`・`tail_distinctive` の出現 (§5.1 の契約分類に属するものを含む) と、§7 の「残す」出現である。`path`・`relative` の出現も `keep` で残せる。
- 止める分類の出現が、解決表の行も §5.1 の契約分類も持たなければ、codemod は commit を作らない (契約分類に属する出現は、件数と digest が §8 の報告に記録されているときだけ、止めない)。解決表の行と契約分類が両方当たる出現は、行を優先する (§5.1)。行は契約分類の出現にも書ける (`resolution_not_needed` にならない。行の対象にできない分類は従来のとおり)。
- **tree 図**のように、配置そのものを描いた出現は `replace` で解く。移動の前に手で直すと、移動までの間その図が嘘になるので、移動の前には直さない。
- **区切りごとの参照** (`segment_split`) は、`base_commit` を凍結する前に、挙動を変えない手作業の commit で 1 つの文字列リテラルにまとめてよい (例: `join(repoRoot, "docs", "templates", "prompts")` → `join(repoRoot, "docs/templates/prompts")`)。そうすると `path` として機械で書き換えられる。まとめないときは解決表で `replace` する。

## 7. consumer の path を表す文字列 (残す規則)

`src/setup/authoring-template-inventory.ts` の `artifactPrefix` (例: `"docs/templates/prompts/"`) は、repo の中の置き場ではなく、consumer の導入先の path を表す。移動で値を変えてはならない。

- 残す出現は解決表の `action: keep` で 1 件ずつ列挙する。file 名と識別子の組で一括して残す規則は作らない (§12 の判断 5)。
- keep の列挙が完全かどうかは、列挙そのものでは証明できない (`artifactPrefix` は見つかった 1 例にすぎない)。完全性は §9 の独立検査 (consumer に届く path の一覧の比較) で確かめる。

## 8. 書き換えの規則と報告

- 置き換えは `base_commit` の blob の bytes (§2.1 の有効 tree があるときは有効 tree の blob の bytes) に対して、1 回の走査で行う。置き換えた結果を再び走査しない。移動先の path が別の移動元の path を部分文字列に含んでも、二重に置き換わらない。
- 1 つの位置に複数の移動元が当たるときは、最も長い移動元 (bytes の長さ) を使う。RP §4.1 規則 5 で移動の path は重ならないので、同じ長さで競合することはない。
- 置き換えは一致した byte 範囲だけを変える。改行 (CRLF の `*.ps1` を含む)、BOM、末尾の改行の有無、それ以外の bytes を変えない。
- 出力の並びは、file の path の bytes の昇順、その中で offset の昇順とする。報告に時刻・絶対 path・hostname を入れない。同じ 3 つの入力 (§2) からは、同じ bytes の報告と同じ tree が出る。
- 報告 (JSON) は、入力 3 つの識別子 (`base_commit`、移動表の path と sha256、codemod の commit) と、§2.1 の有効 tree が与えられたときだけ `effective_tree` (有効 tree の oid。論理 base の `base_commit` と並べて記録し、gate の事後条件が束縛する。与えられないときは key を出さず、報告の bytes は従来と同じ) と、そこから導いた解決表の path と sha256 (§6。解決表が空なら空と記録する)、分類ごとの件数、§5.1 の契約分類ごとの件数と digest (`join_anchored` と `literal_anchored` は書き換えた件数、`join_anchored` の保留の件数、`suffix_stable` の `upper_bound` と `kept` と除外の内訳、`prose_bare` の件数、機械読みの md の集合 M の path の一覧と digest。各分類の出現の一覧 (`file`・`blob`・`offset`・`end`・`text`) を持つ。no-op の 2 分類 (`prose_bare`・`suffix_stable`) の一覧の entry は、成功のときだけ、exact head での座標 `head_file`・`head_blob`・`head_offset` と `class` も持つ (検査 6 が読む。書き換えの結果の座標で、分類の判定ではない。digest には含めない)。`path` から止めに移った件数 `path_demoted` を理由別に持つ (§5.1 の評価の順序))、未分類の件数と出現ごとの `pending_reason`、止めた理由と止めた出現の一覧、`tail_generic` と `excluded_*` の一覧、移動した file の数、書き換えた file の数、成功のときは exact head の tree の oid を持つ。commit の oid は持たない (§2)。#2235 の計測 script は同じ走査の結果を、書き換えずにこの形で出す (tree の oid は持たない)。

**止める理由** (閉じた一覧。足すときは本書を改訂する)

止める理由と、§5 の出現の分類は別の名前空間である。`ambiguous`・`tail_distinctive` は出現の分類であり、止める理由は `unresolved` 1 つで、その内訳を出現の分類で持つ。

| 止める理由 | 条件 | 種類 |
|---|---|---|
| `input_missing` | `base_commit` または codemod の commit が repo の object database に無い、40 桁の 16 進でない、git の version が §9 の要件に満たない | 入力・前提 |
| `table_invalid` | 移動表が codemod の commit の tree に無い、sha256 が一致しない、`schema_version` が 1 でない、RP §4.1 の検証の規則 1〜7 のどれかに外れる (外れた規則の番号を含める)。PR #2322 (#2238) の `table_invalid` (規則 1〜7) を含み、表の読み込みと sha256 と `schema_version` の不合格を足したものである | 入力・前提 |
| `blocked_link` | 書き換えの対象の symlink の内容が移動元の path を含む (§3) | 内容 |
| `blocked_binary` | 書き換えの対象のテキストでない blob が移動元の path の bytes を含む (§3) | 内容 |
| `unresolved` | 止める分類 (`ambiguous`、その一種の `segment_split`、`tail_distinctive`) の出現が、解決表の行も §5.1 の契約分類も持たずに 1 つ以上残る (未分類)。出現ごとに分類と `pending_reason` (`join_anchor_unproven`、`join_target_absent`、`join_segment_unaligned`、`literal_other_base_exists`、`form_not_automatic`、`m_set_member`、`context_undetermined`、`overlap_stop` (重なる分類のどれかが止めると判定した) など。閉じた一覧は実装の PR が本書に足す) を持つ | 内容 |
| `resolution_malformed` | §6 の形式の不正 | 内容 |
| `resolution_ambiguous` | §6 の探し方で、改訂の連鎖の先頭が 2 つ以上残る | 内容 |
| `resolution_supersedes_invalid` | §6 の `supersedes` が、一致する解決表のどれも指さない | 内容 |
| `resolution_stale` | §6 の entry の食い違い | 内容 |
| `resolution_not_needed` | §6 の不要な entry | 内容 |
| `attribute_change` | 移動元と移動先で属性が変わる移動、または `.gitattributes` 自身が書き換えか移動の対象になる (§9) | 内容 |
| `case_collision` | 作った tree の全体で、正規形 (RP §4.1) が同じでバイト列が違う 2 つの path がある (§9) | 内容 |

- 止める理由が複数あるときは、すべてを報告する。並びは上の表の順、その中で file の path の bytes の昇順、offset の昇順とする。入力・前提の理由が 1 つでもあれば、走査を行わずに止める (内容の理由は報告しない)。
- 止める理由が 1 つでもあれば commit を作らない。

**終了コード** (script の入口、§13)

| code | codemod | 計測 (#2235) |
|---|---|---|
| 0 | exact head を作った | 走査を終え、報告を出した。止める分類の出現があっても 0 とする (§10 の 2 は一覧を出すのが目的である) |
| 1 | 予約。予期しない内部エラー (捕捉されない例外など)。契約上の「止めた」には数えない | 同じ |
| 2 | 入力・前提の理由で止めた | 同じ |
| 3 | 内容の理由で止めた | 使わない |

- 判定の正本は報告の JSON であり、終了コードは従とする。終了コード 1 のときは報告が無いか不完全なので、止めた理由として扱わず、実装の誤りとして扱う。
- #2238 の手順 (PR #2322) の `codemod_stopped` は終了コード 3 に、`input_missing`・`table_invalid` は終了コード 2 に当たる。どちらも報告の止める理由をそのまま持ち込めばよく、本書の名前を読み替える表は要らない。

## 9. exact head の作り方と、独立した参照検査

**exact head の作り方** (Windows と git filter の論点への答え)

- codemod は working tree を使わずに、git の object だけで exact head を作る。一時的な index (`GIT_INDEX_FILE`) に `base_commit` の tree (§2.1 の有効 tree があるときはその tree) を読み込み、移動 (index の entry の path の付け替え) と書き換え (`git hash-object -w --no-filters` で作った blob への差し替え) を適用し、`write-tree` と `commit-tree` で commit を作る。
  - 理由: 大文字と小文字を区別しない file system、`core.autocrlf`、`.gitattributes` の変換が、期待 tree に入り込まない。同じ 3 つの入力から、Windows でも Linux でも同じ tree になる。
- 移動元と移動先で属性の結果が一致しない移動は止める (`attribute_change`)。`.gitattributes` 自身が書き換えか移動の対象になる場合も `attribute_change` で止める。
- **属性は `base_commit` の tree の `.gitattributes` だけで決める。** git は tree の `.gitattributes` のほかに、`$GIT_DIR/info/attributes` (最優先)、`core.attributesFile` (既定は `$XDG_CONFIG_HOME/git/attributes` または `~/.config/git/attributes`)、system の `$(prefix)/etc/gitattributes` を読む (gitattributes(5))。`--source` は tree の `.gitattributes` の読み先を変えるだけで、これらを止めない。実測 (2026-12-07、Git for Windows 2.52.0): `--source` を付けても、`core.attributesFile` と `info/attributes` の内容で同じ path の属性が変わった。Git for Windows の system の file は `*.docx diff=astextplain` などを持つ。system の `gitattributes` の内容は環境で異なるため、OS ごとに属性結果が変わり得る。そのため、属性は次の形だけで評価する。
  - `git init --bare --template= <一時 dir>` で、`info/attributes` を持たない一時の git dir を作る (`--template=` で template の複写を止める)。
  - `GIT_DIR=<一時 dir>`、`GIT_ALTERNATE_OBJECT_DIRECTORIES=<作業用の repo の objects の絶対 path>`、`GIT_ATTR_NOSYSTEM=1` を設定し、`git -c core.attributesFile=<空の一時 file> check-attr --source=<base_commit> -a -- <path>...` を実行する。
  - 対象外の属性の読み先 (結果に影響させないもの): 作業用の repo の `$GIT_DIR/info/attributes`、`core.attributesFile` (global と、その既定の path)、system の `gitattributes`、working tree の `.gitattributes` (commit されていない変更を含む)。
  - 実測 (同上) で、この形では、作業用の repo の `info/attributes` と `core.attributesFile` に属性を足しても、system の file があっても、結果が `--source` の tree の `.gitattributes` だけから決まる値と一致した。`GIT_ATTR_NOSYSTEM` は手元の git の HTML 文書には載っていないが、実測で system の file を止めた。Linux でも実測 (Issue #2336 が提供する WSL Ubuntu / Git 2.53.0 の観測): 観測対象の path で、未設定時は ambient な属性が返り、`GIT_ATTR_NOSYSTEM=1` のときは `unspecified` が返った。いずれも `git check-attr` の終了コードは 0 だった。
  - git は 2.40 以上を要件とする (`check-attr --source` が 2.40.0 で入った)。満たさないときは `input_missing` で止める。実測 (HEAD `17c1be22b`): `.gitattributes` に filter driver は無く、`* text=auto eol=lf` と、`*.ps1`・`*.cmd`・`*.bat` の `eol=crlf`、いくつかの `binary` だけである。拡張子で決まる属性は、拡張子を変えない移動では変わらない。
- 作った tree の全体で、正規形 (RP §4.1) が同じでバイト列が違う 2 つの path が無いことを確かめる (あれば `case_collision`)。RP §4.1 規則 4 は `to` とその祖先だけを見るので、tree の全体でもう一度確かめる。
- 移動と書き換えは 1 つの commit にする。2 つに分けると、間の commit で typecheck と CI が赤になる (06 §3.3)。rename の検出 (類似度) と blame の連続は保証しない。tree hash の比較は history を見ないので、検証に影響しない。

**独立した参照検査**

tree hash の一致 (#2238) は、codemod と同じ走査の規則で期待 tree を作るので、走査の規則の漏れを見つけられない。そのため、exact head に対して、codemod の走査の実装を import しない別の検査を行い、tree hash の一致とは別の合否として記録する。

1. **型検査**: exact head で `tsc --noEmit` が通る。
2. **全件の Vitest**: 変更範囲で選ぶ (`ci-unit-selection`) のではなく、全件を実行して通る。選び方そのものが path に依存するためである。
3. **発見件数の不変**: 次の件数が `base_commit` と exact head で一致する。Vitest の test file の数、harness が列挙する設計文書・テスト設計の数と対の数、配布するテンプレートの数、`test-design-naming` の `checked` 件数 (`base_commit` で 156)、`pair-freeze` の pair 数と孤児 0。glob が 0 件に当たって Vitest が何も実行せずに通る (vacuous green) のを防ぐ。`loadTestDesignDocs` は `docs/test-design/harness/` 直下の `.md` だけを読む (`src/lint/test-design-naming.ts`) ので、移動表が test-design を子 dir へ動かすと、この検査は黙って 0 件を検査する。`checked` 件数の不変が、その vacuous を止める。
4. **doctor**: exact head で `ut-tdd doctor` (全 scope) を実行し、`base_commit` に無かった error が出ない。doctor は設計文書の path を実際に読む consumer である。
   - 実行の場所: doctor の全 scope は checkout の `.ut-tdd/harness.db` に投影を書く。そのため、`base_commit` と exact head のそれぞれを、作業用の repo とは別の一時の clone で checkout して実行する。作業用の repo の `.ut-tdd/harness.db` に、使い捨ての head の行を入れない。
   - 例外を作らない: 新しい error が 1 つでもあれば、検査 4 は失敗し、記録は「成功」にならない。error の種類ごとの許可リスト (whitelist) を、場当たりに作らない。凍結済みの文書の digest や review 証跡の stale 判定が、機械的な書き換えで error になる場合も同じである (§11)。
   - **層番号が変わる移動 (Issue #2323 で決める)。** 検査 4 は 2 つの head で評価し、例外は「許可リスト」ではなく、移動表から機械的に導いた集合との完全一致で定める。
     - **exact head (RP §4.1 の 2、移動の commit)**: `base_commit` に無かった error の集合を N とする。移動表に、file 名の層番号が変わる move (`from` と `to` の file 名の層が違う `test-design`) が無いとき、N は空でなければならない。ある表では、N のうち `test-design-naming` の error に限り、導出集合 D と完全一致するときだけ期待された違反として数えない。D = 層番号が変わる move の `to` (`kind: dir` ならその下の test-design file) のうち、`base_commit` の frontmatter の `executed_at_layer` が `to` の file 名の層と食い違うもの。D は移動表と `base_commit` の frontmatter だけから求め、error の文言の手書きの一覧を使わない。N の `test-design-naming` が D に欠ける (余分な違反) または D の一部が出ていない (欠けた違反) ときは失敗する。D の件数と一覧は実行の記録に残す。
     - **N のうち `test-design-naming` 以外は 0 件を求める。** 特に `pair-freeze` は例外にしない。層番号が変わる移動の直後の `pair-freeze` の「参照不実在」は、codemod が `pair_artifact`・`related` など参照を表す frontmatter の値を書き換えれば出ない (§5)。これが出たら、codemod の書き換えの漏れとして検出できる独立した検査である。
     - **振り直しの head (RP §4.1 の 3、中身の振り直しの commit)**: 例外は無い。N は空で、harness-check の全体が Green でなければならない。この commit は codemod の出力ではないので、tree hash の照合 (#2238) の対象にせず、通常の review を経る。本書の「成功」は exact head までを指し、振り直しの head の合否は RP §4.1 の Green の要件が持つ。
     - 実測 (Issue #2323 のリハーサル、2026-12-07): 層番号が変わる `git mv` の直後は `test-design-naming` が 1 件 (frontmatter 未更新) と `pair-freeze` の参照不実在が 1 件出る。frontmatter を振り直しても、`pair_artifact` が旧 path のままなら `pair-freeze` は残る。
   - **凍結済みの文書の digest と review 証跡の stale 判定 (Issue #2323 で決める)。** 実測 (同上): 設計文書の本文を path の書き換えの形で変えても、`pair-freeze`・`design-doc-cross-integrity`・`typed-spec-ledger-body-sync`・`sub-doc-catalog-drift`・`tracked-canonical`・`gate-confirm`・`forward-freeze-contracts`・`descent-obligation` の 8 検査はすべて OK のままで、doctor の error にならない。`pair-freeze` は frontmatter の参照と path の解決だけを見て、本文の digest を持つ frontmatter キーは設計文書に無い。`review-evidence-stale.md` の stale 判定 (U-REVIEW-007/008) は実装が無く、対象も PLAN の status と `review_evidence` で、設計文書の本文ではない。契約は次のとおりとする。(1) 現状、検査 4 は本文の書き換えに反応しない。実装の無い lint の記述を根拠に Green とも赤ともしない。(2) 本文の digest を検査する doctor の検査が将来導入されたら、その検査の所有者の文書が、codemod の報告 (書き換えた file と出現) と照合して「機械的な書き換え」を区別する規則を持つ。その規則が無い間、検査 4 は digest 起因の error を例外にしない (fail-close)。(3) review の custody は exact head の SHA に束縛され、`document-disposition` の snapshot の `content_sha256` は書き換えで必ず新しい値になる。したがって ④-1 の PR の closing review はその head で取り直す。snapshot を baseline にする consumer が移動後に stale を出すかは、リハーサルの観測の対象に残す (本書は検査 4 の doctor の結果に含める)。
5. **link の解決**: 除外 (§4) の外の Markdown について、相対 link の解決先が exact head に無いものの集合が、`base_commit` で同じ検査をした集合の部分集合である (新しい link 切れが 0)。
6. **旧 path の残存**: exact head の除外の外で、移動元の path がそのまま残る出現は、(1) 解決表の `keep` の出現 (本書と RP §4.1 の例示を含む)、(2) `excluded_pinned`・`excluded_foreign_repo`、(3) 検査 8 を通った報告の no-op 分類 (`prose_bare`・`suffix_stable`) の一覧に載っている出現、のどれかだけである。自分の例示を暗黙に除く規則は作らない。本書の例示も解決表の `keep` で列挙する。
   - (3) の照合: 残存の出現の (exact head の file、blob の oid、offset、text) が、一覧の 1 つの entry の (`head_file`、`head_blob`、`head_offset`、`text`) と完全に一致するときだけ許可する。許可した出現は entry の `class` で記録する。一覧に無い残存、または一致しない残存は、未分類の残存として検査 6 が失敗する (座標が 1 つでも違う、`class` が no-op でない、M の file の残存を含む)。
   - 検査 6 は報告の no-op の一覧を読むだけで、分類器を再実行しない (走査と書き換えの module を import しない)。検査 8 が失敗した報告の一覧は許可の根拠にしない (検査 6 も失敗する)。一覧に載っていて残存に当たらない entry は、検査 6 では無視する (件数と digest の整合は検査 8 が持つ)。
   - 残存を数える字句の規則 (移動先の path が移動元を末尾に含む `dev/tests` の `tests` を残存に数えない、など) は、検査 6 の実装の契約が持つ。本節は許可する残存の分類を足すだけである。
7. **consumer に届く path**: Pack の配布の一覧 (consumer の導入先の path の集合) が `base_commit` と exact head で一致する。ただし、移動表が consumer の導入先を変えることを意図する移動 (RP §3.4) は、その差分を移動表から機械的に求めた期待値と比べる。
8. **契約分類の報告の検証** (§5.1): 検査の実装 (走査と書き換えの module を import しない) が、報告の各契約分類について、(i) 一覧の件数が報告の件数と一致する、(ii) 一覧から §5.1 の規則で再計算した digest が報告の digest と一致する、(iii) 一覧の各出現の (`file`・`blob`・`offset`・`text`) が `base_commit` (§2.1 の有効 tree があるときはその tree) の blob の bytes と一致する、(iv) `prose_bare` の一覧に、報告の M の file の出現が無い、(v) 解決表の行のある出現が契約分類の一覧に無い、(vi) no-op の 2 分類の一覧の各 entry の (`head_file`、`head_blob`、`head_offset`、`text`) が exact head の blob の bytes と一致する (検査 6 が読む座標の検証)、を確かめる。1 つでも外れたら、その報告は無効で、検査 8 は失敗し、記録は「成功」にならない。

リハーサルの記録は、RP §4.1 の「成功」(1〜4) に加えて、上の 1〜8 がすべて通ったときだけ「成功」とする。RP §4.1 の 4 (typecheck と、移動元を参照していた test の Vitest) は、上の 1・2 に含まれる。

## 10. 実行の順序

1. 準備の commit: `segment_split` を 1 つの文字列にまとめるなど、挙動を変えない手作業の変更を、通常の PR で `main` に入れる (§6)。
2. `base_commit` を決め、計測 (#2235) を実行し、止める出現の一覧を出す。
3. 移動表と解決表を review して merge し、凍結する。計測 (#2235) の報告に契約分類 (§5.1) の件数と digest があるときは、review する非著者が no-op の 2 分類 (`prose_bare`・`suffix_stable`) の digest を再計算して照合し、層別に抜き取った出現を目視し、結果を review 証跡に残す。記録の無い review は PASS にならない。未分類の出現が 0 であることも、この review で確かめる。codemod の commit は、その解決表を tree に含む commit とする (§6)。
4. codemod を、使い捨ての branch (リハーサル) または切り替えの branch で実行し、exact head を作る。
5. 別の clean checkout で、同じ 3 つの入力 (解決表は codemod の commit の tree から読む) から tree を作り直して tree hash を比べる (#2238)。その checkout で `git status --porcelain` が空であることも確かめる (Windows の checkout で、大文字と小文字・改行の差が出ないことの確認)。
6. exact head で §9 の独立した参照検査を行う。
7. **`harness.db` の再投影 (Issue #2323、06 §3.2 B7)**: 移動 PR の merge の後に、main の checkout で `ut-tdd db rebuild` を実行して再投影する。`harness.db` は直接操作しない (sqlite の直接操作・VACUUM・削除をしない)。
   - **移動 PR の branch の worktree・一時の clone から `ut-tdd db rebuild` を実行しない。** `resolveProjectMemoryRoot` が canonical project root (main の checkout) を返すので、使い捨ての head の行が main の `harness.db` に書き込まれる。§9 の検査 4 の doctor も同じ理由で、隔離した clone の `.ut-tdd/` に閉じて実行する。
   - 実測 (リハーサル、DB を開かずコード読み): path を持つ表は 35。`rebuild` は `refactor_candidates`・`github_object_bindings`・`github_project_item_projection`・`github_projection_outbox`・`review_evidence_registry` 以外の全表を削除して再投影するので、`artifact_progress`・`artifact_registry`・`graph_nodes`・`search_index`・`spec_defs` などは移動後の rebuild で孤児が残らない。永続表のうち path を含む key を持つのは `refactor_candidates` だけである (`candidate_key = hash(kind:subject)`、`subject` に `${file.path}#...` を含む)。
   - **`refactor_candidates` の旧 key の扱い**: 移動した file は新しい `candidate_key` で再検出され、新しい行は未決定の状態で始まる。旧 key の行は旧 path のまま残り、削除・prune は行わない (削除する実装は無く、本書も足さない)。旧 key の行は「失効した記録」として残す。決定の履歴 (`state`・`linked_plan_id`・`decided_at`) の新 key への引き継ぎは、codemod の範囲外とし、引き継ぎを行う場合は別の Issue で実装と pair-freeze を経る。切り替えの記録には、旧 path の `subject` を持つ行のうち未決定でない行の件数を、harness の読み取り経路で得られる範囲で残す (得られないときは「未計測」と書き、成功の定義には含めない)。

## 11. ④-1 の入口条件の扱い

次の 4 つは、本書の凍結 (2026-12-07) の時点で決めず、工程 ④-1 の入口条件として残した事項である。このうち Issue #2323 の 3 つは、リハーサルの観測 (Issue #2323 のコメント、2026-12-07) を踏まえて本改訂で決めた。

| 事項 | 決定 | 決めた場所 |
|---|---|---|
| 設計書保護 gate | 本書で決めない。再編移動 PR の分類は `design-protection-restructure-move.md` (Issue #2344) と #913 が持つ。リハーサルの実測では、設計文書の rename・本文変更と `src/` の変更を同じ commit に含めると `BLOCK` (`protected-modified`・`protected-renamed`) になる | Issue #913、#2344 |
| 凍結済みの文書の digest | 現状は検査 4 が本文の書き換えに反応しない。将来 digest の検査を導入するときの規則と、review の custody の取り直しを §9 の 4 に定めた | §9 検査 4 の「凍結済みの文書の digest」(Issue #2323) |
| `harness.db` の path キーの行 (06 §3.2 B7) | 孤児になるのは `refactor_candidates` だけで、他は main での `db rebuild` で再投影する。worktree から rebuild しない。旧 key は失効として残す | §10 の 7 (Issue #2323) |
| 層番号が変わる移動と検査 4 | exact head では `test-design-naming` の新しい違反が導出集合 D と完全一致するときだけ数えず、他の error は 0 件を求める。振り直しの head に例外は無い | §9 検査 4、RP §4.1 (Issue #2323) |

④-1 の切り替えの PR は、Issue #2323 と #913 が閉じるまで作らない (#913 の完了条件 2 を ④-1 の PR の受け入れ条件として持つ)。

## 12. 設計判断の記録

advisor: `claude-fable-5-2` (design、2026-12-04、Issue #2237)。提示した案のうち 2 点が反証され (下の判断 3 と 6 に反映)、見落としの指摘 12 件を本書に取り込んだ。前提は HEAD `17c1be22b` で実測した。

1. **書き換えの対象を root の allowlist で列挙せず、「除外の閉じたリスト」の補集合にする。** allowlist の案は、root の `CLAUDE.md`・`AGENTS.md`、`.claude/hooks/`、`.codex/`、`skills/`、`tsconfig.node.json` などの漏れを advisor に指摘された。allowlist と除外の両方を持つと、どちらにも入らない blob の扱いが別に要る。補集合にすると、分類は作りから全域になる。書き換えすぎの危険は、§7 の keep と §9 の検査 7 で抑える。
2. **履歴の記録は、書き換えずに除外し、件数だけ報告して止めない。** spike の JSON の参照 2,503 件はほぼすべて移行の証跡であり、書き換えると過去の時点の記録が変わる。`.ut-tdd/` は追跡 223 blob を含むが、移動元の候補の path を含む非記録の file は実測で 0 件だった。
3. **末尾の名前の規則は、手書きの stoplist ではなく、名前の形から機械的に決める。** 初めの案 (一般語の stoplist と、層ディレクトリの名前だけは fail-close) は、2 つの規則が `L6-function-design` でぶつかり、stoplist が本当の参照 (`join(repoRoot, "docs", "templates")`) を黙って漏らすと反証された。tree の中の名前の重複の数で分ける advisor の代案は、実測で `templates` が tree の中に 1 つしかないので使えない。そのため名前の形 (英字だけか) で分け、本当の参照は `segment_split` で別に拾う。
4. **手作業の解決は、移動の前の手書きの変更ではなく、凍結した解決表を codemod が適用する形にする。** tree 図は配置そのものを描いているので、移動の前に直すと嘘の図になる (advisor の反証)。解決表は独立した入力にせず、codemod の commit の tree から読む (§2・§6)。RP §4.1 の「期待 tree は 3 つの入力で決まる」契約と CANDIDATE-PLACE-013 の手順を変えずに、解決表を含めて再現できる。r1 の review (PR #2254) で、解決表を 4 つ目の入力にする初版の案は、同じ 3 つの入力で異なる tree を許し L4 の手順で再検証できないと指摘されたため、この形に改めた。
5. **consumer の path の文字列は、出現ごとの keep で残し、完全性は検査で確かめる。** file 名と識別子の組で残す規則は、列挙が完全だと証明できない。
6. **独立した参照検査は、tsc だけでなく、全件の Vitest、発見件数の不変、doctor、link、旧 path の残存、consumer に届く path を含める。** 初めの案 (tsc、対象の Vitest、link、残存の grep) は、tsc が文字列の path を見ない、glob が 0 件で通る、選び方が path に依存する、残存の grep が自分の例示に当たる、と反証された。
7. **exact head は git の object だけで作る。** Windows の大小文字と git filter の論点は、working tree を通さないことで期待 tree から外す。checkout の側の差は、§10 の 5 の `git status --porcelain` で別に確かめる。filter driver は実測で無い。
8. **固定の参照の URL は、`main` 以外の ref をすべて不変として扱い、他の repo の URL は書き換えない。** 文字列からは branch 名と tag を区別できないので、書き換えてよいと決まるのは `main` だけである。他の repo の URL は、`github.com` と `raw.githubusercontent.com` のどちらの形でも、ref を問わず書き換えない (r3 の review で、raw の形の他 repo が `excluded_*` のどちらにも入らないと指摘された)。
9. **置き場は `docs/design/harness/L6-function-design/restructure-codemod.md` と L7 の対にする。** 一度きりの移行の道具だが、#2237 の受入条件 1 が設計文書と pair-freeze を求める。本書自身が移動の対象の dir に置かれ、旧 path を例示する問題は、§9 の検査 6 で解決表の `keep` に一本化して扱う。

10. **凍結 (2026-12-07) で、草案に残っていた未定義を閉じた。** advisor: `claude-fable-5-2` (design、2026-12-07、Issue #2237)。判定は「条件つきで採る」で、次のとおり反映した。前提は HEAD `6ea8a973c` で確かめた。
    - sha256 は git blob の内容 bytes で求め (RP §4.1 の digest と同じ)、移動表も codemod の commit の tree から読む。path は報告に記録するだけで、同一性は sha256 で決まる。RP §4.1 の 3 つの入力の契約は変わらない。
    - 止める理由を閉じた一覧にし、§5 の出現の分類と名前空間を分けた (`unresolved` の内訳に出現の分類を持つ)。初めの案は `ambiguous`・`tail_distinctive` を止める理由に混ぜていたため、advisor に「閉じていない」と指摘された。名前の無かった停止 (`.gitattributes` 自身の書き換え、object の欠落、存在しない file を指す entry、bytes は一致するが出現と重ならない entry) に名前を付けた。
    - 終了コードは定義する。#2238 の手順 (PR #2322) が「止まらなければ 0」と「止まった」を区別して使うためである。初めの案の「1 = 内容による停止」は採らない。Node の捕捉されない例外も 1 で終わるので、crash が「止めた」と記録されるからである。1 を予約にし、内容による停止を 3 にした。計測は止める出現があっても 0 とする。
    - 層番号が変わる移動の doctor の例外は、今は定めない (案 B)。RP §4.1 の commit の列は複数の commit で、本書の exact head は 1 つの commit なので、検査 4 をどの commit で評価するかは別の設計判断である。未凍結の並行の草案を参照して、oracle の無い例外を凍結することになる案 A は採らない。案 B は、層番号の移動が入れば検査 4 が失敗するので fail-close である。追跡先は Issue #2323 とした。
    - 入口は `scripts/` の script とし、`ut-tdd` の公開 CLI にしない。一度きりの移行の道具 (判断 9) を consumer に届く CLI に載せる理由が無い。module の file 名は凍結せず、境界 (走査の実装を 1 つにする、独立検査は走査と書き換えの module を import しない) だけを凍結する。
    - 報告に commit の oid を入れない、`git check-attr` を `--source` で評価する (r1 の review で、`--source` だけでは repo の外の属性が入ると指摘され、§9 の実行の形に改めた)、検査 4 を隔離した clone で行う、の 3 つは advisor が挙げた見落としである。

11. **④-1 の入口条件 (Issue #2323) を、観測に基づく導出の規則で決める (2026-12-08)。** advisor: 本改訂は、リハーサルの実測の結論が既存の層・責務・契約から一意に決まるため、技術判断として決めた (高影響境界には当たらない)。
    - 検査 4 の例外は、手書きの許可リストではなく、移動表と `base_commit` の frontmatter から導く集合 D との完全一致にした。余分と欠けの両方を失敗にするので、例外が検査を迂回する経路にならない。
    - `pair-freeze` を例外にしないのは、層番号の移動の直後の参照不実在が codemod の書き換えの漏れの独立した検出になるためである。
    - digest の検査は現状無いので、無い検査の「例外」を先に作らない。導入されたときの規則の所有者を、その検査の文書にした。
    - `db rebuild` を main の merge 後・main の checkout に限るのは、`resolveProjectMemoryRoot` が worktree からでも main の `harness.db` を指すためである。

12. **解決表の行を要しない契約分類を置く (2026-12-10、Issue #2344・#2196)。** advisor: `claude-fable-5-2` (design、2026-12-10)。前提の数字は worker の申告で、`tail_distinctive` の定義 (字句の分類) は Codex lane が実装で確認した (Issue #1078 のコメント)。
    - 約 3,000 件を 1 件ずつ解決表に書けないので、commit の条件を「行があるか、契約で定めた分類に属し、件数と digest が報告に記録されている」に置き換える。未分類を止めるので fail-close は保たれる。
    - 分類は 2 つでは足りず 4 つにした。`join_anchored` は Codex lane の案に「起点が repo の root と証明できる」を足した (起点が一時の Git fixture の例 `tests/git-hooks-path.test.ts:93`・`tests/hosted-pack-direct-entry-binding.test.ts:45` を書き換えると fixture が変わる)。`suffix_stable` は `tail_distinctive` が解決結果でなく字句の分類なので、上限と実際の件数を分けて報告する (範囲は上の判断のとおり狭める)。
    - 機械読みの md の集合 M は、固定の一覧 (M1) と T0 からの導出 (M2) で決める。一覧を開いたままにすると、gate が読む md を地の文として落とす危険がある。
    - 起点の証明は束縛の追跡で行い、名前だけの証明は採らない (Codex lane の offline の測定、Issue #1078 のコメント 7572768488・7572829289)。追跡の規則の細部は、測定の前に決めない (未確定)。
    - `suffix_stable` は basename の一致だけでは no-op にしない。測定で、`tail_distinctive` の 1,349 件のうち basename が変わらないものは 1,248 件だが、移動の後も正しく解決すると確かめた件数は 0 だった。機械が解決しない md の地の文と inline の code span に限る。
    - 1 つの出現が複数の分類に当たるときは、止めると判定する分類が 1 つでもあれば止める (`join_anchored` と `literal_anchored` の候補は 267 件重なる)。1 要素の値の `literal_anchored` を認めないのは、`"tests"` のような文字列が repo の path かどうかを文脈無しに決められないためである。
    - glob、設定 key の値、template literal、`+` 連結、backslash、`path.sep` は、本改訂では自動にしない。advisor は glob と設定 key の allowlist を自動の候補に挙げたが、述語の測定の前に契約にしない。
    - no-op の 2 分類は digest の再計算 (検査 8) と review の義務で、抜け道にしない。
    - r1 の review (cross-family) の FLAG 2 件への対応 (control の決定): (1) no-op の残存は検査 6 の許可の分類に加え、報告の no-op の一覧の座標 (file・blob・offset・class) に一致するものだけを許可し、それ以外の旧 path は従来どおり拒否する。検査 6 は一覧を読むだけで分類器を再実行しない (別の独立した検査として blob を直接読む実装と、境界を最小にする)。(2) 安全条件 (停止条件) は `ambiguous` 等だけでなく全候補に、既存の `path` の前に適用する。停止条件 → 自動 → no-op → 解決表の順の 1 つの評価の順序にし、従来 `path` で自動に書き換えていた候補が停止条件に当たれば止まる。

## 13. 関数契約 (DbC)

pre・post・invariant・oracle と、§8 の止める理由・終了コードは凍結した契約である。関数名と型名は、実装の PR が変えてよい (変えたときは、対応を PR の本文に書く)。本書は実装済みの API を記述しない。oracle は対の L7 の番号を示す。

**入口と置き場** (凍結するのは境界だけで、file 名は実装の PR が決める)

- 入口は `scripts/` の下の script とし、`ut-tdd` のサブコマンドにしない。人が使う入口は 5 つの option (§2.1) だけを受け付け、有効 tree の option を持たない。gate の port が使う内部の入口は、別の file とし、有効 tree を追加の入力として受け取る (file 名と渡し方は実装の PR が決め、人が使う入口の option にしない)。計測 (#2235) と codemod (#2237) の 2 つの入口を持つ。独立した参照検査 (§9) の入口は codemod の入口と別にしてよい。
- 走査の実装は 1 つで、計測と codemod が共有する (L7 の 038)。
- 独立した参照検査の実装は、走査と書き換えの module を import しない (L7 の 040)。
- module を `src/` の下に置くときは、Pack の配布物と code-size の baseline に入るかを実装の PR で確かめ、本文に書く。
- PR の分け方: #2235 の PR が走査の module と計測の入口、#2237 の PR が解決表・exact head の作成・独立した参照検査を持つ。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `scanRestructureReferences(input: { baseCommit, moveTable, codemodCommit }) => ReferenceScanReport` | 移動表 (path と期待する sha256) が codemod の commit の tree にあり、sha256 が一致し (§2)、`schema_version` が 1 で、RP §4.1 規則 1〜7 に合格している。`baseCommit` が 40 桁の SHA。満たさなければ `input_missing` か `table_invalid` を返す | §5 の分類ごとの件数と出現の一覧と、§5.1 の契約分類ごとの件数・digest・一覧を返す。blob を書かない | 母集合は `git ls-tree -r <baseCommit>` の blob だけ。同じ入力から同じ bytes の報告 | CANDIDATE-U-RCODEMOD-001〜008、010〜018、037〜039、053〜061、063〜068 |
| `validateResolutions(input: { baseCommit, moveTableSha256, codemodCommit }) => ResolutionCheck` | `moveTableSha256` が §2 で検証済みの移動表の sha256 | §6 の探し方で解決表を 1 つ (または空) に決め、その path と sha256 を返す。形式の不正は `resolution_malformed`、連鎖の先頭が 2 つ以上なら `resolution_ambiguous`、`supersedes` の不正は `resolution_supersedes_invalid`、entry の食い違いは `resolution_stale`、不要な entry は `resolution_not_needed` を返し、適用しない | 解決表は止める分類と keep の出現だけを解く (除外の抜け道にしない) | CANDIDATE-U-RCODEMOD-020〜025、027〜029 |
| `buildRestructureCommit(input: { baseCommit, moveTable, codemodCommit, effectiveTree?: string }) => RestructureCommitResult` | scan に止める出現が無い (または解決表の行か §5.1 の契約分類で全件が扱われている。未分類が 1 つでもあれば止める) | 成功なら `baseCommit` を親とする 1 つの commit の oid と、tree の oid を返す (報告には tree の oid だけを入れる、§2)。失敗なら commit を作らず、§8 の止める理由を返す | working tree と index を変えない。置き換えは 1 回の走査で、一致した範囲以外の bytes を変えない。属性の変わる移動 (`attribute_change`) と、tree 全体の大小文字の衝突 (`case_collision`) で止める | CANDIDATE-U-RCODEMOD-029〜036、039、049〜052、055、057、058、065〜068 |
| `checkPostMoveReferences(input: { baseCommit, head, codemodCommit }) => IndependentCheckResult` | `head` が `buildRestructureCommit` の結果である | §9 の検査 1〜8 の合否を個別に返す | 走査と書き換えの module を import しない | CANDIDATE-U-RCODEMOD-026、040〜045、062、069、070 |
