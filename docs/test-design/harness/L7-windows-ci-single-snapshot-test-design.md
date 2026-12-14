---
title: "L7 Windows CI single sealed snapshot test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: docs/design/harness/L6-function-design/ci-aggregate-attempt-resolution.md
plan_id: PLAN-L7-526-windows-ci-single-snapshot
updated: 2026-12-11
---

# PLAN-L7-526 test design

## Pair and boundary

設計文書には #490 の契約が存在せず、`CANDIDATE-CI490-001`〜`CANDIDATE-CI490-008` の対の正本は
[Issue #490](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/490) である。
これは Issue #490 の docs-only pair-freeze であり、実装PRがRed testを追加してGreen化するまでcandidateを正式`U-*`へ
昇格させない。既存 `test:fast` / `test:cli` の意味論をtest側で独立に読み、productionの新しい
統合scriptやworkflowをそのまま期待値として再利用しない。

対象fixtureは実repoの`package.json`、`.github/workflows/harness-check.yml`、
`src/lint/github-ci-policy.ts`を同じexact HEADから読む。YAML/JSONの文字列grepだけで「1回」を
証明せず、script argv、workflow step、policy manifestの構造をそれぞれparseして突合する。

## Canonical set model

`F` は検証する checkout の `test:fast` の選択集合、`C` は同 checkout の `test:cli` の明示3ファイル、期待集合は
`W = F ∪ C` である。`test:fast` と `test:cli` から独立算出し、repo 相対の POSIX path に正規化して重複を除く。
現行の `test:windows` は次の3件を除外する。

```text
tests/db-projection-ingestion.test.ts
tests/doctor.test.ts
tests/projection-writer.test.ts
```

CLI/hook実発火 (`cli-surface`、`distribution-acceptance`、`runtime-hook-entrypoints`)を除外へ
戻す実装は集合を縮めるためRedである。

## Candidate oracle matrix

| Candidate | Stimulus / mutation | 独立oracle |
| --- | --- | --- |
| `CANDIDATE-CI490-001` | `package.json`から`test:fast`を削除・空化・別runnerへ変更。別caseで`test:cli`を同様に変更 | 両scriptが存在し、各scriptから独立に`F`/`C`を再構成できること。片方の欠落・縮退はfail-closeでRed。 |
| `CANDIDATE-CI490-002` | `test:windows` の除外から1つ削除、未知pathを1つ追加、またはCLI 3 pathのうち1つをexcludeへ戻す | 新scriptの選択集合が独立算出した`F ∪ C`とbyte-stable normalized setで一致すること。各1軸mutationをRed。 |
| `CANDIDATE-CI490-003` | Windows full laneを`npm run test:fast` + `npm run test:cli`の2 stepへ戻す、統合scriptを2回呼ぶ、または2本のrunner argvをworkflowへ戻す | Windows runtime step manifestのsnapshot runner invocation countが正常系でexactly 1。`test:fast`/`test:cli`の直接呼出し、2本目、raw `vitest`はRed。 |
| `CANDIDATE-CI490-004` | `test:windows`をraw `vitest`、detachedでないrunner、linked/shared clone、junction、hardlink、cache経路へ置換 | invocationは`node scripts/run-vitest-snapshot.ts`を通り、sealed execution/reference/fingerprint lifecycleを保持する。既存snapshot custody oracleと結合し、bypassを受理しない。 |
| `CANDIDATE-CI490-005` | Windows stepからtypecheckまたはtoolchain doctorを削除・lane条件を変更。Linux legを削除・full testをskip | `src/lint/github-ci-policy.ts`のordered manifest、full/doc条件、doctor/typecheck presenceが違反を返す。Windows classify不能はfullへ倒れる。 |
| `CANDIDATE-CI490-006` | aggregateの`needs`からLinux/Windowsを1つ削除、`if: always()`を削除、result success ANDを変更 | `harness-check`がLinux/Windows両方をneedsし、always生成され、各`result == success`を要求する。片方の欠落・skip・failureをGreenにしない。 |
| `CANDIDATE-CI490-007` | `DOC_LANE_PREFIXES`へ`docs/plans/`や`docs/test-design/`を追加、workflow headerだけを広げる、未知pathをdoc扱いする | `tests/change-lane.test.ts`とheader集合突合がRed。今回のPLAN/test-design変更はfull laneであり、doc lane skipを得ない。 |
| `CANDIDATE-CI490-008` | before/after timingのHEAD、run、job、step、timestamp、conclusionのいずれかを別revision/別jobへ差替え、afterを未計測の数値で埋める | beforeは#478 run `33346891983` / HEAD `d597161a...`、afterは実装PR exact HEADに束縛。run/job/step identity欠落・HEAD不一致・prose-only短縮主張を拒否する。 |

この実装PRのworkflow構造oracleは、次の2件をcandidateから限定的に昇格する。

| Unit oracle | 対応する検証 |
| --- | --- |
| `U-CI490-004` | 現行workflowを構造parseし、Windows jobのsealed `test:windows` invocation exactly 1、typecheck/db rebuild/toolchain doctorの保持、policy manifest整合を確認する正常系。 |
| `U-CI490-005` | snapshot step欠落・重複、fast/cli分割、raw vitestの各独立mutationを、workflow構造oracleとpolicy oracleの双方でdenyする。 |

## Gate and scope fence

- Linux / Windows / aggregateは1つのrequired gate群として扱い、Windowsのtest stepを減らしても
  jobやaggregateを減らさない。
- `change-lane`の4つの既存doc-safe prefix、workflow header、`checkLaneSkipSafety`のfail-close
  をcandidateの前提にする。新しいdoc laneやcache laneはこのpairのoracleではない。
- `test:fast`と`test:cli`の選択集合をproductionの`test:windows`から逆算しない。削除mutationを
  見逃す循環oracleを禁止する。
- runner内部のsealed snapshot、foreign-write fence、reference fingerprint、DB projectionの
  意味論は再定義しない。これらを弱める最適化はIssue #490の解決とみなさない。
- `CANDIDATE-CI490-*`は実装PRで対応testとRed実測が揃った時点に限り`U-CI490-*`へ昇格する。
  candidateの存在だけをGreen証跡、短縮率、#418 canary受入の根拠にしない。

## Required evidence

実装PRは#478 baseline (`33346891983`, exact HEAD `d597161a04b7c4ebd5a6fee81cff8aaaa983bdaa`,
Windows 12m15s)と、afterのexact-head required runを同一形式で記録する。最低限、run URL/ID、
head SHA、Linux/Windows/aggregate job IDとconclusion、Windows `test:windows` stepの開始・終了時刻、
旧2 stepのbefore値、afterの1 step値、targeted commandのexit codeを残す。#423 run `33030014480` /
HEAD `f829e9414d0f14aa67d3e62364865d3c291ca995`のWindows scoped 279.93s / CLI 237.14sは親計測の
補助citationとして保持する。

## 2026-10-15 追補: Windows leg 3 shard の candidate oracle (Issue #1063)

対になる設計は `docs/design/harness/L6-function-design/function-spec.md` §「2026-10-15 Windows leg の vitest 3 shard 契約」
である。`W` (上記 Canonical set model) の意味は変えず、`test:windows` の選択集合を shard で分割するだけである。
oracle は workflow YAML、`package.json`、policy manifest をそれぞれ構造 parse して突合し、文字列 grep だけで通さない。

| ID | Stimulus / mutation (mutant) | 独立 oracle |
| --- | --- | --- |
| `CANDIDATE-U-CISHARD-001` | matrix の shard を 2 要素に減らす、4 要素に増やす、`2/3` を `2/4` へ変える、順序を入れ替える、`include` / `exclude` を足す、`fromJSON` で動的化する | policy が `strategy.matrix.shard` を `["1/3","2/3","3/3"]` と exact 照合し、各 mutant を violation にする。 |
| `CANDIDATE-U-CISHARD-002` | `fail-fast` を `true` にする、削除する、job レベル `if`、shard 単位の skip 条件、`continue-on-error` を足す | `fail-fast: false` を要求し、`forbidden_job_level_lane_skip` を含む job レベル skip 禁止が従来どおり働く。 |
| `CANDIDATE-U-CISHARD-003` | Windows leg の test step から `--shard=${{ matrix.shard }}` を外す (全件を 3 回実行)、固定値 `--shard=1/3` にする、raw `vitest` へ戻す | step manifest が `npm run test:windows -- --shard=${{ matrix.shard }}` に決定 3 の reporter・出力先を加えた形と一致し、sealed snapshot runner は shard あたり 1 回だけ起動する。 |
| `CANDIDATE-U-CISHARD-004` | `strategy` を Linux / node-generation 系 job へ足す、Windows leg の許可キーを `runs-on` / `strategy` / `steps` 以外へ広げる | `strategy` は Windows leg だけが持ち、他 job への混入は `missing_runtime_leg` 系 violation になる。 |
| `CANDIDATE-U-CISHARD-005` | aggregate の `needs.harness-check-windows.result` 判定を削除・`always()` 削除・`!= "failure"` へ緩める、matrix 一部 `skipped` を success 扱いにする | `REQUIRED_AGGREGATE_COMMAND` が不変で、`failure` / `cancelled` / `skipped` / 結果欠落を Red にする (matrix 集約の挙動を fixture で検証)。 |
| `U-CISHARD-006` | shard evidence artifact を 1 つ欠落、同一 shard を重複、4 つ目を余剰に置く | aggregate の検証関数が shard 集合をちょうど `{1/3,2/3,3/3}` として要求し、欠落・重複・余剰を拒否する。 |
| `U-CISHARD-007` | `expected` は current run / HEAD / attempt、`selectedAttempts` は各 lane / shard slot の完了印が証明した attempt とする。正常系で前 attempt の同 run / HEAD shard を selected slot attempt 1、current attempt 2 とする。負例: (a) artifact name の attempt と JSON `run_attempt` が違う、(b) payload attempt が対応 slot の `selectedAttempts` と違う、(c) payload `run_id` / `head_sha` が current expected と違う、(d) payload leg / shard と artifact name の slot が違う。 | 正常系は `expected.run_attempt` が 2 のままでも slot の選択 attempt 1 を受け入れ、選択 evidence の `run_id` / `head_sha` は expected、`run_attempt` はその slot の `selectedAttempts` と照合する。負例 (a)〜(c) は既存 `attempt_binding_mismatch`、(d) は `malformed_evidence`。欠落・重複・範囲外の selected attempt は `attempt_source_unproven`。Node generation の選択後の各 slot identity は `tests/node-generation-ci-policy.test.ts` の CAND-NODEBOOT-105 のまま維持する。 |
| `U-CISHARD-008` | full lane で shard 件数 `[10,0,10]` (合計は正、1 つが 0)、全 shard 0 件、負数・非整数の件数を成功扱いにする | 各 shard の実行ファイル数がそれぞれ正の整数であることを要求し、混在 0 を含む全 mutant を拒否する。 |
| `U-CISHARD-013` | (正常系) doc lane の run で Windows shard 証跡が無く、`lane=doc` 証跡が同一 run / attempt / HEAD に束縛され、再計算 lane も `doc` | 集約は `source-doc-lane` doctor の成功を前提に、同じ実行に属する lane 証跡を照合し、Windows shard 証跡の省略を許す。分類単体は `tests/change-lane.test.ts` で確認済み。 |
| `U-CISHARD-014` | 集約への入力で、claimed `doc` と再計算 `full` が食い違う、doc lane に current attempt の Windows shard 証跡が存在する、または lane 証跡の run / selected attempt / HEAD が異なる | 集約は変更ファイルから lane を独立に再計算し、分類と shard 証跡が矛盾する入力および binding 不一致を拒否する。doc lane の過去 attempt shard は無視してよいが、current attempt shard は `lane_evidence_mismatch` (014) で拒否する。判定不能・新種 path の `full` へのフォールバックは `tests/change-lane.test.ts` で確認済み。 |
| `CANDIDATE-U-CISHARD-015` | L6 `ci-aggregate-attempt-resolution.md` §1〜§7 (#2531)。Node (`linux`,`windows`) と Windows lane (`linux`,`windows-1`,`windows-2`,`windows-3`) / shard (`1/3`,`2/3`,`3/3`) を固定 slot として個別解決し、同 run / HEAD の attempt 1 successful evidence と attempt 2 rerun evidence を混在させる。Mutation: (a) `expected.run_attempt=2`、Windows `selectedAttempts[slot]=1` のとき同 run / HEAD の attempt 1 evidence を差し替える、(b) evidence payload attempt と artifact name attempt の不一致、(c) evidence attempt と slot の `selectedAttempts` の不一致、(d) run / HEAD 不一致、(e) artifact name slot と payload leg / shard 不一致、(f) `selectedAttempts` 欠落・重複・範囲外、(g) digest mismatch、(h) selected success marker より新しい evidence/report だが対応 marker 欠落、(i) `needs` failure/cancelled/skipped/missing かつ新 artifact 無し、(j) doc lane に attempt 1 の stale shard evidence、(k) doc lane に current attempt 2 shard evidence、(l) attempt 間 evidence 合成、(m) malformed attempt name、(n) Node 2 slot の generation/digest mismatch。artifact order を逆転し `attempt-9` と `attempt-10` も併置する。 | (a) は `expected.run_attempt` を current 2 に保ったまま selected attempt 1 として通し、Node も per-slot selected attempt を使う。(b)〜(d) は Windows `attempt_binding_mismatch` (007)、(e) / (m) は `malformed_evidence`、(f) は `attempt_source_unproven`、(g) は `malformed_evidence`、(h) は `attempt_source_unproven`、(i) は required aggregate gate failure、(j) は shard を無視し doc lane を通す、(k) は current attempt shard を既存 `lane_evidence_mismatch` (014) で拒否する。(l) は deny。(n) は既存 Node cross-slot generation/digest admission で拒否し、CAND-NODEBOOT-105 の within-slot identity checks もそのまま実施する。 |
| `CANDIDATE-U-CISHARD-009` | `test:windows` の除外集合から 1 件落とす、shard 引数が runner で vitest へ透過されず全件実行になる | 実際の回帰 step が出力した3 shard の選択集合は、ファイル全体の skip を含めて独立算出した `W` と一致し、互いに素である。`admitWindowsShardPartition` が、除外の欠落による余剰と shard 引数欠落による重複を拒否する。 |
| `U-CISHARD-010` | Linux leg に matrix を加えるか、回帰コマンドに `--shard` を足す | Linux leg は決定 3 の lane 証跡の生成・upload を追加し、既存の回帰コマンドと strategy 禁止を維持する。`tests/windows-ci-shard-red.test.ts` の候補004が Linux の strategy 追加を拒否し、対応する回帰テストがコマンドの shard 指定を `missing_runtime_leg` で拒否する。 |
| `U-CISHARD-012` | PR HEAD に対応しない check、run、attempt、job、step、snapshot tree の差し替え、時刻欠落や自己申告の数値 | required `harness-check` の job から実行回を特定し、before の固定3 run と、PR HEAD に tree が一致する after の3回帰 step を照合する。照合済みの開始・終了からのみ before 秒数・中央値と after 全体経過秒数を導く。 |

`CANDIDATE-U-CISHARD-015` の doc lane 正例 (j) は、attempt 1 の stale shard marker / evidence を読み飛ばして成功する。負例 (k) は attempt 2 の well-formed shard marker と digest 一致 evidence を入力し、current attempt の shard を選択したうえで既存 `lane_evidence_mismatch` (014) になる。新しい evidence だけで marker が無い (h) は `attempt_source_unproven` であり、(k) と区別する。

同 oracle の (i) は実 workflow の `harness-check.needs` 名を fixture に使う: `classify`、`harness-check-pr-discipline`、`harness-check-static`、`harness-check-linux`、`harness-check-windows`、`node-generation-linux`、`node-generation-windows`。各 job の failure / cancelled / skipped / missing を個別に拒否する。特に Linux lane の evidence と成功印を現 attempt で出す `harness-check-linux` と、その lane を分類する `classify` の失敗・欠落は、過去 attempt の Linux slot evidence があっても `attempt_source_unproven` になる。fixture に workflow に存在しない `windows-lane-*` / `windows-shard-*` needs を作らない。

同 oracle の Node positive は `expected.run_attempt=2`、`selectedAttempts={linux:2, windows:1}`、両 source revision が同じ `GITHUB_SHA` の fixture で、選択 attempt 2 / 1 の evidence を通す。Node negative は selected attempt と payload attempt の不一致を `attempt_binding_mismatch` にする。`CAND-NODEBOOT-105` の既存 workflow / subject revision、run id、generation id、artifact digest の within-slot checks、および 2 slot 間 generation / digest equality は同じ admission で継続して検査する。

### 必須チェック名の運用証跡 (旧候補011)

2026-11-19 13:25 JST に GitHub API で `unison-ai-product/UT-TDD_AGENT-HARNESS` の `main` を照合した。
`GET /repos/unison-ai-product/UT-TDD_AGENT-HARNESS/branches/main/protection/required_status_checks` と
`GET /repos/unison-ai-product/UT-TDD_AGENT-HARNESS/rules/branches/main` の必須 status check は、ともに `harness-check` の1件だった。
この条件は実設定を読み取った日時を添えて記録する。読み取れないときは確認を保留する。

## 実装 PR の順序と fence

`design-protection-diff-gate.md` §10.2 / §10.3 に従う。実装 PR は test-design に触れないため、昇格は実装 PR より前に入れる。

1. 契約 (本 PR、docs のみ)。
2. 登録 + Red: `it.fails` で候補 ID を引用する。実 workflow を読むテストなので `repositoryReadContracts` の登録行だけを同じ PR に足す (src/ は登録行に限る)。
3. 昇格: `CANDIDATE-U-CISHARD-*` を正式 ID へ昇格し、引用を書き換える (src/ を含まない)。
4. 実装 Green (policy + workflow + aggregate step、1 PR = 1 論点): Issue #898 の Green が `src/lint/github-ci-policy.ts` を変更するため、#898 merge 後に出す。Linux の shard 化、手動分割、larger runner は別 PR / 別判断。

決定 3 の 006〜008・013〜015 は、各契約に対応する Red を揃えてから候補 ID を正式 ID へ昇格し、Green + Refactor を順に行う。015 の Red では、Node / Windows の slot-selected attempt input、name / payload reason mapping、doc lane の stale shard 無視と current shard の 014 拒否を同時に固定する。009 (分割集合の被覆と互いに素であること) と 012 (before / after 計測) は、各入口の契約と Red を独立に進める。

- required gate の弱体化 (テスト除外・skip、aggregate の `needs` 緩和、doctor strict flag 削除) は shard 化の名目でも行わない。
- 短縮見積り (job wall 約 10〜12.5 分) は candidate であり、達成値の根拠にしない。
