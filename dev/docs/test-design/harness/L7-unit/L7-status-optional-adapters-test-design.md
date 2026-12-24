---
title: "L7 status optional adapters test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/status-optional-adapters.md
status: confirmed
updated: 2026-12-08
issue: 2276
---

# `ut-tdd status` の optional adapter 表示テスト設計 (issue #2276)

> **状態**: 本書は pair-freeze 済みの test design である (非著者 family の review r2 PASS、#2413)。`CANDIDATE-` 接頭辞の ID は、実装 PR が test に写すまで候補の名前を保つ。

## 1. 対象と上位の契約

対象は `detectAntigravity` / `detectOptionalAdapters` (新しい `src/runtime/optional-adapters.ts`) と、`ut-tdd status` の `optional_adapters` の表示である。上位の契約は `dev/docs/design/harness/L6-function-design/status-optional-adapters.md` (§2 出力、§3 検出、§4 fail-soft、§5 DbC)。

## 2. fixture の作り方

- 001〜006 は `detectAntigravity` の `deps` (`env` / `platform` / `homeDir` / `fs`) を注入する。`fs` は fake で、存在する file / dir の集合を持ち、問い合わせた path を記録する。`platform` を引数で選ぶので、どの OS の CI でも Windows と POSIX の両方を流す。path の連結は `platform` の区切りで行う。期待値の path は test に literal で書く。
- 006 は `node:child_process` を `vi.mock` で差し替え、全 export の呼び出し回数を数える。
- 007・008 は CLI の子 process で `status` を起動する。`HOME` / `USERPROFILE` は一時 dir、`PATH` は `agy` を含まない空の dir だけにし、`UT_TDD_UPDATE_CHECK_DISABLE` 相当の update-check 無効化を設定する。開発機の本物の `~/.gemini` を見ない。
- Red の段の stub は、新しい module `src/runtime/optional-adapters.ts` の `detectAntigravity` が常に `{ detected: false, configured: false }` を返し、`detectOptionalAdapters` がそれを `antigravity` に入れて返す形に限る (既存の src は変えない)。

## 3. 候補の oracle

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `CANDIDATE-U-OPTAD-001` | PATH で検出 | 入力: PATH の絶対の要素の dir に `agy` (Windows は `agy.exe`、POSIX は実行可) がある。期待: `detected: true`。cwd に置いた decoy `agy` と、相対の PATH 要素の `agy` は拾わない (decoy だけがあるとき `detected: false`)。反例: cwd を探す実装。 |
| `CANDIDATE-U-OPTAD-002` | 既知の置き場で検出 | 入力: PATH に `agy` が無く、`<home>/.gemini/bin/agy.exe` (Windows) / `<home>/.gemini/bin/agy` (POSIX) が通常の file として在る。期待: `detected: true`。`<home>/.gemini/bin/agy` が dir のときは `false`。反例: `~/.gemini` の存在だけで `true` にする実装。置き場を PATH 検索にしか使わない実装 (既定で PATH 外の Windows で見逃す)。 |
| `CANDIDATE-U-OPTAD-003` | 不在 | 入力: PATH にも置き場にも `agy` が無く、`<home>/.gemini` も無い。期待: `{ detected: false, configured: false }`、例外なし。`<home>/.gemini` だけがあるとき (`antigravity` dir 無し) も同じ。反例: 不在で例外を投げる・`undefined` を返す実装。 |
| `CANDIDATE-U-OPTAD-004` | configured | 入力: (a) `<home>/.gemini/antigravity` が dir、(b) 無い、(c) 通常の file。期待: (a) だけ `configured: true`。(a) で `agy` が無ければ `detected: false` (2 つは独立)。dir の中の file を `fs` に問い合わせない (問い合わせの記録に `<home>/.gemini/antigravity/` の配下の path が無い)。反例: 2 つを連動させる実装。認証 file を探す実装。 |
| `CANDIDATE-U-OPTAD-005` | fail-soft (fs の例外) | 入力: `fs` の全メソッドが例外を投げる。`homeDir` が相対 path のとき、`env` に HOME が無く `os.homedir()` も使えない設定のとき。期待: どれも `{ detected: false, configured: false }`、例外なし。ただし PATH 検出が成り立つ入力では `detected` だけ `true` のまま (home の失敗が PATH 検出を巻き込まない)。反例: try/catch を持たない実装。1 項目の失敗で両方を `false` にする実装。 |
| `CANDIDATE-U-OPTAD-006` | 起動しない | 入力: PATH 上に `agy` がある状態で `detectOptionalAdapters` を呼ぶ。期待: `node:child_process` の呼び出し 0 回、結果は `detected: true`。反例: `agy --version` / `-p` で確かめる実装 (実測で timeout する。要件の実測を参照)。 |
| `CANDIDATE-U-OPTAD-007` | `status --json` | 入力: 空の HOME・PATH に `agy` 無しで `status --json`。期待: exit 0。stdout が JSON で `optional_adapters` が `{ "antigravity": { "detected": false, "configured": false } }` と深く等しい。既存の field (`mode`・`claude`・`codex`・`currentRuntime`・`availableRuntimes`・`missingRuntimes`・`nextAction`・`outstanding`・`update`) が残る。HOME に `.gemini/bin/<名前>` (空の file。名前は実行 OS に従い、Windows は `agy.exe`、POSIX は `agy` で mode 0755) と `.gemini/antigravity` dir を作ると `detected: true`・`configured: true`、exit 0。不在のときの出力を baseline とし、`optional_adapters` 以外の既存 field の値 (`mode`・`claude`・`codex`・`currentRuntime`・`availableRuntimes`・`missingRuntimes`・`nextAction`) が全て baseline と深く等しい (`availableRuntimes` に `antigravity` が入らず、hybrid の計数と review family の判定に使う値が変わらない)。反例: `agy` の有無で mode や hybrid が変わる実装。`agy` 検出時だけ `availableRuntimes` に `antigravity` を足す実装。不在で exit が非 0 になる実装。既存 field を消す・名前を変える実装。 |
| `CANDIDATE-U-OPTAD-008` | `status` の text | 入力: 007 と同じ 2 つの fixture (名前は実行 OS に従う) で `status` (text)。期待: exit 0。stdout に `optional_adapters: antigravity detected=false configured=false` (不在) / `detected=true configured=true` (在) の行がちょうど 1 行ある。既存の `mode:` `next:` の行は残る。反例: 行が欠ける・2 回出る実装。 |

## 4. 非目標

- `agy` の実起動・`callable` 以上の probe・認証状態の確認 (要件の実測で timeout する。別 Issue)。
- review family・hybrid の計数・委譲の変更 (#2279 以降)。
- `adapter list` / `adapter probe` の出力。
