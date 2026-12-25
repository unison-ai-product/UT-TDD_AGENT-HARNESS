---
title: "L7 workspace visibility test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
updated: 2026-12-11
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/workspace-visibility.md
issue: 236
---

# 作業面の可視性 テスト設計 (issue #236)

## 1. 逆トレース

対文書 `dev/docs/design/harness/L6-function-design/workspace-visibility.md` の DbC と output contract を検証する。visibility は workspace の read-only advisory であり、`memory-sync` の origin 到達判定、Memory provenance / storage、worktree topology を再定義しない。

| L6 契約 / DbC | L7 candidate oracle | 失敗時に検出する誤り |
|---|---|---|
| L6 §2 `git_visible` finding count / mtime age / bounded count | CANDIDATE-U-WSVIS-001, 002, 010, 018 | tracked-modified / 非 ignored untracked の欠落、age の誤算、sample truncation による count の減少 |
| L6 §2 `memory_sync` を memory-sync へ委譲 | CANDIDATE-U-WSVIS-003, 004, 005 | ignored memory を backlog に混入、path 存在を shared と誤認、既存 state を書き換える |
| L6 §2 `local_only` の path/content 非表示 | CANDIDATE-U-WSVIS-006 | ignored runtime file の列挙・内容漏えい、publishable 件数への混入 |
| L6 §2 `root_stray` と既知 `scratch_residue` は排他的 | CANDIDATE-U-WSVIS-007, 008 | root 直下以外を誤計数、ignored root entry を可視候補扱い、未知 pattern の分類または二重計上 |
| L6 §2 `nonascii_path` は ignore 非依存 / ignored path は count-only | CANDIDATE-U-WSVIS-009, 014 | root ZIP ignore 等で検査から抜ける、ignored basename を表示して privacy boundary を破る |
| L6 §2 `generated_state` metadata only | CANDIDATE-U-WSVIS-011, 014 | DB を開く、内容や record 数を読む、ignored generated-state path を漏らす |
| L6 §3/§4 read-only・unknown・非 block advisory | CANDIDATE-U-WSVIS-012, 013 | filesystem / Git error を clean に変換、advisory が gate を block |
| L6 §4 bounded / privacy-safe rendering and category separation | CANDIDATE-U-WSVIS-010, 014, 016 | content / absolute path / local-only path を出力、ignored scratch/generated entry を再分類・重複計上、omitted count を失う |
| L6 §2/§4 root-contained traversal と `root_stray` / `scratch_residue` 排他性 | CANDIDATE-U-WSVIS-015, 016 | symlink / junction 経由の外部走査、entry の二重計上 |
| L6 §2 age / generated-state size は policy 未設定時 metadata に留める | CANDIDATE-U-WSVIS-017 | 勝手な stale / oversized threshold の導入 |

## 2. Fixture 方針

- 判定は `now` を固定して pure input/result contract で検証する。時刻境界は mtime と一致、1 ms 前、未来 mtime を含め、age は負数にしない。
- Git adapter は一時 repository と fake git results のみを使う。実 repository の index、ref、作業ファイルは変更しない。
- `.gitignore` と `.git/info/exclude` の両方で ignored file を作り、非 ignored untracked と同じ fixture 内に置く。local-only fixture の本文は sentinel secret string とし、出力に含まれないことを確認する。
- non-ASCII fixture は ignore された ZIP 名と tracked / non-ignored nested path を含める。Git path quoting の変換で eligible basename を失わず、ignored basename は hidden count のみになることを検証する。
- symlink と Windows junction を root の内外に配置する。entry 自体の lstat metadata だけを観測し、target 内容は列挙されず、lexical root の外側は訪問されないことを確認する。
- generated DB fixture は sentinel bytes の通常ファイルを用い、stat 呼出し以外の open/read が無いことと byte hash 不変を観測する。

## 3. Candidate oracle matrix

| Candidate | 入力 / 変異 | 期待結果 | 殺す mutation |
|---|---|---|---|
| `CANDIDATE-U-WSVIS-001` | clean repository、全 observation source 成功 | 全 hygiene finding count=0、status=observed。count は全 inventory 数でないため tracked inventory を列挙しない。advisory summary は共有件数を主張しない | clean run で無根拠の residue / shared を生成、count の母集団を inventory と混同 |
| `CANDIDATE-U-WSVIS-002` | allowlist shared root 配下の非 ignored untracked file 2 件、fixed `now` と異なる mtime | `git_visible` finding count=2、bounded relative path と正しい non-negative age を返す。必要な denominator は別 field。publish/shared assertion は出さない | untracked を落とす、absolute age / current time の非決定性、publishability を共有完了と呼ぶ |
| `CANDIDATE-U-WSVIS-003` | `.ut-tdd/memory/*.md` に tracked shared、untracked non-ignored、tracked dirty、origin 未到達の fixture | `memory-sync` に渡された各 state と shared count が既存 analyzer と一致。untracked のみ path/age visibility を追加できる | path 存在だけで shared、dirty を shared、同期 state を別実装で再判定 |
| `CANDIDATE-U-WSVIS-004` | `.git/info/exclude` により ignored の memory files を作る。各ファイルに秘密 sentinel を入れる | ignored entry は `memory-sync` input / unshared backlog count に入らない。visibility が分類 metadata を出す場合も aggregate のみ | `ls-files --others` (exclude-standard 無し) で ignored を unshared と数える、path/body を表示 |
| `CANDIDATE-U-WSVIS-005` | `origin/main` 不在または解決失敗 | memory-sync は既存の未解決 semantics を返し、workspace visibility は observed / shared / clean と偽らない。全体は advisory で続行 | ref failure を shared=all / clean に変換、visibility が hard gate を追加 |
| `CANDIDATE-U-WSVIS-006` | repo ignore と local exclude にある大規模 local-only subtree、sentinel body/path | publishable / memory-sync / root-stray 件数から除外。local_only は本文と個別 path を出さず、許可された aggregate だけ返す | local-only entry を列挙・本文漏えい、aggregate を未配送数と表記 |
| `CANDIDATE-U-WSVIS-007` | root 直下 allowlist 外の非 ignored dir/file と、同名の nested / ignored root entry | root_stray は非 ignored direct child のみ。path/count/age が正しく、nested / ignored は含まれない | recursive counting、ignored root entry を stray candidate と誤認 |
| `CANDIDATE-U-WSVIS-008` | known scratch pattern の root / nested fixture、および未知の一時名 | known scratch の一致 entry は scratch_residue だけに計上。root stray と重複せず、未知名を scratch と分類しない | 全一時らしい名前を residue と断定、root stray と二重計上 |
| `CANDIDATE-U-WSVIS-009` | ignore された非 ASCII ZIP、tracked と non-ignored untracked の非 ASCII path | nonascii_path が ignore と独立して件数を返す。eligible bounded sample は相対 path、ignored は `hidden_count`、eligible sample 省略は `omitted_count` で別々に保持する | Git ignore により非 ASCII 検査を skip、ignored basename を漏らす、quotePath を復号せず eligible 名を壊す |
| `CANDIDATE-U-WSVIS-010` | path sample 上限 N に対し N+1 distinct findings | full count は N+1、表示 sample は N、omitted は 1。text/json ともこの関係を保つ | truncate 後に総件数を N にする、omitted を隠す |
| `CANDIDATE-U-WSVIS-011` | known generated-state の sentinel file と monkeypatched fs calls | size/mtime のみ取得し DB open/read は 0 回、前後の bytes/hash は一致。path は出力しない | SQLite connection / content scan、stat 情報から DB 健全性を断定、path を出力 |
| `CANDIDATE-U-WSVIS-012` | traversal error、mtime unavailable、ignore query failure、path decode failure を個別に注入 | 影響区分を reason code 付き unknown にし clean/0/shared と断定しない。他区分は可能な範囲で返す | catch を empty list に置換、全体 failure を success/clean に変換 |
| `CANDIDATE-U-WSVIS-013` | 非空 local fixture に collect 前後の filesystem snapshot / index / refs / DB hash を比較 | 全 bytes、index、refs、DB hash が同一。Git write command / fs write / DB open は 0 回 | stage、touch、write、fetch、DB connection 等の副作用 |
| `CANDIDATE-U-WSVIS-014` | path sample に絶対 path candidate、ignored non-ASCII / scratch-pattern / generated-state / local-only entry と content sentinel、secret-like bytes、known state metadata | output に file contents、absolute path、local-only individual path が無い。ignored findings は `local_only` aggregate にのみ一度計上して count-only / hidden と表示し、eligible sample の省略数と混ざらない。human ack / approval / manual next action field も無い | raw content / private local-only path の出力、ignored scratch/generated entry の再分類や二重計上、hidden count を omitted と混同、ack/manual action gate の追加 |
| `CANDIDATE-U-WSVIS-015` | repository root 内外に向く symlink / Windows junction。target に多数の non-ASCII / scratch files | link entry metadata だけを観測し、target path / 内容 / count を走査しない。repository lexical root 外を訪問しない | recursive traversal が symlink/junction を辿る、外部 root を走査 |
| `CANDIDATE-U-WSVIS-016` | known scratch pattern の root entry が `root_stray` allowlist 外にも一致する | 対象 entry は scratch_residue にだけ計上し、root_stray count には入らない | 同一 entry の二重計上 |
| `CANDIDATE-U-WSVIS-017` | age/size threshold が `policy` に未設定で古い/大きい stat metadata を持つ entry | age / size metadata は報告してよいが stale / oversized finding を作らない | 未設定 threshold を推測し、新しい age/size policy を導入 |
| `CANDIDATE-U-WSVIS-018` | allowlisted tracked file の unstaged / staged modification をそれぞれ用意し、`git_visible` result を観測 | 各 tracked-modified path が finding count と bounded relative path に含まれ、mtime age と tracked change state を返す | tracked-modified entry を走査対象から落とす、untracked のみを `git_visible` に含める |

## 4. Pair-freeze 境界

本書は candidate ID と oracle 契約のみを定義する。candidate ID の昇格、test / implementation の配置、static pair checks は後続 slice が管理する。実装、local Vitest、snapshot、full doctor、DB 操作は本 draft で行わない。
