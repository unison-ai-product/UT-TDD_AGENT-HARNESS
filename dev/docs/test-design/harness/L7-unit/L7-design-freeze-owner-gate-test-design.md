---
title: "L7 L3 / L4 設計文書の freeze owner gate テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/design-freeze-owner-gate.md
status: confirmed
updated: 2026-12-17
issue: 2479
owner: PM
---

# L3 / L4 設計文書の freeze owner gate テスト設計 (issue #2479、AC-040 (b))

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/design-freeze-owner-gate.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない。本書が oracle の正本で、`U-DFRZ-001`〜`010` を宣言する。対応するテストは `dev/tests/design-freeze-owner-red.test.ts` が引用する (code PR #2680 で Green 化済み、本 PR で正式 ID へ昇格)。`CANDIDATE-U-DFRZ-011`〜`012` は引用するテストがあるが、本 PR では昇格せず候補のまま残す。Issue #2784 で、L6 §2.1 (confirmed 文書の本文保護) に合わせて `U-DFRZ-010` の (b) の期待を改め、`CANDIDATE-U-DFRZ-013`〜`017` を足した。これらは `dev/tests/design-freeze-owner-confirmed-body-red.test.ts` が引用し、まだ実装の無い期待は `it.fails` (期待 Red) で置く。

## 2. fixtures

メモリ上の `freezes` 配列 (`{ path, ownerText, freezeCommitMessage }`)。`dfrz-ok` は `dev/docs/design/harness/L3-functional/a.md`、`ownerText = "PM (claude)"`、`freezeCommitMessage` の末尾が `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` の 1 件。各 oracle は `dfrz-ok` に 1 つだけ変更を加える。

## 3. 候補の oracle

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `U-DFRZ-001` | trailer `Co-Authored-By: Claude Opus 5.5 <...>` | `familyOfCommit` が `claude` | Claude の model 名を 1 種類だけ見る |
| `U-DFRZ-002` | trailer `Co-Authored-By: Codex <...>`、`OpenAI Codex`、`GPT-6` | すべて `codex` | codex 系の表記を取りこぼす |
| `U-DFRZ-003` | trailer が無い commit。Claude と Codex の trailer が両方ある commit。本文中に `Co-Authored-By: Claude` と書いた行 (trailer でない) | すべて `unknown` | 本文の語を trailer と読む / 両方ある commit を片方に倒す |
| `U-DFRZ-004` | `owner: PM (claude)`、`PM (codex)`、`PM`、`PM (Opus)` | `claude`、`codex`、`unknown`、`unknown` | 丸括弧が無くても通す |
| `U-DFRZ-005` | `dfrz-ok` | finding なし、`ok: true` | 一致する freeze を拒否する |
| `U-DFRZ-006` | owner が `PM (codex)` で freeze commit は Claude | `dfrz.freezer_not_owner` で `ok: false` | owner 以外の freeze を通す |
| `U-DFRZ-007` | (a) owner に family があり、freeze commit に trailer が無い。(b) owner が `PM` (family なし) | (a) は `dfrz.family_unknown`。(b) は finding なし | (a) を通す / family を書いていない文書を拒む |
| `U-DFRZ-008` | owner が 0 名と 2 名 (`PM (claude) / TL (codex)`) | どちらも `dfrz.owner_count_invalid` (一覧に入れていても deny) | 猶予の一覧や片方の family で通す |
| `U-DFRZ-009` | `freezes` が 3 件 (違反 2 件、適合 1 件) を順序を入れ替えて 2 通りに入力 | 同じ `findings` (path と code の辞書順)。最初の 1 件で止まらず違反が両方出る | 最初の違反で止まる / 入力順に依存する |
| `U-DFRZ-010` | 実 repo 形の一時 git repo で、(a) L3 の `draft` を `confirmed` にする commit、(b) 既に `confirmed` の L3 を編集する commit、(c) L5 の draft を confirmed にする commit、(d) L4 の文書を L5 へ改名しつつ confirmed にする commit。`runDesignProtectionCommand` を実行 | (a) は owner と family が一致しなければ終了 code 1。(b) は owner 検査の finding を出さず、本文保護 (L6 §2.1) の `dfrz.confirmed_body_changed` だけで終了 code 1。(c) は gate が何も出さない。(d) は旧 path で判定して (a) と同じ。(e) 存在しない base ref は終了 code 1 (fail-close) | 既に confirmed の編集まで freeze と見る (owner 系 finding を出す) / confirmed のまま本文を変える commit を通す / L5 以降を owner 検査の対象にする / 改名で逃げられる / 入口が呼ばない (配線なし) |
| `CANDIDATE-U-DFRZ-011` | 一時 git repo で、merge-base の時点で `confirmed` の L3 文書を、PR 内の commit 1 で `draft` に戻し、commit 2 で owner と family が異なる (または owner を欠く) 者が `confirmed` に戻す。両端は `confirmed`。`runDesignProtectionCommand` を実行 | 終了 code 1。commit 2 が `dfrz.freezer_not_owner` (owner 欠落なら `dfrz.owner_count_invalid`) になる。同じ構成で commit 2 の family が owner と一致すれば終了 code 0。変種: 同じ範囲で、非 owner が commit 1 で `confirmed` にし、commit 2 で `draft` に戻し、commit 3 で owner の family が再 freeze する → 終了 code 0。変種: main へ取り込む merge commit を head にする → freeze した commit で判定し、終了 code 0 | merge-base と head の両端だけを比べて素通りさせる / 区間内の再 freeze を数えない / 後の commit で直しても拒み続ける / CI の merge commit を freeze と数える |
| `CANDIDATE-U-DFRZ-012` | 一時 git repo で、`owner: PM (claude)` の L3 文書の `draft` を、Claude の trailer 付き commit が `confirmed` にする。`runDesignProtectionCommand` を実行 | 終了 code 0 で finding なし (`checkDesignProtection` 側も ok)。owner が `PM (codex)` の trailer 付き commit でも同様に code 0。L4 文書 (`owner: PM (claude)`、Claude の trailer 付き commit が `draft` を `confirmed` にする) の CLI も同様に code 0 で finding なし | 検出した freeze を無条件に拒否する入口 (純関数 005 だけでは捕まらない) |
| `CANDIDATE-U-DFRZ-013` | `confirmedBodyChangeCode(before, after)` に文書全文の組を渡す。(a) `confirmed` → `confirmed` で本文を変える。(b) `confirmed` → status 行の削除、または `status: approved` で本文を変える。(c) `confirmed` → `draft` で本文を変える。(d) `draft` → `confirmed` で status 行だけを変える。(e) `draft` → `confirmed` で本文も変える。(f) `draft` → `confirmed` で frontmatter の `updated:` も変える。(g) `draft` → `draft` で本文を変える。(h) `confirmed` のまま全文が同じ。(i) before が `null` (追加) で after が `confirmed`。(j) `confirmed` のまま frontmatter の外にある `status:` 行だけを変える | (a)(b)(j) は `dfrz.confirmed_body_changed`。(e)(f) は `dfrz.freeze_not_status_only`。(c)(d)(g)(h)(i) は `null` | status 行を本文に含めて freeze commit を拒む / status 行の削除や別の値で逃がす / frontmatter の外の `status:` 行を status 行として除く / frontmatter の他の行の変更を freeze commit に許す |
| `CANDIDATE-U-DFRZ-014` | 一時 git repo で、merge-base の時点で `confirmed` の L6 文書 (`dev/docs/design/harness/L6-function-design/x.md`)、L0 文書、L7 テスト設計 (`docs/test-design/harness/L7-x-test-design.md`)、L3 文書 (`owner: PM (claude)`) を使う。(a) 各文書を `confirmed` のまま本文だけ変える commit。(b) `draft` に戻して本文を変える commit だけの区間。(c) (b) の後に、owner と family が一致する者が status 行だけを `confirmed` にする freeze commit を積んだ区間 (両端が `confirmed`)。`runDesignProtectionCommand` を実行 | (a) は終了 code 1 で、各 path に `dfrz.confirmed_body_changed`。(b)(c) は終了 code 0 で finding なし | merge-base と head の両端だけを比べて (a) を通す、または (c) を拒む / 本文保護を L3 / L4 だけに置く / 正しい改訂手順 (draft → freeze) を拒む |
| `CANDIDATE-U-DFRZ-015` | 一時 git repo で、`confirmed` の L6 文書について、(a) draft に戻して本文を改訂し status 行だけで freeze した枝を、別の commit を積んだ側へ `--no-ff` で merge する (merge の結果は改訂した枝と同じ本文)。(b) 両方の親で同じ本文の `confirmed` 文書を、merge の解決で `confirmed` のまま書き換える。`runDesignProtectionCommand` を実行 | (a) は終了 code 0。(b) は終了 code 1 で `dfrz.confirmed_body_changed` | merge commit を最初の親とだけ比べて (a) を拒む / merge commit を判定から外して (b) を通す |
| `CANDIDATE-U-DFRZ-016` | 一時 git repo で、`confirmed` の文書について次の commit を積む。(a) `docs/design/harness/L10-ux/x.md` と `docs/test-design/harness/L8-x-test-design.md` の本文を `confirmed` のまま変える。(b) L6 文書を内容を変えずに同じ層の別 path へ改名する。(c) L6 文書を削除する。(d) `confirmed` の L6 文書を新しく追加する。`runDesignProtectionCommand` を実行 | すべて終了 code 0 で本文保護の finding なし | `L1` の接頭辞で `L10` を対象にする / L8 以降を対象にする / 改名だけで本文変更と見る / 追加と削除を本文変更と見る |
| `CANDIDATE-U-DFRZ-017` | 一時 git repo で、`confirmed` の L6 文書を、`confirmed` のまま本文を変えつつ L5 の path へ改名する commit。`runDesignProtectionCommand` を `--json` で実行 | 終了 code 1。`freezeOwner.findings` に `dfrz.confirmed_body_changed` が 1 件 (path は対象 path のどちらか)。同じ path と code の finding は重複しない | 改名で本文保護を逃がす / 同じ違反を path ごとに重複して出す |
| `CANDIDATE-U-DFRZ-018` | 一時 git repo で、L6 文書を `draft` で置き、次の commit で本文を変えつつ `status: confirmed` にする (freeze commit が status 行以外も変える)。`runDesignProtectionCommand` を `--json` で実行 | 終了 code 1。`freezeOwner.findings` がちょうど `{ path: 対象 L6 文書, code: dfrz.freeze_not_status_only }` の 1 件 | 純関数 013 (e) だけを見て入口で `freeze_not_status_only` を捨てる配線 (既存の CLI fixture はすべて通ってしまう) |

## 4. 範囲と実行

- 001〜009 と 013 は純関数の fixture テスト (file も git も使わない)。010〜012 と 014〜018 は一時 repo で、CLI の入口まで通す。
- 実行環境による分岐 (`skipIf` など) は置かない。
- 各 oracle の「反例」を通す実装は、Red の段階で `it.fails` にしたとき緑になってはならない。
