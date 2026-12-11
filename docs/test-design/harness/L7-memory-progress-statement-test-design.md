---
title: "L7 memory progress statement test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/memory-progress-statement.md
status: confirmed
updated: 2026-12-11
issue: 2475
owner: PM
---

# memory の進捗語の拒否 テスト設計 (issue #2475 / UTV4-AC-028 (b))

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/memory-progress-statement.md` である。本書は進捗語の判定 (`matchProgressStatement`) と、`writeMemory` への組み込み (免除、kind、判定の位置、reason) を検証する oracle を定める。
oracle は `CANDIDATE-U-MEMPROG-*` で宣言する。対応するテストを持つ code PR が main に入った後、別の docs PR で正式 ID へ昇格する。

## 2. oracle

| ID | 刺激 | 期待 |
|---|---|---|
| `CANDIDATE-U-MEMPROG-001` (正例: 拒否) | 規則ごとに 1 件、kind `feedback` の本文 (または title) に次を置いて add する。(a) 「Green に着手しました」(`state-phrase`)、(b) 「状態: push 成功」(`state-label`)、(c) 「WIP: oracle 追記中」(`wip-marker`)、(d) 「#1918 merged」(`ref-status-head`)、(e) 「r1 FLAG: control comment」(`round-verdict-head`)、(f) 「2026-12-10 時点で残り 3 件」(`date-status-head`) | 6 件とも `memory_progress_statement` で拒否する。reason の `rule` が (a)〜(f) の規則名と一致し、`line` が該当行 (title は 0、body は 1 始まり) と一致する。`.ut-tdd/memory` へ書かない (ファイル 0 件)。1 件でも別の規則名に丸まる、または通ったら Red |
| `CANDIDATE-U-MEMPROG-002` (負例: 通る) | kind `feedback` で、次を本文に持つ教訓を add する。(a) 「#2014 では UTV4-AC-077 のバックリンクが外にあり Opus r1 FLAG になった」(行途中の `r1 FLAG`)、(b) 「#1240 (r1 FLAG -> #1244 merged -> r2 PASS denied)」(行途中の `merged`)、(c) 「新しい PR は出さない (WIP 上限)」、(d) 「Claude Code は作業中 30 分単位で巡回する」、(e) 「PO 指示 2026-09-17 に従う」、(f) 「根拠は Issue #2475 を参照」 | 6 件とも通り、書き込まれる。1 件でも拒否したら Red (正当な教訓の誤拒否)。語の出現だけで見る実装 (行頭固定でない、`WIP` / `作業中` 単体、`merged` 単体) はこの行で Red になる |
| `CANDIDATE-U-MEMPROG-003` (免除) | (a) `writer: "review-receipt"` を明示した `writeMemory` に、`PR #N exact HEAD <sha> のcanonical review receipt。` と `r1 PASS: verdict=PASS` を含む kind `feedback` の本文を渡す、(b) 同じ本文を `writer` 省略で渡す、(c) `ut-tdd memory add` の引数に `--writer review-receipt` を渡す、(d) (a) の本文に secret-like な値、または stack trace 行を足す | (a) 通り、書き込まれる。(b) `memory_progress_statement` で拒否する。(c) 未知のオプションとして拒否し、免除されない (CLI は `writer` を受け取らない)。(d) 免除でも secret / raw log は拒否する (免除は進捗語の判定だけ)。`writer` を省略したとき免除と扱う実装、CLI から免除できる実装は Red |
| `CANDIDATE-U-MEMPROG-004` (境界: 行頭固定) | (a) 「#478/#492 closed、計 72 comment」を行頭に持つ feedback、(b) 「- **#1918 merged**」(箇条書きと太字)、(c) 「> PR 1863 and 1861 merged」(引用)、(d) 「Issue #99 は closed になった」(助詞つき)、(e) 「PR #609 closed: …」を title に持つ feedback、(f) 「prmerged」「#12 mergedx」(英字が続く) | (a) 通る (`/` は連結子に含めない)。(b)(c)(d) は前処理 (記号と太字の除去) 後に行頭へ当たり `ref-status-head` で拒否する。(e) title も判定し `ref-status-head`、`line` は 0。(f) 通る。行頭固定を外した、前処理を省いた、title を見ない、`/` を連結子に含めた実装はいずれか 1 件で Red |
| `CANDIDATE-U-MEMPROG-005` (kind) | 同じ進捗語入り本文 (「Green に着手しました」) を kind `feedback` / `user` / `reference` / `project` で add する | feedback / user / reference は拒否する。`project` は通る (本書の対象外。適用を広げたら Red)。kind 不明は従来どおり `unknown memory kind` で拒否し、進捗語の reason に丸めない |
| `CANDIDATE-U-MEMPROG-006` (順序と冪等) | (a) 規則導入前に disk 上へ置いた progress 入り entry と同一内容 (kind / title / body / tags) の再 add、(b) 同じ title で body が異なる progress 入り再 add、(c) secret-like な値と進捗語を両方含む本文、(d) raw log (行頭 timestamp) と進捗語を両方含む本文 | (a) 冪等に既存 entry を返す (判定は `isSameEntry` の後)。(b) `refusing to overwrite existing memory` で拒否 (進捗語の reason に先んじない)。(c) secret の reason で拒否する。(d) raw log の reason で拒否する。判定を `isSameEntry` の前に置く、または secret / raw log より先に進捗語を判定する実装は Red |
| `CANDIDATE-U-MEMPROG-007` (reason と CLI) | (a) `ut-tdd memory add --kind reference --title ... --body "Green に着手しました"` を実行する。(b) 進捗語の行と、secret に似た形だが `isSecretLike` が検出しない値 (例: 16 進 8 桁の commit 風の列 `deadbeef`) を含む行を別に持つ入力、(c) `sk-` 風の 20 文字以上の列 (`isSecretLike` が検出する値) と進捗語の行を持つ入力でも実行する | (a)(b) は stderr に `memory_progress_statement`、`rule`、`line`、GitHub の Issue / PR コメントへ書くべきことを示す文が出る。exit code は非 0。stdout の `memory: wrote` は出ない。メッセージに本文または該当行の全文を含めたら Red。(c) は secret の reason (`memory must not contain secret-like values`) で拒否し、`memory_progress_statement` に丸めない (secret が先。設計書 §5.3、006(c) と同じ順序) |
| `CANDIDATE-U-MEMPROG-008` (非遡及と非 I/O) | (a) 進捗語入りの既存 entry 1 件が disk にある状態で `loadMemoryEntries` / `parseMemoryFile` / `ut-tdd memory query` を実行する、(b) `matchProgressStatement` を同じ入力で 2 回呼び、さらに title の行番号と body の行番号を取る、(c) 判定関数が例外を出す入力を注入して add する | (a) 読み取りは従来どおり成功し、entry は返る (遡及しない)。(b) 結果は同一 (決定的)、title は line 0、body は 1 始まり。ファイルシステムへ触れない。(c) 書き込みを拒否する (fail-close)。判定不能を通す実装は Red |

## 3. 前提と fixture

- fixture は一時 repo の `.ut-tdd/memory` に作る。実 repo の `.ut-tdd/memory` や `harness.db` は読まない。
- 002 の負例は、実 repo の feedback から抽出した引用の形 (行途中の `r1 FLAG`、`merged`、`WIP 上限`、`作業中 30 分単位`) を再現した固定文字列で作る。実 memory のファイルは fixture にしない。
- 実 corpus での誤検出の再測定 (feedback / user で当たる件数が設計書 §7 の 1 件を超えないこと) は実装 PR の報告に書く検証である。実 corpus に依存するので unit oracle にはしない。

## 4. Gate and scope fence

- 本書は oracle の宣言だけであり、Green の証跡ではない。candidate の存在を実装済みの根拠にしない。
- raw log の判定 (`matchRawLogShape`) と secret の判定 (`isSecretLike`) は変えない。003(d) と 006 はそれらを回帰として固定する。
- `EPISODIC_MARKERS` (curation の adopt 審査用) は流用しない。
- 免除の列挙値を足す変更は、本書と対の設計書の改訂を要する。

## 5. Required evidence

実装 PR は、Red (003 の免除なし拒否、002 の誤拒否で落ちる素朴実装) と Green の観測、実 corpus の再測定結果 (kind 別の件数)、biome / `tsc --noEmit` / code-size / oracle-test-trace / design-protection の結果、exact HEAD、非著者 family の closing review を残す。
