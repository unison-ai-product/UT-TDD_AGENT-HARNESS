---
title: "L7 design protection retirement test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/design-protection-retirement.md
updated: 2026-12-17
---

# 設計書保護 gate の機能退役 PR テスト設計 (Issue #1084)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/design-protection-retirement.md` である。本書は、その §2 宣言、§3 削除だけ、§4 ID 集合の一致、§5 出力、§7 不変条件を検証する oracle (CANDIDATE-U-DPROT-067〜076) を定義する。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` (§設計書保護 diff gate) には索引だけを置く。草案 (pair-freeze 前) で、非著者 family の review を経て凍結する。Red のテスト (`it.fails`) は `dev/tests/design-protection-retirement.test.ts` に置き、実装 PR が `it` に戻して Green を観測する。

## 2. fixture

実 git repo (一時 dir) を使う。base commit に次を置き、head で PR の変更を再現する。

- `src/feature-x.ts` (退役対象の code)
- `dev/tests/feature-x.test.ts` (`it("U-FEATX-001: ...")` と `it("U-FEATX-002: ...")` を持つ)
- `dev/tests/other.test.ts` (`it("U-OTHER-001: ...")`、残る)
- `docs/test-design/harness/L7-featx.md` (表の行 `U-FEATX-001`・`U-FEATX-002` と `U-OTHER-001`)
- `dev/docs/design/harness/L6-function-design/featx.md` (feature-x の契約文 3 行と、残す契約文)

退役 PR の標準形 (標準 head) は、上の `src/feature-x.ts` と `dev/tests/feature-x.test.ts` を削除し、L7 の `U-FEATX-*` の行と L6 の feature-x の契約文を削除し、subject が `refactor(retire): feature-x を退役` の commit を持つ。ほかの oracle の assertion は、標準 head から 1 点だけ変えた head で行う。

## 3. Candidate oracle matrix

| ID | 入力 | 期待 | 殺す mutation |
|---|---|---|---|
| `CANDIDATE-U-DPROT-067` | 標準 head | `ok=true`、`violations=[]`、`retirement.evaluated=true`、`retirement.removedIds` が `U-FEATX-001`・`U-FEATX-002`、CLI 出力は `design-protection: PASS (retirement)` で終了 code 0 | 宣言を満たしても評価しない / removedIds を返さない / 退役でも分類を変えて `implementation` の違反を残す |
| `CANDIDATE-U-DPROT-068` | 標準 head から退役 commit の subject を `refactor: feature-x を退役` に替える (scope 無し)。さらに scope `retire` を `retirement`・`Retire` に替えた 2 通り。加えて履歴の読み取り範囲 (L6 §2) の 3 case。(a) merge commit の subject だけを `refactor(retire): feature-x を退役` にする (枝の commit の subject は宣言の形でない)。(b) 宣言の形の空 commit を merge-base より前 (base 側の履歴) に置き、その後ろに通常の空 commit を 1 つ挟んでから base を取る (宣言は merge-base の祖先にだけ在る)。範囲内の commit の subject は宣言の形でない。境界として、宣言の形の commit が merge-base 自身である場合も同じ結果とする。(c) 宣言の形の commit を範囲内に置き、その後ろに通常の空 commit を 1 つ積んで head を非 tip にする | 現状どおり BLOCK (`protected-deleted` / `protected-modified`)。`retirement` field を持たない。本体と同一の結果。(a)(b) は BLOCK (`protected-modified`)、`retirement` field を持たない。(c) は PASS (`ok=true`、`retirement.evaluated=true`) | subject の前方一致を緩める / 宣言なしで評価する / 宣言を PR 本文・label・環境変数から読む / merge commit の subject を数える / merge-base より前の subject を数える / tip の subject だけを読む |
| `CANDIDATE-U-DPROT-069` | 標準 head に、L6 featx.md へ契約文の追加行 (退役注記の形でない 1 行) を足す | BLOCK。`retirement.reasons` に `retire-added-line` (path = featx.md)。本体の違反を全件返す | 追加行を数えない / 削除行があれば追加行を見逃す / 退役注記の判定が部分一致 |
| `CANDIDATE-U-DPROT-070` | 標準 head に、featx.md の末尾へ `> 退役済み (#1084): U-FEATX-001` を足す。別に、`> 退役済み (#1084): この関数は常に true を返す。` (文末記号あり)、61 文字以上、`#` の無い形の 3 通り。加えて、設計 ID の注記を `docs/test-design/harness/L7-featx.md` に残す形 (標準 head の L7 の行削除の代わりに、`U-FEATX-001`・`U-FEATX-002` の行を `> 退役済み (#1084): U-FEATX-001` と `> 退役済み (#1084): U-FEATX-002` の 2 行に置き換える) | 1 通り目は PASS (注記だけの追加は許可。head の注記の行に残る ID は「現れない」に数えるので §4 を満たす)。後ろの 3 通りは `retire-added-line` で BLOCK。L7 に注記を残す形は PASS (head 側 `docs/test-design/` の注記の行は ID を「現れない」に数えるので §4 を満たす) | 注記を完全一致でなく部分一致にする / 文末記号・長さの制限を外す / 注記の行の ID を「現れる」に数えて L7 に注記を残す形が `retire-id-mismatch` になる (docs/test-design 側の除外を落とす) |
| `CANDIDATE-U-DPROT-071` | §2 の base を使い、2対照を個別実行する。(a) 旧のみ: `dev/tests/feature-x.test.ts` の削除だけを外す。(b) 新のみ: 標準 head 適用前に base へ同じ bytes の `dev/tests/feature-x-extra.test.ts` を追加してcommitし、2つの feature ID を持たせる。続いて標準 head を適用し、旧 standard test file の削除は維持する。補助 file は base/head で不変 | (a)(b) とも `retire-id-mismatch` のみ。detail は `U-FEATX-001`・`U-FEATX-002` が docs 側だけで消えたことを示す。head の旧のみ (a) と新のみ (b) の双方で test ID は残る。補助 file は base/head 不変なので protected change reason は増えない | docs 側の消えた ID だけで判定する / test の残存を working tree で調べて head の tree を読まない / 新 test root を走査から落とす / 旧 test root のみの既存挙動を失う |
| `CANDIDATE-U-DPROT-072` | §2 の base を使い、2対照を個別実行する。(a) 旧のみ: L7 の `U-FEATX-*` 行削除だけを外す。(b) 標準 head 適用前に base へ、同じ bytes の `dev/docs/test-design/harness/L7-featx-extra.md` を別文書として追加してcommitし、2つの feature ID を持たせる。続いて標準 head を適用し、旧 `docs/test-design/harness/L7-featx.md` から `U-FEATX-*` 行だけを削除する (`U-OTHER-001` 行は旧 file に残す)。補助 file は base/head で不変 | (a)(b) とも `retire-id-mismatch` のみ。detail は2 IDが tests 側だけで消えたことを示す。head の旧のみ (a) と新のみ (b) の双方で design ID は残る。補助 file は両 revision で不変なので protected add/rename や同一文書 alias conflict は起きない | test 側の消えた ID だけで判定する / 「vice versa」を落とす / 新 docs root を走査から落とす / 旧 test-design root のみの既存挙動を失う |
| `CANDIDATE-U-DPROT-073` | 標準 head に (a) 保護 path への新規ファイルの追加、(b) 保護対象 doc の rename、(c) `src/feature-x.ts` を保護の外へ rename する変更、のいずれか 1 つを足す | すべて BLOCK。(a) `retire-protected-added`、(b) `retire-protected-renamed`、(c) `retire-unsupported-violation` | added を許可する / rename を削除 + 追加に読み替える / 本体の違反の種類を絞らない |
| `CANDIDATE-U-DPROT-074` | 宣言 commit が無い通常の混在 PR (`src/` の変更と設計 doc の変更)。と、宣言はあるが設計 doc の変更が追加行を含む混在 PR | 前者は現状と同一の BLOCK で `retirement` field を持たない。後者は BLOCK。どちらも本体の `violations` を全件返し、`checkDesignProtection` の既存の挙動 (U-DPROT-001〜032) が無変更で保たれる | 宣言があれば何でも通す / 通常 PR で git を余計に呼ぶ |
| `CANDIDATE-U-DPROT-075` | (a) 宣言と削除はあるが oracle ID が消えない PR。旧rootの補助YAMLにあるtest IDを異なる2つのdesign文書へ重複記載する。さらに旧 `docs/test-design/harness/L7-alias.md` と、TPR-030 target `dev/docs/test-design/harness/L7-unit/L7-alias.md` を base/head 両方に同一 bytes で置く。(b) 同じ配置後 document ID の旧・新 alias の blob OIDだけを異ならせる。(c) `git grep` / `git diff -U0` / `git ls-tree -r -z` / `git cat-file blob` のいずれかが失敗する port。(d) `git log` が失敗する port | (a) `retire-no-id` で BLOCK。異なる design文書または補助YAMLに同じIDがあっても競合にせず、同一配置後documentの同一bytes aliasは1文書として扱う。(b)(c) `retire-read-failed` で BLOCK。(d) 宣言を読めないので宣言なし扱いで本体と同一のBLOCK、`retirement` fieldなし。`git grep` status 1は空。 | ID value の重複を文書 conflict と混同する / TPR mappingを使わない / 同一文書の異なるblobを先勝ちで隠す / working treeや別revisionでOIDsを補う / 読み取り失敗をPASSにする |
| `CANDIDATE-U-DPROT-076` | 標準 head に対し、`UT_TDD_ALLOW_*` を含む環境変数と PR 本文相当の入力を変えて2回 `checkDesignProtection` を実行。実行前後で `HEAD`、index、object数を比べる。さらに instrumented `GitCommandPort` で退役評価の読み取り呼び出しも記録する | 結果が同一で repo 状態不変。退役評価は `log`、`diff -U0`、`grep`、`ls-tree -r -z`、`cat-file blob` のみを使う。`ls-tree` は各 commit の tracked paths/OIDを列挙し、必要な bytes はその OID に対する `cat-file blob` だけで読む。`checkDesignProtection` 全体では従来の `rev-parse`・`merge-base`・`diff`・`log`・`grep` に退役評価用の `ls-tree -r -z` と `cat-file blob` を加えた呼出しだけ | 環境変数・本文で結果が変わる / evaluation が repoを書き込む / §6 に無い tree/blob read 操作を使う |

## 4. Gate and scope fence

- 変更は `src/github/design-protection-retirement.ts` (新規)、`src/github/design-protection.ts` の呼び出し 1 か所、`src/github/git-diff.ts` の `exitStatus` の追加だけ。`src/cli.ts` は伸ばさない。
- 実装 PR は本書の oracle に触れない (Red → Green は `it.fails` を `it` に戻すだけ)。
- 退役 PR の cross-review は、本書の 069 (追加行)・071・072 (ID 集合の一致)・073 (added / rename / 移動出し) を許可側へ変異させて、テストが赤になることを非著者 family が確かめる。

## 5. Required evidence

- Red: `node dev/scripts/run-vitest-snapshot.ts dev/tests/design-protection-retirement.test.ts` が `it.fails` で緑。
- Green: 同じ command が `it` で緑、`dev/tests/design-protection.test.ts` が無変更で緑。
- 069 (追加行の検査を外す)・071 (docs 側だけで判定)・072 (tests 側だけで判定)・073 (added を許可する) の mutation probe の結果を PR に記録する。
