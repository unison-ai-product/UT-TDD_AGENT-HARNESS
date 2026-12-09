---
title: "L7 再編の codemod と影響範囲の計測のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/restructure-codemod.md
status: confirmed
updated: 2026-12-09
issue: 2237
---

# 再編の codemod と影響範囲の計測のテスト設計 (Issue #2237)

状態: pair-freeze (2026-12-07、Issue #2237)。対の L6 と組で凍結する。oracle の刺激と期待結果は凍結したが、実装済み・Green・confirmed oracle とは扱わない。`CANDIDATE-U-RCODEMOD-*` の番号は、実装の PR (#2235・#2237) の最初の commit で `U-RCODEMOD-*` に昇格し、Red を先に記録する。番号は昇格の前後で変えない (候補の番号と同じ数字を使う)。

改訂履歴: 2026-12-04 初版 (草案)。対の L6 の初版と同時に置く。理由は L6 の改訂履歴と同じ (PO 決定 C'、2026-12-07 の移動表の凍結に合わせた review の材料)。2026-12-07 r1 の review (PR #2254) の FLAG に合わせ、006 (除外と特殊 blob の交差)、011・012 の接頭辞の無い相対 link、027 (解決表を codemod の commit から読む) を足し、033・037 を 3 つの入力に改めた。同日 r3 の review の FLAG に合わせ、014 に他 repo の `raw.githubusercontent.com` の URL を足し、028 (解決表の改訂の連鎖) を足した。同日の pair-freeze (Issue #2237) で、L6 の凍結の改訂 (L6 の改訂履歴の最終行) に合わせ、007 (移動表の読み込みと sha256)、008 (入力の欠落)、029 (止める理由の並び)、039 (終了コード)、045 (検査 4 の場所と例外の禁止) を足し、022・023・024・035・036・037 に止める理由の名前と境界の case を足した。同日 r1 の review (PR #2328) の FLAG に合わせ、035 に作業用の repo の外の属性 (`info/attributes`・`core.attributesFile`・system の `gitattributes`) の対照 (iv)〜(vi) を足した。 2026-12-08 Issue #2336 で、system の `*.docx diff=astextplain` が有効でも差が出るよう、035 の対照を `x.docx` → `y/x.txt` に改め、属性 probe 子 process の環境から変数を除く seam 変異の期待結果を加えた。 2026-12-08 Issue #2323 の決定に合わせ、045 の範囲を種類による免除の禁止に絞り、046 (導出集合 D との完全一致)・047 (`test-design-naming` 以外は 0 件と件数の不変)・048 (本文の書き換えへの反応) を追加した。

対になる設計文書は `docs/design/harness/L6-function-design/restructure-codemod.md` (§3 母集合、§4 file の分類、§5 出現の分類、§6 解決表、§7 consumer の path、§8 書き換えと報告、§9 exact head と独立検査、§10 順序)。移動表の検証の規則 (RP §4.1 規則 1〜7) は `L9-repository-placement-test-design.md` の CANDIDATE-PLACE-012 が持ち、本書では繰り返さない。期待 tree の比較の手順は Issue #2238 が持つ。

改訂履歴 (2026-12-09、Issue #2344): §5 に CANDIDATE-U-RCODEMOD-049〜052 を追加した。L6 §2.1 の有効 tree (任意の内部入力) の oracle で、対の L6 の同日の改訂と組で凍結する。既存の 001〜048 は変えない。

## 1. fixture とテストレベル

- fixture は一時 directory に作る小さな git repo とし、`base_commit` をその中で作る。実 repo の `main` と `.ut-tdd/harness.db` を対象にしない。
- 期待値 (置き換え後の bytes、tree の hash、件数) は、テスト側で fixture の内容から独立に組み立てる。codemod の走査の関数から期待値を作らない。
- 各 oracle は、他の入力を正しく保った単独の変異で検証する。
- 決定性の case は、同じ入力を 2 回、別の一時 directory で実行して bytes を比べる。
- working tree を使わないこと (L6 §9) は、codemod の実行の前後で fixture の working tree と index の bytes が変わらないことで観測する。

## 2. 母集合と file の分類

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RCODEMOD-001 (母集合) | fixture に、追跡されない file、ignore 対象、入れ子の worktree (`.claude/worktrees/x/` に別の checkout) を置き、それぞれに移動元の path を書く | 報告の出現はすべて追跡された blob のもので、上の 3 つの出現は 0 件。件数は `git ls-tree -r` からテスト側で数えた値と一致する |
| CANDIDATE-U-RCODEMOD-002 (除外) | L6 §4 の除外の表の各 path の下に、移動元の path を含む file を 1 つずつ置く。同じ内容の file を除外の外にも置く | 除外の下の file は bytes 不変で、分類ごとの件数として報告される。止めない。除外の外の file は置き換わる |
| CANDIDATE-U-RCODEMOD-003 (分類の全域性) | 除外の表に無い root (root の `CLAUDE.md`、`.claude/hooks/x.ts`、`.codex/x.toml`、`skills/x.md`、`tsconfig.node.json`) に移動元の path を書く | すべて書き換えの対象として置き換わる。「分類されない」blob が報告に現れない |
| CANDIDATE-U-RCODEMOD-004 (テキストでない blob) | (i) NUL byte を含む blob と UTF-8 として不正な blob に、移動元の path の bytes を含める。(ii) 含めない | (i) `blocked_binary` で止まり、commit を作らない。(ii) 書き換えず件数だけ報告し、続行する |
| CANDIDATE-U-RCODEMOD-005 (link) | symlink の内容が移動元の path を指す。gitlink を含む | symlink は `blocked_link` で止まる。gitlink は書き換えない |
| CANDIDATE-U-RCODEMOD-006 (除外と特殊 blob の交差、L6 §3 の判定の優先順位) | (i) `docs/archive/x.bin` に NUL byte と移動元の path の bytes を含める。(ii) `docs/archive/` の下に、内容が移動元の path を指す symlink を置く。(iii) 対照として、(i) と同じ bytes の blob を除外の外 (`src/x.bin`) に置く。(i)(ii) だけの fixture と、(iii) だけの fixture を別に実行する | (i)(ii) は除外の件数として報告され、`blocked_binary`・`blocked_link` にならず、止めずに commit を作る。両 blob の bytes と mode は exact head で不変。(iii) は `blocked_binary` で止まり、commit 0 |
| CANDIDATE-U-RCODEMOD-007 (移動表の読み込みと sha256、L6 §2) | (i) 移動表を codemod の commit に置き、working tree の同じ path の file だけを別の内容に書き換えて実行する。(ii) 期待する sha256 を 1 文字変えて渡す。(iii) 移動表の path を codemod の commit の tree に無い path にする。(iv) `schema_version: 2` の表を、その sha256 とともに渡す | (i) codemod の commit の tree の表が使われ、報告の移動表の sha256 は、テスト側で `git cat-file blob <codemod の commit>:<path>` の bytes から求めた sha256 と一致し、blob の oid とは一致しない。(ii)(iii)(iv) `table_invalid` で終了コード 2、走査をせず commit 0 |
| CANDIDATE-U-RCODEMOD-008 (入力の欠落、L6 §8) | (i) object database に無い 40 桁の `base_commit`。(ii) 7 桁の短縮 SHA の `base_commit`。(iii) object database に無い codemod の commit | すべて `input_missing` で終了コード 2。報告に内容の理由が無く、commit 0 |

## 3. 出現の分類

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RCODEMOD-010 (path) | 移動元の path を、文中、引用符の中、`from/child` の形、文末の `.` の直前、前後に path の文字が続く形 (`xdocs/templates/prompts`、`docs/templates/promptsx`) で書く | 境界で区切られた出現だけが `path` として置き換わる。前後に path の文字が続く形は一致しない |
| CANDIDATE-U-RCODEMOD-011 (relative、内向き) | 移動しない md と TS から、移動する file への相対 link と相対 import (拡張子の省略を含む) を書く。md には `./`・`../` で始まるものに加え、接頭辞の無い行き先 (移動しない `docs/x.md` から移動する `docs/a.md` への `[a](a.md)`、`[a](a.md#sec)`、参照定義 `[id]: a.md`、`<a href="a.md">`) を含める。対照として、`https://...`・`mailto:`・`#anchor`・`/abs.md` の行き先と、TS の接頭辞の無い specifier (`import x from "a"`) を置く | 相対の参照は移動後の相対 path に置き換わり、fragment は不変。値はテスト側で `posix.relative` から独立に求めた値と一致する。対照は bytes 不変 |
| CANDIDATE-U-RCODEMOD-012 (relative、外向き) | 移動する md と TS から、移動しない file への相対 link と相対 import を書く (参照先は移動表に無い)。md には接頭辞の無い行き先を含める (`docs/a.md` → `dev/a.md` の移動で、`docs/a.md` の `[b](b.md)` が移動しない `docs/b.md` を指す) | 移動後の位置から計算し直した相対 path に置き換わる (`[b](b.md)` は `[b](../docs/b.md)`)。置き換えないと link 切れになる fixture で、置き換え後に解決する |
| CANDIDATE-U-RCODEMOD-013 (固定の参照) | この repo の URL で ref が 40 桁の SHA、7 桁の短縮 SHA、tag の名前、`main` のもの。`raw.githubusercontent.com` の同じ 4 種。`git show <sha>:<path>` | `main` の 2 つだけが置き換わる。他はすべて `excluded_pinned` で bytes 不変、止めない |
| CANDIDATE-U-RCODEMOD-014 (他の repo) | 別の owner/repo (Pack repo を模した名前) の URL に移動元の path を含める。`github.com/<other>/<repo>/blob/main/...`、`raw.githubusercontent.com/<other>/<repo>/main/docs/templates/prompts/a.md`、同じ 2 つの形で ref が 40 桁の SHA のもの。対照として、この repo の `main` の `raw.githubusercontent.com` の URL を、owner/repo の大文字と小文字を変えて書く | 他 repo の 4 つはすべて `excluded_foreign_repo` で bytes 不変、止めない (`path` にも `ambiguous` にもならない)。対照はこの repo として扱われ、`path` として置き換わる |
| CANDIDATE-U-RCODEMOD-015 (区切りごとの参照) | `join(repoRoot, "docs", "templates", "prompts")`、`["docs", "templates", "prompts"]`、`"docs\/templates\/prompts"`、`"docs\\templates\\prompts"` | すべて `segment_split` (`ambiguous`) で止まり、commit を作らない |
| CANDIDATE-U-RCODEMOD-016 (末尾の名前) | 移動元 `docs/templates/prompts` と `docs/design/harness/L6-function-design` に対し、`templates`・`prompts` の単独の出現と、`L6-function-design` の単独の出現 (tree 図の行を含む) を置く | `templates`・`prompts` は `tail_generic` として一覧に出て止めない。`L6-function-design` は `tail_distinctive` で止まる。一般語か特徴的かの判定が報告に名前ごとに記録される |
| CANDIDATE-U-RCODEMOD-017 (一般語の本当の参照を漏らさない) | `templates` を一般語として扱う fixture に、`join(repoRoot, "docs", "templates", "prompts")` を置く | `tail_generic` に入らず、`segment_split` で止まる (一般語の規則を理由に通さない) |
| CANDIDATE-U-RCODEMOD-018 (範囲の重なり) | 1 行に、固定の URL の中の path と、同じ path の裸の出現を並べる | URL の中は `excluded_pinned`、裸の方は `path`。1 つの byte 範囲が 2 つの分類に数えられない |

## 4. 解決表と consumer の path

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RCODEMOD-020 (未解決で止まる) | `tail_distinctive` を 1 件含み、解決表に entry が無い | commit 0。報告にその出現 (file、offset、text) が出る |
| CANDIDATE-U-RCODEMOD-021 (replace) | 016 の tree 図の行を解決表で `replace` する | 置き換えが bytes で適用され、他の行は不変 |
| CANDIDATE-U-RCODEMOD-022 (stale) | 解決表の (i) `text`、(ii) `blob` が `base_commit` の bytes と食い違う。(iii) `file` が `base_commit` に無い path を指す | どれも `resolution_stale` で止まり、終了コード 3、commit 0 |
| CANDIDATE-U-RCODEMOD-023 (抜け道の禁止と不要な entry) | (i) `excluded_pinned` と `tail_generic` の出現を解決表に書く。(ii) `base_commit` の bytes とは一致するが、§5 で分類した出現の byte 範囲と完全には重ならない entry (出現の途中から始まる、または出現の無い位置) を書く | どれも `resolution_not_needed` で止まり、終了コード 3、commit 0 |
| CANDIDATE-U-RCODEMOD-024 (形式の不正、L6 §6) | (i) 解決表の entry の並びが昇順でない、重複、範囲の重なり。(ii) `action: replace` で `replacement` が無い entry。(iii) 置き場に、名前が解決表の形に合う JSON として読めない file を、入力の移動表と一致する正しい解決表とは別に置く。(iv) `schema_version: 2` で、`move_table_sha256` が入力の移動表と一致しない解決表を置く | どれも `resolution_malformed` で止まり、終了コード 3、commit 0。(iii)(iv) は、別の移動表のための file として無視されない |
| CANDIDATE-U-RCODEMOD-025 (keep) | `artifactPrefix: "docs/templates/prompts/"` の出現を `keep` にし、同じ file の `sourcePrefix` の出現は解決表に書かない | `artifactPrefix` は bytes 不変、`sourcePrefix` は置き換わる |
| CANDIDATE-U-RCODEMOD-027 (解決表は codemod の commit から読む、L6 §2・§6) | (i) 解決表を含む commit A と、同じ移動表を指す別の内容の解決表を含む commit B で、同じ `base_commit` と移動表から実行する。(ii) A で、working tree の解決表だけを書き換えて実行する。(iii) 同じ `move_table_sha256` を持つ解決表を 2 つ含む commit で実行する。(iv) 解決表を含まない commit で、`tail_distinctive` を 1 件含む fixture を実行する | (i) A と B の報告の codemod の commit が異なり、報告に解決表の path と sha256 が記録される。同じ commit A からの再実行は、別の一時 directory でも同じ tree を作る。(ii) working tree の変更は結果に影響しない (A の tree の解決表が使われる)。(iii) `resolution_ambiguous` で止まり、commit 0。(iv) 解決表は空とみなされ、未解決で止まる (commit 0) |
| CANDIDATE-U-RCODEMOD-028 (解決表の改訂の連鎖、L6 §6) | 同じ移動表に対し、(i) 凍結済みの旧版 R1 (`supersedes: null`) と、R1 の sha256 を `supersedes` に持つ新版 R2 (keep を 1 件直したもの) を両方含む commit で実行する。(ii) (i) に、R2 の sha256 を `supersedes` に持つ R3 を足す。(iii) R1 の sha256 を `supersedes` に持つ R2 と R2' を両方置く。(iv) `supersedes` が tree に無い sha256 を指す。(v) `supersedes` を持たない 2 つの解決表を置く | (i) R2 だけが選ばれ、R2 の keep が適用され、報告に R2 の path と sha256 が出る。R1 は bytes 不変で tree に残る。(ii) R3 だけが選ばれる。(iii)(v) `resolution_ambiguous` で止まり、commit 0。(iv) `resolution_supersedes_invalid` で止まり、commit 0 |
| CANDIDATE-U-RCODEMOD-029 (止める理由の並び、L6 §8) | (i) `blocked_binary`・`unresolved` (`segment_split` と `tail_distinctive` を 1 件ずつ)・`attribute_change` の 3 つの理由を、path の bytes の順と理由の表の順が逆になるように含む fixture。(ii) (i) の fixture に、移動表の sha256 の不一致を足す | (i) 3 つの理由がすべて報告され、並びは L6 §8 の表の順、その中で path の bytes と offset の昇順。`unresolved` の各出現が分類 (`segment_split`・`tail_distinctive`) を持つ。2 回の実行で報告の bytes が一致する。(ii) `table_invalid` だけが報告され、内容の理由は報告されない。終了コード 2 |
| CANDIDATE-U-RCODEMOD-026 (keep の漏れは検査で見つかる) | 025 から `keep` の entry を消して codemod を実行し、独立検査 7 を実行する | codemod は通るが、独立検査 7 (consumer に届く path の一致) が不一致の path を示して失敗する |

## 5. 書き換えの規則、決定性、exact head

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RCODEMOD-030 (1 回の走査) | 移動先の path が、別の移動の移動元の path を部分文字列に含む表 (RP §4.1 規則 5 に合格するもの) | 各出現は 1 回だけ置き換わる。置き換えた結果の中の部分文字列は再び置き換わらない |
| CANDIDATE-U-RCODEMOD-031 (最長一致) | 長さの違う 2 つの移動元が同じ位置から始まる行 (規則 5 に合格する組) | 長い移動元の移動先に置き換わる |
| CANDIDATE-U-RCODEMOD-032 (bytes の保存) | CRLF の `*.ps1`、BOM 付きの md、末尾に改行の無い file、混在する改行の file に移動元の path を書く | 一致した範囲以外の bytes が完全に一致する (改行・BOM・末尾が不変) |
| CANDIDATE-U-RCODEMOD-033 (決定性) | 同じ 3 つの入力 (`base_commit`、移動表、解決表を含む codemod の commit) で、別の一時 directory で 2 回実行する。`core.autocrlf=true` の設定でも 1 回実行する | 3 回とも tree の hash と報告の bytes が一致する。報告に時刻・絶対 path・hostname が無い |
| CANDIDATE-U-RCODEMOD-034 (working tree を使わない) | codemod の実行の前後で fixture の working tree と index を比べる | bytes 不変。exact head は `base_commit` を親に持つ 1 つの commit で、移動と書き換えを両方含む |
| CANDIDATE-U-RCODEMOD-035 (属性、L6 §9) | (i) 移動元と移動先で `base_commit` の `.gitattributes` による属性が変わる移動 (`x.ps1` → `x.md`)。(ii) `.gitattributes` が書き換えの対象になる表。(iii) (i) と同じ移動を含む fixture で、working tree の `.gitattributes` だけを、`*.md` にも `eol=crlf` を与える内容に書き換える。対照として、属性の変わらない移動 (`before.md` → `after.md`) で working tree の `.gitattributes` だけを、移動先の属性が変わる内容 (`after.md eol=crlf`) に書き換える。(iv) (iii) の対照と同じ移動 (`before.md` → `after.md`) を、作業用の repo の `$GIT_DIR/info/attributes` に `after.md eol=crlf` を書いて実行する。(v) 同じ移動を、`GIT_CONFIG_GLOBAL` で指した一時の global 設定の `core.attributesFile` に `after.md diff=foo` を書いて実行する。(vi) (iv)(v) を、ローカルの属性を何も足さない同じ fixture の実行と比べる。(vii) `.gitattributes` で属性差の無い `x.docx` → `y/x.txt` を、Windows の system `gitattributes` (`*.docx diff=astextplain`) が有効な環境で、正規実行と `checkMovedAttributes` が構成する属性 probe 子 process の環境から `GIT_ATTR_NOSYSTEM` を除く seam 変異で比べる | (i)(ii) は `attribute_change` で止まり、終了コード 3、commit 0。(iii) は working tree の `.gitattributes` を読まない: (i) と同じ移動は `attribute_change` で止まり、対照は止まらずに commit を作る。(iv)(v) は止まらずに commit を作り、(vi) で、報告の bytes と exact head の tree の oid が、ローカルの属性の無い実行と一致する。(vii) 正規実行では両 path の属性が unspecified で止まらず commit を作る。属性 probe 子 process の環境から `GIT_ATTR_NOSYSTEM` を除く seam 変異では、source は system の `diff=astextplain`、destination は unspecified となって `attribute_change` で止まり、終了コード 3、commit 0。これにより system 属性を除外する設定を probe 環境に渡さない変異を検出する |
| CANDIDATE-U-RCODEMOD-036 (tree 全体の大小文字) | 移動先が、移動表に無い既存の path と大小文字だけ違う path を作る fixture (規則 4 の検査を通る形を作れない場合は、規則 4 を迂回した注入で作る) | `case_collision` で止まり、終了コード 3、commit 0。衝突した 2 つの path が報告に出る |
| CANDIDATE-U-RCODEMOD-037 (報告) | 各分類を 1 件以上含み、止める出現が解決表で全件解かれた fixture を、author の日時を変えて 2 回実行する | 報告が 3 つの入力の識別子 (移動表は path と sha256)、そこから導いた解決表の path と sha256、分類ごとの件数、`tail_generic` と `excluded_*` の一覧、移動した数、書き換えた数、exact head の tree の oid を持ち、commit の oid を持たない。並びが path の bytes と offset の昇順。2 回の commit の oid は違うが、報告の bytes は一致する |
| CANDIDATE-U-RCODEMOD-038 (計測の共有) | 同じ入力で、#2235 の計測を書き換えなしで実行する | 計測の分類ごとの件数と一覧が、codemod の報告と一致する (走査の規則が 1 つ) |
| CANDIDATE-U-RCODEMOD-039 (終了コード、L6 §8) | (i) 成功する fixture、内容の理由で止まる fixture、入力の理由で止まる fixture を codemod の入口で実行する。(ii) 未解決の `tail_distinctive` を含む fixture を計測の入口で実行する。(iii) 走査の途中で例外を投げる変異を入れて codemod の入口で実行する | (i) 終了コードが順に 0・3・2。(ii) 計測は終了コード 0 で、報告にその出現が止める分類として出る。(iii) 終了コード 1 で、報告に止める理由が書かれない (止めたとは記録されない) |
| CANDIDATE-U-RCODEMOD-049 (有効 tree の成功、L6 §2.1) | 実 git repo の fixture で、`base_commit` `T0` の tree の blob `a.md` (移動元の path の文字列を 1 つ含む) を、別の blob `a.md'` (文字列の位置と個数が違う) に差し替えた tree `E` を作り (path の集合と mode は `T0` と同じ)、codemod の内部の入口を実 subprocess で、`--base-commit` に元の `T0`、`effectiveTree` に `E` を渡して実行する。解決表は、`a.md'` の位置の `offset` と `E` の blob の oid を持つ `keep` の entry を 1 つ持つ版でも実行する | 終了コード 0。`base_commit` の一致・実 commit・祖先の検査は元の `T0` で通る。参照の走査は `a.md'` の bytes を読み、書き換えは `a.md'` に対して行われ、返された tree (exact head の tree の oid) に `a.md'` の書き換え後の内容が入り、`T0` の `a.md` から作った tree とは違う。報告は `base_commit` = `T0` と `effective_tree` = `E` の両方を持つ。exact head の親は `T0`。解決表の entry は `E` の blob の oid で照合され、`T0` の blob の oid の entry は `resolution_stale` で止まる。独立に組み立てた期待 tree と一致する |
| CANDIDATE-U-RCODEMOD-050 (有効 tree が無いとき、L6 §2.1) | 049 と同じ fixture で、有効 tree を渡さずに実行する。033 の入力でも実行する | 049 の前の挙動と同じ。走査は `T0` の `a.md` を読み、報告に `effective_tree` の key が無く、報告の bytes は 033 の期待と同じ。回帰がない。殺す変異: 有効 tree が無いときの挙動を変える / 報告に常に `effective_tree` を出して従来の bytes が変わる |
| CANDIDATE-U-RCODEMOD-051 (人が使う入口は有効 tree を受け付けない、L6 §2.1) | 人が使う入口 (`scripts/codemod-restructure.mjs`) に、5 つの option に加えて (i) `--effective-tree <E>`、(ii) 別名の option、(iii) 環境変数で有効 tree を与える | (i)(ii) 終了コード 2、止める理由 `input_missing`、commit を作らない。(iii) 環境変数は読まれず、結果は有効 tree が無いときと同じ (050)。殺す変異: 人が開ける入口から有効 tree を渡せる / 未知の option を黙って無視する |
| CANDIDATE-U-RCODEMOD-052 (有効 tree が不正、L6 §2.1) | 内部の入口に、(a) tree でない oid (blob の oid、commit の oid、存在しない oid)、(b) `T0` に無い path を足した tree、(c) `T0` の path を消した tree、(d) mode を変えた tree、(e) 40 桁の 16 進でない値を `effectiveTree` に渡す | すべて終了コード 2、止める理由 `input_missing`、commit を作らず、working tree と index は不変。(d) の mode の違いと (b)(c) の path の集合の違いを見逃さない。どの path の blob が違ってよいか (記帳の path の一覧) は codemod が検査せず、gate が起動前に検査する (設計書保護 gate の 065・056 側)。blob の oid だけが違う tree は 049 で成功する。殺す変異: blob 以外の差を持つ有効 tree を受け入れる / tree でない oid を受け入れて走査が別の object を読む / codemod が記帳の path の一覧を持つ |

## 6. 独立した参照検査

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RCODEMOD-040 (独立性) | 独立検査の実装の import graph を調べる | 走査と書き換えの module を import しない |
| CANDIDATE-U-RCODEMOD-041 (vacuous green) | テストの glob が移動元の dir を指したまま残る fixture で、移動後の Vitest を実行する | Vitest は通るが、発見件数の不変 (検査 3) が件数の差を示して失敗する |
| CANDIDATE-U-RCODEMOD-042 (新しい link 切れ) | 走査の規則が拾わない参照 (例: `docs/*/prompts/x.md` の形の glob や、定数を経由した組み立て) を含む fixture | tree hash の比較 (#2238) は一致するが、検査 3・5・6 のどれかが失敗する。リハーサルの記録は「成功」にならない |
| CANDIDATE-U-RCODEMOD-043 (旧 path の残存と自己参照) | 移動表と本書の例示を模した文書に旧 path を置き、解決表で `keep` にする。`keep` に無い旧 path を別に 1 件置く | `keep` の出現は残存に数えない。`keep` に無い 1 件だけが残存として報告され、検査 6 が失敗する |
| CANDIDATE-U-RCODEMOD-044 (成功の定義) | RP §4.1 の 1〜4 と検査 1〜7 の各 1 つだけを失敗させた fixture を作る | どの 1 つが欠けても記録は「成功」にならない。全部が通ったときだけ「成功」 |
| CANDIDATE-U-RCODEMOD-045 (検査 4 の場所と、種類による免除の禁止、L6 §9) | doctor を注入した port で置き換える。(i) 検査 4 を実行し、port が受け取った checkout の path と、作業用の fixture の repo の `.ut-tdd/` の bytes を前後で比べる。(ii) 層番号が変わる move を含まない表で、port が exact head でだけ `test-design-naming` の error を 1 件返す。(iii) port が exact head でだけ、review 証跡の stale の error を 1 件返す | (i) port は作業用の repo と別の一時の clone の path を受け取り、作業用の repo の `.ut-tdd/` は bytes 不変。(ii)(iii) 検査 4 は失敗し、記録は「成功」にならない。error の種類で失敗を免除する設定や引数が、検査 4 の入力に存在しない。層番号が変わる move の例外は、046・047 の導出集合 D だけで決まる |
| CANDIDATE-U-RCODEMOD-046 (層番号が変わる移動の例外は導出集合 D との完全一致、L6 §9) | 層番号が変わる move (`kind: file` と `kind: dir` の両方) を含む表の fixture で、doctor port が exact head で返す `test-design-naming` の error 集合を、(i) D と同じ、(ii) D に 1 件余分、(iii) D から 1 件欠ける、(iv) D と同じだが `base_commit` から既にあった error を 1 件含む、に変える。D は表と `base_commit` の frontmatter だけから求める | (i) は検査 4 が通り、D の件数と一覧が記録に残る。(ii)(iii) は失敗する。(iv) は `base_commit` にあった error を新しい違反に数えず、通る。D の算出は error の文言の一覧を入力に持たない |
| CANDIDATE-U-RCODEMOD-047 (`test-design-naming` 以外は 0 件と、件数の不変、L6 §9) | 046 (i) の fixture で、doctor port が `pair-freeze` の参照不実在を 1 件返す。別に、test-design を子 dir へ動かして `checked` 件数が減る fixture と、振り直しの head で `test-design-naming` を 1 件返す fixture | `pair-freeze` の 1 件で検査 4 が失敗する (例外にならない)。`checked` 件数の減少を検査 3 が検出して失敗する。振り直しの head には例外が無く、1 件で失敗する |
| CANDIDATE-U-RCODEMOD-048 (本文の書き換えへの反応と digest 起因の error の非免除、L6 §9) | confirmed の設計文書の本文だけを path の書き換えで変える fixture で、検査 4 を実行する。別に、port が本文の digest 起因の error を 1 件返す fixture | 前者は新しい error を出さず検査 4 が通る (現状は本文に反応しない)。後者は失敗し、digest 起因を免除する入力が存在しない |

## 7. 検証実行の境界

- 変異の確認: 固定の参照の判定から `main` の条件を外す (013)、末尾の名前の判定を一般語でも止めるように戻す (016)、`segment_split` の検出を外す (015・017)、外向きの相対参照の計算を外す (012)、相対の参照を `./`・`../` で始まるものに限る (011・012 の接頭辞の無い行き先)、除外の判定を binary・symlink の判定の後に回す (006)、解決表を working tree から読む (027)、`supersedes` を無視して一致した解決表をすべて候補にする (028)、`excluded_foreign_repo` を `github.com` の形に限る (014 の raw の他 repo)、1 回の走査を、置き換え後の再走査に変える (030)、`--no-filters` を外す (033)、独立検査が走査の module を import する (040)、移動表を working tree から読む (007)、`git check-attr` から `--source` を外す (035 の (iii))、属性の評価を作業用の repo の git dir で行う (035 の (iv))、`core.attributesFile` を空にしない (035 の (v))、解決表の形式の検査を `move_table_sha256` の一致の後に回す (024 の (iii)(iv))、報告に commit の oid を入れる (037)、内容による停止を終了コード 1 にする (039)、検査 4 を作業用の repo で実行する (045) を 1 つずつ加え、対応する oracle が赤になることを確かめる。
- Windows の checkout での確認 (L6 §10 の 5) は、L9 のリハーサル (#2238) で実機を使って行い、本書の unit の範囲では fixture の `core.autocrlf` の設定までを扱う。
- L6 §11 のうち、層番号が変わる移動の例外と凍結済みの文書の digest は 045〜048 が持つ (Issue #2323)。設計書保護 gate は `design-protection-restructure-move.md` (#2344) と #913 が持つ。`harness.db` の再投影 (L6 §10 の 7) は運用の手順で、unit の oracle には含めず、④-1 の切り替えの記録で確かめる。
- 本書の凍結は docs のみの PR で行い、実装を含まない。Red → Green、対象回帰、typecheck、exact HEAD の CI は、実装の PR (#2235・#2237) で行う。#2235 の PR は走査に関わる 001〜008・010〜018・038 と計測の終了コード (039 の (ii)) を、#2237 の PR は残りを持つ (L6 §13 の PR の分け方)。
