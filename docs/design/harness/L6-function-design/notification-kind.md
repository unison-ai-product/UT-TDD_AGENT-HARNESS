---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_notification_kind
pair_artifact: docs/test-design/harness/L7-notification-kind-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1062
---

> **L6 contract marker**: 本書は通知 (`memory add --notify-claude` / `ut-tdd notify claude`) に種類 `noticeKind` (`action` / `status`) を持たせ、途中経過が Claude の Stop を止めない契約を凍結する。親契約は `state-channel-consolidation.md` (#1062)、配送境界は `lane-addressed-notification-ledger.md` (#2208) で、本書はそれらの決定を変えない。oracle は `docs/test-design/harness/L7-notification-kind-test-design.md` (CANDIDATE-U-NOTIFKIND-001〜010)。Pack issue: unison-ai-product/UT-TDD_AGENT-HARNESS-Pack#46。

# 通知の種類 `noticeKind` — 関数設計 (Pack#46)

Pack#46 (v0.2.0-canary.15) の実測: Codex が `memory add --notify-claude` で途中経過を約 5 分おきに送り、1 つの Claude セッションに 46 件が届いた。手を動かす必要があったのは数件だけだった。配送は Stop hook の `exit 2` (blocking) なので、途中経過のたびに Claude のターンが 1 つ消費され、画面には「blocking error」と「再確認して処理してください」が並ぶ。本節は通知に **種類** を持たせ、途中経過が Stop を止めない契約を足す。経路の正本 (GitHub コメント)・通知レコードの置き場 (`state-channel-consolidation.md` §2.1)・lane 宛て台帳 (#2208) の決定は変えない。

## 1. 種類と既定値

| `noticeKind` | 意味 | Stop を止めるか | 例 |
| --- | --- | --- | --- |
| `action` | 受け手が手を動かす必要がある通知 | 止める (現行の配送を維持) | 返事・review 依頼・引き継ぎ |
| `status` | 受け手が何もしなくてよい途中経過 | **止めない** | 「#xxxx は検証中」 |

- **既定値は `action`** (種類が無い・不明なときも `action` として扱う)。理由 (fail-closed の向き):
  1. 取りこぼしの害が非対称である。`action` を `status` に誤分類すると review 依頼や引き継ぎが黙って落ち、merge の遅れや lane の停止になるが、気づく手段が無い。`status` を `action` に誤分類した害は現状 (余分なターンが 1 つ) と同じで、可逆かつ観測できる。
  2. 後方互換。既に inbox にある entry、種類を知らない旧 adapter・旧 Pack が書く entry は種類 key を持たない。これらを `status` に倒すと、移行中に action が静かに消える。
  3. `status` は送り手が明示して初めて成立する (opt-in)。途中経過を減らす責任は、種類を選べる送り手 (Codex adapter の案内、§5) 側に置く。
- `purpose=review` は常に `action` とする。`purpose=review` かつ `noticeKind=status` の発行は `notice_kind_conflict` で拒否する。review request が Stop を止めない状態を機械で作らない。

## 2. 発行口と検証

- `ut-tdd notify claude --notice-kind <action|status>` と、移行期間中の `memory add --notify-claude --notice-kind <action|status>` に、省略可能な `--notice-kind` を足す。省略時は `action`。別名や環境変数は足さない。
- `noticeKind` は通知 entry の省略可能な key (`ut-tdd.notification/v1` と provider 版 v4 の memory entry の両方) とする。key が無い entry も有効で、`action` と読む。exact-key 検査は「`noticeKind` を持つ / 持たない」の 2 通りの key 集合を許し、それ以外の unknown key は従来どおり受理しない。`envelopeDigest` の preimage は変えない (種類は配送の振る舞いであって、通知の同一性ではない)。
- 値が `action` / `status` 以外のときは発行側で `notice_kind_invalid` として exit 1 とし、**何も書かない**。`memory add --notify-claude` では検査を `writeMemory` の前に置く (memory 本体だけが書かれて通知が失敗する状態を、この失敗では作らない)。読み取り側 (すでに書かれた entry) の値が不明な場合は、落とさず `action` として扱い、監査 log に `notice_kind_unknown` を 1 行残す。
- lane 宛て台帳 (#2208、`lane-addressed-notification-ledger.md`) は同じ語彙・同じ既定値を継承する。台帳 entry への key の追加は #2208 の契約 PR で行い、本書は台帳の schema を変えない。

## 3. 配送の振る舞い

| 場面 | `action` | `status` |
| --- | --- | --- |
| Stop hook (`hook claude-memory-wake`) の選択 | 現行どおり claim して配送し `exit 2` | **選択しない**。claim せず、待機を終わらせず、`exit 2` を出さない |
| 描画 | 現行の `[UT_TDD_CLAUDE_INBOX]` 形式。「再確認して処理してください」の行を持つ | `[UT_TDD_STATUS]` 形式の 1 行 (§4)。処理の指示を持たない |
| 件数 | 現行どおり (件ごとに配送) | 送り手ごとに最新 1 件へ畳む (§4) |

- Stop hook の待機 (最大 `UT_TDD_CLAUDE_WAKE_MAX_MS`) は `action` だけを待つ。`status` が届いても待機を打ち切らず、延長もしない。
- `status` のために新しい常駐処理・hook・待機を足さない。

## 4. 畳み込みと提示

- **畳み込みの鍵**は `(projectId, target, producer.provider, producer.sessionId)` (同じ送り手から同じ宛先への `status`)。同じ鍵の `status` は `createdAt` が最新の 1 件だけを `pending` に残し、古いものは terminal reason `status_superseded` とする (削除しない。terminal marker に残す)。同時刻は `id` の辞書順で大きい方を残す。別の送り手の `status` は互いに畳まない。`action` は畳まない。
- 畳み込みは発行時 (新しい `status` を書くとき、同じ鍵の古い `pending` を terminal にする) に行い、読み取り側でも最新 1 件だけを選ぶ (発行側の途中失敗に対する二重化)。
- 提示の境界は `SessionStart` の digest と、`UserPromptSubmit` (#1970 / #2208 が配線する、受け取る側の hook) の 2 つだけとする。提示は 1 行、`[UT_TDD_STATUS] <送り手> <createdAt> <body 先頭 200 文字>`、stdout の文脈として出し、`exit 0`。stderr には出さず、「error」「blocking」の語も、処理の指示も付けない。
- 同じ `status` を同じ session へ 2 度出さない。表示済みの id 集合は session ごとの `status-seen/<sessionId>.json` (read-only hook が書く既存の seen digest と同じ規律、#2208 §6) に置く。`UserPromptSubmit` が未配線の間は `SessionStart` だけで提示し、`pending` のまま留める (落とさない)。
- `status` は提示の有無によらず、`createdAt` から 24 時間で terminal reason `status_expired` とする。`status` は判断・merge の根拠にならない (根拠は GitHub コメント、§2)。

## 5. 送り手 (Codex adapter) の案内

`AGENTS.md` の managed block (`consumer-generated-instructions.md` §3.5) の案内文を次の趣旨に改める。(a) `--notify-claude` は返事・review 依頼・引き継ぎ (`action`) に使う。(b) 途中経過は `--notify-claude` で送らず、対象の Issue / PR のコメントに書く。(c) どうしても途中経過を送るときは `--notice-kind status` を付ける。これにより途中経過の経路は GitHub コメントの 1 本 (`state-channel-consolidation.md` §2、不変条件 (c)) に揃い、`status` は例外口に留まる。

## 6. 不変条件と機械検査

不変条件: (a) `status` は Stop を止めない、(b) 種類が無い・不明な通知は `action` として届き、1 件も落ちない、(c) `purpose=review` は常に `action`、(d) 同じ送り手の `status` は pending に最新 1 件だけ、(e) 提示に処理の指示と error 表現が出ない。いずれも人手の確認に頼らず、L7 `CANDIDATE-U-NOTIFKIND-001〜010` の機械検査で守る。人 / PO の承認・確認の手順は足さない。

| 関数 | pre | post | invariant |
| --- | --- | --- | --- |
| `resolveNoticeKind(entry) => "action" | "status"` | entry は decode 済み | `action` / `status` のどちらかを返す。key なし・不明値は `action` | 例外を投げない。純関数 |
| `selectStopDeliverable(entries) => ActionEntry[]` | pending の entry 配列 | `action` だけを `createdAt` 昇順で返す | `status` を 1 件も含めない |
| `collapseStatusEntries(entries) => { keep, superseded }` | pending の `status` 配列 | 鍵ごとに最新 1 件と、terminal 対象 (`status_superseded`) の組を返す | `action` を含めない。入力順に依らない |
| `renderStatusLine(entry) => string` | `noticeKind=status` の entry | 1 行の文字列 | 「再確認して処理」「error」「blocking」を含まない。改行を含まない |
