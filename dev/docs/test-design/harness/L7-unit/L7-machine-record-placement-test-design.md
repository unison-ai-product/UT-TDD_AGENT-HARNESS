---
title: "L7 machine record placement test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/machine-record-placement.md
parent_doc: dev/docs/design/harness/L6-function-design/machine-record-placement.md
status: confirmed
updated: 2026-12-10
issue: 2476
owner: PM
---

# 機械記録の置き場 lint と worktree・projection の失敗のテスト設計 (issue #2476)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/machine-record-placement.md` である (未実装の目標契約)。本書はその §2 対象、§3 規則、§5 projection の入力欠落、§6 worktree の可視性と retire の拒否を検証する oracle を定義する。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。

この pair-freeze では候補 ID `CANDIDATE-U-RECPL-001`〜`012` を宣言する。正式 ID への昇格は、citing test が main に入った後の別 PR で 1:1 に行う。既存の `U-RVATT-003` / `U-RVATT-004` / `U-RVHEAD-005` / `U-RVHEAD-006` / `U-WTTOPO-006` は変更しない (本書の oracle はそれらを補う)。

## 2. fixture

- 001〜007 は `checkRecordPlacement` / `classifyPlacementTarget` に path と text の組を直接渡す。実 repo は読まない。
- 004 は `projectReviewVerdict` (U-RVATT-003 / 004 と同じ入口) を temp directory で 2 回実行し、生成された `.ut-tdd/review/receipts/` の中身を lint に通す。
- 008〜009 は temp directory に実 git repository と linked worktree を作る (U-RVHEAD-005 と同じ流儀)。
- 012 は temp directory で `checkPlacementAt` を実行し、列挙の失敗は置き場の位置に file を置いて、読み込みの失敗は `readText` に例外を投げる関数を注入して起こす。
- 010 は `analyzeWorktreeTopology` に事実を直接渡す。011 は temp directory で `rebuildHarnessDb` を実行する。

## 3. oracle 宣言の一覧

| ID | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-RECPL-001` | `classifyPlacementTarget` に (a) `.ut-tdd/review/receipts/a.json`、(b) `.ut-tdd/review/requests/a.md`、(c) `dev/docs/design/harness/L6-function-design/x.md`、(d) `docs/test-design/harness/L7-x.md`、(e) `.ut-tdd/audit/A-1.md`、(f) `src/a.ts`、(g) `.ut-tdd\review\receipts\a.json` | (a)(b)(g) `record`、(c)(d) `design_doc`、(e)(f) `null` | 追跡済みの監査文書を記録とみなす / バックスラッシュを正規化しない |
| `CANDIDATE-U-RECPL-002` | `record` の path が (a) `.ut-tdd/review/receipts/r.json`、(b) `.ut-tdd/review/requests/r.md` | (a) `record-not-json` なし、(b) `record-not-json` 1 件 | markdown だけに書いた記録を見逃す / json を誤検出する |
| `CANDIDATE-U-RECPL-003` | `record` の JSON が (a) 単一の object、(b) 最上位が配列 (2 件)、(c) `{ "records": [..] }`、(d) 壊れた JSON | (a) 0 件、(b)(c) `record-multiple-per-file` 1 件、(d) `record-unreadable` 1 件 | 1 file に複数件を通す / 壊れた JSON を成功扱いにする |
| `CANDIDATE-U-RECPL-004` | 同一 request / attestation / verdict を 2 回投影して得た receipts の全 file (U-RVATT-003)、および `completedAt` を 1 byte だけ変えた 2 件目を足した全 file (U-RVATT-004) | どちらも finding 0 件 (receipt は常に 1 件 1 file) | receipt writer が複数件を 1 file へ書く / lint が正常な receipt を誤検出する |
| `CANDIDATE-U-RECPL-005` | `design_doc` の text が (a) 行頭 `receipt_id: rv-1`、(b) 行頭 `record_id: x`、(c) ID と digest の参照 `receipt: rv-1 sha256:abc` の 1 行、(d) 見出しだけ | (a)(b) `design-doc-evidence-body` 1 件、(c)(d) 0 件 | 設計書に書いた記録を見逃す / ID と digest の参照を誤検出する |
| `CANDIDATE-U-RECPL-006` | `design_doc` の text が (a) json フェンスの中に `"verdict"` と `"digest"`、(b) json フェンスの中に `"verdict"` と `"headSha"`、(c) json フェンスの中に `"verdict"` だけ、(d) フェンスの外の散文に `"verdict"` と `"digest"`、(e) 閉じフェンスが無く EOF で終わる (a) と同じ本文 (LF / CRLF)、(f) 同じく EOF で終わる `"verdict"` だけの本文 | (a)(b)(e) 1 件 (e の `line` は開きフェンスの行)、(c)(d)(f) 0 件 | 証跡本体の貼り付けを見逃す / 閉じフェンスが無いと見逃す / 散文や 1 語だけで誤検出する |
| `CANDIDATE-U-RECPL-007` | 違反を含む複数 file を逆順に渡す | 出力は `path`、`rule` の昇順で、入力順に依存しない。同じ入力は同じ出力 | 出力順が入力順に依存する |
| `CANDIDATE-U-RECPL-008` | main の request と、Git に登録済みの linked worktree (候補) にだけ置いた PASS receipt を、main 側の root から `runPrMerge` で評価する | `ok=true`、`decision=merge`、`verdict=PASS` (候補 worktree にだけ有る receipt が main 側から見える) | 候補 worktree の receipt を見落として deny する |
| `CANDIDATE-U-RECPL-009` | 008 と同じ receipt を、Git に登録されていない sibling directory にだけ置く | `ok=false`、`decision=deny`、`reason` に `pending_request_for_head` を含む (見えない receipt で PASS にならない) | 一覧に無い場所の receipt を黙って採用する |
| `CANDIDATE-U-RECPL-010` | `analyzeWorktreeTopology` に (a) 未 merge の active、(b) dirty かつ merged、(c) branch の無い detached (保持指定なし) | いずれも `retirable` は空。(a) は `counts.active=1`、(b) は `counts.dirty=1`、(c) は `counts.detached=1` | retire の対象に dirty / 未 merge / 保持指定の無い detached を含める |
| `CANDIDATE-U-RECPL-011` | `rebuildHarnessDb` に (a) 存在しない `repoRoot`、(b) 空の temp directory、(c) `product/parts/skills/` だけを持つ temp directory、(d) `dev/` だけを持つ temp directory、(e) `product/` だけを持つ temp directory (relationGraph / documentExports は空を注入) | (a) `ok=false` で `findings` に `projection_repo_root_missing`、(b) `ok=false` で `projection_inputs_absent`、(c)(d)(e) `ok=true` | 入力欠落を空の成功にする / skills だけの pack repo を拒否する / #2237 の新配置だけを持つ入力を入力なしと誤判定する |
| `CANDIDATE-U-RECPL-012` | `checkPlacementAt` に (a) `.ut-tdd/review/receipts` が file である root (列挙の失敗)、(b) 正常な receipt が 1 件有り `readText` が常に例外を投げる root (読み込みの失敗)、(c) 置き場が 1 つも無い空の root、(d) 正常な receipt が 1 件有り `readText` が通常どおりの root | (a) `placement-unreadable` 1 件で `path` は `.ut-tdd/review/receipts`、(b) `placement-unreadable` 1 件で `path` は対象 receipt、(c)(d) 0 件 | 列挙・読み込みの例外を握りつぶして空の成功にする / 置き場が無いだけで失敗にする |

## 4. 関係する既存 oracle

`U-RVATT-003` / `U-RVATT-004` (receipt の 1 file 化と digest)、`U-RVHEAD-005` / `U-RVHEAD-006` (linked worktree の evidence 共有)、`U-WTTOPO-006` (dirty の優先)。本書はこれらの結果を置き換えず、004・008・009・010 で同じ入口から補う。
