---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_process_reap
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-process-reap-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-02
issue: 1459
---

> **L6 contract marker**: 本書は、ut-tdd が起動して記録したプロセスのうち、所有者を失って残ったもの (孤児) を見つけて片付ける `ut-tdd reap` の契約である (未実装の目標契約)。判定は `src/runtime/process-reap.ts` の純関数 (`parseRegistryEntry(text) => RegistryReadResult` / `classifyLiveness(recorded, table) => Liveness` / `planReap(input) => ReapPlan`) が持ち、プロセス表の取得と停止は `src/runtime/process-port.ts` の port 越しに、記録の読み書きは `src/runtime/process-registry.ts` 越しに注入する。片付けの実行手順は `src/runtime/process-reap-apply.ts` の `applyReap(input, deps) => ReapApplyResult` が持つ。型と DbC は §9 にまとめる。oracle は `dev/docs/test-design/harness/L7-unit/L7-process-reap-test-design.md` の `U-REAP-001`〜`030` が固定する。

# 残ったプロセスの回収 (reap) — 関数設計 (issue #1459)

## 1. 目的と範囲

2026-10-29 に、node.exe 49 本が約 3.5GB を使い、空きメモリが約 0.9GB / 16GB まで落ちた (#1459 本文)。終わった作業の後始末が人とエージェントの記憶頼みで、所有者が消えたあとも動き続けるプロセスを機械で見つける仕組みが無い。目的は、**ut-tdd が起動して記録したプロセスのうち、所有者が死んだことを証明できるものだけを見つけ、明示したときだけ止める**ことである。

範囲 (#1459 の方式判断 2026-10-29 と control の委任条件 2026-12-02 による):

- 対象: 記録 (registry) に載ったプロセスの木。記録は ut-tdd の launcher が起動の直後に書き、終了時に消す (§3)。
- 既定は検出と報告だけ (dry-run)。止めるのは `--apply` を明示したときだけである。
- 記録に載っていないプロセスは、条件に当たっても**報告だけ**にし、止めない (§5.2)。host 祖先が無いことは所有の証明にならないためである。
- agent slot の stale は、既存の `listStaleSlots` の結果を報告に載せるだけにする (止める対象にしない)。

範囲外:

| 項目 | 持ち先 |
|---|---|
| worktree の片付け (`ut-review-*` の `.tar` を含む)。候補は merge 済みかつ author 用と確定できるものに限り、review worktree・review の attempt dir・`.ut-tdd/harness.db` は対象にしない、という条件は #1069 へ引き継ぐ | #1069 |
| reviewer の一時 worktree が残る件 | #586 |
| snapshot runner の親喪失検知と、死んだ runner の lease の回収 | #1129 (`snapshot-runner-lifecycle.md`)。プロセス表の port は本書と共有する (§4) |
| doctor の lock の判定順、PC 全体の重い処理の同時実行数 | #1460、#1665 |
| review attempt の custody の残骸 | #493、#1457 |
| OS の custody container (Job Object / cgroup) で子孫を開始時から囲い、終了時に managed orphan 0 を証明する起動経路 | Resource Kernel (#152 D0-R、`L4-basic-design/architecture.md` §10.1、`L5-detailed-design/resource-kernel-wire-custody.md`。未実装の目標契約)。本書はそれが無い現在の起動経路の残骸の後始末で、Resource Kernel の実装後は、その管理下で起動したプロセスを記録の対象にしない |

## 2. 現状の実測 (2026-12-02、`main` `d6f895e6f`)

| # | 事実 | 根拠 |
|---|---|---|
| 1 | プロセスの所有を記録する仕組みは無い。`agent-slots` の slot は pid を持たない | `src/runtime/agent-slots.ts` の `Slot` |
| 2 | プロセス表の取得、プロセスの停止の helper は `src/` に無い。生存確認の `process.kill(pid, 0)` だけがある | `src/doctor/singleton-lock.ts`、`src/state-db/stop-refresh-coordinator.ts` |
| 3 | Windows では、親が死んでも子孫の `ParentProcessId` は死んだ親の pid のまま残り、子孫は生き続ける | `snapshot-runner-lifecycle.md` §1 実測 5 |
| 4 | 子プロセスの起動の多くは `spawnSync` で、起動の直後に pid を記録できない (`src/cli/delegation.ts`、`dev/scripts/run-vitest-snapshot.ts`)。非同期の `spawn` は team run の provider 起動 (`src/cli.ts`)、stop-refresh の detached 起動 (`src/state-db/stop-refresh.ts`) などに限られる | `grep -rn "spawn(" src dev/scripts` |
| 5 | stop-refresh の `session db-refresh` は、hook が終わったあとも動くよう意図して detached で起動している。所有者 (hook) の死は作業の不要を意味しない | `spawnDetachedStopRefresh` |
| 6 | `claude-memory-wake` の hook は session の終了後も走るのが仕様である | `.claude/settings.json` (`asyncRewake: true`) |
| 7 | 実際の残骸の木の形 (どの launcher の子が何本残るか) は測っていない。Windows でコマンドライン付きのプロセス表を取る費用も未測定である (本書の作業環境では PowerShell からの測定が許可されなかった) | §12 |

## 3. 記録 (registry)

**3.1 置き場と形**

- 置き場: その repo の main worktree の `.ut-tdd/state/process-registry/`。main worktree は `git rev-parse --git-common-dir` の親で求める。worktree をまたいで 1 か所に集め、repo の外 (他の repo、OS の tmp) には置かない。利用者ごとの checkout の中なので、他の利用者の記録は混ざらない。
- 1 プロセス 1 ファイル `<entryId>.json`。`entryId` は起動ごとのランダム値 (`randomUUID`)。
- 形 (`RegistryEntry`): `{ schema: 1, entryId, kind, process: ProcessIdentity, owner: ProcessIdentity, worktree: string, createdAt: string }`。`process` は記録したプロセス、`owner` はそれを起動して終了を待つ ut-tdd のプロセスである。どちらの `startToken` も空でない文字列を必須にする。

**3.2 kind と寿命の契約**

kind は「owner が死んだら、そのプロセスの木の作業を誰も使わない」と言えるものだけを載せる。kind を足すときは本表の改訂 (契約 PR) を先に入れる。

| kind | 記録する launcher | owner が死んだら作業が不要と言える根拠 | 配線 |
|---|---|---|---|
| `snapshot-runner` | `dev/scripts/run-vitest-snapshot.ts` が自分自身を記録する (process = runner、owner = 起動時の `process.ppid`) | runner の出力は起動した親の stdio にだけ出る。親が死ぬと結果を読む者がいない (`snapshot-runner-lifecycle.md` §4.2 S3 と同じ論拠) | 本書 §11 の PR 3。#1129 / #1665 の runner 改修と同じファイルを触るので、それらの merge 後に入れる |

載せないもの: provider (`claude` / `codex`) の本体 (§5.1 R7 で常に保護)、stop-refresh の detached worker (実測 5)、hook のプロセス (実測 6)。

**3.3 書き込みと削除**

- 書き込みは同じディレクトリの一時ファイル (`<entryId>.json.tmp-<pid>`) へ書いて `rename` で置き換える。
- launcher は、プロセスの終了を見届けたら自分の `entryId` のファイルだけを消す (`ENOENT` は無視)。
- 書き込みに失敗しても launcher の本来の処理は止めない (`unavailable` を返し、1 行の診断を出す)。記録が無いプロセスは回収されないだけで、誤って止められることは無い。
- 読み取り (`readProcessRegistry(registryDir, io?) => RegistryRead[]`。`io` は `readdir` / `lstat` / `readFile` を持ち、既定は `node:fs`。リンクの判定は必ず `io.lstat` で行い、`stat` のようにリンクを辿る呼び出しを使わない) は、通常のファイル (`lstat` で symlink・junction・ディレクトリでない) で、名前が `<uuid>.json` で、中身の `entryId` が名前と一致するものだけを `ok` にする。それ以外は `invalid` として報告し、中身を判定に使わない・消さない。`reap.lock` (§6.2) と書き込み途中の一時ファイル (`*.tmp-<pid>`) は一覧から除く。

## 4. プロセス表の port (`process-port.ts`)

- `observeProcessTable(): ProcessTable`。`ProcessTable = { kind: "ok"; processes: ProcessRecord[] } | { kind: "query_failed"; reason: string }`。
- `ProcessRecord = { pid, ppid, startToken: string | null, startOrder: number | null, image: string, commandLine: string | null }`。
  - `startToken`: 開始時刻を表す不透明な文字列で、**等価比較だけに使う**。Windows は作成時刻の FILETIME を 10 で割って切り捨てた値 (マイクロ秒) の 10 進文字列。CIM の `CreationDate` がマイクロ秒精度なので、§6.3 の停止前の照合と同じ精度に揃える。Linux は `/proc/<pid>/stat` の starttime、その他は `LC_ALL=C ps -o lstart=` の原文。
  - `startOrder`: 開始の前後の比較だけに使う数値。Windows は上と同じマイクロ秒の値、Linux は starttime (clock tick)、その他は `null`。`startToken` とは別の項目として扱い、順序が分からない (`null`) ときは順序の判定を `unknown` に倒す。
  - 取れない項目は `null` にし、推測で埋めない。
- Windows は `Get-CimInstance Win32_Process` (`ProcessId` / `ParentProcessId` / `Name` / `CreationDate` / `CommandLine`) を PowerShell で 1 回取る。タイムアウト 10 秒、再試行 1 回。POSIX は Linux が `/proc`、その他は `LC_ALL=C ps -A -o pid=,ppid=,lstart=,comm=,args=`。
- `terminateIfIdentity(target: { pid; startToken }, protectedImages: string[]): TerminateResult` (§6.3)。`TerminateResult = "terminated" | "absent" | "identity_mismatch" | "protected" | "failed"`。
- #1129 の `observeProcesses()` / `killTree()` は同じ module に置く (#1129 の Green が足す)。本書の `applyReap` は `killTree` (木ごとの停止) を使わない (§6.3)。

## 5. 判定 (`planReap`、純関数)

入力は `{ entries: RegistryRead[]; table: ProcessTable; self: { pid: number }; repoPaths: string[]; hostImages: string[]; suspectImages: string[] }`。`RegistryRead = { file: string; result: { kind: "ok"; entry: RegistryEntry } | { kind: "invalid"; reason: string } }`。`repoPaths` は main worktree と `git worktree list` の各 path。`hostImages` の既定は `claude.exe` / `codex.exe` / `Code.exe` (POSIX は `claude` / `codex` / `code`)、`suspectImages` の既定は `node.exe` / `npm.cmd` / `bash.exe` / `sh.exe` (POSIX は `node` / `npm` / `bash` / `sh`)。比較は大文字小文字を区別しない。

**5.1 記録に載ったプロセスの分類**

liveness (`classifyLiveness(recorded, table)`): 表が `query_failed` なら `unknown`。表に同じ pid が無ければ `dead`。同じ pid があり、記録と表の `startToken` が共に文字列で等しければ `alive`、共に文字列で違えば `dead` (pid の再利用)、どちらかが `null` なら `unknown`。

祖先の探索 (`walkAncestors(pid)`): 表の中で、子の `ppid` と同じ pid を持つ行を親の候補とする。候補が無ければ鎖はそこで終わる。候補があり、親子の `startOrder` が共に数値で `親 <= 子` なら本物の親として次へ進む。`親 > 子` なら、その pid は親の死後に再利用されたものなので、鎖はそこで終わる。どちらかが `null` なら探索の結果は `unknown`。同じ pid を 2 度訪れたら (循環) `unknown`。64 段を超えても `unknown`。

子孫の列挙 (`descendants(pid)`): 表の中で `ppid` がその pid の行のうち、`startOrder` が共に数値で `子 >= 親` のものを子とし、再帰で集める。`子 < 親` の行は、同じ pid の以前のプロセスの子の名残なので除く。`startOrder` が `null` の行が 1 つでもあれば列挙の結果は `unknown`。

| # | 条件 (上から順に評価し、最初に当たったものに決める) | 分類 | victims |
|---|---|---|---|
| R1 | 読み取りが `invalid` | `invalid` | なし |
| R2 | 表が `query_failed` | `unknown` (`query_failed`) | なし |
| R3 | 記録した process が `dead` | `ended` | なし |
| R4 | process が `unknown` | `unknown` (`process_unknown`) | なし |
| R5 | owner が `alive` | `running` | なし |
| R6 | owner が `unknown` | `unknown` (`owner_unknown`) | なし |
| R7 | owner は `dead`。process の祖先の探索で `hostImages` の行に当たった | `running` (`host_ancestor`) | なし |
| R8 | 祖先の探索、または子孫の列挙が `unknown` | `unknown` (`tree_unknown`) | なし |
| R9 | process か子孫のどれかが `hostImages` に当たる、または `self` か `self` の祖先である | `protected` | なし |
| R10 | それ以外 (owner が死に、host 祖先が無く、木の全員の順序が証明できた) | `orphan` | process と子孫を、葉から順 (子孫を先、同じ深さは pid の昇順) に並べたもの |

- `self` の祖先は `walkAncestors(self.pid)` で求める。その結果が `unknown` なら、全ての `orphan` 候補を `protected` に倒す (自分を止める可能性を排除できないため)。
- `ended` は、記録したプロセスが終わったのに launcher が記録を消さなかった (launcher が先に死んだ) ことを示す。生き残った孫がいても、所有の連続を証明できないので victims にしない (`snapshot-runner-lifecycle.md` §4.2 S5 と同じ)。孫は §5.2 の報告に現れる。

**5.2 記録に無いプロセスの報告 (suspects、報告だけ)**

次の全てに当たる行を `suspects` として報告する。**止めない**。

- `image` が `suspectImages` に当たり、`commandLine` が文字列で、`repoPaths` のどれかを含む (区切りを `/` に揃え、大文字小文字を区別しない)。
- §5.1 の記録した process とその victims のどれでもない。
- `self` でも `self` の祖先でもない。
- 祖先の探索が `unknown` でなく、`hostImages` の行に当たらない。

**5.3 出力 (`ReapPlan`)**

`{ registered: { file; entryId: string | null; kind: string | null; status; reason: string | null; victims: ProcessIdentity[] }[]; suspects: { pid; ppid; image; startToken; matchedPath }[] }`。`registered` は `file` の辞書順、`suspects` は pid の昇順で返す。入力の並び順に依らず同じ出力になる。

## 6. 片付け (`applyReap`)

**6.1 前提**

- `--apply` を付けたときだけ動く。付けないときは、停止も記録の削除も監査の書き込みも行わない。
- 停止は Windows だけで行う。POSIX は `orphan` を `skipped: platform_unproven` として報告し、停止しない。POSIX には、照合したプロセスと停止するプロセスを同じものに結び付ける手段が Node の標準 API に無い (pidfd が無い) ためである。`ended` の記録の整理 (§6.4) は OS に依らず行う。

**6.2 手順 (順序は固定)**

1. **排他**: `process-registry/reap.lock` を `mkdir` で排他的に作る。既にあれば `reap_busy` で、停止も削除もせずに終える (報告は出す)。lock の中に自分の `{ pid, startToken }` を書く。lock の持ち主の死を `classifyLiveness` で `dead` と確かめられたときだけ、lock を消して 1 回だけ作り直す。
2. **再観測**: 表を取り直して `planReap` をやり直す。`--apply` の前に出した報告の計画は使わない。
3. **意図の記録**: `orphan` の記録 1 件ごとに、停止の前に監査ログ (`.ut-tdd/state/reap-audit.jsonl`、main worktree) へ `{ at, phase: "intent", entryId, kind, victims: [{ pid, startToken, image }] }` を 1 行足す。足せなければ、その記録の victims を止めない。コマンドラインは監査に書かない。
4. **停止**: victims を葉から順に 1 つずつ `terminateIfIdentity` で止める (§6.3)。
5. **確認**: 表を取り直し、victims の全員が `dead` であれば記録を消す。1 つでも `alive` / `unknown`、または停止の結果が `terminated` / `absent` 以外なら、記録を残す。
6. **結果の記録**: `{ at, phase: "outcome", entryId, outcome: "reaped" | "partial" | "skipped", results: [{ pid, result }] }` を 1 行足す。
7. lock を消す。

**6.3 1 つのプロセスの停止 (`terminateIfIdentity`)**

- 木ごとの停止 (`taskkill /T`) は使わない。照合した後に生まれた子孫 (保護すべき host を含む) まで止めてしまうためである。照合した 1 プロセスだけを止める。
- Windows の手順は 1 回の PowerShell の中で行う: `[System.Diagnostics.Process]::GetProcessById(pid)` で開き、`Handle` を読んでプロセスの handle を保持する。Windows は handle が開いている間 pid を再利用しないので、以後の照合と停止は同じプロセスに対して行われる。その handle で `StartTime` を読み、§4 と同じ精度の `startToken` が記録と違えば `identity_mismatch`。`ProcessName` が `hostImages` に当たれば `protected`。どちらでもなければ `Kill()` し、5 秒待つ。
- 結果は終了コードだけで返し、出力の文面を解析しない。開けなければ `absent`、それ以外の失敗は `failed`。
- 照合の精度が表と揃わない場合は `identity_mismatch` になり、止めない側に倒れる (誤って止めることは無い)。精度の一致は実プロセスの oracle (`U-REAP-028`) で確かめる。

**6.4 `ended` と `invalid` の記録**

- `ended` の記録は、`--apply` のとき、記録の中身を監査ログへ `{ phase: "archive", entry }` として 1 行書いた後に消す。監査に書けなければ消さない。
- `invalid` の記録は消さない。報告だけにする。

**6.5 既知の限界**

- 照合の後に victim が生んだ子孫は止めない。次の報告で suspects に現れる。
- launcher が先に死に、記録した process も終わった後の孫 (`ended`) は止めない。
- 記録を書く前に死んだ launcher の子は記録に無いので、報告 (suspects) だけになる。

## 7. CLI

`ut-tdd reap [--apply] [--json]`。

- 出力は 3 つの区分: 記録 (`registered`、分類ごとの件数と一覧)、記録に無い候補 (`suspects`)、stale な agent slot (`staleSlots`、`listStaleSlots` の結果)。`--apply` のときは `applied` (記録ごとの outcome) を足す。
- 終了コード: 報告だけなら 0 (表が取れなくても 0 で、`unknown` を出す)。`--apply` は、全ての `orphan` が `reaped` なら 0、`partial` があれば 1、`reap_busy` は 2。
- 起動の契機: 本書の範囲では人か control lane が明示して流す。SessionStart での報告は、§12 のプロセス表の費用を測ってから別に決める。EOD close-out の手順への追記は CLI が入った後に行う。

## 8. 失敗時の方針

| 場面 | 方針 |
|---|---|
| 表が取れない、行の項目が欠ける | 止めない・消さない。`unknown` として報告する (fail-open で何もしない) |
| 記録が壊れている、通常のファイルでない | `invalid` として報告する。読まない・消さない |
| 監査に意図を書けない | その記録の victims を止めない (fail-close) |
| 停止の後に生存者が残る、確認の観測に失敗した | 記録を残し、`partial` を返す。次の `--apply` が再試行する |
| lock が取れない | `reap_busy`。停止も削除もしない |
| launcher が記録を書けない | launcher の処理は続ける。記録の無いプロセスは回収されないだけである |
| `applyReap` / `planReap` の例外 | 投げない。報告に理由を載せる |

## 9. 型と DbC

```ts
export interface ProcessIdentity { pid: number; startToken: string | null }
export interface ProcessRecord extends ProcessIdentity {
  ppid: number; startOrder: number | null; image: string; commandLine: string | null;
}
export type ProcessTable = { kind: "ok"; processes: ProcessRecord[] } | { kind: "query_failed"; reason: string };
export interface RegistryEntry {
  schema: 1; entryId: string; kind: "snapshot-runner";
  process: { pid: number; startToken: string }; owner: { pid: number; startToken: string };
  worktree: string; createdAt: string;
}
export type RegistryRead = { file: string; result: { kind: "ok"; entry: RegistryEntry } | { kind: "invalid"; reason: string } };
export type Liveness = "alive" | "dead" | "unknown";
export type ReapStatus = "running" | "orphan" | "ended" | "unknown" | "protected" | "invalid";
export function parseRegistryEntry(text: string): RegistryRead["result"];
export function classifyLiveness(recorded: ProcessIdentity, table: ProcessTable): Liveness;
export function planReap(input: PlanReapInput): ReapPlan;
export function applyReap(
  input: { platform: NodeJS.Platform; repoPaths: string[]; hostImages: string[]; suspectImages: string[] },
  deps: ApplyReapDeps,
): ReapApplyResult;
// ReapApplyResult = { kind: "busy" } | { kind: "done"; plan: ReapPlan; applied: { entryId: string; outcome: "reaped" | "partial" | "skipped" | "archived"; reason: string | null; results: { pid: number; result: TerminateResult }[] }[] }
export function registerProcess(input: { kind: "snapshot-runner"; process: ProcessIdentity; owner: ProcessIdentity; worktree: string; registryDir: string }, deps?: RegistryIo):
  { kind: "registered"; entryId: string; unregister(): void } | { kind: "unavailable"; reason: string };
```

`ApplyReapDeps` は `observeTable(): ProcessTable` / `readRegistry(): RegistryRead[]` / `terminateIfIdentity(target, hostImages): TerminateResult` / `appendAudit(line): boolean` / `removeEntry(file): boolean` / `acquireLock(): "acquired" | "busy"` / `releaseLock(): void` / `now(): string` / `selfPid: number` を持つ。CLI の本体は `runReapCommand(options: { apply: boolean; json: boolean }, deps: ApplyReapDeps & { platform; repoPaths; listStaleSlots(): Slot[]; write(text: string): void }): number` (戻り値は §7 の終了コード) で、`src/cli/reap.ts` に置く。`src/cli.ts` は既定の deps を組んで呼ぶだけにする。

| 区分 | 内容 |
|---|---|
| I1 | 止めるのは `orphan` の victims だけで、各 victim は停止の直前に handle を保持した上で `startToken` を照合する (名前・コマンドライン・pid だけの一致では止めない) |
| I2 | 記録に無いプロセス (suspects) を止めない |
| I3 | `unknown` は `dead` ではない。`unknown` から停止・削除は起きない |
| I4 | `hostImages` のプロセス、`self` と `self` の祖先を止めない |
| I5 | `--apply` なしでは、停止・記録の削除・監査の書き込みが 0 回である |
| I6 | 意図の記録が書けない記録の victims を止めない。記録を消すのは、全 victims の `dead` を再観測で確かめた後か、`ended` を監査に残した後だけである |
| I7 | `invalid` の記録を消さない |
| I8 | 外部コマンドの出力文面を解析しない (終了コードと再観測だけを使う) |
| I9 | `planReap` は純粋で、OS・時刻・環境変数・ファイルを読まない。同じ入力に同じ出力を返す |
| I10 | 木ごとの停止 (`taskkill /T`、`kill(-pgid)`) を使わない |
| I11 | review worktree、review の attempt dir、`.ut-tdd/harness.db` に触れない (本機構はファイルを消すのは `process-registry/` の記録と `reap.lock` だけである) |

## 10. 退けた案

| 案 | 退けた理由 |
|---|---|
| 記録に無くても、host 祖先の無い木を止める (#1459 の方式判断の条件をそのまま止める条件にする) | host 祖先が無いことは所有の証明にならない (advisor の指摘)。detached の stop-refresh (実測 5) や、短命な親から起動した正当な実行を止めうる。報告 (§5.2) に留めた |
| `taskkill /PID <pid> /T /F` で木ごと止める | 照合の後に生まれた子孫 (保護すべき host を含む) まで止める (advisor の指摘)。照合の後に pid が再利用される競合も残る。§6.3 の handle 保持の 1 プロセス停止にした |
| 記録した process が `dead` なら記録をすぐ消す | 生き残った孫の手掛かりを失う (advisor の指摘)。消すのは `--apply` で監査に残した後だけにした (§6.4) |
| 時間の上限 (doctor 30 分など) で止める | 平常時の所要時間を測っておらず、上限の値に根拠が無い。遅いだけの処理を止める (#1459 の方式判断) |
| OS の tmp に記録を置き、全 repo を 1 か所で扱う | 他の repo・他の利用者の記録が混ざり、`--apply` の作用範囲が repo を越える (advisor の指摘)。main worktree の `.ut-tdd/state/` にした |

## 11. 実装 PR の順序 (1 PR = 1 論点)

1. **契約 PR + Red (本 PR、`src/` を含まない)**: 本書、`L7-process-reap-test-design.md`、`dev/tests/process-reap-plan.test.ts` / `dev/tests/process-reap-apply.test.ts` の Red (`it.fails`)。
2. **Green 1**: `process-reap.ts` (純関数)、`process-registry.ts` (記録の読み書き)、`process-port.ts` の `observeProcessTable` と `terminateIfIdentity`、`process-reap-apply.ts`、CLI `ut-tdd reap` (報告と `--apply`)。この時点では記録を書く launcher が無いので、`--apply` が止めるものは無い。報告の suspects で残骸が見える。
3. **Green 2 (配線)**: `dev/scripts/run-vitest-snapshot.ts` が自分を `snapshot-runner` として記録する。#1129 / #1665 の runner 改修の merge 後に入れる。
4. 後続: SessionStart の報告 (§12 の測定の後)、EOD close-out の手順への追記。

## 12. 未確定事項

- Windows のプロセス表の取得費用 (SessionStart に載せてよいか)。Green 1 で実測して報告に載せる。
- CIM の `CreationDate` と `Process.StartTime` のマイクロ秒の値が一致するか。一致しなければ停止が `identity_mismatch` に倒れるだけで安全側だが、回収が効かない。Green 1 の `U-REAP-028` で確かめ、一致しなければ本書を改訂する。

## 13. advisor の相談結果

相談: `ut-tdd advisor --decision implementation --current-model claude-opus-5-5 --execute` → `gpt-6.1-sol` (2026-12-02、exit 0)。最初の案 (記録の process が dead なら記録を消す、`taskkill /T` で止める、OS の tmp に記録を置く) は REFUTED / FLAG だった。

| advisor の指摘 | 扱い |
|---|---|
| 計画の victims と実際に止めるものが一致しない (`/T` が照合後の子孫を止める、照合後の pid 再利用) | **採用**: §6.3 (handle を保持した 1 プロセス停止、I10)。POSIX は停止しない (§6.1) |
| owner の死だけでは作業の不要を証明できない。launcher ごとの寿命の契約が要る | **採用**: §3.2 の kind 表 |
| 観測の欠けを死と誤認しない。`startOrder` は `startToken` と別の契約にする | **採用**: §4、§5.1 (R2・R4・R6・R8) |
| 記録の削除が早すぎる。停止の失敗・一部の生存では記録を残す | **採用**: §6.2 手順 5、§6.4 |
| 記録と監査の信頼条件 (原子的な書き込み、壊れた記録、リンク、同時の reap、repo の範囲、停止前の意図の記録、コマンドラインを残さない) | **採用**: §3.1、§3.3、§6.2 |
| 記録に無い木は止めない。worktree は #1069 へ | **採用**: §1、§5.2 |
| 最初の launcher は snapshot runner。#1129 と整合した範囲で | **採用**: §3.2、§11 の 3 |
