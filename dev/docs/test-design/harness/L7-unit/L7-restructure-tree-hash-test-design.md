---
title: "L7 期待 tree の再生成と tree hash の比較のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/restructure-tree-hash-verification.md
status: confirmed
updated: 2026-12-09
issue: 2238
---

# 期待 tree の再生成と tree hash の比較のテスト設計 (Issue #2238)

状態: candidate。実装済み・Green・confirmed oracle とは扱わない。候補番号の昇格は契約の freeze 後の実装で行う。

改訂履歴: 2026-12-07 初版 (草案)。対の L6 の初版と同時に置く。理由は L6 の改訂履歴と同じ (PO 決定 C'、工程 ④ の凍結の入口条件)。2026-12-09 L6 §4.1 (gate の有効 tree への追従、PR #2466 の後続) の oracle として §4.1 に CANDIDATE-U-RTREEHASH-050〜059 を追加。既存の 001〜049 は変更しない。2026-12-09 (二次) #2469 の正式 review (r1、FLAG) と実装 lane の早期確認への是正として、050・053・054・056・057・058・059 を改め、060・061 を追加した。`B` ≠ `T0` と、検証される exact head `H`・比較用 commit `C` の取り違えを落とす変異、信頼根 (同じ `T0` の別枝)、`trusted_base` なしの失敗の優先順位、事前検査と事後検査の分離を oracle にした。2026-12-16 Control c7758145975 に基づき、L6 の注入済 gate port 契約に 040・044・051 を同期し、成功 fixture に有効 `B` を渡す。2026-12-16 #2684 r1 FLAG を受け、051 の port 未注入・B ありを拒否する負例と、057 の port 戻り `trustedBase` / `t0Commit` 不一致を同期した。2026-12-16 #2716 r1 FLAG を受け、050 の tree/object/CRLF 観測を port 呼出し中に行い、検証後の checkout 破棄と sidecar 負例を追加した。

対になる設計文書は `dev/docs/design/harness/L6-function-design/restructure-tree-hash-verification.md` (§2 入力、§3 tree の定義と算出、§4 再生成の手順、§5 決定性、§6 失敗と不一致の見せ方、§7 一致の主張の範囲、§8 記録)。移動表の検証の規則 (RP §4.1 規則 1〜7) は `L10-repository-placement-test-design.md` の CANDIDATE-PLACE-012 が、codemod の走査・書き換え・独立した参照検査は `L7-restructure-codemod-test-design.md` が持ち、本書では繰り返さない。

## 1. fixture とテストレベル

- fixture は一時 directory に作る小さな git repo とし、`base_commit`、codemod の commit、exact head をその中で作る。実 repo の `main` と `.ut-tdd/harness.db` を対象にしない。
- codemod 本体は、`L7-restructure-codemod-test-design.md` の oracle で検証する。本書の unit では、codemod を「入力から期待 tree を返す部品」として使うか、固定の tree を返す stub に置き換える。stub を使う case は、その旨を oracle に書く。
- 期待値 (tree の SHA、分類、件数) は、テスト側で fixture の内容から独立に組み立てる (`git hash-object` と `git mktree` で期待 tree を作る)。比較の関数から期待値を作らない。
- 各 oracle は、他の入力を正しく保った単独の変異で検証する。
- 決定性の case は、同じ入力を 2 回、別の一時 directory で実行して bytes を比べる。
- working tree と index を使わないことは、実行の前後で fixture の working tree と index の bytes が変わらないことで観測する。

## 2. 入力と前提の検査 (L6 §2)

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RTREEHASH-001 (object の欠落) | `base_commit`、codemod の commit、exact head のどれか 1 つを、object database から欠いた clone を作って実行する | `input_missing` で exit 2。tree を作らず、どの入力が欠けたかが出る |
| CANDIDATE-U-RTREEHASH-002 (exact head の指定) | exact head に branch 名、`HEAD`、`HEAD~1`、短縮 SHA を渡す | すべて `input_missing` で exit 2 (40 桁の SHA だけを受ける)。40 桁の SHA は通る |
| CANDIDATE-U-RTREEHASH-003 (祖先の関係) | `base_commit` を exact head の祖先でない commit にする | `base_not_ancestor_of_head` で exit 2 |
| CANDIDATE-U-RTREEHASH-004 (object format) | `git init --object-format=sha256` の repo で実行する (git が対応しない環境では skip を記録し、成功と数えない) | `object_format_unsupported` で exit 2 |
| CANDIDATE-U-RTREEHASH-005 (移動表の不合格) | 規則 1〜7 のどれか 1 つだけを外した表 | `table_invalid` で exit 2。外れた規則の番号が出る。期待 tree を作らない |
| CANDIDATE-U-RTREEHASH-006 (codemod が止まる) | codemod 契約の `blocked_binary` と `resolution_stale` で止まる fixture | `codemod_stopped` で exit 4。codemod の分類がそのまま出る。期待 tree を作らず、比較に進まない |

## 3. tree hash の算出 (L6 §3)

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RTREEHASH-010 (一致) | 期待どおりに作った exact head | exit 0。`expected_tree` と `actual_tree` が一致し、どちらもテスト側で `git mktree` から組み立てた SHA と一致する |
| CANDIDATE-U-RTREEHASH-011 (追跡されない物) | fixture の working tree に、追跡されない file、ignore 対象、`.ut-tdd/` の実行状態、`node_modules`、`.claude/worktrees/x/` を置く。exact head は変えない | 一致のまま。追跡されない物は結果に影響しない |
| CANDIDATE-U-RTREEHASH-012 (追跡された除外領域) | 書き換えから除かれた領域 (codemod 契約 §4 の `docs/archive/`、`.ut-tdd/audit/` の追跡された file) を、exact head だけで 1 byte 変える | `tree_mismatch` で exit 1。その file が `outside_codemod_scope` として出る (除外領域は「対象外」ではなく「不変を確かめる」側) |
| CANDIDATE-U-RTREEHASH-013 (追跡された生成物) | 追跡された derived の file を、exact head だけで再生成した内容に変える | `tree_mismatch` で exit 1。許可リストで通らない |
| CANDIDATE-U-RTREEHASH-014 (表と解決表は tree に入らない) | (i) exact head の tree に移動表の file を足す。(ii) 解決表を足す。(iii) 足さない対照 | (i)(ii) は `outside_codemod_scope` で不一致。(iii) は一致 |
| CANDIDATE-U-RTREEHASH-015 (index と working tree を使わない) | 検証の実行の前後で、fixture の `.git/index` と working tree を比べる。検証中、repo の index を `git add` 済みの不整合な状態にしておく | 前後で bytes 不変。repo の index の状態が結果に影響しない。一時 index は repo の `.git/index` の外にあり、実行後に残らない |
| CANDIDATE-U-RTREEHASH-016 (改行の設定) | `core.autocrlf=true`、`false`、`input` と、`*.ps1` が CRLF の fixture で、同じ入力を実行する | 3 つとも期待 tree の SHA が同じ。CRLF の `*.ps1` の blob の bytes が `base_commit` と同じ |
| CANDIDATE-U-RTREEHASH-017 (`git add` の経路の混入を検出) | 期待 tree を `git add` 経由 (`.gitattributes` の変換を受ける) で作るように実装を変異させる | 016 の fixture で期待 tree が変わり、016 が失敗する (変異が検出される) |
| CANDIDATE-U-RTREEHASH-018 (mode) | `100755` の file を含む移動と、symlink (`120000`)、gitlink (`160000`) を含む fixture (symlink は移動元の path を指さないもの) | 期待 tree の mode は `base_commit` と同じ。`core.fileMode=false` の設定でも同じ SHA |
| CANDIDATE-U-RTREEHASH-019 (大小文字を区別しない file system) | 大小文字を区別しない file system の環境 (Windows) で、大小文字だけ違う path を含む fixture を実行する (規則 4 を迂回した注入) | tree 全体の検査 (codemod 契約 §9) で止まり、比較に進まない。tree を作って比べない |

## 4. 再生成の手順と決定性 (L6 §4・§5)

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RTREEHASH-020 (clean checkout) | 検証の実行中の checkout を調べる | exact head を作った実行の checkout とは別の directory。`C:\dev\` の下 (テストでは一時 directory) にあり、実行後に削除されている |
| CANDIDATE-U-RTREEHASH-021 (checkout が汚れている) | 手順 7 の前 (§4.1 の事前検査を含む。055 を参照) に、checkout に追跡されない file を 1 つ置く (または codemod が working tree を書く変異を入れる)。集約の入力では、環境の証跡の 1 つを `status_porcelain_empty: false` にする | どちらも `checkout_dirty` で exit 2。`success` にならない |
| CANDIDATE-U-RTREEHASH-022 (再実行の差分 0) | 同じ入力 (`base_commit`、移動表、codemod の commit。`B` を渡す実行は `B` も) で、別の一時 directory で 2 回、期待 tree を作る | 2 回の期待 tree の SHA が一致し、`rerun_diff` が 0。2 回の `result` 文書の正規 JSON が bytes で一致し、`result_sha256` が同じ |
| CANDIDATE-U-RTREEHASH-023 (非決定の検出) | 2 回目の実行だけ、書き換えの順序または 1 つの blob を変える変異を入れる | `nondeterministic` で exit 3。`rerun_diff` が 1 |
| CANDIDATE-U-RTREEHASH-024 (環境の間の不一致) | 集約の入力 (環境ごとの実行出力 = `result` 文書と環境の証跡) の 2 つのうち、片方の `result` の `expected_tree` を変える。対照として、2 つの環境の証跡 (`os`・`git`・`node`・`autocrlf`) だけが違い `result` が同じ入力 | 前者は `nondeterministic` で exit 3。環境ごとの `result_sha256` が出る。後者は一致 (環境の証跡の違いは比べない) |
| CANDIDATE-U-RTREEHASH-025 (1 環境だけ) | 集約の入力が 1 つの環境だけ | `verdict` は `partial`。`success` にならない |
| CANDIDATE-U-RTREEHASH-026 (値の置き場) | 絶対 path、hostname、時刻、一時 directory の名前、codemod が作った commit の SHA が、`result` 文書と環境の証跡に含まれるかを grep する。`result` に `os`・`git`・`node`・`autocrlf`・`status_porcelain_empty` の key があるかも調べる | どれも含まれない。`os`・`git`・`node`・`autocrlf`・`status_porcelain_empty` は `environments` の entry にだけある。別の一時 directory の 2 回の `result` が bytes で一致する |
| CANDIDATE-U-RTREEHASH-027 (commit の SHA を比べない) | 同じ tree で、author・日時・commit message の違う 2 つの exact head | どちらも一致 (exit 0) |
| CANDIDATE-U-RTREEHASH-028 (列挙の順序) | `LC_ALL` を変え、path の並びが locale で変わる名前 (大文字と小文字、非 ASCII) を含む fixture を実行する | 期待 tree の SHA と報告の並びが変わらない (path の bytes の昇順) |

## 4.1 有効 tree への追従 (L6 §4.1)

fixture は、`T0` の後に `B` で記帳の path 3 つ (RP の L4 文書、`design-protection-restructure-move.md`、`design-protection.ts`) の blob だけが変わった小さな repo とする。したがって `B` ≠ `T0` であり、検証される exact head `H` の親は `B` (`T0` ではない)。codemod が内部で作る比較用 commit `C` は親が `T0` で、`H` とは別の object である。検証器へ注入する `trustedExpectedTree` port は composition adapter から既存 `buildTrustedRestructureExpectedTree` に委譲し、独立した期待値の確認ではテスト側から gate helper を直接呼ぶ。verifier の module に gate 実装を複製しない。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RTREEHASH-050 (gate と同じ `TE`、隔離転送、sidecar 範囲) | 正例では `trusted_base` を渡し、bookkeeping sidecar を含まない exact head を検証する。gate port の呼出し中に検証器 checkout から `TE` と `T0'` を読めること、checkout の status が clean であること、受信した pack の object 集合が `git rev-list --objects TE T0' ^B` と完全一致することを記録する。`TE` と `T0'` が pack に実在し、`TE` または `T0'` から到達不能な object と `B` から到達可能な object を含まないことも調べる。`.gitattributes` が PS1 に CRLF を指定し、検証器 checkout の `core.autocrlf=true` で作業 bytes が CRLF になる fixture を使い、blob oid を `B` の元 blob と比べる。port が戻った後に検証器 checkout を読むことは禁止し、削除済みであることを確認する。呼出元 repo は前後で object set・refs・index・status が不変。sidecar 負例では移動表または手修正表が exact head に残る | 正例は tree 全体が一致 (`match: true`) し、`expected_tree` が直接計算した gate の `TE`、`effective_tree` が `T0'` と一致する。正例の `result.inputs` は `base_commit` (`T0`)、`trusted_base` (`B`)、`exact_head` (`H`) を別々に持ち、`C` の SHA を持たない。`B` ≠ `T0`、`H` の親 = `B`、`C` の親 = `T0`。隔離 checkout は port 呼出し中に `TE`/`T0'` を読み出せ、CRLF 作業 bytes に対して blob oid は `B` の元 blob と一致する。送信 pack 集合は `rev-list` の完全な到達可能集合に一致し、空 pack、欠落 tree、`TE`/`T0'` から到達不能な object、または `B` から到達可能な object の送信は通らない。port の復帰後 checkout は存在しない。source repo の観測値は不変。sidecar 負例は `tree_mismatch` で exit 1、sidecar ごとに `outside_codemod_scope`。変異 (a) `B` の tree を論理 base として期待 tree を作る、(b) `base_commit` に `B` を渡す、(c) `C` の SHA を記録または比較、(d) 期待 tree の object を verifier checkout に渡さない、(e) pack に必要 object を含めないまたは無関係 object を加える、(f) checkout を削除前に観測しない、(g) sidecar を正例の codemod scope として許可する、はいずれもこの oracle の tree / object / lifecycle / sidecar 検査で失敗する |
| CANDIDATE-U-RTREEHASH-051 (入口は 1 つ) | (i) 検証器へ注入した gate port の呼出回数を数える。(ii) 検証器の module に、記帳の path の選定・`T0'` の tree の書き込み・port への `effectiveTree` の受け渡しを自前で書く変異を入れる。(iii) 人が使う入口に `effectiveTree` の oid を渡す。(iv) `trusted_base` ありで `trustedExpectedTree` port を注入しない。 | 1 generation あたり 1 回。`computeExpectedTree` は 1 回、`runVerification` は独立した first/rerun で各 1 回・合計 2 回。(ii) 050 の gate値照合とこの回数・検証器 module が tree object を書かないことの検査が失敗し、変異を検出。(iii) `input_missing` で exit 2。(iv) `input_missing` で exit 2、gate port/codemod は 0 回、`expected_tree` を記録しない (legacy 経路へ fallback しない) |
| CANDIDATE-U-RTREEHASH-052 (記帳でない path の重ね合わせ) | (i) 重ねる要求に記帳の path でない path を 1 つ足す。(ii) 記帳の path の 1 つを `B` で削除する、別 mode にする、rename にする。(iii) 対照: 記帳でない path が `T0` と `B` で違うが要求に含めない | (i)(ii) は `bookkeeping_invalid` で exit 2。codemod を 1 回も起動せず、期待 tree を作らない。(iii) は止めず、その path は `T0` の blob のまま `TE` に入り、`overlaid_paths` に載らない |
| CANDIDATE-U-RTREEHASH-053 (digest の不一致) | (i) 入力の移動表の sha256 を 1 文字変える。(ii) `B` の tree の表の blob の bytes を変える。(iii) 解決表の sha256 が報告の値と違う入口の stub | すべて `digest_mismatch` で exit 2。(i)(ii) は事前検査で、入口を 1 回も呼ばず、期待 tree を作らない。(iii) は事後検査で、報告を見て初めて分かるので、入口は 1 回呼ばれ `TE` は作られているが、比較に進まず、記録に `expected_tree` と `match` が入らず、`verdict` は `success` にならない |
| CANDIDATE-U-RTREEHASH-054 (base と信頼根の不一致) | (i) 表の `base_commit` を入力の `T0` と違う値にする。(ii) `T0` が `B` の祖先でない。(iii) `B` が commit でない、または 40 桁でない。(iv) codemod の commit が `B` と違う。(v) `B` を、同じ `T0` から分かれた別の枝の commit にする。40 桁・commit 型・`T0` の子孫・codemod の commit = `B` をすべて満たし、記帳の path の blob も持つが、`refs/remotes/origin/main` の祖先でも等しくもない。(vi) 対照: `B` が `origin/main` の tip ではないが祖先である commit | (i) は `table_invalid`、(ii)〜(v) は `trusted_base_invalid`。どれも exit 2 で、期待 tree を作らず、その `B` の tree から gate の module を読み込まない (読み込みの回数 0)。1 つずつ単独で外した case で、他は正しい。(vi) は通る。(v) が通る変異 (形式の検査だけで信頼する) は、本 oracle の失敗で検出される |
| CANDIDATE-U-RTREEHASH-055 (checkout が汚れている) | (i) 手順 4 の前に、clean checkout に追跡されない file を 1 つ置く。(ii) 追跡された file の変更を 1 つ足す。(iii) 対照: 汚れの無い checkout | (i)(ii) は `checkout_dirty` で exit 2。期待 tree を作らない。(iii) は進む |
| CANDIDATE-U-RTREEHASH-056 (`TE` と head の不一致) | exact head を、(i) 重ね合わせ無し (`T0` のまま) の tree から作る。(ii) 記帳の path の blob を `B` と違う bytes にして作る。(iii) 対照: 重ね合わせを入れた期待どおりの head。親は `B` (`T0` ではない)。(iv) 対照: (iii) と同じ tree で、親が `T0` の head | (i)(ii) は `tree_mismatch` で exit 1。`expected_tree` は gate の `TE` で、不一致の分類は L6 §6 のとおり。(iii)(iv) は exit 0 (`H` の親は検査しない。tree だけで比べる)。`H` の親が `T0` であることを要求する変異は (iii) が失敗して検出され、`C` の SHA や親を `H` と比べる変異も (iii)(iv) が失敗して検出される |
| CANDIDATE-U-RTREEHASH-057 (事後条件) | 入口の stub が、(i) 報告の `effective_tree` を検証器が受け取った有効 tree の oid と違う値で返す。(ii) 報告の `base_commit` を `T0` 以外にする。(iii) 返した比較用 commit `C` の親を `T0` 以外にする、または `C` の tree を `TE` と違う値にする。(iv) `trustedBase` を要求値以外にする。(v) `t0Commit` を `T0` 以外にする | (i)〜(v) は `effective_tree_mismatch` で exit 2。比較に進まず、`expected_tree`・`match` を記録しない |
| CANDIDATE-U-RTREEHASH-058 (記録と再現) | `trusted_base` ありの記録を、`B` を含む同じ入力で別の一時 directory に 2 回、可能なら 2 環境で作る (固定した入力に `B` を含める)。`trusted_base` なしの記録と bytes を比べる | `result.inputs` に `base_commit` (`T0`)、`trusted_base` (`B`)、`effective_tree`、`overlaid_paths`、移動表の sha256 があり、`expected_tree` が `TE` である。`result_sha256` は 2 回・2 環境で一致する。`trusted_base` なしの記録は 3 つの追加 key を持たない (互換は 061) |
| CANDIDATE-U-RTREEHASH-059 (`trusted_base` なしは成功にしない) | `trusted_base` を渡さず、他の条件 (tree の一致、独立した参照検査 1〜7、2 環境、再実行の差分 0) がすべて通る fixture | `verdict` は `partial`。`success` にならない。`trusted_base` を渡した同じ fixture は `success`。失敗の条件を持つ入力は 060 |
| CANDIDATE-U-RTREEHASH-060 (`trusted_base` なしの組合せ、失敗が優先) | `trusted_base` を渡さない実行で、(i) tree が不一致 (他の条件はすべて通る)。(ii) tree は一致し、独立した参照検査の 1 つが `fail`。(iii) tree は一致し、他の条件がすべて通る。(iv) 対照: (i) と同じ入力に `trusted_base` を渡す | (i) は `failure` (exit 1、`tree_mismatch`)。(ii) は `failure`。(iii) は `partial`。(iv) は `failure` で、(i) と同じ。`trusted_base` が無いことを理由に失敗を `partial` に下げる変異 (無条件の `partial`) は (i)(ii) が失敗して検出される |
| CANDIDATE-U-RTREEHASH-061 (互換の範囲は `result`) | 従来 (§4.1 の追加の前) の仕様で `success` になる入力 (tree の一致、独立した参照検査 1〜7 が `pass`、2 環境) を、`trusted_base` を渡さずに実行する | `result` 文書の key の集合・構造・bytes と `result_sha256` は従来と同じ。`verdict` だけが `partial` になる (従来の `success` の bytes は再現しない)。追加の key 3 つを出す変異は `result_sha256` の比較で検出される |

## 5. 不一致の見せ方 (L6 §6)

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RTREEHASH-030 (手書きの追加) | exact head に、移動表にも書き換えにも無い file を 1 つ足す | `tree_mismatch` で exit 1。その file が `outside_codemod_scope` で 1 件だけ出る (期待側の mode と blob は無し) |
| CANDIDATE-U-RTREEHASH-031 (手書きの削除と変更) | exact head で、移動も書き換えもされない file を、1 つ削除し、別の 1 つを変更する | 2 件とも `outside_codemod_scope` |
| CANDIDATE-U-RTREEHASH-032 (書き換えの file の内容) | 書き換えた file の blob を、exact head だけで 1 行直す | `rewrite_content_mismatch`。unified diff が添えられ、`eol_only` は付かない |
| CANDIDATE-U-RTREEHASH-033 (改行だけの差) | 書き換えた file の blob を、exact head だけで CRLF に変える | `rewrite_content_mismatch` に `eol_only: true` が付く |
| CANDIDATE-U-RTREEHASH-034 (移動先を別の path にする) | exact head で、移動先の blob を、期待した path ではなく移動表に無い別の path に置く (blob は同じ) | `move_mismatch` が 2 件: 期待した移動先 (`role: missing_destination`、規則 4a) と、別の path (`role: unexpected_destination`、規則 4c、(mode, blob SHA) が対になる)。`outside_codemod_scope` は 0 件。件数は分類ごとに集計される |
| CANDIDATE-U-RTREEHASH-035 (mode だけ) | exact head で `100755` の file を `100644` にする | `mode_only` の 1 件。blob の SHA が同じことが出る |
| CANDIDATE-U-RTREEHASH-036 (種類の変化) | exact head で、file を symlink に変える | `type_change` の 1 件 |
| CANDIDATE-U-RTREEHASH-037 (並びと全件) | 70 件の差分を持つ fixture | 記録の `entries` は 70 件すべてで path の bytes の昇順。stderr は先頭の 50 件と件数。分類ごとの `counts` の合計が 70 |
| CANDIDATE-U-RTREEHASH-038 (原因の切り分け) | 030・032・034 をそれぞれ単独で作った 3 つの fixture | 分類の集計が、手書きの変更・codemod または解決表・移動表の候補を示す (報告が、1 つに決めつけず分類の件数を併記する) |
| CANDIDATE-U-RTREEHASH-039 (許可リストが無い) | 不一致の path を、設定・解決表・環境変数のどれで指定しても、一致にならない | どの経路でも `tree_mismatch` のまま |
| CANDIDATE-U-RTREEHASH-046 (移動しただけの file の内容変更、L6 §6 の規則 3b) | 移動するが書き換えられない file (R に入らない) の blob を、exact head だけで 1 行直す。移動先の path・mode・種類は期待どおり | `moved_content_mismatch` の 1 件。`outside_codemod_scope` にも `move_mismatch` にもならない。unified diff が添えられ、`eol_only` は付かない |
| CANDIDATE-U-RTREEHASH-047 (全域性と環境 tuple の順序) | 規則 1〜4e のそれぞれを 1 つずつ含む fixture と、複数の変異を重ねた fixture (移動先の変更と中身の変更、mode と中身の同時変更、同じ blob の file が複数ある移動)。記録 fixture は異なる `git` / `node` / `autocrlf` を持つ同じ `os` の有効な環境証跡を含め、さらに決定的比較の pair 2 組を含める。(a) `os`・`git`・`autocrlf`・`result_sha256`・`status_porcelain_empty` が同一で `node` だけが異なる対。(b) `os`・`git`・`node`・`result_sha256`・`status_porcelain_empty` が同一で `autocrlf` だけが異なる対。すべての証跡で `status_porcelain_empty` は `true`、各 pair の `result_sha256` は同一とし、各 pair を両方の入力順で集約する | `diff-tree` の全 entry が、ちょうど 1 つの分類になる。分類ごとの件数の合計が entry の総数と一致し、未分類が 0 件。規則 3 で mode も違う entry には `mode_also_differs: true` が付く。同じ入力を 2 回実行して分類が同じ。環境証跡は全 tuple `(os, git, node, autocrlf, result_sha256, status_porcelain_empty)` で UTF-8 bytewise lexicographic 順となり、`os` が先頭比較項目である。同じ `os` の entry も全 tuple により決まり、boolean は `false` が `true` より先となる。上記 pair それぞれで入力順を逆にしても、記録の正規 JSON bytes が一致する |
| CANDIDATE-U-RTREEHASH-048 (移動先の変更と中身の変更の同時) | exact head で、移動先を別の path にし、かつその blob も変える (期待側の blob と一致しない) | 期待した移動先は `move_mismatch` (`missing_destination`)。別の path は (mode, blob SHA) が対にならないので `outside_codemod_scope` (規則 4d)。規則の優先順位のとおりに分類され、どの entry も落ちない |
| CANDIDATE-U-RTREEHASH-049 (移動元が残る) | exact head で、移動元の path にも file を残す (移動先にもある) | 移動元の path は `move_mismatch` (`role: source_remains`、規則 4b) |

## 6. 一致の主張の範囲と記録 (L6 §7・§8)

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RTREEHASH-040 (一致だけでは成功にしない) | 有効な `trusted_base` (`B`) と注入 gate port を使い、gate の `TE` と exact-head tree は一致する 3 例: (i) independent checks/RP checks/environment evidence はすべて成功、(ii) 独立した参照検査の 1 つが `fail`、(iii) 1 つが `fail` で別の 1 つが `not_run`。対照は `fail` が無く 1 つ以上 `not_run` | (i) は `success`、(ii)(iii) は `failure`。`fail` が無く `not_run` が 1 つ以上なら `partial`。未完了の検査があっても失敗が `partial` に弱められない |
| CANDIDATE-U-RTREEHASH-041 (走査の漏れ) | codemod の走査が拾わない参照 (`L7-restructure-codemod-test-design.md` の 042 と同じ fixture) を含む | tree hash は一致し、参照検査 3・5・6 のどれかが失敗し、`verdict` は `failure`。「成功」と記録されない |
| CANDIDATE-U-RTREEHASH-042 (成功の定義) | RP §4.1 の 1〜4、独立した参照検査 1〜7、2 環境の一致、再実行の差分 0、`status_porcelain_empty` の各 1 つだけを失敗または欠落させた fixture | どの 1 つが欠けても `success` にならない。全部が通ったときだけ `success` |
| CANDIDATE-U-RTREEHASH-043 (記録の形) | 記録を生成し、スキーマで検証する | 最上位の key が L6 §8 の形 (`schema_version`・`kind`・`result`・`result_sha256`・`environments`・`independent_checks`・`verdict`) と一致し、余分な key が無く、key は辞書順、LF、末尾の改行 1 つ。`kind` は `tree_hash_verification`。`result_sha256` は `result` の正規 JSON の sha256 と一致する |
| CANDIDATE-U-RTREEHASH-044 (記録が tree に入らない) | 有効な `trusted_base` (`B`) と exact head `H` を固定する。記録 file を `H` の後続 commit に置いた後も、同じ `B` と同じ `H` を指定して注入 gate port で検証する | 記録 file は期待 tree `TE` にも exact head `H` の tree にも入らない (置き場が codemod の除外領域で、`H` の tree に含まれない)。`expected_tree`・`actual_tree`・`match` は記録の descendant commit の追加前後で同じ。`result.inputs.exact_head` は固定した `H`。各独立生成ごとに gate port は 1 回呼ばれる |
| CANDIDATE-U-RTREEHASH-045 (入力の識別子) | 記録の `result.inputs` | `base_commit`、移動表の path と sha256、解決表の path と sha256 (codemod の commit の tree から導いた値)、codemod の commit、exact head、object format が全部ある。どれかが欠けると記録を作らずに失敗する |

## 7. 検証実行の境界

- 変異の確認: 比較に commit の SHA を使う (027)、path の許可リストを足す (012・039)、期待 tree を `git add` の経路で作る (016・017)、一時 index でなく repo の index を使う (015)、作業 tree を読む (011)、mode を `core.fileMode` から読む (018)、並びを file system の列挙順にする (028)、`eol_only` の判定を外す (033)、分類の規則 3b・4c を落として `outside_codemod_scope` に寄せる (046・034)、`result` に環境の値を入れる (026)、一致だけで `success` にする (040)。それぞれ対応する oracle が失敗すること。
- 実機のリハーサル (Windows と Linux の 2 環境、実 repo の `base_commit`、凍結した表) は、本書の unit の範囲外とする。結果は L6 §8 の記録と Issue #2196 のコメントで残し、`L10-repository-placement-test-design.md` の CANDIDATE-PLACE-013 の実行として扱う。
- Red → Green、対象回帰、typecheck、exact HEAD の CI、非著者 family の closing review は未実施。本書は docs のみの PR であり、実装を含まない。
