---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_lane_addressed_notification_ledger
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-lane-addressed-notification-ledger-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2208
---

# lane 宛て通知台帳と hook 境界の配送 (Issue #2208 Phase 0)

状態: 起草中。pair-freeze 前であり、実 inbox・実 hook・実 `.ut-tdd/` runtime への適用を許可しない。本書の関数名・schema 名は契約候補であり、実装済みの API ではない。

## 1. 範囲と既存所有境界

#424 (project-scoped な正本 root)、#600 (Codex 宛て wake の inbox)、#454 (宛先 workspace の消滅)、#1970 (UserPromptSubmit の読み取り専用 hook) の延長として、通知の宛先を session から lane に変え、配送を hook 境界で行う契約を定める。

既存の `claude-memory-wake` (`src/runtime/claude-memory-wake.ts`) の v4 session 宛て envelope、`.claim` の CAS、terminal marker は変更しない。lane 宛て台帳はその隣に別 schema で追加し、既存 inbox の意味を変えない。既存 inbox の移行だけが両者に触れる (§8)。

`claude-inbox-explicit-ack.md` (#935) は session 宛て entry を受信側が明示的に確認済みにする契約であり、本書の lane 宛て台帳の ack とは別である。#935 の ACK 契約は lane 宛て台帳へ拡張しない。

対象外 (本書では設計しない):

- idle の session を起こす機能 (Phase 2)。本書の配送は、人の操作または次のターンが来て hook が動いたときにだけ起きる。起こせるように見せない。
- 未配送の通知を検知する `sweep` コマンド (Phase 1)。ただし sweep が読む材料 (`pending` の経過時間) は §4 の状態から導ける。
- Claude の cross-session messaging、`codex app-server`、ACP への依存。
- 通知本文の保存。本文の正本は GitHub (Issue / PR コメント) と HARNESS memory のままとする。
- review request / verdict / merge の権限。通知の ack は review の実施・PASS を意味しない。

## 2. lane の宛先 (LaneAddress)

宛先は `LaneAddress = { provider: "claude" | "codex"; role: LaneRole }` とする。`LaneRole` は `^[a-z][a-z0-9-]{0,31}$` に合う小文字の識別子で、現行の運用語 (`control`、`author`、`reviewer`、`worker`) を例とする。role の集合は閉じない (導入先が lane 名を持つため)。形式に合わない値は typed deny (`lane_address_invalid`) にする。

session は SessionStart で自分の lane を宣言する。宣言の入力は環境変数 `UT_TDD_LANE=<provider>/<role>` とする (例 `claude/control`)。宣言が無い・形式が不正な session は `unbound` とし、lane 宛て通知を claim しない (§7)。宣言は申告であり認証ではない。同一 OS user の偽装耐性を本契約の保証と称しない。

## 3. 台帳 entry (本文を持たない)

台帳は通知の所在と配送状態だけを持つ。本文・要約・タイトルを複製しない。

```
LaneNotice = {
  schema: "ut-tdd.lane-notice/v1"
  noticeId: string            // 下記 digest の hex。entry ID と file 名の stem を兼ねる
  projectId: string           // #424 の repository_identity
  destination: LaneAddress
  producer: { provider; role?: LaneRole; sessionId: string }
  reference:
    | { kind: "issue_comment"; url: string }          // GitHub の Issue / PR コメントの URL
    | { kind: "memory"; memoryId: string; contentHash: string }
  createdAt: string           // UTC ISO 8601
  expiresAt: string           // createdAt + TTL
}
```

- `noticeId = sha256(canonical({ projectId, destination, reference }))`。producer・createdAt は含めない。同じ宛先・同じ参照への再発行が同じ ID になり、配送は重複排除される (dedup)。
- `reference.url` は GitHub の `issues/<N>#issuecomment-<ID>` または `pull/<N>#issuecomment-<ID>` 形式に限る。それ以外は `reference_invalid`。受信側は URL を開かず、参照をそのまま 1 行で提示する (hook は network を呼ばない)。
- `reference.kind: "memory"` は `memoryId` と `contentHash` を持つ。hook は memory の存在を確かめない。解決不能の判定 (`reference_unresolvable`) は移行 (§8) と将来の sweep だけが行う。
- 配置は `<runtimeBusRoot>/lane-notices/<provider>/<role>/` とする (`runtimeBusRoot` は #424 の project namespace の runtime bus)。file は次の 4 種で、状態は file の有無から導く (別の状態 DB を持たない)。
  - `<noticeId>.json`: entry (不変、no-clobber で一度だけ作る)
  - `<noticeId>.lease.<attempt>`: 世代 (attempt) ごとの lease (§5)。世代は 1 から始まり、現在の lease は存在する最大の世代である
  - `<noticeId>.ack`: 配送確認 (terminal)
  - `<noticeId>.terminal.json`: ack 以外の terminal (期限切れ・上限・移行など)
- 同じ path に異 bytes の entry を置こうとしたら `notice_conflict` で deny し、上書きしない (last-write-wins 禁止、#424 §3 と同じ)。

## 4. 状態と terminal

```
pending --claim--> leased --ack--> acked              (terminal)
   |                  |
   |                  +-- lease 期限切れ --> 次の世代の lease を作れる (attempt + 1)
   +-- expiresAt 経過 -----------------> expired      (terminal)
   +-- attempt が MAX_ATTEMPTS ---------> exhausted   (terminal)
   +-- migration / reference 不能 ------> terminal.json の reason で終端
```

| 定数 (既定値、契約候補) | 値 | 根拠 |
|---|---|---|
| `LANE_NOTICE_TTL_MS` | 7 日 | 人が不在でも週末を越えて届くため。`expiresAt` に固定して記録し、後から設定を変えても既存 entry は変わらない |
| `LANE_LEASE_MS` | 15 分 | `CLAUDE_INBOX_BACKLOG_WARN_AGE_MS` と同じ。hook が emit を終えてから ack を書くまでの余裕 |
| `LANE_NOTICE_MAX_ATTEMPTS` | 5 | lease 期限切れによる再配送の上限。無限に再配送しない |
| `LANE_HANDOFF_MS` | 60 秒 | §7 の譲渡条件 (b) |
| `PR_STATE_MAX_AGE_MS` | 10 分 | §8 の PR 状態入力の鮮度上限。超えたら保留 |

terminal reason は `acked`、`expired`、`exhausted`、`readdressed_to_lane` (§8)、`session_absent_expired` (§8)、`legacy_schema_unbound` (§8)、`reference_unresolvable`、`project_id_mismatch` に閉じる。未知の reason の marker は有効な terminal として扱わない。terminal は不可逆で、同じ noticeId の再発行は `already_terminal` を返し、新しい配送を作らない (期限切れ後に同じ参照を再通知したいときは、新しいコメントを作って参照を変える)。

## 5. claim・lease・ack (at-least-once)

配送は at-least-once とし、重複は noticeId の dedup で吸収する。exactly-once は保証しない。

0. **原子的な遷移の定義**: lease・ack・terminal の遷移はすべて「no-clobber の file 作成 1 回」だけで成立し、rename・削除・上書きを使わない。状態は file 集合から次の純関数で導く。(1) `<noticeId>.ack` または有効な `<noticeId>.terminal.json` が存在すれば terminal (acked など)。lease より常に優先する。(2) そうでなければ、存在する最大の世代 N の `.lease.<N>` が現在の lease で、`leaseExpiresAt` 以内なら leased、超えていれば再 claim 可能 (pending 相当)。(3) lease が 1 つも無ければ pending。世代の file 名が排他の単位なので、同じ世代の lease を作れるのは 1 つの session だけである。
1. **claim**: 受信 session が現在の世代 N を読み (無ければ N = 0)、世代 N + 1 の `<noticeId>.lease.<N+1>` を no-clobber (`link` 相当) で作る。ただし N が期限内なら作らない。内容は `{ noticeId, leaseId, sessionId, leasedAt, leaseExpiresAt, attempt: N+1 }`。`leaseId` は claim ごとに新規 (乱数)。claim は完全な payload が公開されるか、存在しないかのどちらかで、空・部分 file を有効な lease と推測しない。作成後に `.ack` / `.terminal.json` を再確認し、存在すれば作った世代は無効として emit しない (状態導出 (1) が優先)。
2. **emit**: claim に成功した session だけが、hook の出力へ通知 1 行 (`noticeId`・宛先 lane・`reference`) を書く。
3. **ack**: emit が成功した (出力を書き終えた) 後で、`<noticeId>.ack` を no-clobber で作る。内容は `{ noticeId, leaseId, attempt }`。作成前に、自分の `leaseId` が現在の世代の lease と一致することを確かめ、一致しなければ `lease_lost` で deny する (期限切れ後に別 session が再 claim した場合、古い session の遅い ack を受けない)。この確認から `.ack` 作成までの間に別 session が次の世代を作る interleaving は排除できないが、状態導出 (1) により `.ack` の存在が常に優先するので、結果は「acked の terminal がちょうど 1 つ」に収束する。再 claim 側の遅い ack は `already_terminal` を返す。この場合の被害は通知の重複だけで、at-least-once の範囲内である。通知が 0 回で terminal になる経路にはならない。
4. **crash**: claim 後・emit 前に落ちた場合、lease の期限が切れた時点で次の世代を claim できる。emit 後・ack 前に落ちた場合も同じ経路で再配送され、通知が重複する (at-least-once)。通知文に `noticeId` を含めるので、受信側は同じ ID を 2 度見ても同じ通知と分かる。
5. **再 claim の競合**: 期限切れの世代 N を複数の session が同時に読んだ場合、世代 N + 1 の作成が no-clobber なので勝者は 1 つで、敗者は何も書かない。遅れて来た敗者が世代 N を再び退避・削除することはできない (rename も削除も無い) ので、新しい世代の lease を壊せない。旧世代の file は削除せず証跡として残る。世代が `LANE_NOTICE_MAX_ATTEMPTS` に達した状態でさらに期限が切れたら、`exhausted` の terminal を no-clobber で作る。

ack は「hook が通知を出力した」ことを意味する。model が読んだ・対応したことは意味しない。対応の完了は本文の正本 (GitHub / memory) 側の返答で表す。

## 6. 配送境界 (両ランタイムの 3 hook)

| hook | 動作 | 状態変更 | 時間・失敗 |
|---|---|---|---|
| `SessionStart` | session の lane を宣言・登録し (§7)、自 lane 宛ての `pending` を claim して emit・ack する | 登録 + claim + ack | 既存 SessionStart の予算内 (#1938)。network・git・gh を起動しない。fail-open |
| `UserPromptSubmit` | 自 lane 宛ての `pending` (と lease 期限切れ) の **件数だけ** を調べ、前回表示した件数集合の digest と変わったときに 1 行を出す | **なし** (登録の `lastPromptAt` / `lastActiveAt` を除く) | file の stat と最小の読取のみ。#1970 と同じ予算。fail-open で入力を止めない |
| `Stop` | 自 lane 宛ての `pending` を 1 回だけ走査し、claim・emit・ack する。新しい待機を足さない。**Codex の Stop は未確認のため何もしない** (下記) | claim + ack (Claude のみ) | 既存 Stop の予算内。fail-open |

- `UserPromptSubmit` は claim も ack もしない。「未読がある」という知らせだけで、配送の確定は SessionStart / Stop が行う。表示済み digest は session ごとに `lane-notice-seen/<sessionId>.json` へ置き、同じ集合を 2 度出さない (#1970 の「1 度だけ」)。
- Claude の `Stop` は既存の `hook claude-memory-wake` の待機とは別の 1 回走査とし、待機の中で lane 通知を待たない。session 宛ての v4 envelope の配送は変えない。
- Codex の hook は `.codex/hooks.json` の `SessionStart` / `UserPromptSubmit` / `Stop` に配線する。Codex の Stop が stdout を文脈へ注入できるかは未確認である。確認できるまで **Codex の Stop は配送対象から外す**。claim も emit も ack も行わず、台帳に何も書かない (配線は置くが no-op)。「claim だけして ack を抑止する」状態は、lease 期限ごとの再試行で参照を一度も届けずに `exhausted` になりうるため作らない。Codex の配送は、出力が文脈へ取り込まれる境界 (SessionStart) だけを根拠とし、`UserPromptSubmit` の件数通知は読み取り専用の補助的な知らせとする。Codex の Stop を配送対象へ戻す条件は、実機で stdout 注入を確認し、その証跡を本書へ追記することである (§12-5)。
- どの hook も、台帳の読取失敗・schema 不明・project 不一致では emit も claim もせず、hook 全体は fail-open で exit 0 とする (入力・ターンを止めない)。

## 7. 同じ lane の複数 session

session は SessionStart で `lane-sessions/<sessionId>.json` へ `{ sessionId, lane, startedAt, lastActiveAt, lastPromptAt }` を登録する。`lastActiveAt` は SessionStart・UserPromptSubmit・Stop で更新する。`lastPromptAt` は UserPromptSubmit だけが更新し、人が使っている session の目印とする。

- **live**: `now - lastActiveAt` が `CLAUDE_INBOX_BACKLOG_WARN_AGE_MS` (15 分) 以内の session。これを超えた登録は live に数えない。
- **claim の優先**: 自 lane の live session のうち、`lastPromptAt` が最も新しい session (同値なら `sessionId` の辞書順で小さい方) だけが claim してよい。人が今使っている session に届ける。
- **譲渡**: 優先 session 以外が claim できるのは、(a) 優先 session が live でなくなったとき、または (b) 通知が `pending` のまま `LANE_HANDOFF_MS` を超えたときに限る。(b) は、優先 session で hook が走らず通知が滞留しないための逃げ道で、排他の最終手段は常に lease の CAS なので二重 claim は起きない。
- **session の置き換え**: 優先 session が消える・置き換わると、その session の lease は期限切れで `pending` に戻り (§5-4)、新しい session が同じ lane を宣言していれば次の hook 境界で claim できる。宛先が lane なので、宛先の消滅で永久に届かなくなる状態 (#454) は起きない。
- **unbound な session**: lane を宣言しない session は登録されず、claim できない。lane 宛て通知は他 lane の session へは決して配送しない。

## 8. 既存の session 宛て envelope の移行

現行の session 宛て envelope (`claude-inbox/v4`。2026-12-03 朝に 23 件が `session_absent` で滞留) は、次の手順で再宛先付けまたは終端する。全件が台帳 entry か terminal marker か `migration_blocked` の報告のいずれかに帰着し、無言で残るものも無言で消えるものも無い。

対象は `<runtimeBusRoot>/claude-memory-wake/` の、claim も terminal も無い entry である。

| 区分 | 条件 | 結果 |
|---|---|---|
| lane へ再宛先付け | v4 かつ binding (`envelope-bindings`) が有効、memory purpose、`createdAt` から `LANE_NOTICE_TTL_MS` 以内、宛先 provider が claude | 既定の宛先 lane `claude/control` で `LaneNotice` を作る (`reference` は `{ kind: "memory", memoryId, contentHash }`)。旧 entry は `readdressed_to_lane` で終端し、新 `noticeId` を記録する。`noticeId` は §3 の digest である |
| review の再宛先付け | v4 かつ review purpose。既存の `evaluateClaudeInboxTerminal` が非 terminal (PR open、exact head 一致) かつ TTL 以内 | memory purpose と同様に再宛先付けする (`reference` は request の memory 側) |
| 既存理由で終端 | review で PR merged / closed / head 置換 | 既存の terminal marker の reason (`pr_merged` など) をそのまま使う。再宛先付けしない |
| 期限切れで終端 | `createdAt` から TTL を超えた | `session_absent_expired` |
| legacy で終端 | v2 / v3 (宛先が session に束縛されていない) | `legacy_schema_unbound`。再宛先付けしない |
| 保留 | binding 無効・欠落、envelope integrity 不一致、`projectId` 不一致、`reference` が作れない、review の PR 状態が下記の入力として得られない・古い (`pr_state_unavailable`) | 変更せず `migration_blocked` として報告に挙げる。推測で補わない |

- 既定の宛先 lane `claude/control` は、現行で session 宛ての Claude envelope を受けるのが GUI の常駐 lane だけであることに基づく既定である。別の lane へ向けたいときは、preview で lane を明示指定する。
- 手順は **preview** (read-only。対象 entry・区分・新 `noticeId`・inbox snapshot digest を返す) と **apply** (preview の digest を提示した場合だけ書く) の 2 段にする。apply は、preview 後に inbox が変わっていれば `snapshot_digest_mismatch` で全件 write 0 とする。#935 の承認の考え方を踏襲するが、`memory inbox-ack` とは別の経路で、実装時に `ut-tdd memory` group へ置く (hook からは呼ばない)。
- **移行の noticeId と固定 payload**: 移行で作る notice の `noticeId` は §3 と同じ `sha256(canonical({ projectId, destination, reference }))` の 1 つだけである (旧 entry id からは導かない)。`reference` は旧 entry の `memoryId` / `contentHash` から決まり、`destination` は preview で確定した lane なので、同じ旧 entry・同じ lane なら常に同じ `noticeId` になる。payload の他の欄も再生成しない。`createdAt` は旧 entry の `createdAt`、`expiresAt` は旧 `createdAt` + `LANE_NOTICE_TTL_MS`、`producer` は旧 envelope の producer (欠落時は固定値 `{ provider: "claude", sessionId: "migration" }`) をそのまま写す。現在時刻・乱数・実行回数を payload に入れない。これにより crash 後に再 preview して apply しても、新 notice の bytes は 1 回目と同一で `already_exists` (冪等) になり、`notice_conflict` にならない。
- apply は entry ごとに **新 notice を先に** no-clobber で作り、その後に旧 entry の terminal marker を書く。途中で落ちても、再実行 (再 preview を含む) は同じ `noticeId` を `already_exists` として扱い、terminal marker だけを完了する。旧 entry の file は削除しない。
- **PR 状態の入力 (`PrStateSnapshot`)**: review 区分の判断 (PR open / merged / closed、exact head) は、migration 関数自身が network・`gh`・`git` を呼ばず、呼び出し側が事前に取得して渡す検証済みの入力だけを使う。入力は PR ごとに `{ pr, state, headSha, fetchedAt, source }` で、`source` は取得手段の識別子 (例 `gh_pr_view`)、取得は migration 関数の外 (CLI の wrapper) で行う。`fetchedAt` が `PR_STATE_MAX_AGE_MS` (10 分、契約候補) より古い、対象 PR の行が無い、取得に失敗した、`headSha` の形式が不正、のいずれでも推測せず、その entry を `migration_blocked` (`pr_state_unavailable`) として保留する。snapshot は preview の snapshot digest に含め、apply は preview と同じ snapshot を使う (取り直さない)。memory purpose の entry は PR 状態を使わない。
- 完了条件: preview の件数が `readdressed + terminal(各理由) + migration_blocked` に過不足なく分解され、実 inbox に対する apply 後、`session_absent` の警告が `migration_blocked` の分を除いて 0 になる。

## 9. project identity (#424) と fail-close

- 書込・読取・claim・ack のすべてで、`projectId` は HEAD の `ut-tdd.project.json` の `repository_identity` と照合する。台帳の path は #424 の project namespace の下に限り、他 project の path を受け付けない。
- entry の `projectId` が現在の identity と異なる、identity が欠落・不正・drift している、path が namespace の外へ出る場合は、`project_id_mismatch` / `project_identity_unavailable` として deny する。本文・通知・claim・ack を共有しない。無音で別の root へ fallback しない。
- global な領域には何も置かない。

## 10. 関数契約 (候補)

| 関数 | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- |
| `parseLaneAddress(raw: string) => LaneAddress \| Deny` | なし | 形式に合えば `LaneAddress`、合わなければ typed deny | role の正規表現に閉じる | CANDIDATE-U-LANEWAKE-001 |
| `buildLaneNotice(input: LaneNoticeInput) => LaneNotice` | project identity 検証済み | `noticeId` が `{projectId, destination, reference}` だけから決まる entry | 本文・要約を持たない | CANDIDATE-U-LANEWAKE-002 / 003 |
| `publishLaneNotice(root: string, notice: LaneNotice) => PublishResult` | root は project namespace 配下 | no-clobber で 1 度だけ書く | 同じ ID・異 bytes は conflict | CANDIDATE-U-LANEWAKE-004 / 016 |
| `registerLaneSession(root: string, input: SessionInput) => RegisterResult` | なし | 登録を作成・更新する。lane 未宣言は登録 0 | 認証を主張しない | CANDIDATE-U-LANEWAKE-010 |
| `selectLaneClaimant(root: string, lane: LaneAddress, now: Date) => SessionId \| undefined` | なし | 優先 session を 1 つ返す (§7) | 他 lane の session を返さない | CANDIDATE-U-LANEWAKE-011 / 012 |
| `claimLaneNotice(root: string, id: string, session: SessionId, now: Date) => ClaimResult` | session が優先または譲渡条件を満たす | 次の世代の lease を no-clobber で作る | 同時 claim の勝者は 1 つ。敗者は write 0。rename・削除なし | CANDIDATE-U-LANEWAKE-005 / 006 |
| `ackLaneNotice(root: string, id: string, leaseId: string) => AckResult` | emit 成功 | 同じ `leaseId` のときだけ ack を作る | 古い lease の ack は `lease_lost` | CANDIDATE-U-LANEWAKE-007 / 008 / 027 / 028 |
| `peekLaneNotices(root: string, lane: LaneAddress, seenDigest: string) => PeekResult` | なし | 件数と digest を返す | 状態 write 0 (登録の時刻を除く)、network 0 | CANDIDATE-U-LANEWAKE-013 |
| `renderLaneNotice(notice: LaneNotice) => string` | なし | `noticeId`・lane・`reference` を含む 1 行 | 本文を含まない | CANDIDATE-U-LANEWAKE-014 |
| `previewSessionEnvelopeMigration(root: string, opts: MigrationOpts) => MigrationPreview` (`opts` は `lane` と検証済みの `prStates: PrStateSnapshot[]` を持つ) / `applySessionEnvelopeMigration(root: string, preview: MigrationPreview) => MigrationResult` | apply は preview digest が一致 | §8 の区分に全件が帰着 | 旧 file を削除しない。再実行は冪等 | CANDIDATE-U-LANEWAKE-017 から 020 / 029 |

## 11. 実装への引き渡し条件

- 本書と対の L7 (`dev/docs/test-design/harness/L7-unit/L7-lane-addressed-notification-ledger-test-design.md`) を pair-freeze し、非著者 family の review を受けるまで、`src/` を実装しない。
- 実装の前提順序: #1938 (SessionStart の予算) の Green、続いて #1970 (UserPromptSubmit) の Green。本書の `UserPromptSubmit` の動作は #1970 の契約に従い、矛盾したら #1970 を優先して本書を更新する。
- `src/runtime/claude-memory-wake.ts` の既存 API (`waitForClaudeMemory`、`publishClaudeInboxEntry` ほか) の signature は変えない。`memory add --notify-claude` の宛先 lane 化は、lane 宛て publish を足す別の変更として扱う (session 宛て経路の既定を切り替える時期は、移行の apply が実 inbox で成功した後)。
- Phase 1 の `sweep` と Phase 2 の idle wake は別の Issue / pair で設計する。

## 12. 未解決の設計判断

1. **lane の宣言方法**: 本書は環境変数 `UT_TDD_LANE` とした。GUI (VS Code) の session が環境変数を設定できるかは未実測であり、設定できない場合は `session start` の引数または project の設定 file からの宣言が必要になる。この導入面は既存の契約から一意に決まらない。
2. **lane role の集合**: 閉じた列挙にするか、導入先の自由な識別子にするか。本書は自由な識別子 (形式のみ検査) とした。
3. **既定の移行先 lane**: 23 件の既定を `claude/control` とした。Claude の GUI lane が control 以外の名で宣言される場合は preview で上書きする。
4. **定数の値** (TTL 7 日、lease 15 分、最大 5 回、譲渡 60 秒) は既存の定数 (15 分) と運用の推測による既定であり、実測で決めていない。
5. **Codex の Stop hook の stdout 注入**: #600 でも未確認。確認できるまで、Codex 側の Stop は claim も含めて配送対象から外す (§6)。確認後に対象へ戻す。
