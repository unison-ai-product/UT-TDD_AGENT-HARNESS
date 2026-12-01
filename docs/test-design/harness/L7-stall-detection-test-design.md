---
title: "L7 stall detection test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/stall-detection.md
parent_doc: docs/design/harness/L6-function-design/stall-detection.md
status: confirmed
updated: 2026-11-30
issue: 2073
---

# 滞留の検出 テスト設計 (issue #2073、UTV4-AC-099)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/stall-detection.md` (未実装の目標契約)。本書はその §4 種別としきい値、§5 重なり、§6 印、§7 出力、§8 古い結果を検証する oracle を定義する。共有の `L7-unit-test-design.md` には索引行を足さない。

候補 ID `CANDIDATE-U-STALL-001`〜`021` を宣言する。oracle ファミリ ID `U-STALL` は `git grep U-STALL` で未使用を確認済み (2026-11-30、`61ccf501a`)。正式 ID への昇格は #2042 の L7 §1 と同じ三段階 (昇格 PR で 1:1)。

## 2. fixture の共通の約束

- すべて `detectStalls(input, nowMs)` に値を直接渡す純粋関数の入力で作る。ファイルも `gh` も使わない。
- `now` = `2026-11-30T12:00:00.000Z` で固定する。「T-61m」は `now` の 61 分前 (`10:59:00Z`)、「T-59m59s」は `11:00:01Z`。
- PR #301 の既定: OPEN、非 draft、`headSha = H1`、author family `claude`、ラベルなし、comments なし。fixture ごとに 1 か所だけ変える。
- 1 行は mutation を 1 本だけ殺す。

## 3. AC-099 との対応

| AC-099 | 内容 | oracle |
| --- | --- | --- |
| (a) | review 依頼がしきい値を過ぎる | 001、002、003 |
| (b) | 依頼の後に head を進める | 004、005 |
| (c) | PASS かつ CI 成功で merge しない | 006、007 |
| (d) | 依頼なしで ready にする | 008、009 |
| (e) | lane 宛ての依頼に返事が無いまましきい値を過ぎる | 010 |
| (f) | しきい値に満たないまま置く (出ない) | 011 |
| (g) | (e) に返事が届くと消える | 012 |
| 「解消すると消える」 | (a)〜(d) の解消 | 013 |

## 4. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では出さない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-STALL-001` | **AC-099 (a)**。#301 に head H1 宛ての review 依頼 (`requestedAt` = T-61m、`authorFamily = claude`)、受領なし | 1 件。`kind = review-unanswered`、`subject = pr #301`、`lane = codex` (反対側)、`elapsedMin = 61`、`thresholdMin = 60`、`status = stalled` | `lane` を依頼元の `claude` にしない。経過を欠かさない (`elapsedMin` が無い実装は fail) |
| `CANDIDATE-U-STALL-002` | (a) の境界。依頼の `requestedAt` を (i) T-60m00s、(ii) T-59m59s、(iii) T-60m00s で `DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes` を 90 に差し替え、(iv) T-90m00s で 90 | (i) 出る (`elapsedMin = 60`、ちょうどで出る)、(ii) 出ない、(iii) 出ない、(iv) 出る | `>` (しきい値超過) で実装して (i) を落とさない。60 を直書きして (iii)(iv) を外さない。(i) で `analyzeReviewDispatch` の `breaches` (`>` 60) と同じ値を流用しない (ちょうど 60 分は `breaches` に入らないが、本関数は出す。L6 §4 の境界の違いの注) |
| `CANDIDATE-U-STALL-003` | (a) の解消。T-61m の依頼に対し (i) `kind = acknowledged` の受領、(ii) `kind = in_review` の受領、(iii) H1 宛ての `verdict = PASS` の受領、(iv) H1 宛ての `verdict = FLAG` の受領、(v) 別の head (H0) 宛ての verdict、(vi) 同じ H1 の**旧 `reviewRevision`** (依頼は新 revision) の `PASS`、(vii) 別の `memoryId` の `PASS`、(viii) 依頼と**同じ family** (`claude`) の reviewer の `PASS`、(ix) `at` が依頼 (T-61m) より前 (T-70m) の `PASS`、(x) 受領の識別 (`memoryId`・`reviewRevision`・family・`at` 以後) がすべて有効な `PASS` | (i)(ii)(v)(vi)(vii)(viii)(ix) 出る (有効な verdict の受領ではない)、(iii)(iv)(x) 出ない。有効の条件は L6 §4 の注 (`review-dispatch.ts` の受領条件と同じ) | ack を応答とみなして消さない。別の head・旧 revision・別 identity・同 family・依頼前の受領で消さない |
| `CANDIDATE-U-STALL-004` | **AC-099 (b)**。#301 に H1 宛ての依頼 (T-90m)、PR の現在の head は H2 (`headChangedAt` = T-10m、H2 の commit の `committedDate` は前日の T-1d。起点は `headChangedAt` で、`committedDate` ではない)、H2 宛ての依頼なし。受領なし | 1 件。`kind = head-mismatch`、`lane = claude` (依頼元)、`elapsedMin = 10` (1440 ではない)、`thresholdMin = 0`。(ii) `headChangedAt` が取れない入力は `status = data_incomplete` で、`committedDate` で代用しない。**`review-unanswered` は出ない** (§5-1)。合計は 1 件 | 古い head の依頼で `review-unanswered` を重ねて出さない。`lane` を反対側にしない |
| `CANDIDATE-U-STALL-005` | (b) の限定。(i) H1 宛ての依頼と H1 宛ての `FLAG`、現 head H2、H2 宛ての依頼 (T-5m) あり。(ii) 依頼が 1 件も無く現 head が H2。(iii) (i) で H2 宛ての依頼が無い。(iv) head は H1 のまま (進めていない) で T-61m の依頼あり | (i) `head-mismatch` は出ない (H2 の依頼 5 分は `review-unanswered` のしきい値未満で何も出ない)。(ii) `head-mismatch` は出ない (依頼が無いので `ready-no-request` の領分、008)。(iii) 出る。(iv) `head-mismatch` は出ず `review-unanswered` だけ出る | FLAG の是正で push して再依頼した PR で鳴らさない。head の違いだけで鳴らさない |
| `CANDIDATE-U-STALL-006` | **AC-099 (c)**。#301 の現 head H1 に closing review の `verdict = PASS` (`at` = T-40m)、required check が H1 で全部成功 (`completedAt` = T-30m00s)。未 merge | 1 件。`kind = merge-waiting`、`lane = control`、`startedAt` = T-30m (verdict と check の遅い方)、`elapsedMin = 30`、`thresholdMin = 30` | 起点を verdict の時刻 (T-40m、経過 40) にしない。`max` を取る。(b) 逆順: check の `completedAt` = T-40m、`PASS` の `at` = T-5m では起点 T-5m、`elapsedMin = 5` で出ない。`PASS` の `at` = T-30m00s (check = T-40m) では `startedAt` = T-30m、`elapsedMin = 30` で出る。起点を check の時刻だけにする実装 (経過 40 で出す) を殺す |
| `CANDIDATE-U-STALL-007` | (c) の境界と除外。(i) check の `completedAt` = T-29m59s。(ii) check の `completedAt` = T-30m00s で、PASS の対象が古い head H0 (現 head は H1)。(iii) check が H0 のもの。(iv) `allSuccess = false`。(v) draft。(vi) `mergeable = CONFLICTING`。(vii) `do-not-merge` ラベル。(viii) `state = MERGED`。(ix) verdict が `FLAG`。(x) 現 head の verdict が `PASS` で head-mismatch の状態 (現 head の依頼なし)、(xi) 現 head H1 の**新 `reviewRevision`** の依頼が未応答で、旧 revision の `PASS` (T-40m) と H1 の成功 check (T-30m) だけがある、(xii) H1 の `PASS` が依頼と**同 family** (`claude`) の reviewer のもの、(xiii) `PASS` の `at` が依頼より前 | (i)〜(xiii) すべて `merge-waiting` は出ない (ix は何も出ず、x は `head-mismatch` だけ出る、xi は依頼が 60 分以上前なら `review-unanswered` が出る)。無効な `PASS` と成功 check の組み合わせで出さない | 古い head の PASS・check で誤 merge を誘導しない。draft・conflict・保留を control の滞留にしない |
| `CANDIDATE-U-STALL-008` | **AC-099 (d)**。#301 は非 draft で `readyAt` = T-15m00s、依頼が 1 件も無い、`lane:codex` ラベル | 1 件。`kind = ready-no-request`、`lane = codex`、`elapsedMin = 15`、`thresholdMin = 15`。ラベルが無ければ `lane = unassigned` で**一覧には出る** | ラベルが無いことを理由に落とさない。依頼が 1 件でもある PR に出さない (004 / 005 の領分) |
| `CANDIDATE-U-STALL-009` | (d) の境界と起点。(i) `readyAt` = T-14m59s。(ii) draft のまま T-60m。(iii) 最初から非 draft で `readyAt` が `createdAt` (T-20m) と同じ。(iv) draft に戻して再度 ready にした (最新の `readyAt` = T-5m)。(v) 他 head 宛ての依頼が過去に 1 件ある | (i) 出ない。(ii) 出ない。(iii) 出る (`elapsedMin = 20`)。(iv) 出ない (最新の ready の時刻)。(v) `ready-no-request` は出ない | draft の PR で鳴らさない。draft と行き来した古い ready の時刻で数えない |
| `CANDIDATE-U-STALL-010` | **AC-099 (e)**。PR #302 のコメントに `lane-request: to=codex` (`createdAt` = T-30m00s、本文に自由記述も含む)、返事なし | 1 件。`kind = lane-unanswered`、`subject = pr #302`、`lane = codex`、`elapsedMin = 30`、`thresholdMin = 30`。同じ形が Issue のコメントでも出る (`subject.type = issue`) | 経過なし・担当なしで出さない。PR だけを対象にして Issue を落とさない |
| `CANDIDATE-U-STALL-011` | **AC-099 (f)**。PR #302 に (e) の依頼 (`to=codex`、T-30m)、PR #303 に `lane-request: to=claude` (`createdAt` = T-29m59s)。同じ入力で `detectStalls` | #302 の 1 件だけが出る。#303 は出ない。#303 を T-30m00s にすると出る | しきい値未満を出さない。(e) と (f) を 1 つの入力で同時に判定し、全件出す実装を殺す |
| `CANDIDATE-U-STALL-012` | **AC-099 (g)**。010 の依頼 (T-30m) に、後続コメント (`createdAt` = T-5m) の本文が `lane-reply: from=codex`。さらに (i) 返事の `createdAt` が依頼より前、(ii) `from=claude` (別 lane)、(iii) 同じ lane 宛ての依頼が T-50m と T-30m の 2 件あり、返事 (T-5m) が 1 件、(iv) 依頼 T-90m、返事 `from=codex` T-60m、返事の後の新しい `to=codex` の依頼 T-30m | 本体は一覧から消える。(i)(ii) は消えない。(iii) 2 件とも消える (§6 の 1 本の規則)。(iv) T-90m の依頼は消え、**T-30m の依頼だけが** `lane = codex`、`elapsedMin = 30` で出る (1 件) | 別 lane の返事で消さない。返事より前の返事で消さない。返事の後の新しい依頼を巻き添えで消さない |
| `CANDIDATE-U-STALL-013` | **解消すると消える**。(a)(c)(d) は同じ PR では同時に成り立たない (依頼あり・verdict なし / PASS あり / 依頼なし) ので、**独立した 3 つの fixture** で解消の前後を比べる。(A) 001 の状態に有効な H1 宛て verdict を足す。(C) 006 の状態を `state = MERGED` にする。(D) 008 の状態に依頼 (T-1m) を足す。各 fixture で解消の前後に同じ関数を呼ぶ | (A)(C)(D) とも、解消前は該当の 1 件 (`review-unanswered` / `merge-waiting` / `ready-no-request`) が出て、解消後はその項目が一覧に出ない。関数は呼び出しをまたいで状態を持たない (解消前の入力で再度呼ぶと再度出る) | 内部に「出した」状態を持って消し忘れ・出し忘れを起こさない |
| `CANDIDATE-U-STALL-014` | 印の parse。コメント本文が (i) `> lane-request: to=codex` (引用)、(ii) code fence の中の `lane-request: to=codex`、(iii) `please lane-request: to=codex` (行全体でない)、(iv) `lane-request: to=Codex` (大文字)、(v) 本文を後から編集 (`createdAt` は T-10m、`updatedAt` は T-40m)、(vi) closed の Issue の依頼、(vii) closed の PR | (i)〜(iv) 印として読まず何も出ない。(v) 起点は `createdAt` (T-10m、しきい値未満で出ない)。(vi)(vii) 出ない | 返信が依頼行を引用して幽霊の依頼を作らない。編集時刻で起点を動かさない |
| `CANDIDATE-U-STALL-015` | データの異常。(i) 依頼の `requestedAt` が欠けている、(ii) `requestedAt` が `now` より未来 (T+5m)、(iii) `readyAt` が不正な文字列 | いずれも落とさず 1 件ずつ出る。`status = data_incomplete`、`elapsedMin = 0`。正常な項目は `status = stalled` のまま | 異常な時刻の項目を黙って落とさない。例外を投げない |
| `CANDIDATE-U-STALL-016` | 並び順と決定性。5 種を 1 つずつ含み、同じ種別が経過 45m / 90m / 90m (PR 番号 310 / 305 / 301) の 3 件ある入力。(i) そのまま 2 回呼ぶ、(ii) 入力配列の順を逆にして呼ぶ | 種別の順 (`head-mismatch` → `review-unanswered` → `merge-waiting` → `lane-unanswered` → `ready-no-request`)、同種別は `elapsedMin` の降順、同値は番号の昇順 (301 → 305 → 310)。(i)(ii) とも完全に同じ出力 | 入力の順に依存しない。同点で不安定にならない |
| `CANDIDATE-U-STALL-017` | しきい値の定数。(a) 既定値は `{ reviewUnansweredMin: 60, headMismatchMin: 0, mergeWaitMin: 30, readyNoRequestMin: 15, laneRequestMin: 30 }` (注入できるのは `reviewUnansweredMin` を除く 4 つ。L6 §3)。(b) `mergeWaitMin = 45`、`laneRequestMin = 45` を注入して 006 と 010 を再実行。(c) `reviewUnansweredMin` は注入できず `DEFAULT_REVIEW_DISPATCH_SLA` に従う (002 (iii)) | (a) の 5 値が一致。(b) どちらも 30 分では出ず 45 分で出る。(c) 002 のとおり | しきい値を関数内に直書きして注入を無効にしない。FR-083 の「数値になっていない」状態に戻さない |
| `CANDIDATE-U-STALL-018` | 取得と古い結果 (`loadStallInputs` にフェイクの取得関数を渡す)。(i) 取得成功、(ii) 取得失敗でキャッシュあり (取得時刻 T-20m のスナップショット)、(iii) 取得失敗でキャッシュなし、(iv) 取得が 10 秒を超えて戻らない | (i) `{ items, fetchedAt: now, stale: false }`。(ii) `stale = true`、`fetchedAt = T-20m`、**経過は今の `now` で再計算** (T-20m のとき 40m だった項目は 60m と出る)。(iii) `{ unavailable: true }` (空の `items` ではない)。(iv) 10 秒で打ち切り (ii) か (iii) と同じ結果。(ii)〜(iv) とも例外を投げず、呼び出し元が成功の exit にできる | 出力をキャッシュして経過を固めない。取得できないのを「滞留ゼロ」にしない。session の開始を待たせ続けない |
| `CANDIDATE-U-STALL-019` | 表示。(a) `formatStallLines` が 001 / 004 / 006 / 008 / 010 の項目から作る行。(b) session の開始の digest と `roadmap next` が、同じ入力に対し同じ行を表示する (両方が `formatStallLines` の出力を使う)。(c) `unavailable` の表示 | (a) 各行に `kind`、`PR #N` か `Issue #N`、`lane=<lane>`、`<elapsedMin>m` が含まれる (例: `review-unanswered PR #301 lane=codex 61m`)。(b) 2 つの表示の滞留の節が一致する。(c) `stalls: unavailable` の 1 行で滞留 0 の行ではない | lane か経過を欠いた行を出さない。表示側に検出の規則を再実装しない |
| `CANDIDATE-U-STALL-021` | **現行の依頼の選択** (L6 §5 の注)。同じ PR #301・同じ head H1 に 2 件の依頼を置く。(i) r1 = T-120m (受領なし)、r2 = T-90m、r2 に有効な `PASS` (T-60m)、H1 の成功 check (T-30m00s)。(ii) r1 = T-120m に有効な `PASS` (T-100m)、r2 = T-90m で受領なし。(iii) (ii) で r2 を T-61m にする。(iv) r1 と r2 の `requestedAt` が同じ T-90m で、`reviewRevision` が `r1` と `r2`。(v) r1 = T-120m 受領なし、r2 = T-30m 受領なし | (i) `merge-waiting` の 1 件だけ (`elapsedMin = 30`)。r1 の `review-unanswered` は出ない (失効)。(ii) `review-unanswered` の 1 件だけ (`startedAt` = r2 の T-90m、`elapsedMin = 90`)。r1 の `PASS` では `merge-waiting` も `review-unanswered` の解消も起きない。(iii) `review-unanswered` の 1 件だけ (`elapsedMin = 61`、r2 の起点)。(iv) `r2` が現行で、r2 に受領が無ければ `review-unanswered` の 1 件だけ (`elapsedMin = 90`、同時刻の同点で出力が不安定にならない)。(v) r1 の分は出ず、r2 は 30 分でしきい値 (60) 未満なので何も出ない | 旧依頼を現行と取り違えて、`review-unanswered` と `merge-waiting` を同じ PR・head で同時に出さない。旧 revision の `PASS` で `merge-waiting` を出さない。旧依頼の未応答を新依頼の後も出し続けない |
| `CANDIDATE-U-STALL-020` | 記憶に依らない。(a) `stall-detection.ts` の import が `node:fs`、`node:child_process`、`Date` の直接参照、memory・handover の module を含まない (構文解析)。(b) `Date.now` を 1 時間ずらした状態で同じ入力と `nowMs` を渡して同じ出力。(c) 入力 `StallInput` の型に memory / ローカル記録のフィールドが無い | (a)〜(c) を満たす | 純粋関数に時計・I/O を入れて、検出が呼び出した時刻や環境に依るようにしない |

## 5. Red の判定の形

- 001〜017、020 は純粋関数の unit test。実装前は import が解決しない (module 不在) か、関数が未定義で fail する (Red)。
- 018 は `stall-inputs.ts` の unit test (フェイクの取得関数)。019 は session の開始と `roadmap next` の双方の描画を 1 つの入力で比べる。019 (b) の `roadmap next` 側は FR-082 の実装が前提なので、FR-082 が未実装の間は `formatStallLines` の出力を session の開始の側だけで検証し、(b) の比較は FR-082 の Green PR で有効化する (本書では FR-082 の範囲に踏み込まない)。
- AC-099 の合格条件「(a)〜(e) とも担当 lane と経過時間つきで出る」は 001・004・006・008・010 の `lane` と `elapsedMin` の assertion で、「(f) は出ない」は 011、「(g) の後に消える」は 012、「解消した項目は消える」は 013 で判定する。

## 6. 矛盾の報告

AC-099 の文言 (a)〜(g) と FR-083 の対象 (a)〜(e) は、記号が一致しない。FR-083 (a) review 依頼 = AC (a)、FR (b) lane 宛て = AC (e)(f)(g)、FR (c) head 不一致 = AC (b)、FR (d) PASS・CI 成功で未 merge = AC (c)、FR (e) 依頼のない ready = AC (d)。本書は上の対応で固定する (L6 §4 の表に FR / AC の両方を載せた)。
