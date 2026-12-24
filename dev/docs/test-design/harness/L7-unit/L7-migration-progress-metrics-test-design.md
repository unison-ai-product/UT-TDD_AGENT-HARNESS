---
title: "L7 migration progress metrics test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/migration-progress-metrics.md
status: confirmed
updated: 2026-12-11
issue: 947
owner: PM
---

# v4 移行の進み具合の 3 指標 テスト設計 (issue #947)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/migration-progress-metrics.md` である。本書は集計の純関数 `computeMigrationMetrics` と、収集 port の失敗の扱い、CLI の読み取り専用性を検証する oracle を定める。
oracle は `CANDIDATE-U-MIGMET-*` で宣言する。対応するテストを持つ code PR が main に入った後、別の docs PR で正式 ID へ昇格する。

## 2. oracle

| ID | 刺激 | 期待 |
|---|---|---|
| `CANDIDATE-U-MIGMET-001` (百分位と中央値) | 値が (a) 1 件 `[5]`、(b) 奇数 5 件 `[1,2,3,4,100]`、(c) 偶数 4 件 `[1,2,3,10]`、(d) 10 件 `[1..10]`、(e) 0 件、の集計を取る | (a) 中央値 5・p90 5。(b) 中央値 3 (平均 22 ではない)。(c) 中央値 2.5。(d) p75 = 8、p90 = 9、max = 10 (nearest-rank)。(e) すべて `null` で例外を出さない。平均を出す、補間する、並べ替えを省く実装は Red |
| `CANDIDATE-U-MIGMET-002` (run の帰属) | PR の commit 集合が `{a,b}` のとき、run を (a) headSha `a` の成功 1 件、(b) headSha `b` の failure 1 件、(c) 同じブランチ名で過去に使われた headSha `z` の failure 1 件、(d) headSha `b` の cancelled 1 件、として与える | `ci_runs` = 3 (a, b, d)、`failed_runs` = 2 (b, d)、`distinct_heads` = 2。(c) は数えない。ブランチ名で絞る実装、SHA を重複のまま数える `distinct_heads` は Red |
| `CANDIDATE-U-MIGMET-003` (欠測は 0 ではない) | 3 PR のうち 1 PR の run 取得が失敗 (`fetch_failed`) とし、残り 2 PR の `ci_runs` を 2 と 4 にする | その PR の `ci_runs` は `null`、`missing.ci_runs` に `{ reason: "fetch_failed", count: 1 }` (run 取得の失敗は `failed_runs` / `distinct_heads` でも同様に欠測)。別の指標 `flag_receipts` では同じ PR が欠測にならず、`missing.flag_receipts` は空。集計の `n` = 2、中央値 3。**指標ごとに** `n + Σ missing[指標].count` = 3 (窓内の PR 数) が `ci_runs` でも `flag_receipts` でも成り立つ。欠測理由を 1 つの全体配列へ混ぜて数える実装は Red。0 に丸めて `n` = 3・中央値 2 にする実装は Red。取得失敗の再試行が 1 回で止まり、2 回目も失敗で欠測になることも見る |
| `CANDIDATE-U-MIGMET-004` (FLAG receipt) | PR 10 の receipt を (a) FLAG 2 件 (`reviewRevision` が `r1`、`r2`)、(b) `r1` と同じ `reviewRevision` の FLAG 重複 1 件、(c) PASS 1 件、とし、PR 11 は receipt 0 件、PR 12 は別の PR 番号の FLAG のみ | PR 10 の `flag_receipts` = 2 (`r1` の重複は 1 件に数え、PASS は含まない)。PR 11 は `null` と `receipt_absent` (FLAG 0 ではない)。PR 12 の FLAG は PR 10・11 に混ざらない。`pr` の一致を見ない、重複を数える、receipt 無しを 0 と同一視する実装は Red |
| `CANDIDATE-U-MIGMET-005` (rechain) | PR の timeline に `HeadRefForcePushedEvent` 2 件と `BaseRefChangedEvent` 1 件、commit に親 2 つの `Merge branch 'main'` が 1 件と、親 2 つだが message が `Merge pull request` の commit が 1 件 | `rechain` = 4 (2 + 1 + 1)。`Merge pull request` の commit は数えない。timeline の取得失敗は `null` + `fetch_failed` (0 にしない) |
| `CANDIDATE-U-MIGMET-006` (Issue の紐付け) | (a) `closingIssuesReferences` が `#7`、本文の先頭が `#3`、(b) 参照が空で本文が `Refs #9 ... Closes #4`、(c) 本文の `#N` が PR 番号 (`pull_request` を持つ)、(d) 本文に Issue 参照なし、(e) `mergedAt < createdAt` の PR、(f) `closingIssuesReferences` が複数で、`#12` (createdAt 2026-01-02)、`#8` (createdAt 2026-01-03)、`#5` (createdAt 2026-01-02、`#12` と同時刻) を入力順 `[#8, #12, #5]` と `[#5, #12, #8]` で与える | (a) `#7` を採る (先頭の `#3` ではない)。(b) 本文の最初の `Refs|Closes|Fixes|Resolves #N` の 1 件、すなわち `#9`。(c)(d) `issue_unresolved` で `issue_to_merge_h` は `null`、件数を併記する。(e) `invalid_time` で除外して件数を併記する。(f) `#5` を採る (createdAt が最も早い 2 件のうち番号が小さい方)。入力順を入れ替えても同じ結果で、先頭要素・最大番号を採る実装は Red。自 PR 番号を紐付け先にする実装も Red |
| `CANDIDATE-U-MIGMET-007` (撤去数と移設) | 窓の差分に、(a) `L6-function-design/old.md` の D 1 件、(b) `a.md` → `b.md` の R 1 件、(c) doctor check `x-check` が削除され、同じ窓内の別 path に同名で現れる (移設)、(d) doctor check `y-check` が削除のみ、(e) CLI command `z` の追加 1 件、(f) 抽出規則が 0 件を返したファイル 1 件、(g) `src/cli.ts` から CLI command `w` の登録行が削除され (`src/cli/` 配下は無変更)、(h) `src/cli/` 配下から command `v` が削除される | `removed` = `design_topic` 1 + `doctor_check` 1 (y) + `cli_command` 2 (w, v)、`added` = `cli_command` 1 (z)、`moved` = 1 (x)。R は数えない。`extract_empty` に (f) の path が載り、撤去数には入らない。`meets_freeze_condition` = true (removed 4 >= added 1)。`src/cli.ts` だけを見落とす (または `src/cli/` だけを見る) 実装は removed が 3 になり Red。追加が 0 件の窓でも true、removed 0 かつ added 1 では false。ファイル数・行数で数える、R を撤去に数える、移設を二重に数える実装は Red |
| `CANDIDATE-U-MIGMET-008` (分割・決定性・読み取り専用) | (a) 全 path が `docs/` 配下の PR と、`src/` を含む PR を混ぜた窓、(b) 同じ snapshot と options で `computeMigrationMetrics` を 2 回呼ぶ、(c) `since > until`、(d) CLI `ut-tdd metrics migration --json` を一時 repo で実行し、実行前後の tracked ファイルと GitHub 側の書き込み呼び出しを比べる | (a) `kind` ごと (`all` / `docs` / `non_docs`) に別々の集計が出て、docs 混在の PR は `non_docs`。(b) 結果の JSON が bit 単位で一致する (現在時刻・環境変数を読まない)。(c) `invalid_window` で拒否し、部分値を返さない。(d) tracked ファイルの変更 0 件、GitHub への書き込み 0 回、対話の入力待ち無し、exit 0 (欠測があっても 0)。PR 一覧が取れないときだけ非 0 |

## 3. 前提と fixture

- 純関数の oracle は、合成した `MetricsSnapshot` だけで走らせる。ネットワーク・実 repo の receipt・実 `harness.db` は読まない。
- 収集 port の失敗 (003 の `fetch_failed`) は、port の test double が 1 回目と 2 回目の呼び出しを失敗させて作る。
- 007 の差分は、一時 git repo に commit を作って `git diff -M --name-status` を実行して得る。固定の文字列だけで済ませない (rename 検出の挙動を含めて検証する)。
- 基準値 (L6 §6) との差は参考値であり、oracle の期待値にしない。

## 4. Gate and scope fence

- 本書は oracle の宣言だけであり、Green の証跡ではない。candidate の存在を実装済みの根拠にしない。
- 指標の値で merge・doctor・CI を止める挙動は、本書の対象外である。足す場合は本書と対の設計書の改訂を要する。
- 外部監査の 3 比較 (ハーネス使用の有無の比較、修理と実装の工数比) は対象外。

## 5. Required evidence

実装 PR は、Red (003 の 0 丸め、002 のブランチ名絞り、006 の先頭 `#N` 紐付けで落ちる素朴実装) と Green の観測、biome / `tsc --noEmit` / code-size / oracle-test-trace / design-protection の結果、exact HEAD、非著者 family の closing review を残す。基準値の窓 (#865〜#948) を新式で再計算した値は、実装 PR の報告または #947 のコメントに書く。
