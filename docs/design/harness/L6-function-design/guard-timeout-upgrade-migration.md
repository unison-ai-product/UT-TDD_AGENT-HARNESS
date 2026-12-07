---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_guard_timeout_upgrade_migration
pair_artifact: docs/test-design/harness/L7-guard-timeout-upgrade-migration-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
issue: 2091
---

> **L6 contract marker**: `migrateCanary7ClaudeGuards(repoRoot: string) => boolean` は unit-test-granularity contract である。移行したら true、書き換える entry が無ければ false を返し、false のとき file に書き込まない。DbC は末尾の「DbC」にまとめる。oracle は `docs/test-design/harness/L7-guard-timeout-upgrade-migration-test-design.md` の `CANDIDATE-U-GUARDTIMEOUT-001`〜`004` が固定する。

# 版上げでの既存 consumer の guard の timeout の移行 — 関数設計 (issue #2091、親 #1057)

予算の値と扱いは [hook-timeout-budget.md](hook-timeout-budget.md) (#1057) が定める。本書はその予算を、版上げ (in-place upgrade) で既存 consumer の設定へ反映する移行だけを定める。

`src/setup/consumer-claude-guard-migration.ts` の `migrateCanary7ClaudeGuards` は、版上げで consumer の `.claude/settings.json` の `hooks.PreToolUse` にある guard (agent-guard / work-guard) の標準登録を書き換える。#2071 で guard の予算を `hookTimeoutSeconds(id)` (60) にしたが、この移行の移行先は timeout 5 に固定されており、canary.10 から上げた consumer の guard が 5 秒のまま残った (#1057 の症状の継続)。

契約。

- 移行先 (`next`) の `timeout` は `hookTimeoutSeconds(id)` から取る。数値を移行側に持たない。
- 移行元は、公開した Pack (canary.7〜canary.11) が生成した標準登録とする。(1) canary.7 の形 (`args: [".ut-tdd/bin/ut-tdd.mjs", "hook", id]`、`blockOnFailure: true`、`timeout: 5`)、(2) canary.8〜canary.10 の形 (公開した bootstrap `previousGuardBootstrapHookArgs(id)`、`onFailure: "block"`、`timeout: 5`)、(3) canary.11 の形 ((2) と同じ bootstrap で `timeout: 60`)、(4) 現行の bootstrap `guardBootstrapHookArgs(id)` で `timeout: 5` (公開していないが従来から受理している)。agent-guard の `statusMessage` は、(1) では canary.7 の文言、(2) と (4) では canary.7 の文言と canary.8 以降の文言のどちらも (従来どおり)、(3) では canary.8 以降の文言だけを受理する。公開していない組合せは受理しない。`matcher`・`type`・`command`・`statusMessage` を含む entry 全体が標準と深い等価であるときだけ書き換える。移行先は常に現行の登録 (`args: guardBootstrapHookArgs(id)`、`onFailure: "block"`、`timeout: hookTimeoutSeconds(id)`) である。移行先と同じ entry は移行しない。bootstrap の変更 (例: #2152 の終了符号 78 の写像) が公開済みの consumer の guard に届かないまま `doctor --setup-smoke` が FAIL する事象 (canary.12 の公開前受入 C の 1 で観測) を、この移行が防ぐ。公開済みの bootstrap は文字列の手書きの列挙ではなく、生成元の関数 (`project-hook.ts` の `previousGuardBootstrapHookArgs`) から導く。
- 既定値由来かどうかは、「標準の entry 全体が一致し、かつ `timeout` が公開した値 (5 または 60) である」ことで判別する。利用者が bootstrap を書き換えた entry、`timeout` が公開した値以外 (利用者が 17 などに設定した値)、他のフィールドの追加・変更、標準以外の matcher の entry は書き換えない (`doctor --setup-smoke` が従来どおり診断で知らせる)。限界として、利用者が標準の形のまま明示的に 5 または 60 を書いた登録は既定値と区別できず、現行の登録に移る。5 は #1057 で不足と実測された値、60 は現行の予算であり、許容する。
- 移行は冪等とする。移行後の entry は移行元に一致しないので、再実行は書き込みをしない。
- 記録 hook (30 → 60 など) は移行しない。これらは fail-open で、時間切れが tool を拒否しない (hook-timeout-budget.md §2)。guard だけが拒否になるため、本節は guard に限る。canary.7 の記録 hook の 5 の移行は [recording-hook-timeout-upgrade-migration.md](recording-hook-timeout-upgrade-migration.md) (#2266) が定める。
- 書き込みの方式 (一時 file、競合検知、atomic rename、他の entry の byte 保持) は変えない。 entry の走査は (event 名, 移行表) を受ける形に一般化し、記録 hook の移行 (#2266) と共有する。本書の移行は従来どおり `hooks.PreToolUse` と本節の移行表だけを渡す。

## DbC

- pre: `repoRoot/.claude/settings.json` が通常 file で、UTF-8 の JSON として読める。file が存在しない、symlink、不正な UTF-8 や JSON、標準登録が無い形のときは何もせず false を返す (従来どおり)。読み書きの I/O 障害 (権限など) は false にせず例外とし、`replayCanary7ClaudeGuardMigration` が `consumer_runtime_indeterminate:settings_migration` に包む (従来どおり)。
- post: 戻り値 true のとき、標準登録 (上の 4 形) だった guard の entry だけが現行の登録 (`guardBootstrapHookArgs(id)`、`hookTimeoutSeconds(id)` の timeout) になり、他の byte は変わらない。戻り値 false のとき file は byte 不変である。
- invariant: 利用者が書いた値 (公開した値 (5 または 60) の組合せ以外の timeout、利用者が書き換えた bootstrap、追加フィールド、標準以外の entry) と、公開していない組合せ (canary.7 の agent-guard の statusMessage を canary.8 以降の bootstrap の timeout 60 に付けた形、canary.7 の旧 argv 形に canary.8 以降の statusMessage を付けた形など) は書き換わらない。2 回続けて呼ぶと 2 回目は false である (冪等)。
- oracle: `CANDIDATE-U-GUARDTIMEOUT-001`〜`010` と、既存の `U-RTUPD-012`・`013`。
