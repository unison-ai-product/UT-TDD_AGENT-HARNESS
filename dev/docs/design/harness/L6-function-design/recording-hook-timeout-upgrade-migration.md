---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_recording_hook_timeout_upgrade_migration
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-recording-hook-timeout-upgrade-migration-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-07
issue: 2266
---

> **L6 contract marker**: `migrateCanary7RecordingHooks(repoRoot: string, fault?: (barrier: string) => void) => readonly string[]` は unit-test-granularity contract である (未実装の目標契約)。書き換えた file の repo 相対 path (`.claude/settings.json`、`.codex/hooks.json` の順) を返し、書き換える entry が無い file には書き込まない。DbC は §6 にまとめる。oracle は `dev/docs/test-design/harness/L7-unit/L7-recording-hook-timeout-upgrade-migration-test-design.md` の `CANDIDATE-U-RECHOOKMIG-001`〜`013` が固定する。

# 版上げでの canary.7 の記録 hook の timeout の移行 — 関数設計 (issue #2266、親 #1057)

予算の値と扱いは [hook-timeout-budget.md](hook-timeout-budget.md) (#1057) が定める。guard の移行は [guard-timeout-upgrade-migration.md](guard-timeout-upgrade-migration.md) (#2091) が定める。本書は、canary.7 から in-place で版上げした consumer に残る記録 hook の `timeout: 5` を、現行の予算 `hookTimeoutSeconds(id)` へ移す移行だけを定める。

## 1. 事象と前提 (実測とコード)

- canary.7 の template (`21269b773:src/setup/templates.ts`) は、Claude の PostToolUse (384 行) と Stop の session summary (397 行) を `timeout: 5` で書いた。Claude の SessionStart は 30 (#835)、SubagentStop は 5、claude-memory-wake は 930。Codex の `.codex/hooks.json` は guard 2 本・SessionStart・PostToolUse・Stop がすべて 5 (444〜492 行)。
- c458565d3 (2026-10-16、canary.8 に入った) は Claude の PostToolUse・Stop と Codex の記録 hook 3 本を 30 にした。Codex の guard は 5 のまま残った。5649fd84d (canary.11) からすべて 60 である。
- 版上げの移行 `migrateCanary7ClaudeGuards` (`src/setup/consumer-claude-guard-migration.ts`) は `.claude/settings.json` の `hooks.PreToolUse` の guard 2 本だけを書き換える。`.codex/hooks.json` を書き換える移行は `src/setup/` に無い。
- 新規 setup と setup の confirm 上書きでは、記録 hook は 60 になる (`src/lint/project-hook.ts` の `REQUIRED`)。
- Pack #12 の報告 (canary.7、Windows) は、PostToolUse 5,443 ms・session summary 7,181 ms を実測し、Claude と Codex の両方の設定でこの 2 本が 5 だったと述べている。Pack #23 の consumer は canary.7 から canary.11 へ in-place で上げている。
- 呼び出し点は 2 つある。版上げの `update` (`src/setup/consumer-runtime-transaction.ts` の `migrateCanary7ClaudeGuards(repoRoot)`、`written` は `[consumerClaudeSettingsPath]` に固定) と、同版の再実行の replay (`src/setup/index.ts` の `replayCanary7ClaudeGuardMigration(consumerRoot)`)。

## 2. 判断 (advisor の記録)

- 2026-12-07、`claude-fable-5-2`、`--decision design` (issue #2266 本文): 5 の記録 hook を移行する。guard だけ 60 にして PostToolUse を 5 に残すのは、hook-timeout-budget.md §4.2 が退けた非対称 (guard は通るのに、その入力の記録が落ちる) である。方式は guard の移行と同じ契約 (公開した Pack が生成した標準 entry と deep-equal、かつ timeout が 5 のときだけ移す) から決まり、高影響境界ではない。canary.8〜10 が書いた 30 は移行しない。
- 2026-12-07、`claude-fable-5-2`、`--decision design` (Codex の範囲): 案 A (Codex の記録 hook を本 slice に含める) を条件付きで採る。案 B (Codex の guard も含める) は照合表が canary.7〜10 の 4 版ぶん要り、#2266 の受け入れ条件の外なので退ける。案 C (Codex を範囲外) は、同じ不具合を Codex 側だけ残す理由が無く、Codex の command 文字列 (`codexCommandString(wrapperHookArgs(id))`、`src/lint/hook-invocation.ts`) が canary.7 から不変で照合対象を 1 形に確定できるので退ける。採る条件として、(1) 2 つの呼び出し点と `written` の扱いを明記する、(2) 走査を (file, event, 表) で共有して複製しない、(3) 実 bytes の fixture を Red の前提にする、(4) Codex の guard の追跡 Issue を本設計の merge 前に #1057 の sub-issue として起票する、(5) 30 を移行しない根拠を実害に基づいて書く、を本書に取り込んだ (§3〜§5)。

- 2026-12-07、非著者 review (Codex、r1) の指摘: §4 の部分的な失敗からの収束を契約にしながら、L7 に失敗の oracle が無かった。§4 に失敗の注入点を定め、L7 に `CANDIDATE-U-RECHOOKMIG-013` を足した。r2 の指摘 (bytes の同一だけでは同じ bytes の再保存を検出できない) を受け、§6 の invariant を「書き込みを行わない」に強め、013 は書き込みの回数を fs の spy で観測する。

## 3. 範囲

移行する (移行元 → `hookTimeoutSeconds(id)`、現在 60)。

| file | event | hook id | 移行元の entry (matcher object 全体) |
|---|---|---|---|
| `.claude/settings.json` | `PostToolUse` | `post-tool-use` | `{ matcher: "Edit\|Write\|MultiEdit\|Bash\|PowerShell", hooks: [{ type: "command", command: "node", args: wrapperHookArgs("post-tool-use"), timeout: 5, statusMessage: "session-log: post tool use (fail-open)" }] }` |
| `.claude/settings.json` | `Stop` | `session-summary` | `{ hooks: [{ type: "command", command: "node", args: wrapperHookArgs("session-summary"), timeout: 5, statusMessage: "session-log: PLAN digest summary (fail-open)" }] }` |
| `.codex/hooks.json` | `SessionStart` | `session-start` | `{ hooks: [{ type: "command", command: codexCommandString(wrapperHookArgs("session-start")), timeout: 5, statusMessage: "session-log: session start (fail-open)" }] }` |
| `.codex/hooks.json` | `PostToolUse` | `post-tool-use` | `{ matcher: "apply_patch\|write_file\|exec_command\|local_shell\|Bash", hooks: [{ type: "command", command: codexCommandString(wrapperHookArgs("post-tool-use")), timeout: 5, statusMessage: "session-log: post tool use (fail-open)" }] }` |
| `.codex/hooks.json` | `Stop` | `session-summary` | `{ hooks: [{ type: "command", command: codexCommandString(wrapperHookArgs("session-summary")), timeout: 5, statusMessage: "session-log: PLAN digest summary (fail-open)" }] }` |

移行先 (`next`) は、移行元の entry の `timeout` だけを `hookTimeoutSeconds(id)` に置き換えた entry である。`statusMessage` は canary.7 の文言 (`PLAN digest summary`) のまま保ち、現行の新規生成物の文言 (`work digest summary`) へは変えない。guard の移行が `statusMessage` を保つのと同じ規律であり、「timeout だけを変え、他の値は変えない」と一致する。移行先の値は数値を移行側に持たず、`hookTimeoutSeconds(id)` から取る。Codex の 60 は、現行の新規生成物 (`src/setup/templates.ts` の `adapter/.codex/hooks.json`) が既に書いている値と同じである。

移行しないもの。

- **30 (canary.8〜10 の記録 hook、canary.7 の Claude の SessionStart)**: 5 は Pack #12 で時間切れを観測した値そのものであり、残すと実害がある。30 では実害を観測していない。加えて、Pack #12 の報告者は canary.7 形のまま手で 30 にしており、標準の 30 と区別できない。実害の無い値を、利用者の設定と区別できないまま書き換えない。canary.8〜10 から来た consumer の記録 hook は 30 のまま残る。これは本書の既知の残差である。
- **Claude の SubagentStop (5)**: 現行の予算も 5 (`hookTimeoutSeconds("subagent-stop")`) なので、移行元と移行先が同じになり、表に入らない。
- **Claude の claude-memory-wake (930)**: 予算と同じ値である。Stop の配列は 2 entry を持つが、session summary の matcher object だけを照合する。
- **Codex の guard (agent-guard・work-guard の 5)**: 本書の範囲外とし、#1057 の sub-issue #2293 で追う (§7)。
- **公開していない組合せ**: canary.7 の文言以外の `statusMessage`、`timeout` 5 以外、フィールドの追加・削除、別の matcher は書き換えない。

## 4. 方式

- **走査の共有**: `src/setup/consumer-claude-guard-migration.ts` の `migrateSettingsBytes` は `hooks.PreToolUse` に固定されている。これを (event 名, 移行表) を受ける走査に一般化し、guard の移行 (Claude の `PreToolUse`) と本書の移行 (Claude の `PostToolUse`・`Stop`、Codex の `SessionStart`・`PostToolUse`・`Stop`) が同じ走査を使う。走査の複製を作らない。照合は従来どおり、entry の JSON 値の deep-equal と、token 数の一致 (重複 key などで JSON 値が同じでも bytes の形が違う entry を除く) の両方を要する。一致した entry だけを、元の字下げと改行 (`\r\n` を含む) で再描画し、他の bytes を保つ。
- **書き込み**: file ごとに、従来の方式 (一時 file、競合検知、atomic rename、mode の保持) で書く。file の読み取りの前提 (通常 file、symlink でない、UTF-8、JSON) も `snapshotSettings` と同じである。Claude の `.claude/settings.json` は、guard の移行の書き込みの後に、本書の移行がその結果の bytes を読み直して書く (2 回の書き込みになりうる)。各書き込みは独立に冪等である。
- **呼び出し点**: `update` (`consumer-runtime-transaction.ts`) は `migrateCanary7ClaudeGuards(repoRoot)` の直後に `migrateCanary7RecordingHooks(repoRoot)` を呼ぶ。`written` は、どちらかが `.claude/settings.json` を書いたときに `consumerClaudeSettingsPath` を 1 回、`.codex/hooks.json` を書いたときにその path を、この順で並べる。replay の `replayCanary7ClaudeGuardMigration` も、guard の移行の後に同じ関数を呼ぶ。例外の包み方 (`consumer_runtime_indeterminate:post_publish` と `consumer_runtime_indeterminate:settings_migration`) は変えない。
- **部分的な失敗**: 2 つの file の書き換えは原子的ではない。Claude の書き換えが成功した後に Codex で例外になると、`consumer_runtime_indeterminate:post_publish` になり、Claude だけが移行済みで残る。同じ Release の setup の再実行 (replay) は、移行済みの file を変えず (冪等)、残った file だけを移すので収束する。再実行は runtime の pointer・bundle・history を変えない (`U-RTUPD-013` の replay の経路)。
- **失敗の注入点**: この収束をテストで再現できるよう、`migrateCanary7RecordingHooks` は省略可能な `fault` を受け、`.claude/settings.json` の処理 (書き込み、または書き込み不要の判定) を終えた後、`.codex/hooks.json` を読む前に `fault?.("afterClaudeRecordingMigration")` を 1 回呼ぶ。`update` は自分の `fault` (`ConsumerRuntimeUpdateFault`、既存の `afterRuntimePublish` と同じ callback) をそのまま渡す。replay は `fault` を渡さない。本番の経路では `fault` は undefined であり、挙動は変わらない。
- **Codex の時間切れの動作**: Codex で時間切れが tool を止めるかは未実測のままである (hook-timeout-budget.md §5.2、`CANDIDATE-U-HOOKEXEC-017`)。本書は設定の値を現行の生成物とそろえるだけで、阻止の動作を主張しない。

## 5. fixture の前提 (Red)

- Claude の移行元は、公開した canary.7 の Pack が生成した実 bytes の `dev/tests/support/canary7-claude-settings.ts` (SHA-256 を記録済み) を使う。
- Codex の移行元は、公開した canary.7 の Pack (`v0.2.0-canary.7` の release asset、`ut-tdd.mjs` の sha256 `1a7822cac14d698a2e1c68412bfda811035f6aa27b13cbed53cee4beece7d97a`、`dev/tests/fixtures/pack-canary-7-publish-comment.json`) で空の consumer に setup して生成した `.codex/hooks.json` の実 bytes を、`dev/tests/support/canary7-codex-hooks.ts` に同じ形 (先頭の注記に元の SHA-256) で固定する。現行の source の template や、source の commit の template を描画して作った期待値は、実装が自分を検証することになるので使わない。この fixture の取得は Red の前提であり、取得できないうちは Codex の oracle を Red にしない。

## 6. DbC

- pre: 各 file (`repoRoot/.claude/settings.json`、`repoRoot/.codex/hooks.json`) について、通常 file で、UTF-8 の JSON として読める。file が無い、symlink、不正な UTF-8 や JSON、対象の event の配列が無い形のときは、その file に何もしない (戻り値に入らない)。読み書きの I/O 障害 (権限、競合検知の `consumer_runtime_settings_changed` など) は例外とし、呼び出し点が従来の reason に包む。
- post: 戻り値に入る file では、§3 の移行表の移行元と一致した matcher object だけが、`timeout` を `hookTimeoutSeconds(id)` にした entry になり、他の bytes は変わらない。戻り値に入らない file は bytes 不変である。`update` の `written` は §4 の順で、書き込んだ file だけを含む。
- invariant: `timeout` が 5 以外 (30、60、利用者の 17 など) の entry、canary.7 の文言以外の `statusMessage`、フィールドの追加・削除、標準以外の matcher、Claude の SessionStart・SubagentStop・claude-memory-wake、Codex の guard、`hooks` の外の値 (Codex の `description` など) は書き換わらない。2 回続けて呼ぶと 2 回目は空の配列を返す (冪等)。Codex の書き込みの前に失敗した後の同じ Release の再実行は、Codex の file だけを移す。Claude の file には書き込みを 1 回も行わず (同じ bytes の再保存も、rename も、直接の書き込みもしない)、runtime の pointer・bundle・history を変えない。guard の移行 (`CANDIDATE-U-GUARDTIMEOUT-001`〜`010`、`U-RTUPD-012`・`013`) の結果は変わらない。
- oracle: `CANDIDATE-U-RECHOOKMIG-001`〜`013`。

## 7. 後続と受け入れ条件

- Codex の guard (canary.7〜10 の `.codex/hooks.json` の agent-guard・work-guard の 5) は、#1057 の正式な sub-issue #2293 で追う。照合表は guard の移行 (guard-timeout-upgrade-migration.md) の側に足し、本書の共有の走査を使う。
- 受け入れ条件: 本書と対の L7 が非著者の review を経て freeze する。canary.7 形の consumer を in-place で上げると、記録 hook が `hookTimeoutSeconds(id)` になり、利用者の 30 は変わらないことが Red → Green で示される (`CANDIDATE-U-RECHOOKMIG-*`)。
- 実装 PR は `docs/design/` と `docs/test-design/` を変えない。方式の変更が要るなら実装を止め、本書と対の L7 を同時に改訂する。
