---
title: "L7 design protection retirement test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: PM
pair_artifact: docs/design/harness/L6-function-design/design-protection-retirement.md
updated: 2026-12-16
---

# 設計書保護 gate の機能退役 PR テスト設計 (Issue #1084)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/design-protection-retirement.md` である。本書は、その §2 宣言、§3 削除だけ、§4 ID 集合の一致、§5 出力、§7 不変条件を検証する oracle (CANDIDATE-U-DPROT-067〜076) を定義する。共有の `docs/test-design/harness/L7-unit-test-design.md` (§設計書保護 diff gate) には索引だけを置く。草案 (pair-freeze 前) で、非著者 family の review を経て凍結する。Red のテスト (`it.fails`) は `tests/design-protection-retirement.test.ts` に置き、実装 PR が `it` に戻して Green を観測する。

## 2. fixture

実 git repo (一時 dir) を使う。base commit に次を置き、head で PR の変更を再現する。

- `src/feature-x.ts` (退役対象の code)
- `tests/feature-x.test.ts` (`it("U-FEATX-001: ...")` と `it("U-FEATX-002: ...")` を持つ)
- `tests/other.test.ts` (`it("U-OTHER-001: ...")`、残る)
- `docs/test-design/harness/L7-featx.md` (表の行 `U-FEATX-001`・`U-FEATX-002` と `U-OTHER-001`)
- `docs/design/harness/L6-function-design/featx.md` (feature-x の契約文 3 行と、残す契約文)

退役 PR の標準形 (標準 head) は、上の `src/feature-x.ts` と `tests/feature-x.test.ts` を削除し、L7 の `U-FEATX-*` の行と L6 の feature-x の契約文を削除し、subject が `refactor(retire): feature-x を退役` の commit を持つ。ほかの oracle の assertion は、標準 head から 1 点だけ変えた head で行う。

## 3. Candidate oracle matrix

| ID | 入力 | 期待 | 殺す mutation |
|---|---|---|---|
| `CANDIDATE-U-DPROT-067` | 標準 head | `ok=true`、`violations=[]`、`retirement.evaluated=true`、`retirement.removedIds` が `U-FEATX-001`・`U-FEATX-002`、CLI 出力は `design-protection: PASS (retirement)` で終了 code 0 | 宣言を満たしても評価しない / removedIds を返さない / 退役でも分類を変えて `implementation` の違反を残す |
| `CANDIDATE-U-DPROT-068` | 標準 head から退役 commit の subject を `refactor: feature-x を退役` に替える (scope 無し)。さらに scope `retire` を `retirement`・`Retire` に替えた 2 通り。加えて履歴の読み取り範囲 (L6 §2) の 3 case。(a) merge commit の subject だけを `refactor(retire): feature-x を退役` にする (枝の commit の subject は宣言の形でない)。(b) 宣言の形の空 commit を merge-base より前 (base 側の履歴) に置き、その後ろに通常の空 commit を 1 つ挟んでから base を取る (宣言は merge-base の祖先にだけ在る)。範囲内の commit の subject は宣言の形でない。境界として、宣言の形の commit が merge-base 自身である場合も同じ結果とする。(c) 宣言の形の commit を範囲内に置き、その後ろに通常の空 commit を 1 つ積んで head を非 tip にする | 現状どおり BLOCK (`protected-deleted` / `protected-modified`)。`retirement` field を持たない。本体と同一の結果。(a)(b) は BLOCK (`protected-modified`)、`retirement` field を持たない。(c) は PASS (`ok=true`、`retirement.evaluated=true`) | subject の前方一致を緩める / 宣言なしで評価する / 宣言を PR 本文・label・環境変数から読む / merge commit の subject を数える / merge-base より前の subject を数える / tip の subject だけを読む |
| `CANDIDATE-U-DPROT-069` | 標準 head に、L6 featx.md へ契約文の追加行 (退役注記の形でない 1 行) を足す | BLOCK。`retirement.reasons` に `retire-added-line` (path = featx.md)。本体の違反を全件返す | 追加行を数えない / 削除行があれば追加行を見逃す / 退役注記の判定が部分一致 |
| `CANDIDATE-U-DPROT-070` | 標準 head に、featx.md の末尾へ `> 退役済み (#1084): U-FEATX-001` を足す。別に、`> 退役済み (#1084): この関数は常に true を返す。` (文末記号あり)、61 文字以上、`#` の無い形の 3 通り。加えて、設計 ID の注記を `docs/test-design/harness/L7-featx.md` に残す形 (標準 head の L7 の行削除の代わりに、`U-FEATX-001`・`U-FEATX-002` の行を `> 退役済み (#1084): U-FEATX-001` と `> 退役済み (#1084): U-FEATX-002` の 2 行に置き換える) | 1 通り目は PASS (注記だけの追加は許可。head の注記の行に残る ID は「現れない」に数えるので §4 を満たす)。後ろの 3 通りは `retire-added-line` で BLOCK。L7 に注記を残す形は PASS (head 側 `docs/test-design/` の注記の行は ID を「現れない」に数えるので §4 を満たす) | 注記を完全一致でなく部分一致にする / 文末記号・長さの制限を外す / 注記の行の ID を「現れる」に数えて L7 に注記を残す形が `retire-id-mismatch` になる (docs/test-design 側の除外を落とす) |
| `CANDIDATE-U-DPROT-071` | 標準 head から `tests/feature-x.test.ts` の削除だけを外す (test が残る) | BLOCK。`retire-id-mismatch`。detail は `U-FEATX-001`・`U-FEATX-002` が docs 側だけで消えたことを示す | docs 側の消えた ID だけで判定する / test の残存を working tree で調べて head の tree を読まない |
| `CANDIDATE-U-DPROT-072` | 標準 head から L7 の `U-FEATX-*` の行削除だけを外す (設計 ID が残る) | BLOCK。`retire-id-mismatch`。detail は 2 ID が tests 側だけで消えたことを示す | test 側の消えた ID だけで判定する / 「vice versa」を落とす |
| `CANDIDATE-U-DPROT-073` | 標準 head に (a) 保護 path への新規ファイルの追加、(b) 保護対象 doc の rename、(c) `src/feature-x.ts` を保護の外へ rename する変更、のいずれか 1 つを足す | すべて BLOCK。(a) `retire-protected-added`、(b) `retire-protected-renamed`、(c) `retire-unsupported-violation` | added を許可する / rename を削除 + 追加に読み替える / 本体の違反の種類を絞らない |
| `CANDIDATE-U-DPROT-074` | 宣言 commit が無い通常の混在 PR (`src/` の変更と設計 doc の変更)。と、宣言はあるが設計 doc の変更が追加行を含む混在 PR | 前者は現状と同一の BLOCK で `retirement` field を持たない。後者は BLOCK。どちらも本体の `violations` を全件返し、`checkDesignProtection` の既存の挙動 (U-DPROT-001〜032) が無変更で保たれる | 宣言があれば何でも通す / 通常 PR で git を余計に呼ぶ |
| `CANDIDATE-U-DPROT-075` | (a) 宣言と削除はあるが oracle ID が消えない (docs の契約文の削除だけ) PR、(b) `git grep` / `git diff -U0` のどれかが失敗する port、(c) `git log` が失敗する port | (a) `retire-no-id` で BLOCK。(b) `retire-read-failed` で BLOCK (PASS に倒さない)。(c) 宣言を読めないので宣言なし扱いで、本体と同一の BLOCK、`retirement` field なし (L6 §2)。`git grep` の status 1 (一致なし) は失敗でなく空として扱う | 空集合同士を一致とみなす / 読み取りの失敗を PASS にする / status 1 を失敗にして標準 head が通らない |
| `CANDIDATE-U-DPROT-076` | 標準 head に対し、`UT_TDD_ALLOW_*` を含む環境変数と PR 本文相当の入力を変えて 2 回、`checkDesignProtection` を実行。実行の前後で `HEAD`、index、object 数を比べる | 結果が同一で、repo の状態が変わらない (読み取り専用)。`checkDesignProtection` 全体で使った git の引数は `rev-parse`・`merge-base`・`diff`・`log`・`grep` だけ | 環境変数・本文で結果が変わる / 評価が repo を書く |

## 4. Gate and scope fence

- 変更は `src/github/design-protection-retirement.ts` (新規)、`src/github/design-protection.ts` の呼び出し 1 か所、`src/github/git-diff.ts` の `exitStatus` の追加だけ。`src/cli.ts` は伸ばさない。
- 実装 PR は本書の oracle に触れない (Red → Green は `it.fails` を `it` に戻すだけ)。
- 退役 PR の cross-review は、本書の 069 (追加行)・071・072 (ID 集合の一致)・073 (added / rename / 移動出し) を許可側へ変異させて、テストが赤になることを非著者 family が確かめる。

## 5. Required evidence

- Red: `node scripts/run-vitest-snapshot.ts tests/design-protection-retirement.test.ts` が `it.fails` で緑。
- Green: 同じ command が `it` で緑、`tests/design-protection.test.ts` が無変更で緑。
- 069 (追加行の検査を外す)・071 (docs 側だけで判定)・072 (tests 側だけで判定)・073 (added を許可する) の mutation probe の結果を PR に記録する。
