---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_notification_kind
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-notification-kind-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1062
---

> **L6 contract marker**: 本書は通知 (`memory add --notify-claude` / `ut-tdd notify claude`) に種類 `noticeKind` (`action` / `status`) を持たせ、途中経過が Claude の Stop を止めない契約を凍結する。親契約は `state-channel-consolidation.md` (#1062)、配送境界は `lane-addressed-notification-ledger.md` (#2208) で、本書はそれらの決定を変えない。oracle は `dev/docs/test-design/harness/L7-unit/L7-notification-kind-test-design.md` (CANDIDATE-U-NOTIFKIND-001〜015)。Pack issue: unison-ai-product/UT-TDD_AGENT-HARNESS-Pack#46。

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
| 描画 | 現行の `[UT_TDD_CLAUDE_INBOX]` 形式。「再確認して処理してください」の行を持つ。同じ宛先の pending な `status` は末尾に 1 行形式で相乗りする (§4.3) | `[UT_TDD_STATUS]` 形式の 1 行 (§4)。処理の指示を持たない |
| 件数 | 現行どおり (件ごとに配送) | 送り手ごとに最新 1 件へ畳む (§4) |

- Stop hook の待機 (最大 `UT_TDD_CLAUDE_WAKE_MAX_MS`) は `action` だけを待つ。`status` が届いても待機を打ち切らず、延長もしない。
- `status` のために新しい常駐処理・hook・待機を足さない。

## 4. 畳み込みと提示

### 4.1 terminal marker の契約 (`status_superseded` / `status_expired`)

親契約 `state-channel-consolidation.md` §3.1 は `purpose=note` の terminal reason を `claimed` に限っていた。`status` は claim されないので、同節を同じ PR で in-place に改め、許す reason を次の表で定める (許可リストの正本は同節、本表は `status` 側の詳細)。

| 項目 | 定め |
| --- | --- |
| 許す reason (`purpose=note`) | `claimed` / `status_superseded` / `status_expired`。`status_*` は `noticeKind=status` の entry だけに付く。entry が残っている場合、`noticeKind` が `status` でない entry の `status_*` marker は不整合として無効にする |
| marker の schema | v1 通知は `ut-tdd.notification-terminal/v1`、v4 memory entry (`purpose=memory`) は `ut-tdd.claude-inbox-terminal/v1`。どちらも reason の許可集合に上の 2 値を足すだけで、schema と既存 reason の意味は変えない |
| exact keys | `status_expired` は従来の 5 key (v1 note: `{ schema, entryId, reason, terminalAt, purpose }`)。`status_superseded` は 5 key に `supersededBy` (畳み込みで残した entry の完全な `id`) を足した 6 key。`supersededBy` が他の reason の marker にあるもの、`status_superseded` で無いものは unknown / missing key として無効 |
| 再読込 | marker の読み取りは schema で分岐した **既存の厳格 parser** (exact-key 検査込み) を通す。専用の緩い parser を足さない。再読込で有効と読めた marker は pending から外れた状態を再現し、無効な marker は fail-close (その entry を `pending` として扱わず、監査 log に `notice_marker_invalid` を 1 行残して配送対象から除く) |
| 冪等 | 同じ entry に marker が既にあるときは書かない (no-clobber)。古い順の再実行で同じ結果になる |

### 4.2 畳み込みと期限

- **畳み込みの鍵**は `(projectId, destination, producer.provider, producer.sessionId)` (同じ送り手から同じ宛先への `status`)。同じ鍵の `status` は `createdAt` が最新の 1 件だけを `pending` に残し、古いものは terminal reason `status_superseded` とする (削除しない。§4.1 の marker を書く)。同時刻は `id` の辞書順で大きい方を残す。別の送り手の `status` は互いに畳まない。`action` は畳まない。
- 畳み込みは発行時に行い、読み取り側でも最新 1 件だけを選ぶ (発行側の途中失敗に対する二重化)。
- `status` は `createdAt` から 24 時間で terminal reason `status_expired` とする。期限切れの記録は監査 log にも残す (§4.4)。`status` は判断・merge の根拠にならない (根拠は GitHub コメント)。

### 4.3 宛先 (session に固定しない) と提示

`status` の宛先は session ではなく **Claude lane** とする。`target` は `{ scope: "lane", provider: "claude" }` (role を宣言した送り先なら `role` を足す) とし、`target.sessionId` を持たない。明示 session 宛ての `action` と異なり、特定 session が居なくても次の session が提示できる。親 `state-channel-consolidation.md` の通知 entry は `target.scope` の値で形を分岐しており、`scope: "lane"` の key 集合 (`{ scope, provider }` と省略可能な `role`) を exact keys として追加する。`action` は `noticeKind` として `action` のまま扱い、#454 の implicit producer は project/workspace lane target を使う。action claim は既存 `projectId` / `targetWorkspaceId` / wake authority に束縛される。既存の明示 session target action は exact session ID binding を維持し、status の提示・expiry・session別seen規則へ影響しない。`lane-addressed-notification-ledger.md` (#2208) の宣言規則 (`UT_TDD_LANE=<provider>/<role>`) は後続の未配線契約であり、#454 では新しい declaration / ledger を導入しない。`status` は claim しないので、この規則に触れない。`role` を持つ `status` は同じ lane を宣言した session にだけ、`role` の無い `status` は宣言の有無によらずその project の Claude session に提示する。#2208 の台帳が配線された後は、台帳側の宛先規則が優先する。

提示の経路は次の 3 つで、どれも 1 行、`[UT_TDD_STATUS] <送り手> <createdAt> <body 先頭 200 文字>`、`exit 0`、stdout の文脈 (stderr に出さず、「error」「blocking」の語も処理の指示も付けない)。

1. `SessionStart` (新規・resume・clear・compact のいずれも)。pending の `status` を、その session がまだ見ていないものだけ提示する。
2. **`action` への相乗り**: Stop hook が `action` を配送するとき、その配送と同じ block の末尾に、同じ宛先の pending で未提示の `status` を (送り手ごとの最新 1 件、上限 5 件) 同じ 1 行形式で付ける。相乗りのための追加の Stop block・待機・`exit 2` は作らない。`UserPromptSubmit` の配線前でも `status` が届く経路として足す。
3. `UserPromptSubmit` (#1970 / #2208 が配線した後)。
- `status` 専用の hook・待機・常駐は足さない。

- **提示済みの記録**は 2 つ。session ごとの `status-seen/<sessionId>.json` (同じ session へ 2 度出さない。read-only hook の seen digest と同じ規律、#2208 §6) と、entry ごとの no-clobber の `<id>.shown` (どこかの session で 1 度でも出した印。terminal 化はしない)。別の session は `status-seen` が無いので、同じ `status` を 1 度ずつ見る。
- 経路 1〜3 のどれかが働けば、pending の `status` は提示される。**残る欠落**: 経路 3 が未配線の間、既に動いている session S に発行された `status` は、S が新しい `action` を受けるか、S または別 session が SessionStart を迎えるまで提示されない。24 時間以内にどちらも無ければ期限切れになる。この欠落は黙って起こさない (§4.4)。

### 4.4 監査 log

提示と期限切れは `.ut-tdd/logs/claude-memory-wake.jsonl` (既存の監査 log) に 1 行ずつ残す。`status_shown` (entry id、経路 `session_start` / `piggyback` / `user_prompt`、session id)。期限切れは `<id>.shown` の有無で `status_expired` (提示済み) と `status_expired_unshown` (1 度も提示されていない) を区別して記録する。`status_expired_unshown` は読み取りの失敗ではなく損失の記録であり、doctor の件数集計に出せる材料とする。

## 5. 送り手 (Codex adapter) の案内

`AGENTS.md` の managed block (`consumer-generated-instructions.md` §3.5) の案内文を次の趣旨に改める。(a) `--notify-claude` は返事・review 依頼・引き継ぎ (`action`) に使う。(b) 途中経過は `--notify-claude` で送らず、対象の Issue / PR のコメントに書く。(c) どうしても途中経過を送るときは `--notice-kind status` を付ける。これにより途中経過の経路は GitHub コメントの 1 本 (`state-channel-consolidation.md` §2、不変条件 (c)) に揃い、`status` は例外口に留まる。

## 6. 不変条件と機械検査

不変条件: (a) `status` は Stop を止めない、(b) 種類が無い・不明な通知は `action` として届き、1 件も落ちない、(c) `purpose=review` は常に `action`、(d) 同じ送り手の `status` は pending に最新 1 件だけ、(e) 提示に処理の指示と error 表現が出ない、(f) `status` の terminal marker は親の厳格 parser で再読込でき、畳み込みと期限が再起動後も保たれる、(g) pending の `status` には提示の経路が必ずあり、提示されないまま期限切れになった場合は `status_expired_unshown` が監査 log に残る (黙った損失を作らない)。いずれも人手の確認に頼らず、L7 `CANDIDATE-U-NOTIFKIND-001〜015` の機械検査で守る。人 / PO の承認・確認の手順は足さない。

| 関数 | pre | post | invariant |
| --- | --- | --- | --- |
| `resolveNoticeKind(entry) => "action" | "status"` | entry は decode 済み | `action` / `status` のどちらかを返す。key なし・不明値は `action` | 例外を投げない。純関数 |
| `selectStopDeliverable(entries) => ActionEntry[]` | pending の entry 配列 | `action` だけを `createdAt` 昇順で返す | `status` を 1 件も含めない |
| `collapseStatusEntries(entries) => { keep, superseded }` | pending の `status` 配列 | 鍵ごとに最新 1 件と、terminal 対象 (`status_superseded`) の組を返す | `action` を含めない。入力順に依らない |
| `renderStatusLine(entry) => string` | `noticeKind=status` の entry | 1 行の文字列 | 「再確認して処理」「error」「blocking」を含まない。改行を含まない |
