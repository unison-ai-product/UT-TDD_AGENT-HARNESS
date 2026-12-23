---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_guard_timeout_upgrade_migration
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-guard-timeout-upgrade-migration-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
updated: 2026-12-07
issue: 2091
---

> **L6 contract marker**: `migrateCanary7ClaudeGuards(repoRoot: string) => boolean` と `migrateCanary7CodexGuards(repoRoot: string) => CodexGuardMigrationResult` は unit-test-granularity contract である。前者は移行したら true、書き換える entry が無ければ false を返し、false のとき file に書き込まない。後者 (未実装の目標契約、§2) は `{ written: boolean; unrecognized: readonly ProjectGuardHookId[] }` を返し、`written` が false のとき file に書き込まない。DbC は「DbC」と §2.5 にまとめる。oracle は `dev/docs/test-design/harness/L7-unit/L7-guard-timeout-upgrade-migration-test-design.md` の `CANDIDATE-U-GUARDTIMEOUT-001`〜`022` が固定する。

# 版上げでの既存 consumer の guard の timeout の移行 — 関数設計 (issue #2091、親 #1057。#2317・#2293 で改訂)

予算の値と扱いは [hook-timeout-budget.md](hook-timeout-budget.md) (#1057) が定める。本書はその予算を、版上げ (in-place upgrade) で既存 consumer の設定へ反映する移行だけを定める。冒頭の契約と「DbC」が Claude の `.claude/settings.json`、§2 が Codex の `.codex/hooks.json` の guard を扱う。

`src/setup/consumer-claude-guard-migration.ts` の `migrateCanary7ClaudeGuards` は、版上げで consumer の `.claude/settings.json` の `hooks.PreToolUse` にある guard (agent-guard / work-guard) の標準登録を書き換える。#2071 で guard の予算を `hookTimeoutSeconds(id)` (60) にしたが、この移行の移行先は timeout 5 に固定されており、canary.10 から上げた consumer の guard が 5 秒のまま残った (#1057 の症状の継続)。

移行の起点 (PO 決定 2026-12-07)。版上げの起点として支える最古の版は canary.14 である。canary.14 の導入先に残っている登録は、それより古い版 (canary.7 以降) が生成した形や、古い版の移行が書いた形であっても範囲に含める。

契約。

- 移行先 (`next`) の `timeout` は `hookTimeoutSeconds(id)` から取る。数値を移行側に持たない。
- 移行元は、公開した Pack (canary.7〜canary.11) が生成した標準登録と、公開した Pack の移行が書いた登録とする。(1) canary.7 の形 (`args: [".ut-tdd/bin/ut-tdd.mjs", "hook", id]`、`blockOnFailure: true`、`timeout: 5`)、(2) canary.8〜canary.10 の形 (公開した bootstrap `previousGuardBootstrapHookArgs(id)`、`onFailure: "block"`、`timeout: 5`)、(3) canary.11 の形 ((2) と同じ bootstrap で `timeout: 60`)、(4) 現行の bootstrap `guardBootstrapHookArgs(id)` で `timeout: 5` (公開していないが従来から受理している)、(5) canary.11 の移行が (1) から書いた形 ((3) と同じ bootstrap・`timeout: 60` で、agent-guard の `statusMessage` が canary.7 の文言のもの、#2317)。agent-guard の `statusMessage` は、(1) と (5) では canary.7 の文言、(2) と (4) では canary.7 の文言と canary.8 以降の文言のどちらも (従来どおり)、(3) では canary.8 以降の文言を受理する。(3) と (5) を合わせると、1 つ前の bootstrap・`timeout: 60` では両方の文言を受理することになる。work-guard の文言は全版で同じなので、(5) は agent-guard だけに新しい行を足す。下の「移行元の全数」に挙げない組合せは受理しない。`matcher`・`type`・`command`・`statusMessage` を含む entry 全体が標準と深い等価であるときだけ書き換える。移行先は常に現行の登録 (`args: guardBootstrapHookArgs(id)`、`onFailure: "block"`、`timeout: hookTimeoutSeconds(id)`、`statusMessage` は移行元のまま) である。移行先と同じ entry は移行しない。bootstrap の変更 (例: #2152 の終了符号 78 の写像) が公開済みの consumer の guard に届かないまま `doctor --setup-smoke` が FAIL する事象 (canary.12 の公開前受入 C の 1 で観測。canary.7 → canary.11 → canary.14 の consumer で再び観測、Pack #24 / #2317) を、この移行が防ぐ。公開済みの bootstrap は文字列の手書きの列挙ではなく、生成元の関数 (`project-hook.ts` の `previousGuardBootstrapHookArgs`) から導く。
- 既定値由来かどうかは、「標準の entry 全体が一致し、かつ `timeout` が公開した値 (5 または 60) である」ことで判別する。利用者が bootstrap を書き換えた entry、`timeout` が公開した値以外 (利用者が 17 などに設定した値)、他のフィールドの追加・変更、標準以外の matcher の entry は書き換えない (`doctor --setup-smoke` が従来どおり診断で知らせる)。限界として、利用者が標準の形のまま明示的に 5 または 60 を書いた登録は既定値と区別できず、現行の登録に移る。5 は #1057 で不足と実測された値、60 は現行の予算であり、許容する。
- 移行は冪等とする。移行後の entry は移行元に一致しないので、再実行は書き込みをしない。
- 記録 hook (30 → 60 など) は移行しない。これらは fail-open で、時間切れが tool を拒否しない (hook-timeout-budget.md §2)。guard だけが拒否になるため、本節は guard に限る。canary.7 の記録 hook の 5 の移行は [recording-hook-timeout-upgrade-migration.md](recording-hook-timeout-upgrade-migration.md) (#2266) が定める。
- 書き込みの方式 (一時 file、競合検知、atomic rename、他の entry の byte 保持) は変えない。 entry の走査は (event 名, 移行表) を受ける形に一般化し、記録 hook の移行 (#2266) と共有する。本書の移行は従来どおり `hooks.PreToolUse` と本節の移行表だけを渡す。

### 移行元の全数 (#2317 の改訂の根拠)

#2317 は、移行表を「版ごとの生成物」だけで列挙したため、公開した移行が書いた形 (5) が漏れた事象である。移行表は次の 2 つの集合の和として全数を定め、どちらにも入らない形は受理しない。

- 新規 setup の生成物: canary.7 = (1)。canary.8〜canary.10 = (2) の canary.8 以降の文言。canary.11 = (3)。canary.12 以降は、移行先 (現行の登録) と同じか、bootstrap が 1 つ前の形のもの ((3) と同じ) である。
- 公開した移行の書き込み結果: 公開した移行は、どの版でも「移行元の `statusMessage` を保ち、bootstrap をその版の現行の形にし、`timeout` をその版の `hookTimeoutSeconds(id)` にする」。公開した bootstrap は 2 形 (`previousGuardBootstrapHookArgs(id)` と `guardBootstrapHookArgs(id)`) だけであり、その版の予算は canary.10 以前が 5、canary.11 以降が 60 である。したがって書き込み結果は {2 形の bootstrap} × {2 つの agent-guard の文言} × {5, 60} の部分集合になる。このうち 1 つ前の bootstrap で 5 のものは (2)、現行の bootstrap で 5 のものは (4)、1 つ前の bootstrap で 60 のものは (3) と (5)、現行の bootstrap で 60 のものは移行先と同じ (移行不要) である。canary.11 の移行 (`8dfd1276e` の `migrateCanary7ClaudeGuards`) は (1) を、文言を保ったまま 1 つ前の bootstrap と 60 へ移したので、canary.7 由来の consumer には (5) が残る。canary.12〜canary.14 の移行表は (5) を持たなかったので、canary.14 まで上げても (5) のまま残った。
- 旧 argv 形 (`blockOnFailure`) に 60 を付けた形と、旧 argv 形に canary.8 以降の文言を付けた形は、どの生成物にも、どの移行の書き込み結果にも現れない。受理しない (`CANDIDATE-U-GUARDTIMEOUT-006`・`013`)。

## DbC

- pre: `repoRoot/.claude/settings.json` が通常 file で、UTF-8 の JSON として読める。file が存在しない、symlink、不正な UTF-8 や JSON、標準登録が無い形のときは何もせず false を返す (従来どおり)。読み書きの I/O 障害 (権限など) は false にせず例外とし、`replayCanary7ClaudeGuardMigration` が `consumer_runtime_indeterminate:settings_migration` に包む (従来どおり)。
- post: 戻り値 true のとき、標準登録 (上の 5 形) だった guard の entry だけが現行の登録 (`guardBootstrapHookArgs(id)`、`hookTimeoutSeconds(id)` の timeout、移行元の `statusMessage`) になり、他の byte は変わらない。戻り値 false のとき file は byte 不変である。書き込みの直前に file が変わっていたとき (競合検知) は `consumer_runtime_settings_changed` の例外とし、file は変わった後の bytes のまま、一時 file は残らない (従来どおり)。
- invariant: 利用者が書いた値 (公開した値 (5 または 60) の組合せ以外の timeout、利用者が書き換えた bootstrap、追加フィールド、標準以外の entry) と、「移行元の全数」に入らない組合せ (canary.7 の旧 argv 形に canary.8 以降の statusMessage を付けた形、旧 argv 形に 60 を付けた形など) は書き換わらない。2 回続けて呼ぶと 2 回目は false である (冪等)。
- oracle: `CANDIDATE-U-GUARDTIMEOUT-001`〜`014` と、既存の `U-RTUPD-012`・`013`。

## 2. Codex の guard の移行 (#2293)

### 2.1 事象と判断

- canary.7〜canary.10 の Pack は、`.codex/hooks.json` の `hooks.PreToolUse` の agent-guard・work-guard を `timeout: 5` で生成した。canary.11 (`5649fd84d`) 以降の生成物は `hookTimeoutSeconds(id)` (60) である。`.codex/hooks.json` を書き換える移行は `src/setup/` に無く、in-place で上げた consumer の Codex の guard は 5 のまま残る (#1057 の症状の Codex 側)。
- 置き場所の判断: 2026-12-07 の advisor (`claude-fable-5-2`、`--decision design`、#2266 の Codex の範囲の相談) が、Codex の guard の照合表を本書の側に足し、走査は #2266 の共有の走査 ((file, event, 表)) を使う条件を付けた (#2293 本文、recording-hook-timeout-upgrade-migration.md §2・§7)。移行の仕組み (標準 entry との深い等価、token 数の一致、元の字下げでの再描画、一時 file・競合検知・atomic rename) は Claude の移行と同じであり、違うのは file と移行表だけである。したがって別の L6 を起こさず、本書の節として定める。

### 2.2 移行表

移行先 (`next`) は、移行元の matcher object の `timeout` だけを `hookTimeoutSeconds(id)` に置き換えた entry である。`matcher`・`type`・`command`・`statusMessage` は変えない (Claude の移行と #2266 の「timeout 以外の値を保つ」規律)。Codex の command は bootstrap を持たず、canary.7 から現行まで `codexCommandString(wrapperHookArgs(id))` で不変である (`src/lint/hook-invocation.ts`、`src/lint/project-hook.ts`)。

| 移行元 | hook id | 移行元の matcher object (`.codex/hooks.json` の `hooks.PreToolUse` の要素) |
|---|---|---|
| (C1) canary.7 | `agent-guard` | `{ matcher: "spawn_agent\|spawn_agents_on_csv", hooks: [{ type: "command", command: codexCommandString(wrapperHookArgs("agent-guard")), timeout: 5, statusMessage: "agent-guard: Codex subagent allowlist/model enforcement" }] }` |
| (C2) canary.8〜canary.10 | `agent-guard` | (C1) の `statusMessage` を `"agent-guard: Codex generic subagent type and model check"` (#1002、`e0b0fb212`) にしたもの |
| (C3) canary.7〜canary.10 | `work-guard` | `{ matcher: "apply_patch\|write_file", hooks: [{ type: "command", command: codexCommandString(wrapperHookArgs("work-guard")), timeout: 5, statusMessage: "work-guard: foreign edit protection" }] }` |

移行しないもの。

- canary.11 以降の生成物 (`timeout` が `hookTimeoutSeconds(id)`): 移行先と同じなので表に入らない。
- `timeout` が 5 以外 (利用者の 17、canary.7 の文言に 60 を付けた形など)、フィールドの追加・削除、別の matcher、別の command、表に無い `statusMessage`: 書き換えない。Codex の guard を書き換えた公開済みの移行は無いので、生成物以外の形は公開した Pack が書いたものではない。
- `.codex/hooks.json` の `description` と、`PreToolUse` 以外の event: 書き換えない (記録 hook は #2266 が扱う)。

### 2.3 方式

- `migrateCanary7CodexGuards(repoRoot: string) => CodexGuardMigrationResult` を `src/setup/consumer-claude-guard-migration.ts` に置く。`CodexGuardMigrationResult` は `{ readonly written: boolean; readonly unrecognized: readonly ProjectGuardHookId[] }` である。`repoRoot/.codex/hooks.json` を Claude の移行と同じ読み取りの前提 (`snapshotSettings`) で読み、共有の走査に (`"PreToolUse"`, §2.2 の移行表) を渡す。書き込みは同じ方式 (一時 file、競合検知、atomic rename、mode の保持) で、一時 file 名は `.ut-tdd-guard-hooks-<uuid>.tmp` とする。
- `unrecognized` (未知の形の報告): `hooks.PreToolUse` の entry のうち、`matcher` が §2.2 の標準の guard の matcher と等しく、移行元のどれとも一致せず、移行先 (現行の生成物) とも一致しないものの hook id を、file 内の出現順に重複なく並べる。その entry は書き換えない。
- 呼び出し点: 版上げの `update` (`src/setup/consumer-runtime-transaction.ts`) は、`migrateCanary7ClaudeGuards(repoRoot)` の後 (#2266 の `migrateCanary7RecordingHooks` が実装されていればその後) に `migrateCanary7CodexGuards(repoRoot)` を呼ぶ。`written` は、`.claude/settings.json` を書いたときに `consumerClaudeSettingsPath` を 1 回、`.codex/hooks.json` を (記録 hook の移行と guard の移行のどちらかで) 書いたときにその path を 1 回、この順で並べる。`unrecognized` の各 id について、`SetupResult.notices` に `codex_guard_migration_skipped:<id>` を 1 件ずつ足す。replay (`replayCanary7ClaudeGuardMigration`) は Claude の移行の後に同じ関数を呼び、`unrecognized` は捨てる (replay は notices を返さない)。例外の包み方 (`consumer_runtime_indeterminate:post_publish` と `consumer_runtime_indeterminate:settings_migration`) は変えない。
- **失敗の注入点**: 部分的な失敗をテストで再現できるよう、`update` は Claude の側の移行 (`migrateCanary7ClaudeGuards`、#2266 の `migrateCanary7RecordingHooks` が実装されていればその呼び出しも) を終えた後、`migrateCanary7CodexGuards(repoRoot)` を呼ぶ前に、自分の `fault` (`ConsumerRuntimeUpdateFault`、既存の `afterRuntimePublish` と同じ callback。引数は `barrier: string` なので型の変更は要らない) を `fault?.("beforeCodexGuardMigration")` として post_publish の `try` の内側からちょうど 1 回呼ぶ。Claude の file の書き込みの有無 (書き込み、または書き込み不要の判定) に関わらず呼ぶ。`migrateCanary7CodexGuards` 自身は `fault` を受けない (署名は `(repoRoot: string)` のまま)。replay (`replayCanary7ClaudeGuardMigration`) は `fault` を渡さず、この barrier を呼ばない。本番の経路では `fault` は undefined であり、挙動は変わらない。既存の `afterRuntimePublish` (`src/setup/consumer-runtime-transaction.ts` の `update`、Claude の移行の前) と #2266 の `afterClaudeRecordingMigration` (`migrateCanary7RecordingHooks` の内側、Codex の記録 hook の前) はどちらもこの位置にないので、別の barrier として定める。
- 部分的な失敗: Claude の file の書き換えが成功した後に Codex で (または `beforeCodexGuardMigration` の注入で) 例外になると `consumer_runtime_indeterminate:post_publish` になる。同じ Release の再実行 (replay) は、移行済みの Claude の file を変えず (冪等)、Codex の file だけを移すので収束する。
- Codex の時間切れの動作 (tool を止めるか) は未実測のままである (hook-timeout-budget.md §5.2)。本節は設定の値を現行の生成物とそろえるだけで、阻止の動作を主張しない。

### 2.4 fixture の前提 (Red)

- canary.7 の移行元は、#2266 が定める `dev/tests/support/canary7-codex-hooks.ts` (公開した canary.7 の release asset で空の consumer に setup して得た実 bytes、先頭の注記に SHA-256) を共有する。
- canary.8〜canary.10 の移行元は、公開した canary.10 の release asset (source `11864cd3803203d3a04d1abd19affe29c08c3e45`) で空の consumer に setup して得た `.codex/hooks.json` の実 bytes を、`dev/tests/support/canary10-codex-hooks.ts` に同じ形で固定する。canary.8・canary.9 は (C2)・(C3) と同じ形を生成したので、別の fixture を要しない (取得時に bytes の照合で確かめ、違えば fixture を足して本表を改訂する)。
- 現行の source や過去の commit の template を描画した期待値は、実装が自分を検証することになるので使わない。fixture の取得は Red の前提であり、取得できないうちは該当する oracle を Red にしない。

### 2.5 DbC (`migrateCanary7CodexGuards`)

- pre: `repoRoot/.codex/hooks.json` が通常 file で、UTF-8 の JSON として読める。file が無い、symlink、不正な UTF-8 や JSON、`hooks.PreToolUse` の配列が無い形のときは何もせず `{ written: false, unrecognized: [] }` を返す。読み書きの I/O 障害 (権限、競合検知の `consumer_runtime_settings_changed` など) は例外とし、呼び出し点が従来の reason に包む。
- post: `written` が true のとき、§2.2 の移行元と一致した matcher object だけが `timeout` を `hookTimeoutSeconds(id)` にした entry になり、他の bytes (`description`、他の event、元の字下げと改行) は変わらない。`written` が false のとき file は byte 不変である。例外のとき file は呼び出し前の bytes (競合検知では変わった後の bytes) のままで、一時 file は残らない。
- invariant: §2.2 の「移行しないもの」は書き換わらない。`unrecognized` に入った entry は byte 不変である。2 回続けて呼ぶと 2 回目は `written: false` である (冪等)。`.claude/settings.json` には触れない。Claude の移行 (`CANDIDATE-U-GUARDTIMEOUT-001`〜`014`) の結果は変わらない。照合は `statusMessage` を含む深い等価であり、`matcher`・`command`・`timeout` (5) が移行元と同じでも `statusMessage` が §2.2 の 2 つの agent-guard の文言・work-guard の文言のどれでもない entry は書き換えず、`unrecognized` に入る。
- 失敗の注入点 (`update` の側): `beforeCodexGuardMigration` は §2.3 の位置で `update` からだけ 1 回呼ばれ、そこで投げた例外は `consumer_runtime_indeterminate:post_publish` に包まれる。その時点で `.codex/hooks.json` の guard は未移行である (#2266 の記録 hook の移行が実装されていれば、記録 hook だけ移った bytes)。
- oracle: `CANDIDATE-U-GUARDTIMEOUT-015`〜`022`。

## 改訂履歴

| 日付 | Issue | 内容 |
|---|---|---|
| 2026-12-01 | #2091 | 新設。移行元 (1)〜(4) と DbC を定めた |
| 2026-12-07 | #2317 | PO 決定 (起点は canary.14、canary.14 の導入先に残る旧版の残骸は範囲) に従い、canary.11 の移行が書いた形 (5) を移行元に足した。移行表を「生成物」と「公開した移行の書き込み結果」の和として全数で定める節を足した。`CANDIDATE-U-GUARDTIMEOUT-010` の期待を「書き換えない」から「移す」に改め、011〜014 を足した |
| 2026-12-07 | #2293 | Codex の `.codex/hooks.json` の guard の移行を §2 として足した (`migrateCanary7CodexGuards`、移行表 (C1)〜(C3)、DbC、`CANDIDATE-U-GUARDTIMEOUT-015`〜`022`) |
| 2026-12-07 | #2293 | review FLAG (round 1) の是正: `update` の失敗の注入点 `beforeCodexGuardMigration` を §2.3・§2.5 に定めた (022 の前提)。`statusMessage` だけが未知の entry を書き換えない規律を §2.5 の invariant に明記した (019 (d) の根拠) |
