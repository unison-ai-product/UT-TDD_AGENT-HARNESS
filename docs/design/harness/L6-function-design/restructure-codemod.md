---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_restructure_codemod
pair_artifact: docs/test-design/harness/L7-restructure-codemod-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2237
---

# 再編の codemod と影響範囲の計測の契約 (Issue #2237)
本改訂は Issue #2237 の切替前 L6/L7 列挙と命名 lint 契約を定め、これ以前に confirmed となった codemod 契約を維持する。移動・実装・consumer 変更は本 PR の対象外である。凍結対象は、本書の入力と出力、走査の母集合、file と出現の分類、解決表の形式と探し方、consumer の path を残す規則、書き換えの規則と報告、止める理由の閉じた一覧、exact head の作り方、独立した参照検査、実行の順序、関数契約 (§13) である。Issue #2235 (計測) と #2237 (codemod) の実装は、対に含まれるすべての L6/L7 文書の `status` が `confirmed` であり、その確定 revision が `main` に合流した場合に限り、その revision を入力として行う。契約に無い方式が要るときは実装を止めて本書の改訂へ戻る。本書を変えるときは、対の L7 と組で改訂し、非著者 family の review を通す。本書は実装済みの API を記述するものではない。§11 の事項のうち設計書保護 gate は本書で決めず (#913・#2344)、残りの 3 つ (Issue #2323) は 2026-12-08 の改訂で決めた。draft PR #2246 (`[spike]`) は本書の設計入力であり、本書の実装ではない。

2026-12-10 の改訂 (Issue #2344・#2196、§5.1・§6・§8・§9・§10・§12 の判断 12・§13) のうち、§5.1 は `restructure-codemod-classification.md` に定める。分類書と対の L7 を含むすべての L6/L7 文書の `status` が `confirmed` となり、その確定 revision が `main` に合流した後に限り、その分類定義を実装入力とする。`join_anchored` の起点の証明の追跡の細則は未確定で、名前だけの証明は採らない。

2026-12-10 の改訂 (Issue #2238・#2530、§8・§9・§13) は検査 8 の identity input と L7 080〜082 の oracle を追加した。2026-12-11 の clarification (Issue #2238) は独立検査の slice result、no-op の source-to-head 導出、URL / absolute path 分類を別 L6 `restructure-independent-check.md` と対の L7 083〜088 に定める。反映は非著者 family review の後とする。
## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-12-18 | #2323 (提案 comment c7836181948): 検査4の導出集合Dと④-1受入段階の拡張 | 仮入力の観測を正式T0と混同せず、T0・凍結move table・T0 registryからfile-level mismatchと条件付き`layer_uncovered`を独立導出し、path multiset/tree hashの先行ゲート、部分補正、最終0、配布後の責務境界をL7と定める |
| 2026-12-17 | #2748 r1 preference の反映 (§8・§13、Issue #2238) | pinned dependency preflight の停止条件に lockfile の読取/JSON decode と installed package の name mismatch を明記し、child 前の verifier failure と child status 2 の分類を区別した。L7 091/092 に test-only 除外と `nextResolve` の対照を加える。 |
| 2026-12-10 / 11; 2026-12-15; 2026-12-17 | 独立検査 6・8 の契約と clarification (Issue #2238・#2530、§9・§13)、切替前列挙の検査 3 の明確化 (Issue #2237、PR #2653 r1 / #1078)、Vitest mock lifecycle の相対指定子 (Issue #2238、#1078) | L7 071〜088 と対で no-op 座標・source-to-head 対応・URL / absolute path・slice result を検証する。L7 090 と対で source→target 写像後の full name set/count/class の比較、既存 lint の実入力・出力保持を追加し、naming-lint の違反集合は検査 4 の D 完全一致に一本化した。L7 093 は direct vi.mock/doMock/unmock/doUnmock の first argument を relative path として扱う。 |
| 2026-12-04 | 初版 (草案) | PO 決定 C' (2026-12-04) で、再編のリハーサルを canary.15 の出口から外し、工程 ④ の凍結の入口条件にした。2026-12-07 (月) の移動表の凍結 (repository-placement.md §4.1) と同時に review できる codemod の契約を置く。spike (PR #2246) の実測 (Issue #2196 のコメント 7403420191) で見つかった 5 つの論点 (履歴の記録、固定 commit の URL、末尾名の誤検知、独立した参照検査、Windows と git filter) をここで決める |
| 2026-12-07 | r1 の review (PR #2254) の FLAG への対応 | (1) 解決表を独立した 4 つ目の入力にせず、codemod の commit の tree から読む形にして、RP §4.1 の 3 つの入力の契約に合わせた (§2・§6・§8・§10・§12 の判断 4・§13)。(2) Markdown の相対の参照を `./`・`../` に限らず、接頭辞の無い行き先を含めた (§5)。(3) 除外と特殊 blob (symlink・テキストでない blob) の判定の優先順位を決めた (§3) |
| 2026-12-07 | r3 の review (PR #2254) の FLAG への対応 | (1) 解決表の改訂で旧版を残すと `resolution_ambiguous` で必ず止まる矛盾を、`supersedes` (旧版の sha256) で改訂の連鎖の先頭を 1 つに選ぶ形で解いた (§6)。(2) 他 repo の `raw.githubusercontent.com` の URL を `excluded_foreign_repo` に含めた (§5、§12 の判断 8) |
| 2026-12-07 | pair-freeze (Issue #2237) | 実装 (#2235・#2237) と期待 tree の手順 (#2238、PR #2322) が参照する前に、草案に残っていた未定義を閉じて凍結した。(1) sha256 は git blob の内容 bytes で求め、移動表も codemod の commit の tree から読む (§2・§6、RP §4.1 の digest と同じ定義)。(2) 止める理由の閉じた一覧と終了コード (§8)。(3) 解決表の entry の不正の境界と `resolution_malformed` (§6)。(4) 報告に入れるのは tree の oid で、commit の oid は入れない (§2・§8)。(5) `git check-attr` を `base_commit` の tree で評価する (§9)。(6) 層番号が変わる移動を含む表は本書の対象外とし、検査 4 に例外を作らない。検査 4 は隔離した checkout で行う (§9・§11)。(7) 入口は `scripts/` の script とし、公開 CLI にしない (§13)。(8) §11 の事項に追跡先の Issue (#913、#2323) を付けた。§12 の判断 10 |
| 2026-12-07 | r1 の review (PR #2328) の FLAG への対応 | `--source` だけでは `info/attributes`・`core.attributesFile`・system の `gitattributes` が属性に入り、3 つの入力から結果が決まらない。属性を `base_commit` の tree の `.gitattributes` だけで評価する実行の形 (一時の git dir、`GIT_ATTR_NOSYSTEM=1`、空の `core.attributesFile`) と、対象外の読み先を定めた (§9)。§9 の検査 4 と RP §4.1 (PR #2324) の層番号の例外の関係を明記した |
| 2026-12-08 | Issue #2336 の pair 改訂 | system 属性の除外を失う変異が見つかるよう、L7 §5 の対照を `x.docx` → `y/x.txt` に改め、Windows の属性差を明記した。Linux WSL Ubuntu / Git 2.53.0 での `GIT_ATTR_NOSYSTEM` の実測を §9 に追加した |
| 2026-12-08 | 工程 ④-1 の入口条件の決定 (Issue #2323) | 使い捨ての branch のリハーサル (2026-12-07) の観測に基づき、(1) 層番号が変わる移動の検査 4 を、exact head と振り直しの head の 2 点で評価し、例外を導出集合 D との完全一致で定めた。`pair-freeze` は例外にせず、`checked` 件数と pair 数の不変を検査 3 に加えた (§9)。(2) 凍結済みの文書の digest は現状反応しないことを契約にし、digest の検査の導入時の規則と review の取り直しを定めた (§9)。(3) `harness.db` の再投影は main の merge 後に main で行い、`refactor_candidates` の旧 key を失効として残す (§10 の 7)。§11 を決定の表へ改めた。§12 の判断 11 |
| 2026-12-09 | 有効 tree (内部入力) の追加 (Issue #2344、§2.1・§3・§6・§8・§9・§13)。confirmed の本書への in-place の改訂で、`status` は confirmed のまま | 設計書保護 gate (`design-protection-restructure-move.md` §3) は、移動表が `T0` (`base_commit`) の SHA を持つため `T0` より後になる記帳の path (3 path の閉じた一覧) の blob を、信頼済みの `B` から重ねた tree を期待 tree の対象にする。論理 base は `T0` のままで、凍結済みの移動表の検査 (一致・実 commit・`origin/main` の祖先) は変えない。レビュー時の合意だけでは受入条件にならない (PR #2466 の r2) ので、codemod の実行契約に、有効 tree を任意の内部入力として足す。入力 3 つの契約と、有効 tree が無いときの挙動は変えない。人が開ける CLI の入口は増やさない |
| 2026-12-10 | 解決表の行を要しない分類 (契約分類) の追加 (Issue #2344・#2196、§5.1・§6・§8・§9・§10・§12 の判断 12・§13)。`status` を confirmed から draft に戻す | 工程 ④ の codemod の scan で、解決表の行が要る出現が約 3,000 件 (`ambiguous` 1,533、`tail_distinctive` 1,349、`segment_split` 116) あり、`ambiguous` のうち 1,436 件が 1 要素の移動元 4 つの裸の一致だった。12/14 の切り替えまでに 1 件ずつ解決表に書くことはできない。commit の条件を「すべての出現に解決表の行がある」から「行があるか、契約で定めた分類に属し、件数と digest が報告に記録されている」に改め、4 つの契約分類 (`prose_bare`・`join_anchored`・`literal_anchored`・`suffix_stable`) と、機械読みの md の除外 (M)、no-op 分類の digest の検証 (検査 8)、review の義務を定めた。未分類は従来どおり止める (fail-close を保つ)。glob・設定 key の値・template literal・`+` 連結・backslash・`path.sep` は自動にしない。`join_anchored` の起点の証明は束縛の追跡で行い (名前だけの証明は採らない)、追跡の規則の細部は 未確定 で、offline の測定で決める。`suffix_stable` は basename の一致だけでは no-op にせず、機械が解決しない md の地の文と inline の code span に限る。重なる分類は、止めると判定する分類が 1 つでもあれば止める |
| 2026-12-10 / 2026-12-16 | r1 の review (cross-family) の FLAG への対応 (Issue #2344、§5・§5.1・§8・§9 の検査 6・8・§12 の判断 12・§13)、caller root proof と報告の `replacement` 値の明確化 (Issue #2237 / #2490、#1078)。`status` は draft のまま | (1) tests→dev/tests で M 外の md の地の文に `tests` を残す no-op と、検査 6 の旧 path の残存の拒否が矛盾していた。検査 6 の許可に、検査 8 を通った報告の no-op の一覧の座標に一致する残存を足し、未記録の残存は拒否のままにした。(2) 安全条件が `ambiguous` 等にだけ及び、先に `path` と決まる出現 (`"tests/**/*.ts"`、起点が証明できない `join(fixtureRoot, "docs/templates/prompts", "a.md")`) が迂回していた。停止条件 → 自動 → no-op → 解決表の 1 つの評価の順序を全候補に定め、停止条件に当たる `path` は止める形に改めた。(3) `join_anchored` は caller set が閉じて全 caller が同じ root を渡す場合にだけ引数を証明し、file URL からの局所 root 導出も追跡根拠に含める。L7 055 は独立 positive fixture、065 は caller-closure の positive/negative と T0 caller 関係を再現する fixture に分けた。(4) §8 の全 hit に計画置換文字列または `text` と等しい replacement を持たせ、停止は成功件数から分離する |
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
| `excluded_pinned` | URL の ref が完全な 40 桁 hexadecimal commit SHA である参照、または下記の immutable command ref | 書き換えない。件数を報告する。止めない |
| `excluded_foreign_repo` | この repo 以外の `github.com/<owner>/<repo>/...` と `raw.githubusercontent.com/<owner>/<repo>/...` の URL (Pack repo など)。ref が `main` かどうかを問わない。「この repo」かどうかは `<owner>/<repo>` を大文字と小文字を区別せずに比べる (GitHub の名前は大文字と小文字を区別しないため) | 書き換えない。件数を報告する。止めない |
| `relative` | 下の「相対の参照」に当たる参照で、参照元か参照先の少なくとも一方が移動する。**移動する file から移動しない file への外向きの参照を含む**。byte 範囲は参照の path の部分全体 (`#` 以降の fragment と `?` 以降の query を除く) | 移動の前後で相対 path を計算し直して置き換える。fragment と query は変えない。参照元が移動し、解決先が `base_commit` に無い参照は `ambiguous` |
| `path` | 移動元の path 全体が、前後を path の境界で区切って現れる (dir は `from/` に続く子孫を含む)。この repo の URL では、完全な 40 桁 SHA 以外の mutable ref の path 部分を含む | 移動先へ置き換える。ただし §5.1 の評価の順序 (a) の停止条件に当たるものは、`path` として書き換えず、`ambiguous` に移して止める |
| `segment_split` | 移動元の path の要素を、区切りごとの文字列に分けた参照。(a) 連続する文字列リテラルの並び (`join(repoRoot, "docs", "templates", "prompts")`、`["docs", "templates"]` の配列)、(b) 区切りを escape した形 (`docs\/templates`、`docs\\templates`) | 書き換えない。`ambiguous` として止める。ただし §5.1 の `join_anchored` (起点が repo の root と証明できる `join`・`resolve` の呼び出し) に当たるものは、自動で書き換える |
| `ambiguous` | 上のどれにも決まらない一致 (前が `/` の一致、1 要素の `from` の裸の一致、解決できない相対参照、`segment_split`) | 止める (fail-close)。ただし §5.1 の契約分類 (`join_anchored`・`literal_anchored`・`suffix_stable`・`prose_bare`) に属するものは、その分類の扱いに従う。どれにも属さないものは止める |
| `tail_distinctive` | 移動元の末尾の名前 (basename) だけが単独で現れ、その名前が「特徴的」(下記) | 止める (fail-close)。解決表 (§6) で解く。ただし §5.1 の契約分類 (主に `suffix_stable`・`prose_bare`) に属するものは、その分類の扱いに従う。`tail_distinctive` は字句の分類であり、参照を解決した結果ではない (§5.1) |
| `tail_generic` | 末尾の名前だけが単独で現れ、その名前が「一般語」(下記) | 書き換えない。件数と一覧を報告する。止めない |

「相対の参照」の条件 (`relative` の母集合。接頭辞の有無で決めない):

- **Markdown** (`*.md`): inline の link と画像の行き先 (`[t](dest)`、`![t](dest)`)、参照定義の行き先 (`[id]: dest`)、HTML の `href="dest"`・`src="dest"`。`dest` のうち、scheme を持つもの (`/^[A-Za-z][A-Za-z0-9+.-]*:/`、例: `https:`・`mailto:`)、`//` で始まるもの、`/` で始まるもの、`#` で始まるもの (同じ file の中の anchor) を除く、**すべて**を相対の参照とする。`./`・`../` で始まるものに限らず、`b.md`・`sub/b.md` のような接頭辞の無い行き先を含む。`<dest>` の形は `<`・`>` を除いた部分を行き先とする。
- **TS / JS** (`*.ts`・`*.tsx`・`*.js`・`*.mjs`・`*.cjs`): `import`・`export ... from`・`import()`・`require()` の specifier に加え、Vitest の direct call `vi.mock()`・`vi.doMock()`・`vi.unmock()`・`vi.doUnmock()` の第 1 引数にある相対 specifier を含む。いずれも `./`・`../` で始まるものだけを相対参照にする。call は TypeScript compiler API の AST で指定した `vi` の property 名との構文一致として識別し、最初の引数が単一の string literal で、閉じ quote の後が空白を除いて `)` または `,` のときだけ採る。文字列連結・template・動的式・bare/package/builtin specifier (`node:fs` 等) は mock call の対象外。AST code position から literal の内容部分の正確な blob byte span を取り、文字列・comment・regex literal 内の同じ文字列を call と誤認しない。`vi.mock(import("./x"))` は mock call として重複検出せず、既存の `import()` candidate だけを 1 回扱う。既存の import/export/require 検出と同じ path 解決・置換を通し、解析は `vi.` を含む候補 blob ごとに 1 回だけ行う。lint の `import-specifier` 判定は変えない。拡張子の省略と `index` の省略は、TS の解決の順 (`.ts`・`.tsx`・`.js`・`/index.ts` など) で `base_commit` の blob に当てて解決する。
- 解決は、参照元の file の dir を起点に POSIX の規則で行う。「参照先が移動する」は、解決した path が移動元の path と同じか、`kind: dir` の移動元の下にあることをいう。
- 例: `docs/a.md` → `dev/a.md` の移動で、`docs/a.md` の `[b](b.md)` (移動しない `docs/b.md` を指す) は、参照元が移動するので `relative` になり、`../docs/b.md` に置き換わる。
- 参照元も参照先も移動しない相対の参照は `relative` に入らない (範囲を取らない)。
- `relative` を `path` より先に判定するのは、行き先が移動元の path の文字列を含む相対の参照 (例: `src/x/README.md` の `[t](../../docs/templates/prompts/a.md)`) を、文字列の置き換えではなく、解決先で計算し直すためである。`path` の置き換えは参照元の位置を見ないので、参照元も移動する場合に誤った行き先を作る。

`excluded_pinned` の条件:

- `github.com/<この repo>/(blob|tree|raw|blame|commits)/<ref>/...` と `raw.githubusercontent.com/<この repo>/<ref>/...` で、`<ref>` がちょうど 40 桁の ASCII hexadecimal SHA (`[0-9A-Fa-f]{40}`) のものだけ。短縮 SHA、branch、tag、`main` を含むそれ以外の ref は mutable とし、通常の `path` occurrence として書き換え、残っていれば fail する。known host の candidate URL が一意に分類できない場合は `url_occurrence_unresolved` で fail-close する (`restructure-independent-check.md` §5)。
- `git show <ref>:<path>`、`git cat-file -p <ref>:<path>` の `<ref>:` に続く path。
- 実測 (HEAD `17c1be22b`): 16 進の ref の URL を含む file は 3 件 (`docs/archive/` の 1、`docs/governance/candidates/v4-roadmap/SOURCES.md`、`tests/fixtures/pack-canary-11-publication.json`)。

末尾の名前の「特徴的」と「一般語」は、手書きの stoplist で決めない。名前だけから機械的に決め、どちらに分けたかを報告に残す。

- **一般語**: 名前が ASCII の英字だけからなる (`/^[A-Za-z]+$/`)。例: `templates`、`prompts`、`state`。
- **特徴的**: それ以外 (数字・`-`・`_`・`.` を含む)。例: `L6-function-design`、`vmodel.json`。
- 理由: spike の unresolved 406 件のうち 319 件は `templates` という一般語で、誤検知だった。残りの 87 件は `L6-function-design` の単独の出現 (tree 図など) で、本当に解く必要がある。`base_commit` の tree の中の名前の重複の数で分ける案は使えない (実測で `templates` も `prompts` も tree の中で 1 つだけである)。
- 一般語の名前を使った本当の参照 (例: `join(repoRoot, "docs", "templates")`) は、`segment_split` が先に拾う。末尾の名前の規則は、本当の参照を通すための規則ではない。
### 5.1 解決表の行を要しない分類 (契約分類、2026-12-10 の改訂、Issue #2344)

本節の本文は、doc-split gate の上限 (l6-topic 400 行・16 責務) に収めるため、同日に `docs/design/harness/L6-function-design/restructure-codemod-classification.md` (以下「分類書」、draft) の §1 へ規範の文を変えずに移した。他の文書と対の L7 の「§5.1」「契約分類」は分類書の §1 を指す。分類書が定めるのは、契約分類 `join_anchored`・`literal_anchored` (書き換える)、`suffix_stable`・`prose_bare` (no-op、件数と digest を報告)、全候補に共通の評価の順序、重なりの規則、fail-close の条件の置き換え、自動にしない形、報告と review、未確定の事項である。本書の §6・§8・§9・§10・§13 の「§5.1」は分類書を指す。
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
- 出力の並びは、file の path の bytes の昇順、その中で offset の昇順とする。報告に時刻・絶対 path・hostname を入れない。同じ 3 つの入力 (§2) からは、同じ bytes の報告と同じ tree が出る。`hits` は検出した出現を編集の有無によらず保持し、各出現の `replacement` は実編集の計画置換文字列、非編集のときは元の `text` と同じ文字列を入れる (空文字は削除と区別できないため使わない)。停止した出現は成功として数えず、停止理由と件数 (`stop_reasons` 各 `occurrences` の配列長) を `stopped` / `stop_reasons` で示し、検査器は `replacement` が string 型であることだけを検査する。

| key | JSON schema (表に無い key は不許可) |
|---|---|
| top level | 必須 string: `report_kind` (= `restructure-codemod`), `base_commit`, `move_table_path`, `move_table_sha256`, `codemod_commit`; optional oid string: `effective_tree` (有効 tree 時), `tree_oid` (成功時)。必須 `resolution_table:{status:"selected"\|"empty"\|"blocked",path:string,sha256:string,reason?:string}` (reason は blocked のみ)。各 list は UTF-8 path bytes・offset 順、count は非負 safe integer、digest は小文字 64 桁 hex SHA-256。#2235 report は同 schema で `tree_oid` を省く。必須 `stop_reasons:{reason:stop_reason,occurrences:occurrence[],paths?:string[]}[]`、`stopped:{reason:stop_reason,hits?:occurrence[],paths?:string[]}[]`。`stop_reason` は直下の閉じた理由表の key、paths は repo-relative path[]。 |
| counts / occurrences | 必須 `counts` は §5 の全分類名を key とする非負 safe integer map (0 も省略不可)。`hits`,`tail_generic`,`excluded` は occurrence[]=`{file:string,blob:string,offset:int,end:int,replacement:string,kind:string,from:string,text:string,resolvedPath?:string}`; `excluded` は `excluded_*` のみ。`unclassified_count:int` と `unclassified: occurrence[]` (同じ source fields + `pending_reason:string`) も必須。 |
| contract_classes / occurrence | 必須 `contract_classes` は 4 class key のみ。各 class は `{count:int,digest:sha256,occurrences:contract_occurrence[]}`。join 追加 `rewritten_count,pending_count`; literal `rewritten_count`; suffix `upper_bound,kept,excluded_counts` (keys=`out_of_scope_context`,`e1`,`e3`,`e5`,`basename_changed`); prose は追加 field なし。source fields は `{file:string,blob:string,offset:int,end:int,text:string}`。成功 no-op のみ `{head_file:string,head_blob:string,head_offset:int,head_end:int,class:string}` を追加し、class は `prose_bare` または `suffix_stable` だけが有効 (`no_op_class_invalid`)。 |
| other fields | 必須 `machine_read_md:{paths:string[],sha256:string}` (M は分類書 §1 の M1/M2、path bytes 順、各 UTF-8 path + LF を連結した bytes の SHA-256); `path_demoted` は §5.1 の理由名だけの int map; `moved_file_count:int`,`rewritten_file_count:int`。 |
`join_anchored`・`literal_anchored` の digest は分類書 §1 の source tuple (`file`, `blob`, `offset`, `end`, `text`) を path bytes・offset 順に tab 区切り・末尾 LF で連結した bytes の SHA-256。no-op 2 分類は同節に従い各 tuple に `head_file`, `head_blob`, `head_offset`, `head_end` を加え、source path bytes・offset、次に HEAD path bytes・offset の順で連結する。HEAD 座標は digest に含める。`head_file` は移動表から導出し、`head_end = head_offset + UTF-8 byte length(text)`。no-op occurrence は T0 と exact head の一対一写像でなければならない。JSON object は必須 key 欠落・未知 key・誤型を許さず、検査 8 は `report_unreadable` で fail-close する。分類ごとの count と digest は、一覧から再計算した値と一致させる。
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
- #2238 手順 (PR #2322) の codemod child が内容の理由で `codemod_stopped` となる場合は child exit 3、`input_missing`・`table_invalid` は child exit 2 に当たる。これとは別に、production codemod の pinned dependency preflight (本節 §13、L7 091) は child 起動前の入力・前提失敗なので gate port は fail(2, detail) を返す。tree verifier は同じ preflight failure を classification `codemod_stopped`・exit 2 で報告し、detail prefix `codemod dependency resolution stopped before execution:` を付ける。tree verifier が child status 2 を受けた場合は classification `table_invalid`・exit 2 とし、preflight failure は child 未起動と detail で区別する。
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
3. **発見件数と文書集合の不変**: 次の件数が `base_commit` と exact head で一致する。Vitest の test file の数、harness が列挙する設計文書・テスト設計の数と対の数、配布するテンプレートの数、既存 lints の `checked`/finding 出力、`pair-freeze` の pair 数と孤児 0。各 source 件数と名前集合は `base_commit` の Git tree (`git ls-tree` と blob bytes) と凍結 move table から独立に導く。working tree を走査する個々の実装定数を正本にしない。実際の列挙入口・分類器と gate 出力を、移動表が導く exact source→target write-set に照合する。target checkout は repoRoot=`dev` とし、target path は move table の `dev/` を除いた repo-relative path で比較する。L6 は `base_commit` の tracked blob 全てを RP §4.1 の `docs/design/harness/L6-function-design` `kind: dir` 行で写す。L7-unit は `executed_at_layer=L7` と filename `L7-...-test-design.md` の両方を満たす旧 Markdown の source subset を、明示 `kind: file` 行で移動先へ写す。full `test-design-naming` checked set と L7-unit subset は別々の集合・件数として比較し、どちらも非空を要求する。source-to-target path 写像後の exact names、逆写像、pair graph は一致し、同数の別名置換、source 未列挙、target 欠落/余剰/重複を落とす。既存の個別 gate input は下記 owner の結果と exact mapped set を照合し、空入力・旧 root fallback・新 detector・手製 allowlist による PASS を認めない。
   - `loadDocSplitSources` の設計/test-design roots と `classifyDoc` の3 class (`l6-topic` / `l7-topic` / `layer-doc`) は、source→target map 後に class ごとに照合する。`checked`、`summary.over/stale/baseline`、mapped finding set も比較する。baseline JSON の移動先エントリを照合し、merge-base の `previousBaseline` / `mergeBaseMeasures` は target path の逆写像から base の旧 path と bytes を読み、base と baseline を改変しない。`test-design-naming` full set / L7 filename+frontmatter subset と `acceptance-human-step` L7 / L12 source set は、L7-unit / L12-acceptance の別集合として照合する。public check の findings と非空の read set を比較し、L7またはL12が空でも green になる挙動を拒否する。`sub-doc-schema-integrity` の設計 root と G1/G3 `resolveDesignRoot` harness-self profile は、target `repoRoot=dev` で source と同じ文書集合を選び、`checked`、`ok`、messages/findings が等価であることを確認する。consumer profile への誤分岐・固定旧 root 欠落を許さない。
   doc-split baseline/rename は3通りを実施する。(a) over-limit 文書のみ移動: baseline は旧 path のままとし、target `new-doc-over-limit` と source `missing-file` stale を保持。(b) baseline のみ移動: 文書は source に残し、source over-limit と target stale `missing-file` を保持。(c) 文書と baseline を同時移動し merge-base measure は旧 path へ逆写像: 対象の偽 `missing-file` / `new-doc-over-limit` / `baseline-grown` を出さず、別の real new-over-limit と stale baseline finding は保持する。全例で `checked>0` と source/target class別集合を要求する。target root を外す変異は `doc-split-input-unreadable` と `checked=0` で fail-close、0件を成功扱いしない。finding 数値で相殺せず mapped path/reason を比べる。命名違反集合は検査3の oracle に含めず、唯一の所有者である検査4が独立導出Dと完全一致させる。D−1/D+1は検査4で失敗する。`docs/governance/gate-design.md` は集合から除外するが移動後の `dev/docs/governance/gate-design.md` でも gate input として読める。G11/G13はRP §3.5・§8の例外としてL7-unitに含めず、gate inputの旧path残りも失敗する。
4. **doctor**: exact head で `ut-tdd doctor` (全 scope) を実行し、`base_commit` に無かった error が出ない。doctor は設計文書の path を実際に読む consumer である。
   - 実行の場所: doctor の全 scope は checkout の `.ut-tdd/harness.db` に投影を書く。そのため、`base_commit` と exact head のそれぞれを、作業用の repo とは別の一時の clone で checkout して実行する。作業用の repo の `.ut-tdd/harness.db` に、使い捨ての head の行を入れない。
   - 例外を作らない: 新しい error が 1 つでもあれば、検査 4 は失敗し、記録は「成功」にならない。error の種類ごとの許可リスト (whitelist) を、場当たりに作らない。凍結済みの文書の digest や review 証跡の stale 判定が、機械的な書き換えで error になる場合も同じである (§11)。
   - **層番号が変わる移動 (Issue #2323)**。例外は許可リストではなく、T0・凍結移動表・T0のregistryから独立に導く期待違反multiset Dとの完全一致に限る。検査4の入力はT0とexact headのdoctor findings、凍結移動表とそのdigest、T0のvmodel-layer registryである。findingsの文言やheadの現物から期待集合を作らない。
     - Dの独立導出は、T0のGit treeで追跡されるtest-design docsとregistryの期待層を読み、凍結表のsource→target写像後に行う。層番号が変わるtargetごとに、target filename/directoryから求める層とT0 frontmatter `executed_at_layer` が異なるfile-level findingを1件ずつDへ入れる。filename basenameだけで移動元から一意なfull pathを特定できない場合は推測せずfailする。さらにregistryが要求する各target layerについて、当該層の移動後の対象文書が1件以上あり、その全件が各々Dのfile-level不一致に該当し、層をカバーする有効文書が1件も無い場合に限り `tdn.layer_uncovered:<layer>` を1件Dへ加える。`layer_uncovered` はtarget layerだけを識別し、単一source pathには結び付けない。required targetの欠落はD計算前のpath multiset検査で拒否し、同数の別path置換も受け入れない。
     - Dとactual Nは、file-level findingではkind・target full path・逆写像したT0 source path・multiplicity、layer-level findingではkind・target layer・multiplicityのtuple multisetで比較する。欠落・余分・誤種別・誤target・重複のいずれもfail。actual NはT0で既に存在したdoctor errorsを同一tuple単位で除いた新規error multisetとする。new `test-design-naming` multisetがDと一致し、他のdoctor errorは0件でなければ失敗し、D−1/D+1だけでなく同数の別finding置換も拒否する。固定10件や層一律の免除は禁止。Dのsource inputs、tuple一覧とcountは記録する。
     - **④-1の4段階受入**:

       | 段階 | tree/head | 必須照合 | owner / 判定 |
       |---|---|---|---|
       | 移動前 | 凍結T0 | move tableとT0 registryから対象path・層・既存doctor errorsを記録。通常のbaselineとして使用し、T0 findingsは新規errorに数えない | #2237/#2238の入力境界。T0・表の凍結前は先へ進めない |
       | 移動直後 | exact `H_move` (RP §4.1 stage 2) | 検査3のsource→target path multisetで欠落・余分・重複・同数置換を先に拒否し、#2238の期待treeとexact-head tree hashを一致させる。#2848 `layer-gate-transition` が所有する中間path-only contract mappingも実移動表との一致を確認する。これらの先行ゲート後、doctorの新規error multisetをDと完全一致させ、D以外は0 | codemod/tree verifierのexact head。`H_move`の結果を後続headへ流用しない。compiler判定は#2848へ委譲 |
       | 補正後 | `H_partial` と `H_final` | DはH_move専用の例外集合であり後続headへ適用しない。部分補正は残るfile mismatchと条件付きlayer_uncoveredを正確に検出し、未完了をpassにしない。全補正後は新規error=0、doctor全体Green。#2855/#2858 TDNROOT-019と同じくheadごとに再評価 | frontmatter補正を含む別head。tree hashはH_moveの合格結果を代用せず、最終確認をこのheadで行う |
       | 配布後 | `H_delivery` | L0-L14 contract/compilerとregistry/bridgeの切替受入を確認する。新L8 compilerの必須field等は#2848 `layer-gate-transition` L6/L7の正本へ委譲し、本書で再定義・例外追加しない。H_finalのdoctor error 0を維持 | #2848がcompiler所有。本書はcodemodのH_move/H_final受入のみを所有 |

       現物の独立再現例ではfile-level mismatch 7件と条件付きlayer_uncovered 3件の合計10件がH_moveのDとなったが、これは入力由来の例であり固定期待件数ではない。各layerから1件だけ補正する3つの個別変異では、それぞれ残りfile-level mismatch 6件と他2層のlayer_uncovered 2件、計8件となる。全7件を補正したH_finalではH_move由来のD例外を適用せず、新規errorが0でなければならない。受入の本体は種類・target・多重度の完全一致であり、例示件数だけではpassしない。
     - **N のうち `test-design-naming` 以外は 0 件を求める。** 特に `pair-freeze` は例外にしない。層番号が変わる移動の直後の `pair-freeze` の「参照不実在」は、codemod が `pair_artifact`・`related` など参照を表す frontmatter の値を書き換えれば出ない (§5)。これが出たら、codemod の書き換えの漏れとして検出できる独立した検査である。
     - **振り直しの head (RP §4.1 の 3、中身の振り直しの commit)**: 例外は無い。N は空で、harness-check の全体が Green でなければならない。この commit は codemod の出力ではないので、tree hash の照合 (#2238) の対象にせず、通常の review を経る。本書の「成功」は exact head までを指し、振り直しの head の合否は RP §4.1 の Green の要件が持つ。
     - 実測 (Issue #2323 のリハーサル、2026-12-07): 層番号が変わる `git mv` の直後は `test-design-naming` が 1 件 (frontmatter 未更新) と `pair-freeze` の参照不実在が 1 件出る。frontmatter を振り直しても、`pair_artifact` が旧 path のままなら `pair-freeze` は残る。
   - **凍結済みの文書の digest と review 証跡の stale 判定 (Issue #2323 で決める)。** 実測 (同上): 設計文書の本文を path の書き換えの形で変えても、`pair-freeze`・`design-doc-cross-integrity`・`typed-spec-ledger-body-sync`・`sub-doc-catalog-drift`・`tracked-canonical`・`gate-confirm`・`forward-freeze-contracts`・`descent-obligation` の 8 検査はすべて OK のままで、doctor の error にならない。`pair-freeze` は frontmatter の参照と path の解決だけを見て、本文の digest を持つ frontmatter キーは設計文書に無い。S7 で退役した PLAN stale-approval 判定 (U-REVIEW-007/008) は実装が無く、対象も PLAN の status と `review_evidence` で、設計文書の本文ではない。契約は次のとおりとする。(1) 現状、検査 4 は本文の書き換えに反応しない。実装の無い lint の記述を根拠に Green とも赤ともしない。(2) 本文の digest を検査する doctor の検査が将来導入されたら、その検査の所有者の文書が、codemod の報告 (書き換えた file と出現) と照合して「機械的な書き換え」を区別する規則を持つ。その規則が無い間、検査 4 は digest 起因の error を例外にしない (fail-close)。(3) review の custody は exact head の SHA に束縛され、`document-disposition` の snapshot の `content_sha256` は書き換えで必ず新しい値になる。したがって ④-1 の PR の closing review はその head で取り直す。snapshot を baseline にする consumer が移動後に stale を出すかは、リハーサルの観測の対象に残す (本書は検査 4 の doctor の結果に含める)。
5. **link の解決**: 除外 (§4) の外の Markdown について、相対 link の解決先が exact head に無いものの集合が、`base_commit` で同じ検査をした集合の部分集合である (新しい link 切れが 0)。
6. **旧 path の残存**: exact head の除外の外で、移動元の path がそのまま残る出現は、(1) 解決表の `keep` の出現 (本書と RP §4.1 の例示を含む)、(2) `excluded_pinned`・`excluded_foreign_repo`、(3) 検査 8 を通った報告の no-op 分類 (`prose_bare`・`suffix_stable`) の一覧に載っている出現、のどれかだけである。自分の例示を暗黙に除く規則は作らない。本書の例示も解決表の `keep` で列挙する。
   - (3) の照合: 残存の出現の (exact head の file、blob の oid、offset、text) が、一覧の 1 つの entry の (`head_file`、`head_blob`、`head_offset`、`text`) と完全に一致するときだけ許可する。許可した出現は entry の `class` で記録する。一覧に無い残存、または一致しない残存は、未分類の残存として検査 6 が失敗する (座標が 1 つでも違う、`class` が no-op でない、M の file の残存を含む)。
    - 検査 6 の exact-head raw scan は残存 occurrence の文脈分類を再実行しない。ただし検査 8 の no-op 資格・class と source-to-head 座標は、報告を信頼せず独立に導出する (`restructure-independent-check.md` §4)。検査 8 が失敗した報告の一覧は許可の根拠にしない (検査 6 も失敗する)。一覧に載っていて残存に当たらない entry は検査 6 では無視する (件数と digest の整合は検査 8 が持つ)。
   - **報告の入力と順序**: `checkPostMoveReferences` は、codemod の報告 (§8) を `reportData` として受け取る。これは codemod の結果そのもので、check 6/8 向けに再構成した一覧や report が自己申告する入力識別子で代用しない。検査 8 は§8 schema の decode 後、`base_commit`、移動表の path と sha256、`codemod_commit`、解決表の path と sha256、成功報告の `tree_oid` を明示入力 (`baseCommit`・`moveTable:{path,sha256}`・`codemodCommit`・`head`) と Git object に照らして検証する。解決表の path と sha256 は codemod commit tree から §6 の選択規則で独立に導出する。`tree_oid` は `git -C <trustedRepoRoot>` (root 無しなら checker が用いる repository object database) から得る `head^{tree}` と比較する。`effective_tree` は `effectiveTree` 入力がある場合に限り必須で、その入力と一致しなければならず、入力が無い場合は key を許さない。各識別子の不一致・`effective_tree` の欠落/余分/不一致は `report_input_identity_mismatch`。§8 に無い head commit oid を report の入力識別子として仮定しない。検査 6 は検査 8 が pass のときだけ no-op 一覧を許可根拠にできる。検査 8 が fail なら検査 6 も `report_not_admitted` で fail し、no-op entry は 1 件も許可しない。両検査の結果は独立に記録する。
   - 残存を数える字句の規則 (移動先の path が移動元を末尾に含む `dev/tests` の `tests` を残存に数えない、など) は、検査 6 の実装の契約が持つ。本節は許可する残存の分類を足すだけである。
    - 独立 raw scan は exact head の Git blob bytes を読み、移動元の full relative path occurrence を path-component boundary で数える。別の path の suffix (`dev/tests/a.ts` 内の `tests/a.ts`、`x/tests/a.ts`) は旧 path hit ではない。URL / absolute spelling は `restructure-independent-check.md` §§5–6 で分類する。Git 照会は `git -C <trustedRepoRoot>` で行い、canonical root、`HEAD`、tree を exact `head` と一致させる。evidence は canonical root の UTF-8 bytes の SHA-256 (`trusted_root_sha256`) と exact head commit/tree oid に束縛し、absolute path 自体は記録しない。ambient cwd や report 自身の root 値を根拠にしない。
    - 解決表 `keep` の source tuple (`file`、`blob`、`offset`、`text`) は有効 tree (§2.1 による T0'、無いとき T0) 上で検証する。head file は移動表が定める source file の destination とする。head offset は同じ file の source offset より前に適用された置換の累積 byte delta (`replacement byte length - replaced byte length`) を足して求める。delta の各置換は、信頼できる入力から導く path replacement または codemod commit tree の解決表 `replace` entry であることを確かめる。source blob の厳密な範囲・text・replacement と exact head の期待範囲を検証する。delta の出所が証明できないときは fail-close する。keep source span と head span は一対一で対応し、同一文字列の別 occurrence への割当て、範囲の再利用、text/line 単位の免除を許さない。no-op の写像は別文書 §4 の独立 edit map に従う。
   - §4 の除外下にある T0 source blob が Table A で移動され、source-to-destination path mapping で同じ lineage を確認でき、T0・有効 tree (あれば)・exact head の各段で mode と blob oid が不変なら、その移動先にも除外を継承する。継承はその Table A source lineage だけに適用し、移動先の subtree 全体や T0 に無い新規 file へ拡張しない。検査 6 は T0 の path/blob/mode と Table A から導出し、未変更 source blob の内容を走査対象から外す。その他の exact head の除外判定は §4 に従う。
7. **consumer に届く path**: Pack の配布の一覧 (consumer の導入先の path の集合) が `base_commit` と exact head で一致する。ただし、移動表が consumer の導入先を変えることを意図する移動 (RP §3.4) は、その差分を移動表から機械的に求めた期待値と比べる。
8. **契約分類の報告の検証** (§5.1): 件数・digest・source span・M membership・解決表 row との非重複を、codemod の走査・書換え module を import せずに検証する。no-op 2 分類の資格・class・head file/blob/offset/end は `restructure-independent-check.md` §4 の規則で T0'、C、H と移動表・解決表から独立に導く。report が申告する head 座標を計算根拠にしない。1 つでも外れたら、その報告は無効で、検査 8 は失敗し、記録は「成功」にならない。

リハーサルの記録は、RP §4.1 の「成功」(1〜4) に加えて、上の 1〜8 がすべて通ったときだけ「成功」とする。検査 8 は検査 6 より先に行う。検査 8 が fail のときは、検査 6 も fail として no-op entry を許可しない。RP §4.1 の 4 (typecheck と、移動元を参照していた test の Vitest) は、上の 1・2 に含まれる。

**tree-hash 記録との境界**: 現行の L6 `restructure-tree-hash-verification.md` §8 とその対の L7 は、永続化する `independent_checks` を 1〜7 と定義している。本契約改訂はその record schema を変更しない。検査 8 の `fail` は必ず検査 6 の `fail` (`report_not_admitted`) にも伝播するため、現行記録でも失敗は表せる。検査 8 の独立 status を永続記録にも追加する変更は、別の対の改訂で決める。検査 8 が pass したことは、この API の戻り値で確認する。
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
| 層番号が変わる移動と検査 4 | H_moveの新規finding multisetはT0・凍結表・registryから独立導出したDと完全一致し、他doctor errorsは0。H_partialは意図した補正量に対応する残存違反を正確に出し、H_finalは新規error=0。path/tree先行ゲートを通す | §9 検査4と4段階表、L7 094〜098 (Issue #2323) |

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
8. **same-repo URL は厳密な 40 桁 SHA のときだけ pinned とする。他の repo の URL は書き換えない。** same-repo の `github.com` と `raw.githubusercontent.com` URL で immutable と確定できるのは完全な 40 桁 hexadecimal commit SHA だけである。それ以外の ref (branch、tag、短縮 SHA、`main` を含む) は mutable な `path` occurrence として書き換える。known host の candidate URL が一意に分類できなければ `url_occurrence_unresolved` で fail-close する。他の repo の URL は両 host とも ref を問わず `excluded_foreign_repo` とする。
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

**独立検査の公開結果型** (設計契約。実装済み API を示すものではない)

`IndependentCheckStatus` は `"pass" | "fail"` とする。検査 6 と検査 8 の結果は `status` と `reasons` を持ち、`status: "pass"` の `reasons` は空、`status: "fail"` の `reasons` は下記の閉じた集合から 1 件以上とする。検査 6 の reason は検査 6 自身の raw scan / lineage / trusted-root 判定を表す。検査 8 が fail の report を使った場合だけは `report_not_admitted` とする。

```ts
type IndependentCheckStatus = "pass" | "fail";
type Check6FailureReason = "trusted_root_identity_mismatch" | "absolute_path_unresolved" | "url_occurrence_unresolved" | "unpermitted_old_path_occurrence" | "no_op_span_not_raw_path_occurrence" | "keep_source_head_lineage_mismatch" | "excluded_blob_lineage_mismatch" | "report_not_admitted";
type Check8FailureReason = "report_unreadable" | "report_data_invalid" | "report_input_identity_mismatch" | "contract_occurrence_count_mismatch" | "contract_occurrence_digest_mismatch" | "contract_source_span_mismatch" | "prose_bare_member_in_M" | "resolved_occurrence_in_contract_list" | "no_op_head_span_bytes_mismatch" | "no_op_head_file_mismatch" | "no_op_head_digest_mismatch" | "no_op_head_mapping_not_one_to_one" | "no_op_class_invalid";
interface Check6Result { status: IndependentCheckStatus; reasons: readonly Check6FailureReason[]; evidence: { head_commit: string; head_tree: string; trusted_root_sha256?: string }; }
interface Check8Result { status: IndependentCheckStatus; reasons: readonly Check8FailureReason[]; } interface IndependentCheck6And8Result { checks: { "6": Check6Result; "8": Check8Result }; }
```

`reportData` の型は `unknown` とする。§8 schema の必須 key 欠落・未知 key・型違反は `report_unreadable` (fail-close)。読み取り後の意味違反は、該当する specialized reason が無いときだけ fallback として `report_data_invalid` にする。件数・digest・source span・identity・no-op の検査にはそれぞれ専用 reason を使い、同じ欠陥について `report_data_invalid` を重ねない。別個の欠陥は独立した reason として併記できる。schema decode を先行し、decode 不能なら下流 reason を返さない。no-op `class` は文字列型で decode し、許可外の値なら `no_op_class_invalid` (schema error より後)。複数 reason は重複を除き、本節の検査条件順、その中で blob path bytes・offset 順に並べる。

**入口と置き場** (凍結するのは境界だけで、file 名は実装の PR が決める)

- 入口は `scripts/` の下の script とし、`ut-tdd` のサブコマンドにしない。人が使う入口は 5 つの option (§2.1) だけを受け付け、有効 tree の option を持たない。gate の port が使う内部の入口は、別の file とし、有効 tree を追加の入力として受け取る (file 名と渡し方は実装の PR が決め、人が使う入口の option にしない)。計測 (#2235) と codemod (#2237) の 2 つの入口を持ち、走査実装は 1 つを両方で共有する (L7 の 038)。独立した参照検査 (§9) の入口は codemod の入口と別にしてよい。
- **production codemod の pinned dependency preflight (#2238)**: gate port と production tree verifier は child 起動前に、codemod commit tree の `package-lock.json` を読んで `marked` と `typescript` の root dependency spec と `packages["node_modules/<name>"].version` が同じ exact version 文字列であることを確かめる。lockfile の欠落・読取不能・JSON 不正、package table / root spec / package entry / version の欠落、range または version 不一致、runner resolver の失敗、`file:` 以外または不正な URL、解決先 file の欠落・非 regular file、installed package metadata の欠落または name / version 不一致は preflight failure とする。loader は runner 側の `import.meta.resolve` が返した実 file URL だけを bootstrap の `registerHooks` に登録し、Node child の `--import` で渡す。登録した2つの exact specifier 以外は `nextResolve(specifier, context)` に委譲する。隔離 checkout に `node_modules` を複製・install しない。これは exact version pin であり、resolved file の bytes や lock の `integrity` を別途検証する契約ではない。gate port は `PinnedNodeDependencyError` を `fail(2, detail)` にし、予期しない例外は exit 1 にする。tree verifier は同じ typed preflight failure を child 実行前に `classification: "codemod_stopped"` / exit 2 と detail prefix `codemod dependency resolution stopped before execution:` で返す。この時点では child report・`expectedTree`・`generatedCommit` は無い。gate と tree verifier の予期しない helper error は exit 1 の crash とする。通常の test-only codemod entry と注入された test-only verifier port は preflight / bootstrap 対象外とする (L7 091–092)。
- 独立した参照検査の実装は走査と書換え module を import しない (L7 040)。`checkPostMoveReferences` は `reportData` と明示入力/Git object を照合し、検査 8 を先に、検査 6 を続けて返す。no-op 座標は別 L6 `restructure-independent-check.md` §4 の入力から独立導出する。同書 §§5–6 が URL・absolute path 判定を定める。trusted root 指定時は canonical root / `HEAD` / tree を exact `head` と照合する。root が無い呼出しでも relative path は検査できるが、candidate absolute path は fail-close する。
- module を `src/` の下に置くときは、Pack の配布物と code-size の baseline に入るかを実装の PR で確かめて本文に書く。PR の分け方: #2235 は走査 module と計測入口、#2237 は解決表・exact head・独立検査、#2238 はこの preflight loader の実装を持つ。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `scanRestructureReferences(input: { baseCommit, moveTable, codemodCommit }) => ReferenceScanReport` | 移動表 (path と期待する sha256) が codemod の commit の tree にあり、sha256 が一致し (§2)、`schema_version` が 1 で、RP §4.1 規則 1〜7 に合格している。`baseCommit` が 40 桁の SHA。満たさなければ `input_missing` か `table_invalid` を返す | §5 の分類ごとの件数と出現の一覧と、§5.1 の契約分類ごとの件数・digest・一覧を返す。blob を書かない | 母集合は `git ls-tree -r <baseCommit>` の blob だけ。同じ入力から同じ bytes の報告 | CANDIDATE-U-RCODEMOD-001〜008、010〜018、037〜039、053〜061、063〜068、093 |
| `validateResolutions(input: { baseCommit, moveTableSha256, codemodCommit }) => ResolutionCheck` | `moveTableSha256` が §2 で検証済みの移動表の sha256 | §6 の探し方で解決表を 1 つ (または空) に決め、その path と sha256 を返す。形式の不正は `resolution_malformed`、連鎖の先頭が 2 つ以上なら `resolution_ambiguous`、`supersedes` の不正は `resolution_supersedes_invalid`、entry の食い違いは `resolution_stale`、不要な entry は `resolution_not_needed` を返し、適用しない | 解決表は止める分類と keep の出現だけを解く (除外の抜け道にしない) | CANDIDATE-U-RCODEMOD-020〜025、027〜029 |
| `buildRestructureCommit(input: { baseCommit, moveTable, codemodCommit, effectiveTree?: string }) => RestructureCommitResult` | scan に止める出現が無い (または解決表の行か §5.1 の契約分類で全件が扱われている。未分類が 1 つでもあれば止める) | 成功なら `baseCommit` を親とする 1 つの commit の oid と、tree の oid を返す (報告には tree の oid だけを入れる、§2)。失敗なら commit を作らず、§8 の止める理由を返す | working tree と index を変えない。置き換えは 1 回の走査で、一致した範囲以外の bytes を変えない。属性の変わる移動 (`attribute_change`) と、tree 全体の大小文字の衝突 (`case_collision`) で止める | CANDIDATE-U-RCODEMOD-029〜036、039、049〜052、055、057、058、065〜068 |
| `checkPostMoveReferences(input: { baseCommit, moveTable: { path, sha256 }, head, codemodCommit, effectiveTree?: string, reportData: unknown, trustedRepoRoot?: { path } }) => IndependentCheck6And8Result` | 移動表 path/sha256 は codemod commit tree 内の表に対する明示値。`effectiveTree` は任意の §2.1 tree oid、`head` は exact head、report は成功報告そのもの。欠落・不正 report は検査 8 が `report_unreadable`、trusted root / candidate absolute path の欠落・不一致は該当 check reason で fail-close する | 本入口の slice である検査 6・8 の両方を返す。検査 8 を先に行い、fail なら検査 6 も `report_not_admitted` で fail にする。検査 1〜5・7 の status は含めず、aggregate pass を表さない | 表・解決表・no-op class と座標は codemod planner/report から独立に検証する。URL 分類と absolute path normalization は `restructure-independent-check.md` §§5–6 に従う。trusted root が指定された場合は exact head root/commit/tree を検証し、証跡は `trusted_root_sha256` と exact head commit/tree に束縛する | CANDIDATE-U-RCODEMOD-026、040〜045、062、069〜076、077〜088 |
