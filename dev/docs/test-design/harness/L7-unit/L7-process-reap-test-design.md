---
title: "L7 process reap test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
updated: 2026-12-02
pair_artifact: dev/docs/design/harness/L6-function-design/process-reap.md
---

# 残ったプロセスの回収 (reap) テスト設計 (issue #1459)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/process-reap.md` である (未実装の目標契約)。本書はその §3 記録、§4 プロセス表の port、§5 判定、§6 片付け、§7 CLI、§9 の DbC を検証する oracle を定める。

工程 (設計保護 gate §10.2):

1. **契約 PR + Red (本 PR)**: oracle の宣言と、`dev/tests/process-reap-plan.test.ts` (001〜019) と `dev/tests/process-reap-apply.test.ts` (020〜030) の Red (`it.fails`)。共有の型・fixture・fake port は `dev/tests/support/process-reap-fixture.ts` に置く を同じ PR で入れる。テストは開発 repo を読まないので、`repositoryReadContracts` の登録は要らない。`src/` と `dev/scripts/` を変えない。
2. **実装 PR (L6 §11 の 2)**: `it.fails` を `it` に戻して Green にする。実装 PR は `docs/test-design/` を変えない。

**Red の読み方 (弱い Red であることの明示)**: 対象 module (`src/runtime/process-reap.ts` / `process-registry.ts` / `process-reap-apply.ts` / `process-port.ts` / `src/cli/reap.ts`) は本 PR では存在せず、各テストの中の動的 import の失敗が `it.fails` を通す。これは個々の規則が Red である証拠ではない。実装 PR は、`it` に戻す前に oracle ごとに mutation probe (対象の規則を 1 つ外すとその oracle が落ちること) を取り、PR 本文に記録する。

## 2. fixture

- 001〜019 は純関数 (`parseRegistryEntry` / `classifyLiveness` / `planReap`) のテストで、ファイル・環境変数・時刻・実プロセスを使わない。表は手で組んだ `ProcessRecord[]` で、最小の完備 fixture を基準に 1 点だけ変える。
- 基準の fixture: host `codex.exe` (pid 10、startOrder 100)、その下の owner `node.exe` (pid 20、startOrder 200)、owner が起動した記録の process `node.exe` (pid 30、startOrder 300)、その子 `node.exe` (pid 40、startOrder 400)、孫 `node.exe` (pid 50、startOrder 500)。self は `node.exe` (pid 90、startOrder 900、親は pid 10)。`startToken` は `t<pid>-<startOrder>`。
- 020〜027 は `applyReap` / `registerProcess` を fake の port (呼び出しを記録する) で呼ぶ。027 と 030 は一時ディレクトリ (`mkdtemp`) のファイルを使う。030 の junction は Windows では特権なしで作れる種類で、POSIX ではディレクトリへの symlink になる。
- 028 は実プロセスの oracle で、Windows だけで走る。自分が `detached: true` で起動した fixture の node プロセスだけを対象にし、終了時に必ず止める。POSIX では §6.1 のとおり停止を行わないので、028 は Windows 以外では skip する (OS に無い面)。
- 029 は CLI の関数 (`runReapCommand(options, deps)`) を fake の deps で呼ぶ。

## 3. oracle

| ID | 入力 | 期待 | 殺す mutant |
|---|---|---|---|
| U-REAP-001 | `parseRegistryEntry` に、正しい記録 / JSON でない / `schema` が 1 でない / `process.startToken` が空 / `owner.pid` が正の整数でない / 未知の `kind` | 正しい記録は `ok`。他は全て `invalid` (理由つき) | 検証を緩めて壊れた記録を `ok` にする |
| U-REAP-002 | 表が `query_failed`、記録は正しいもの 1 件と壊れたもの 1 件 | 正しい記録は `unknown` (`query_failed`)、壊れた記録は `invalid`。victims と suspects は空 | 表の取得失敗を「全員不在」とみなす |
| U-REAP-003 | 記録の process の pid が表に無い / 同じ pid で `startToken` が違う | どちらも `ended`、victims は空 | `ended` で孫や同じ pid のプロセスを victims にする |
| U-REAP-004 | 基準の fixture (owner が生きている) | `running`、victims は空 | owner の生死を見ずに `orphan` にする |
| U-REAP-005 | owner の行の `startToken` が `null` / process の行の `startToken` が `null` | それぞれ `unknown` (`owner_unknown` / `process_unknown`) | `null` を不一致 (`dead`) とみなす |
| U-REAP-006 | owner (pid 20) を表から消す。process (pid 30) の `ppid` は 20 のまま | `orphan`。victims は `[50, 40, 30]` (葉から順) | victims を親から順にする、子孫を落とす |
| U-REAP-007 | pid 20 の行を、別の `startToken` で startOrder 350 の `node.exe` に置き換える (pid の再利用) | `orphan` (再利用された pid は祖先として扱わない)、victims は `[50, 40, 30]` | `startToken` を見ずに pid の一致だけで owner を生存とみなす |
| U-REAP-008 | owner を消し、process の `ppid` を host `claude.exe` (pid 11、startOrder 150) に向ける | `running` (`host_ancestor`) | 祖先の探索を省く |
| U-REAP-009 | owner を消し、process の `ppid` 20 を startOrder 350 の `claude.exe` に置き換える (process より後に始まった host) | `orphan` (後から始まったプロセスは親ではない) | 順序を見ずに ppid の一致だけで祖先にする |
| U-REAP-010 | owner を消し、process の親の候補 (pid 20 を、`startToken` の違う別プロセスで再利用) の `startOrder` が `null` | `unknown` (`tree_unknown`)、victims は空 | 順序の不明を「親ではない」とみなして `orphan` にする |
| U-REAP-011 | owner を消し、子 (pid 40) の `startOrder` を `null` にする | `unknown` (`tree_unknown`)、victims は空 | 順序の不明な子を黙って除いて `orphan` にする |
| U-REAP-012 | owner を消し、`ppid` 30 で startOrder 250 の `node.exe` (pid 60、process より前に始まった) を足す | `orphan`、victims に 60 を含めない | 順序を見ずに ppid の一致だけで子孫にする |
| U-REAP-013 | owner を消し、子 (pid 40) の image を `codex.exe` にする | `protected`、victims は空 | 木の中の host を見ずに止める |
| U-REAP-014 | owner を消し、self (pid 90) の親を pid 40 にする / self の親 (pid 10) の `startOrder` を `null` にして self の祖先の探索を `unknown` にする | どちらも `protected` | self とその祖先を victims にする、self の祖先の不明を無視する |
| U-REAP-015 | 名前が `<uuid>.json` でない、または通常のファイルでない読み取り結果 (`invalid`) | `invalid`。victims に現れない | 不正な記録の中身を判定に使う |
| U-REAP-016 | owner を消し、process の親の鎖が循環する (pid 20 → 21 → 20。pid 20 は `startToken` の違う別プロセスで、20 と 21 の startOrder は共に 250) | `unknown` (`tree_unknown`) | 循環で無限に辿る、循環を「鎖の終わり」とみなす |
| U-REAP-017 | 記録に無い行: (a) `node.exe` で `commandLine` に repo の path を含み host 祖先が無い、(b) 同じだが host 祖先がある、(c) image が `chrome.exe`、(d) self の祖先、(e) 記録の victims の 1 つ、(f) `commandLine` が `null` | suspects は (a) だけ。path は区切りと大文字小文字を揃えて照合する | suspects の条件を 1 つ外す、suspects を止める対象にする |
| U-REAP-018 | 同じ記録と表を、並び順を変えて 2 回渡す | 出力が完全に同じ (`registered` は file の辞書順、`suspects` は pid の昇順) | 入力の順に依存した出力 |
| U-REAP-019 | `classifyLiveness` に、表 `query_failed` / pid 不在 / token 一致 / token 不一致 / 記録の token `null` / 表の token `null` | `unknown` / `dead` / `alive` / `dead` / `unknown` / `unknown` | `null` を一致・不一致のどちらかに倒す |
| U-REAP-020 | `applyReap` を `platform: "linux"` で、`orphan` が 1 件ある状態で呼ぶ | `terminateIfIdentity` の呼び出しは 0 回。その記録は `skipped` (`platform_unproven`) で、記録は消さない | POSIX で停止する |
| U-REAP-021 | `applyReap` (win32) で、`appendAudit` が intent の行で失敗する | その記録の `terminateIfIdentity` は 0 回、記録は消さない。成功時は intent の行が最初の停止より前に書かれる | 停止の後に監査を書く、監査の失敗を無視して止める |
| U-REAP-022 | `acquireLock` が busy を返す | 結果は `busy`。`observeTable` 以外の port (停止・削除・監査) の呼び出しは 0 回 | lock を取らずに止める |
| U-REAP-023 | 停止の結果が `identity_mismatch` / `failed`、または確認の再観測で victim が `alive` / 表が `query_failed` | outcome は `partial`、記録は消さない | 停止を試みただけで記録を消す |
| U-REAP-024 | 全 victims が `terminated` で、確認の再観測で全員 `dead` | outcome は `reaped`、記録を消す。停止の順は葉から (`[50, 40, 30]`)。`apply` の前に渡された古い計画ではなく、`applyReap` の中で取り直した表で計画する | 記録を残す、親から止める、古い計画で止める |
| U-REAP-025 | `ended` の記録 1 件と `invalid` の記録 1 件 (`--apply`) | `ended` は archive の行を書いた後に消す (archive の書き込みが失敗したら消さない)。`invalid` は消さない | archive せずに消す、`invalid` を消す |
| U-REAP-026 | `runReapCommand` を `apply: false` で、`orphan` / `ended` / `invalid` がある状態で呼ぶ | 停止・記録の削除・監査の書き込み・lock の取得が全て 0 回、終了コード 0 | 報告モードで副作用を起こす |
| U-REAP-027 | `registerProcess` を一時ディレクトリに対して呼び、`unregister()` を 2 回呼ぶ。書き込みが失敗する io でも呼ぶ | 一時ファイルへ書いて `rename` する (目的のファイルが途中の内容で現れない)。`unregister()` は自分のファイルだけを消し、2 回目も投げない。書き込みの失敗は `unavailable` を返し投げない | 目的のファイルへ直接書く、他の記録を消す、失敗で投げる |
| U-REAP-028 | Windows で `detached: true` の node fixture を 3 本起動する。1 本目 (a) は自分の子 (孫) を 1 本起動する。`observeProcessTable` でそれらの行を取り、(a) その `startToken` で `terminateIfIdentity`、(b) 別の fixture に違う `startToken` で `terminateIfIdentity`、(c) `hostImages` にその image を入れて `terminateIfIdentity` | (a) `terminated` で再観測では不在、a の孫は再観測で生存 (木ごと止めない、I10)、(b) `identity_mismatch` で生存、(c) `protected` で生存。fixture と孫は最後に必ず止める | 照合の精度が表と違う、照合せずに止める、保護を見ない、照合の後に木ごと止める (`taskkill /T`) |
| U-REAP-029 | `runReapCommand` を `json: true` で、記録・suspects・stale slot が各 1 件ある状態で呼ぶ | JSON に `registered` (分類ごとの件数を含む)・`suspects`・`staleSlots` が載る。`apply: true` で `busy` のときは終了コード 2、`partial` があれば 1、全て `reaped` なら 0 | 区分を落とす、終了コードの規則を崩す |
| U-REAP-030 | 一時ディレクトリに、正しい記録 / 名前が `<uuid>.json` でないファイル / `<uuid>.json` という名前の junction (外のディレクトリを指す) / `<uuid>.json` という名前のディレクトリ / 名前と中身の `entryId` が違う記録 / `reap.lock` / 書き込み途中の `*.tmp-<pid>` を置き、`readProcessRegistry` を呼ぶ。別に、読める正しい記録の実ファイルを置き、注入した `io.lstat` だけがそれを「通常のファイルへのリンク」と答える状態で呼ぶ | 正しい記録だけが `ok`。名前違い・junction・ディレクトリ・`entryId` の不一致・`io.lstat` がリンクと答えたファイルは `invalid` で、リンクと答えたファイルを `io.readFile` で読まない。`reap.lock` と `*.tmp-<pid>` は一覧に出ない。呼ぶ前後でディレクトリと junction の先の中身が変わらない | ファイル名の検証を省く、`lstat` を `stat` に替えてリンクを辿る (通常のファイルへのリンクを `ok` にする)、`io` を使わず判定する、名前と中身の照合を省く、読み取りで消す |
