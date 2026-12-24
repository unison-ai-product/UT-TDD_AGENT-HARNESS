---
title: "L7 lane 宛て通知台帳と hook 境界の配送テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/lane-addressed-notification-ledger.md
status: confirmed
updated: 2026-12-03
issue: 2208
---

# lane 宛て通知台帳と hook 境界の配送テスト設計 (Issue #2208 Phase 0)

状態: candidate。実装済み・Green・confirmed oracle とは扱わない。候補番号の昇格は契約 freeze 後の実装で行う。

対になる設計文書は `dev/docs/design/harness/L6-function-design/lane-addressed-notification-ledger.md` (§2 lane address、§3 台帳 entry、§4 状態、§5 claim・lease・ack、§6 hook 境界、§7 複数 session、§8 移行、§9 project identity)。範囲外は idle wake (Phase 2) と `sweep` (Phase 1)。

## 1. fixture とテストレベル

- fixture の project runtime root、fake clock、注入する session / lane 宣言を使う。実 inbox・実 `.ut-tdd/` を対象にしない。network・`gh`・`git` の呼出は、検査対象の関数・hook の内部で 0 回であることを全 case で記録する。移行の判断に使う PR 状態 (open / merged / closed、exact head) は、検証済みの入力 (`PrStateSnapshot`、`fetchedAt` を含む) として fixture に固定して関数へ渡す。入力の取得 (`gh` など) は検査対象の外にあり、本設計では実行しない。取得失敗・欠落・鮮度切れは入力側の状態として fixture で表し、保留になることを検証する (CANDIDATE-U-LANEWAKE-029)。
- 各 deny 軸は、他の identity を整合させた単独の変異で検証する。
- 期待値の digest・`noticeId` は、L6 §3 の canonical 規則からテスト側で独立に計算して照合する (実装の関数から期待値を組み立てない)。
- 同時 claim の競合は、順序を制御できる注入点 (`link` 直前の hook) で、先着と後着を両方の順で実行する。
- 状態は file の有無で導く契約なので、oracle の「状態」は台帳 directory の file 集合 (`.json` / `.lease.<attempt>` / `.ack` / `.terminal.json`) の前後比較で観測する。

## 2. 契約単位の oracle

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-LANEWAKE-001 | `claude/control`、`codex/author`、空文字、大文字、33 文字の role、`claude/` 、provider が未知の値を `parseLaneAddress` に与える | 先頭 2 つだけ `LaneAddress` を返す。他は `lane_address_invalid`。file write 0 |
| CANDIDATE-U-LANEWAKE-002 | 同じ `{projectId, destination, reference}` で producer・createdAt だけを変えた 2 件を build する。また reference の URL / memoryId / contentHash、destination、projectId を 1 つずつ変える | 前者は同じ `noticeId`。後者はそれぞれ異なる `noticeId`。値はテスト側で独立に計算した sha256 と一致する |
| CANDIDATE-U-LANEWAKE-003 | memory 本文・タイトルを持つ入力から build し、保存された `.json` と `renderLaneNotice` の出力を検査する | 保存 bytes と出力のどちらにも本文・タイトルの文字列が無い。キーは L6 §3 の集合に閉じ、未知キーは build が拒否する |
| CANDIDATE-U-LANEWAKE-004 | 同じ notice を 2 回 publish し、acked 済みの notice を再 publish する | 2 回目は `already_exists` で file bytes 不変。acked / terminal 済みへの再 publish は `already_terminal` で新しい `.json` / `.lease` を作らない (重複配送なし) |
| CANDIDATE-U-LANEWAKE-005 | 同じ notice を 2 session が `link` 直前で競合 claim する (先着を入れ替えて 2 回) | `.lease.1` は 1 つだけ。勝者の `leaseId` が記録され、敗者は write 0・emit 0。順序を入れ替えても結果は対称 |
| CANDIDATE-U-LANEWAKE-006 | 優先でない live session が、譲渡条件 (a)(b) のどちらも満たさないうちに claim する | `claim_not_preferred` で deny。`.lease.*` write 0 |
| CANDIDATE-U-LANEWAKE-007 | claim 済みの session が emit 後に同じ `leaseId` で ack する | `.ack` が 1 つ作られ、状態は acked。同じ ack の再実行は `already_terminal` で bytes 不変 |
| CANDIDATE-U-LANEWAKE-008 (session 置き換え) | session A が claim 後に消え、clock を `LANE_LEASE_MS` 超へ進める。session B が同じ lane で再 claim し、その後に A が古い `leaseId` で ack する | `.lease.1` は残り (削除・rename なし)、B の `.lease.2` が現在の lease になる。A の ack は `lease_lost` で `.ack` write 0。B の ack は成功する |
| CANDIDATE-U-LANEWAKE-027 (期限切れ lease の同時再 claim) | 期限切れの `.lease.1` を session A と B が同時に読む。A が `.lease.2` を作った後に、B が遅れて再 claim を実行する (A 先着・B 先着の両順)。file 操作の記録で、`.lease.*` に対する rename・削除が 0 であることも確かめる | `.lease.2` は 1 つだけ。B は write 0 で `.lease.2` の bytes (leaseId) 不変。`.lease.1` は削除・rename されず残る。新しい lease が退避・失効する経路 0 |
| CANDIDATE-U-LANEWAKE-028 (ack と再 claim の interleaving) | session A が `leaseId` を照合した直後・`.ack` 作成の直前に、session B が期限切れを理由に `.lease.2` を作る注入を入れる。逆順 (B の再 claim が先で A が照合する) も実行する | 注入あり: `.ack` は 1 つ、導出される状態は acked の terminal 1 つで、pending に戻らない。B の後続 ack は `already_terminal`、以後の claim 0。逆順: A は `lease_lost` で `.ack` write 0。いずれの順でも terminal はちょうど 1 つで、通知が 0 回で終端しない |
| CANDIDATE-U-LANEWAKE-009 (TTL・上限) | (i) `expiresAt` の直前 / 等値 / 直後に hook 走査を行う。(ii) lease 期限切れの再配送を `MAX_ATTEMPTS` 回繰り返す | (i) 直前は配送対象、等値・直後は `expired` で terminal を書き配送 0。(ii) 上限到達で `exhausted` の terminal。以後 claim 0 |
| CANDIDATE-U-LANEWAKE-010 | `UT_TDD_LANE` が未設定 / 不正 / `claude/control` の session で SessionStart を実行する | 未設定・不正は `lane-sessions` write 0 で `unbound`。正しい宣言だけ登録され、`lastActiveAt` が fake clock と一致する |
| CANDIDATE-U-LANEWAKE-011 (複数 live session) | 同じ lane に live な session X (`lastPromptAt` が新しい) と Y を登録し、pending を 1 件置く。X と Y の Stop を同時に実行する | X だけが claim・emit・ack する。Y は claim 0・emit 0。`lastPromptAt` が同値のときは `sessionId` の辞書順で小さい方が優先になる |
| CANDIDATE-U-LANEWAKE-012 (譲渡) | (a) 優先 X の `lastActiveAt` が 15 分を超える。(b) X は live のまま pending が `LANE_HANDOFF_MS` を超える | (a)(b) とも Y が claim できる。X の lease が既にあれば Y は claim 0 (CAS が最終の排他)。他 lane の session は (a)(b) でも claim 0 |
| CANDIDATE-U-LANEWAKE-013 (UserPromptSubmit) | pending 2 件の lane で `UserPromptSubmit` を 3 回連続で実行し、その後に pending を 1 件追加して再実行する | 1 回目だけ 1 行を出し、2・3 回目は出力 0 (同じ集合の digest)。追加後は再び 1 行。全回で `.lease` / `.ack` / `.terminal.json` の write 0 (登録の時刻のみ更新)、network 0、`.json` を読む回数は件数に比例せず stat と最小の読取に限る |
| CANDIDATE-U-LANEWAKE-014 | `renderLaneNotice` に各 reference 種別を与える | 出力は 1 行で `noticeId`・lane・reference を含み、本文を含まない。同じ notice の出力は同じ bytes |
| CANDIDATE-U-LANEWAKE-015 (project id 不一致) | (i) entry の `projectId` が現在の identity と異なる。(ii) identity が欠落・不正・drift。(iii) path が namespace の外 (`..`、他 project の root) | (i)(ii)(iii) とも `project_id_mismatch` / `project_identity_unavailable` で deny。emit 0・claim 0・ack 0。別 root への fallback 0。hook は exit 0 (fail-open) |
| CANDIDATE-U-LANEWAKE-016 | 同じ path に異 bytes の entry を publish する | `notice_conflict` で既存 bytes 不変 (上書き 0) |

## 3. hook 境界と配送の oracle

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-LANEWAKE-021 (3 境界 x 2 runtime) | Claude と Codex それぞれの `SessionStart`・`UserPromptSubmit`・`Stop` を、自 lane 宛て pending を置いた fixture で実行する | SessionStart と、Claude の Stop は emit が 1 回かつ ack が 1 つ (Codex の Stop は下記)。UserPromptSubmit は emit 1 行で状態 write 0。`.claude/settings.json` と `.codex/hooks.json` の両方に 3 event の配線が静的に存在する。ただし Codex の Stop は stdout 注入が未確認のため配送対象外とし、Codex の Stop を実行しても emit 0・claim 0 (`.lease.*` write 0)・ack 0 で台帳が不変であることを別 case で確認する (「claim だけして ack しない」状態が作られず、`exhausted` へ進まない) |
| CANDIDATE-U-LANEWAKE-022 (fail-open) | 台帳の読取失敗、schema 不明 entry、lease の書込失敗を注入する | 全 hook が exit 0。emit は 0 または既に確定した分だけで、部分 lease を有効と解釈しない。入力・ターンを止める出力 0 |
| CANDIDATE-U-LANEWAKE-023 (at-least-once) | claim 後・emit 前に落とす。emit 後・ack 前に落とす。それぞれ clock を lease 超へ進めて再実行する | どちらも再 claim され `attempt + 1`。後者は通知が 2 回出るが `noticeId` が同一で、最終的に `.ack` は 1 つだけ。通知が 0 回で terminal になる経路が無い |
| CANDIDATE-U-LANEWAKE-024 (lane 隔離) | `claude/control` 宛てと `codex/author` 宛てを置き、`claude/worker` の session と `codex/author` の session で走査する | `claude/worker` は emit 0・claim 0。`codex/author` は自宛てだけを配送する。他 lane の `.json` を読み出力へ含めない |
| CANDIDATE-U-LANEWAKE-025 (既存経路の不変) | lane 宛て走査を追加した Stop で、session 宛て v4 envelope の配送、既存 `.claim`、既存 terminal marker の前後を比較する | 既存の `waitForClaudeMemory` の結果 (U-MEMWAKE-001 / 005 / 007) と inbox / claim bytes が不変。lane 走査が既存の待機時間を延ばさない |

## 4. 移行の oracle

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-LANEWAKE-017 (分類) | L6 §8 の 6 区分を 1 件ずつ含む fixture (有効 v4 memory、有効 v4 review、PR merged の review、TTL 超、v2 / v3、binding 無効) で preview を実行する | 各 entry が期待区分に分類され、新 `noticeId` はテスト側の独立計算と一致する。preview の write 0。件数は区分の合計と一致する |
| CANDIDATE-U-LANEWAKE-018 (apply の冪等と crash) | apply の途中 (新 notice の作成後・旧 terminal の書込前) で落とし、fake clock を進めて **再 preview してから** 再実行する。続けて 3 回目を実行する | 再 preview の新 `noticeId` と新 notice の bytes (`createdAt`・`expiresAt`・`producer` を含む) は 1 回目と完全に一致し (旧 entry の値の写しで、現在時刻を含まない)、`already_exists` で terminal だけを完了する。`notice_conflict` 0。3 回目は write 0。旧 entry の file は削除されない。新 notice の重複 0。`noticeId` はテスト側が L6 §3 の digest だけから計算した値と一致し、旧 entry id から導いた値とは区別して検証する |
| CANDIDATE-U-LANEWAKE-019 (stale preview) | preview 後に、対象外を含む inbox の entry を追加・削除・bytes 変更して apply する | `snapshot_digest_mismatch` で全件 write 0 |
| CANDIDATE-U-LANEWAKE-020 (23 件の帰着) | 2026-12-03 の実測を模した、宛先 session が存在しない 23 件の fixture で preview と apply を実行する | `readdressed + terminal(各理由) + migration_blocked` = 23 で過不足なし。apply 後に `session_absent` の警告が `migration_blocked` の分を除いて 0。再宛先付けした分は `claude/control` で次の SessionStart / Stop により配送でき、同じ `noticeId` を 2 度配送しない |
| CANDIDATE-U-LANEWAKE-029 (PR 状態の入力と保留) | review 区分の entry に対し、検証済みの `PrStateSnapshot` を (i) open・exact head 一致、(ii) merged、(iii) closed、(iv) head 不一致、(v) 対象 PR の行が無い、(vi) `fetchedAt` が `PR_STATE_MAX_AGE_MS` 超、(vii) 取得失敗を表す入力、として与え、preview する。また preview 後に snapshot を差し替えて apply する | (i) は再宛先付け、(ii)(iii)(iv) は既存理由で終端。(v)(vi)(vii) は推測せず `migration_blocked` (`pr_state_unavailable`) で変更 0。全 case で関数内の network・`gh`・`git` 呼出 0。snapshot は preview digest に含まれ、差し替えは `snapshot_digest_mismatch` で全件 write 0 |
| CANDIDATE-U-LANEWAKE-026 (移行の負系) | `projectId` 不一致の entry、integrity 不一致の entry、他 lane を指定した apply | 前 2 つは `migration_blocked` で変更 0。lane を明示した場合は新 notice の `destination` がその lane になる。移行は hook からは起動できない (hook の entrypoint から apply が到達不能) |

## 5. 検証実行の境界

- 競合・crash・clock の case は fault 注入と fake clock で決定的に実行し、sleep による時間待ちに依存しない。
- 変異の確認: claim の CAS を普通の書込へ置換、期限切れ lease の rename 退避への回帰 (027)、`.ack` 優先の状態導出の削除 (028)、`leaseId` 照合の削除、`noticeId` に createdAt を混入、優先 session 規則の削除、UserPromptSubmit で claim する変更、project 照合の削除を 1 つずつ加え、各変異をちょうど対応する oracle (005、027、028、008、002、011、013、015) が赤にすることを確かめる。
- Claude と Codex の hook 配線は静的 (設定 file の読取) と実行 (fixture での実 hook 呼出) の両方で検証する。Codex の Stop の stdout 注入は実機未確認のため、配送対象外 (no-op) であることだけを検証し、配送の保証に含めない。
- 同一 OS user による file 偽造と lane 宣言の偽装耐性は、本検証の保証と称しない。宣言は申告値であり、digest 整合性とは分けて検証する。
- Red → Green、対象回帰、typecheck、CLI / hook の両 OS smoke、exact HEAD CI、非著者 family の closing review は未実施。本書は docs のみの PR であり、実装を含まない。
