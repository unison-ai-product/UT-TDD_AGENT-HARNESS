---
title: "L7 2.0.0 互換の予約 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/forward-compat-reservation.md
status: confirmed
owner: PM
updated: 2026-12-11
issue: 2319
---

# 2.0.0 互換の予約 テスト設計 (issue #2319、UTV4-AC-111 (a)〜(d))

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/forward-compat-reservation.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない (shared file の直列化規律)。本書が oracle の正本であり、`CANDIDATE-U-FCR-001`〜`017` を候補として宣言する。昇格・実装は別 PR である。Red は `it.fails` で先に入れ、Green で `it` に戻す (設計書保護 gate)。

既存の設計文書・テスト設計の本文にある `#N` だけの参照を直す作業は、12/14 の切り替えの後の別 PR である。それまで (c) の検査は既存の文書を猶予の一覧で受ける。

## 2. AC-111 との対応

| 条件 | 正しい形 (pass) | 誤った形 (fail) | oracle |
| --- | --- | --- | --- |
| (a) 記録の欄 | `writer` に不透明な 3 つの欄がある | 欄が無い・欠ける・形が違う・個人識別子の形 | 001〜006 |
| (b) 保存先の import | interface 経由、または許可された module だけが実装を import | 許可外が具象の実装を import | 007〜009 |
| (c) Issue 参照 | `owner/repo#N` | `#N` だけ | 010〜014 |
| (d) product 宣言 | 1 repo でも `ut-tdd.product.json` がある | 無い・壊れている・home が違う | 015、016 |

## 3. fixtures

メモリ上の入力だけで作る。実 file・git・network を使わない (016 の実 repo の確認だけが実 file を読む)。値はすべて合成の値で、実在の氏名・メールアドレス・hostname を含まない。

- 登録簿: `memory-entry` (`readable_versions = [1]`、`writable_version = 1`)。
- `rec-ok`: `{ schema_id: "memory-entry", schema_revision: 1, writer: { operator_id: "op_0123456789abcdef", machine_id: "00000000-0000-4000-8000-000000000001", lane: { provider: "claude", session_id: "session-a" } } }`。各 oracle は `rec-ok` に 1 つだけ変更を加える。
- `imports-ok`: 許可された importer だけが実装を import する一覧。`config.implementations = ["src/state/file-store.ts"]`、`allowed_importers = ["src/state/file-store.ts", "src/composition-root.ts"]`。
- `doc-ok`: `owner/repo#N` だけを使う文書。

## 4. 候補の oracle

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `CANDIDATE-U-FCR-001` | `rec-ok` | finding なし | 正しい記録を fail にする |
| `CANDIDATE-U-FCR-002` | `rec-ok` から `writer` を除く | `record-writer-missing` (path を持つ) | 欄が無くても通す |
| `CANDIDATE-U-FCR-003` | `writer` から `operator_id`、`machine_id`、`lane.session_id` を 1 つずつ除く (3 件) | それぞれ `record-writer-field-missing`。欠けた欄名を載せる | 一部の欄だけを見る |
| `CANDIDATE-U-FCR-004` | `operator_id` を `alice` にする。`machine_id` を UUID でない文字列にする。`lane.provider` を `gemini` にする。`session_id` を (a) 空文字、(b) 数値 `123`、(c) `null`、(d) 65 文字の英数字、(e) `-abc` (先頭が記号) にする。`session_id` を (f) `alice`、(g) `session-a.1_b` にする | それぞれ `record-writer-field-malformed` (最初の 3 件と (a)〜(e))。(f)(g) は finding なし (形に合えば受理する) | 形を見ず非空だけで通す / `session_id` の型・形を検査しない実装 |
| `CANDIDATE-U-FCR-005` | `session_id` を `someone@example.invalid`、`C:\\Users\\x\\y`、`first last` にする (合成の値) | それぞれ `record-writer-pii-shaped`。finding に値そのものが含まれない (JSON 化した finding に該当の文字列が現れない) | 個人識別子の形を通す / finding 経由で値を漏らす |
| `CANDIDATE-U-FCR-006` | 記録 0 件。`schema_revision` が無い記録。登録簿に無い family の記録 | 順に finding なし、`record-envelope-missing`、本書の finding なし (compat の `record-schema-unknown-family` に任せる)。例外を投げない | 空で例外を投げる / 登録簿外を二重に数える |
| `CANDIDATE-U-FCR-007` | `imports-ok` | finding なし | 許可された import を fail にする |
| `CANDIDATE-U-FCR-008` | 許可外の `src/feature/x.ts` と `dev/tests/y.test.ts` が実装を import する | それぞれ `storage-direct-import` (importer の path を持つ)。`interface_module` の import は通る | test を対象外にする / interface の import まで拒否する |
| `CANDIDATE-U-FCR-009` | `config.implementations = []`。実装の module が増える (新しい path が `implementations` に無いまま import される) | 前者は `storage-config-empty`。後者は検出できないので、実装の一覧を実 repo と照合する test の存在を 016 が固定する | 一覧が空でも何も見ずに通す |
| `CANDIDATE-U-FCR-010` | `doc-ok` | finding なし | 正しい形を fail にする |
| `CANDIDATE-U-FCR-011` | 本文に `#2319` と `see #12 (title)` | それぞれ `issue-ref-bare` (行番号を持つ)。title があっても qualifier が無ければ拒否 | title の併記で通す |
| `CANDIDATE-U-FCR-012` | fenced code block・inline code・URL・見出しの anchor `(#section)`・色コード `#ffffff`・`#12a` の中の `#` | すべて finding なし | 数えるべきでない `#` を数える |
| `CANDIDATE-U-FCR-013` | 猶予の一覧に入れた文書の `#N` と、入れない新規文書の `#N` | 前者は finding なし、後者は `issue-ref-bare` | 新規文書も猶予する / 猶予が効かない |
| `CANDIDATE-U-FCR-014` | 猶予の一覧にある文書から `#N` を除く。一覧に追加を試みる (導入 PR 以外) | 前者は `issue-ref-baseline-stale`。後者は拒否 | 一覧が縮まない / 増やせる |
| `CANDIDATE-U-FCR-015` | `ut-tdd.product.json` が (a) 無い、(b) JSON が壊れている、(c) `schema_version` が違う、(d) `home` が自分の `repository_identity` と違う、(e) 最小の正しい形 | (a) `product-manifest-missing`、(b)(c) `product-manifest-invalid`、(d) `product-manifest-home-mismatch`、(e) finding なし | 1 repo だからと存在を免除する / 壊れた JSON で例外を投げる |
| `CANDIDATE-U-FCR-016` | 実 repo に対して (b) の import 検査と (d) の存在検査を実行する | finding なし (main を赤にしない)。(b) は `src/` を walk して import を集める (`U-MEMORY-018` と同じ形)。`implementations` の一覧が実 repo の実装 module と一致する | 実 repo の既存文書・既存 module で main を赤にする / 一覧を実測せず手書きにする |
| `CANDIDATE-U-FCR-017` | `deriveOperatorId` に、(a) 同じ `repository_identity` と `principal` で `operator_salt` が A と B、(b) 同じ salt で `repository_identity` が違う、(c) 固定の salt と入力で期待値の既知ベクトル (HMAC-SHA256 の先頭 16 桁)、(d) 旧式 `sha256(prefix + repository_identity + principal)` の先頭 16 桁、(e) salt が無い・空・32 byte でない | (a)(b) 値が異なる、(c) 既知ベクトルと一致、(d) (c) と一致しない (salt を使わない実装を検出する)、(e) `actor_unresolved` で書き込みを止める。どの出力・finding・JSON にも `operator_salt` の値が現れない | salt を使わず推測できる hash にする / salt を黙って生成し直す / salt を記録・finding へ漏らす |

## 5. 範囲と実行

- 001〜015 は純関数の fixture テストで、file も git もネットワークも使わない。016 は実 file を読む。
- 実行環境による分岐 (`skipIf` など) は置かない。
- 各 oracle の「反例」を通す実装は、Red の段階で `it.fails` にしたとき緑になってはならない。
- test に載せる値は合成の値だけにする (実在の氏名・メールアドレス・hostname・login を含めない)。
- 既存の `#N` 参照の是正は本書の範囲外である (12/14 の切り替えの後)。
