---
title: "L7 L3 / L4 設計文書の freeze owner gate テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/design-freeze-owner-gate.md
status: confirmed
updated: 2026-12-15
issue: 2479
owner: PM
---

# L3 / L4 設計文書の freeze owner gate テスト設計 (issue #2479、AC-040 (b))

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/design-freeze-owner-gate.md` である。共有の `docs/test-design/harness/L7-unit-test-design.md` には行を足さない。本書が oracle の正本で、`U-DFRZ-001`〜`010` を宣言する。対応するテストは `tests/design-freeze-owner-red.test.ts` が引用する (code PR #2680 で Green 化済み、本 PR で正式 ID へ昇格)。`CANDIDATE-U-DFRZ-011`〜`012` は引用するテストがあるが、本 PR では昇格せず候補のまま残す。

## 2. fixtures

メモリ上の `freezes` 配列 (`{ path, ownerText, freezeCommitMessage }`)。`dfrz-ok` は `docs/design/harness/L3-functional/a.md`、`ownerText = "PM (claude)"`、`freezeCommitMessage` の末尾が `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` の 1 件。各 oracle は `dfrz-ok` に 1 つだけ変更を加える。

## 3. 候補の oracle

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `U-DFRZ-001` | trailer `Co-Authored-By: Claude Opus 5.5 <...>` | `familyOfCommit` が `claude` | Claude の model 名を 1 種類だけ見る |
| `U-DFRZ-002` | trailer `Co-Authored-By: Codex <...>`、`OpenAI Codex`、`GPT-6` | すべて `codex` | codex 系の表記を取りこぼす |
| `U-DFRZ-003` | trailer が無い commit。Claude と Codex の trailer が両方ある commit。本文中に `Co-Authored-By: Claude` と書いた行 (trailer でない) | すべて `unknown` | 本文の語を trailer と読む / 両方ある commit を片方に倒す |
| `U-DFRZ-004` | `owner: PM (claude)`、`PM (codex)`、`PM`、`PM (Opus)` | `claude`、`codex`、`unknown`、`unknown` | 丸括弧が無くても通す |
| `U-DFRZ-005` | `dfrz-ok` | finding なし、`ok: true` | 一致する freeze を拒否する |
| `U-DFRZ-006` | owner が `PM (codex)` で freeze commit は Claude | `dfrz.freezer_not_owner` で `ok: false` | owner 以外の freeze を通す |
| `U-DFRZ-007` | freeze commit に trailer が無い。owner が `PM` (family なし) | それぞれ `dfrz.family_unknown` | 判定できないものを通す (fail-open) |
| `U-DFRZ-008` | owner が 0 名と 2 名 (`PM (claude) / TL (codex)`) | どちらも `dfrz.owner_count_invalid` (一覧に入れていても deny) | 猶予の一覧や片方の family で通す |
| `U-DFRZ-009` | `freezes` が 3 件 (違反 2 件、適合 1 件) を順序を入れ替えて 2 通りに入力 | 同じ `findings` (path と code の辞書順)。最初の 1 件で止まらず違反が両方出る | 最初の違反で止まる / 入力順に依存する |
| `U-DFRZ-010` | 実 repo 形の一時 git repo で、(a) L3 の `draft` を `confirmed` にする commit、(b) 既に `confirmed` の L3 を編集する commit、(c) L5 の draft を confirmed にする commit、(d) L4 の文書を L5 へ改名しつつ confirmed にする commit。`runDesignProtectionCommand` を実行 | (a) は owner と family が一致しなければ終了 code 1。(b)(c) は gate が何も出さない。(d) は旧 path で判定して (a) と同じ。(e) 存在しない base ref は終了 code 1 (fail-close) | 既に confirmed の編集まで freeze と見る / L5 以降を対象にする / 改名で逃げられる / 入口が呼ばない (配線なし) |
| `CANDIDATE-U-DFRZ-011` | 一時 git repo で、merge-base の時点で `confirmed` の L3 文書を、PR 内の commit 1 で `draft` に戻し、commit 2 で owner と family が異なる (または owner を欠く) 者が `confirmed` に戻す。両端は `confirmed`。`runDesignProtectionCommand` を実行 | 終了 code 1。commit 2 が `dfrz.freezer_not_owner` (owner 欠落なら `dfrz.owner_count_invalid`) になる。同じ構成で commit 2 の family が owner と一致すれば終了 code 0。変種: 同じ範囲で、非 owner が commit 1 で `confirmed` にし、commit 2 で `draft` に戻し、commit 3 で owner の family が再 freeze する → 終了 code 1。判定は先の非 owner の freeze (commit 1) で拒否され、後の owner による再 freeze で打ち消されない | merge-base と head の両端だけを比べて素通りさせる / 区間内の再 freeze を数えない / 後の正しい再 freeze で先の違反を上書きする |
| `CANDIDATE-U-DFRZ-012` | 一時 git repo で、`owner: PM (claude)` の L3 文書の `draft` を、Claude の trailer 付き commit が `confirmed` にする。`runDesignProtectionCommand` を実行 | 終了 code 0 で finding なし (`checkDesignProtection` 側も ok)。owner が `PM (codex)` の trailer 付き commit でも同様に code 0。L4 文書 (`owner: PM (claude)`、Claude の trailer 付き commit が `draft` を `confirmed` にする) の CLI も同様に code 0 で finding なし | 検出した freeze を無条件に拒否する入口 (純関数 005 だけでは捕まらない) |

## 4. 範囲と実行

- 001〜009 は純関数の fixture テスト (file も git も使わない)。010〜012 は一時 repo で、CLI の入口まで通す。
- 実行環境による分岐 (`skipIf` など) は置かない。
- 各 oracle の「反例」を通す実装は、Red の段階で `it.fails` にしたとき緑になってはならない。
