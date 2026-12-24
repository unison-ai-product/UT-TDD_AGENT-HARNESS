---
title: "L7 導入先の差し替え口 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-overrides.md
status: confirmed
updated: 2026-12-10
issue: 2484
owner: PM
---

# 導入先の差し替え口 (強める方向のみ許可) テスト設計 (issue #2484)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/consumer-overrides.md` である。共有の
`dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない。本書が oracle の正本である。
ID は `CANDIDATE-U-CONOVR-*` で宣言する。引用する Red の test が main に入った後、src を含まない昇格 PR で正式 ID にする。
fixture は一時 directory の `.ut-tdd/overrides/` と、in-memory の `deps`。baseline は L6 §3 の `DEFAULT_CONTROL_BASELINE`。
「mutation」は、その行を Red にすべき退行を 1 つだけ書く。

## 2. Oracle

| ID | 入力 / 独立変異 | 期待 | その行が Red にする mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-CONOVR-001` | (a) `.ut-tdd/overrides/` が無い (b) 強める差し替え (`code-size.maxFileLines`: 400、`review.minApprovals`: 2、`additionalChecks`、`templates`、`glossary`) を持つ 1 file | (a) `ok: true` で `effective` は baseline と同一 (b) `ok: true` で、thresholds は差し替え値、他の項目は file の値 | ディレクトリ無しを失敗にする。差し替えを読まず baseline を返す |
| `CANDIDATE-U-CONOVR-002` | 同じ内容を 2 file に分け、列挙順と file 名の並びを変えて 2 回読む。`additionalChecks` に重複を含める | 2 回の `effective` が深い等価。`additionalChecks` は重複なしの辞書順 | 列挙順に依存する。重複を残す |
| `CANDIDATE-U-CONOVR-003` | **弱める (negative)**: `code-size.maxFileLines` を 500 より大きい 501 / 1000 にする (direction = max) | `ok: false`。rejections に `override_threshold_weakened` と該当 file / key。`effective` を持たない | 方向を逆に判定する。baseline との比較を外す |
| `CANDIDATE-U-CONOVR-004` | **弱める (negative)**: `review.minApprovals` を 0 にする (direction = min) | `ok: false`、`override_threshold_weakened` | `min` を `max` と同じ向きで比べる |
| `CANDIDATE-U-CONOVR-005` | 境界: threshold が baseline と同値 (500 / 1) | `ok: true` (同値は弱めない)。baseline より 1 だけ厳しい値 (499 / 2) も `ok: true` | 同値を弱めるとして拒否する。厳しい側を拒否する |
| `CANDIDATE-U-CONOVR-006` | **無効化 (negative)**: top-level に `disabledChecks`、`skipReview`、`bypassMerge`、`gates`、`review`、`merge`、`checks` の各 key を 1 つずつ別 file に置く | 各々 `ok: false`、`override_weakens_control` (`override_key_not_allowed` ではない) | 名指しの拒否を外し、未知の key として扱う。無視して通す |
| `CANDIDATE-U-CONOVR-007` | 未知の top-level key (`foo`) / baseline に無い threshold 名 | 各々 `override_key_not_allowed` / `override_threshold_unknown` で拒否 | 未知の key を無視して通す。未知の threshold を新規の統制として受け入れる |
| `CANDIDATE-U-CONOVR-008` | 列挙の失敗 (negative): `listDir` が EACCES / EPERM / ENOTDIR を投げる。`.ut-tdd/overrides` が directory でなく file。型の違反: 小数 / 文字列の threshold、配列でない `additionalChecks`、`BAD ID` の check id、文字列でない template。不正な JSON。`.json` 以外の file。subdirectory。`schemaVersion` が 1 でない | 値の違反は `override_value_invalid`、残りは `override_file_invalid` (列挙の失敗も同じ。ENOENT だけが「差し替え無し」)。全て `ok: false` | 型を検査しない。`.json` 以外を黙って無視する。列挙の失敗を差し替え無しとして ok にする |
| `CANDIDATE-U-CONOVR-009` | fail-closed: 強める file 2 つと弱める file 1 つ (弱める違反が 2 件) | `ok: false`。rejections は違反の 2 件を全て列挙し、`effective` を持たない (強める file も適用されない) | 弱める file だけを飛ばして残りを適用する。最初の違反で止める |
| `CANDIDATE-U-CONOVR-010` | 同名の `templates` / `glossary` key を別 file に置く。同じ threshold を別の強さで 2 file に置く | 前者は `override_duplicate_key` で拒否。後者は `ok: true` で、より厳しい値が採られる (順序に依らない) | 後の file が勝つ。順序で結果が変わる |
| `CANDIDATE-U-CONOVR-011` | 版上げ (positive): 差し替え file を置いた導入先へ `applyDistributedFiles` で新しい配布 file 群を書く | 配布 file は新しい内容になり、`.ut-tdd/overrides/` の全 file の bytes は版上げの前後で同一。版上げの後に `loadConsumerOverrides` が同じ `effective` を返す | 版上げが差し替え directory を作り直す・消す。書き込みで差し替えを上書きする |
| `CANDIDATE-U-CONOVR-012` | 版上げ (negative): 配布 file の path が (a) `.ut-tdd/overrides/x.json` (b) `.ut-tdd\overrides\x.json` (c) `./.ut-tdd/overrides/../overrides/x.json` (d) `.UT-TDD/Overrides/x.json` (e) `../outside` / 絶対 path | (a)〜(d) は `distributed_path_in_overrides`、(e) は `distributed_path_invalid`。batch の他の path も含めて 1 byte も書かない | 正規化せず文字列の前方一致で判定する。拒否の前に先頭の file を書く |
| `CANDIDATE-U-CONOVR-013` | digest 照合 (positive): expected の digest と一致する配布 file 群 | `ok: true`、findings 空。digest は `digestConsumerRuntimeBytes` と同じ式 | 別の式で digest を作る |
| `CANDIDATE-U-CONOVR-014` | **直接書き換え (negative)**: 配布 file の 1 byte を変える。別の file は無変更 | `ok: false`。findings は変えた path の `digest_mismatch` が 1 件で、expected と actual を持つ | 内容でなく mtime / size で比べる。最初の mismatch で止めて他を見落とす |
| `CANDIDATE-U-CONOVR-017` | **managed block (negative)**: expected に `block: true` の規約 file。(a) block の外だけを変える (b) block の中の 1 byte を変える (c) block を消す / start marker だけ残す / block を 2 つにする | (a) `ok: true` (consumer 所有の範囲) (b) `digest_mismatch` (c) `managed_block_missing` | file 全体を照合から外す。block の外の変更を検出する。block が無いのを ok にする |
| `CANDIDATE-U-CONOVR-018` | 全 path の走査 (negative): 異なる 2 path の配布 file を改変し、1 path は無変更で残す | findings が改変した 2 path の `digest_mismatch` を両方持ち、無変更の path は持たない | 最初の mismatch で return する |
| `CANDIDATE-U-CONOVR-015` | 配布 file の欠落 / expected に `.ut-tdd/overrides/` 配下の path を含める | 欠落は `missing`。overrides 配下の expected は `distributed_path_in_overrides` の finding | 欠落を無視する。差し替え file を配布物として照合する |
| `CANDIDATE-U-CONOVR-016` | CLI `ut-tdd overrides check`: (a) 差し替え無し (b) 強める (c) 弱める。`--json` の有無。`--root` | (a)(b) exit 0 (c) exit 1。`--json` の stdout は契約の形 (`ok` と `effective` / `rejections`)。サブコマンドが `overrides check` として登録されている | 弱める差し替えでも exit 0 にする。reason を出さない |

## 3. 実装 PR の受け入れ基準

- 全 oracle を CI の Vitest で実行する。003・004・006・007・009・012・014・017・018・016(c) は、「弱める・無効にする・書き換える」入力が拒否または検出されることを確かめる negative test であり、成功時の assert だけで通る形にしない (拒否後の `effective` 不在・書き込み 0 を独立に観測する)。
- 003〜006 の baseline の値は、現行 gate が使う値 (code-size は `src/lint/code-size.ts` の src 500 行、doc-split は `src/lint/doc-split.ts` の topic 400 行、review の承認数は `src/setup/templates.ts` の branch protection の `required_approving_review_count: 1`) と一致することを、定数を参照する別の test で固定する。一致しない値を baseline に置かない。
- 実装は `src/setup/` の 2 module と `src/cli/overrides.ts` で、各 500 行以下。docs を触らない。
