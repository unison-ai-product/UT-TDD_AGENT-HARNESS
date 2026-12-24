---
title: "L7 PoC merge admission test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/poc-merge-admission.md
created: 2026-12-15
issue: 2470
---

# PoC の成果物を main へ merge する条件 テスト設計 (Issue #2470、AC-027)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/poc-merge-admission.md` である。本書はその §2 対象の判定、§3 台帳の不在と取得失敗の区別、台帳の配置 (共通 reader と呼び出し側の判断を含む)、§4 採用の記録 (台帳の照合)、§5 判定、§6 `runPrMerge` への組み込みを検証する oracle を定義する。

この pair-freeze では候補 ID (`CANDIDATE-U-POCADM-*`) だけを宣言する。実装は設計書保護 gate の順序で入れる: Red のテスト (`it.fails`) を候補 ID で引用して入れ、正式 ID `U-POCADM-*` への昇格を src/ を含まない PR で入れ、実装 PR で Green にして Refactor を続ける。

## 2. fixture

- `isPocAdopted` と `evaluatePocMergeAdmission` は純粋関数なので、台帳の本文 (JSON 文字列) と `PocAdmissionFacts` を直接組んで渡す。実 repo も GitHub も使わない。
- adapter (`readPocAdmissionFacts`) は `execFileSync` を fake にして `gh pr view` / `gh issue view` / `git cat-file blob` の応答 (文字列) と例外を返させ、呼ばれた引数も記録する。
- `runPrMerge` の行は既存の `dev/tests/review-merge-gate.test.ts` と同じ isolated fixture を使い、fake の `GhPrMergePorts` に `readPocAdmissionFacts` を足す。merge port が呼ばれた回数と `.ut-tdd/logs/review-merge-gate.jsonl` の receipt を観測する。
- 既定値: `headRef` = `feat/x`、`baseRef` = `main`、`linkedIssues` は PoC Issue (#10、`poc`、`closed`。台帳に `poc_issue: 10` を名指しする行がある。Issue 本文の `## 判定` 節は人間向けで、判定に使わない) と production Issue (#11、ラベルなし、本文に行頭 `PoC: #10`) の 2 件。行ごとに 1 点だけ変える。

## 3. Candidate oracle matrix

「落とす mutation」は、その行の規則を 1 本だけ壊した変異である。行の oracle はその mutation で fail する。

### 3.1 採用の記録 (L6 §4)

台帳の fixture は JSON 配列の文字列を直接組む。既定行は `{ decision_id: "V4D-900", source: {...}, status: "active", verified: true, poc_adoptions: [{ poc_issue: 10 }] }`。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-001` | 既定行、`isPocAdopted(ledger, 10)` | `true` | 台帳の読取を削除する |
| `CANDIDATE-U-POCADM-002` | 行の `status` が `active` でない / `verified` が `true` でない (別ケース) | 各ケース `false` | 状態を見ない |
| `CANDIDATE-U-POCADM-003` | 台帳が JSON でない / 配列でない / `poc_adoptions` が配列でない (別ケース) | 各ケース `false` (throw しない) | 例外や形不一致を採用扱いにする |
| `CANDIDATE-U-POCADM-004` | 行が `poc_issue: 99` だけを名指しする。`isPocAdopted(ledger, 10)` | `false` | 番号を照合せず、行があれば採用にする |
| `CANDIDATE-U-POCADM-005` | 台帳に行が無く、Issue 本文だけが採用を主張する (本文は判定に渡らないので `isPocAdopted` は `false`) | `false` | Issue 本文を採用の根拠にする |

### 3.2 対象の判定と admission (L6 §2 / §5)

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-006` | head `feat/x`、linked Issue に `poc` ラベル無し (PoC と無関係の PR) | `{ target: false, ok: true, reasons: [] }` | 全 PR を対象にする |
| `CANDIDATE-U-POCADM-007` | 既定値 (採用済み・production Issue あり) | `{ target: true, ok: true, reasons: [] }` | 合格を deny にする |
| `CANDIDATE-U-POCADM-008` | PoC Issue が `open` のまま (台帳の行はある) / 台帳に行が無い (別ケース) | 各ケース `poc_adoption_missing` | 採用前を通す (AC-027 (a)) |
| `CANDIDATE-U-POCADM-009` | production Issue 無し (linked は PoC Issue だけ) | `poc_production_issue_missing` | 別 Issue の有無を見ない (AC-027 (b)) |
| `CANDIDATE-U-POCADM-010` | production Issue の本文に `PoC: #99` (別の番号) / `PoC: #10` が行頭でなく文中 (別ケース) | 各ケース `poc_production_issue_missing` | 番号を照合しない / 行頭 anchor を外す |
| `CANDIDATE-U-POCADM-011` | `poc` ラベルを持つ 2 件の linked Issue。1 件目は採用済みで production Issue あり、2 件目は production Issue 無し (並べ替えた 2 ケースも) | どちらも `poc_production_issue_missing` | 最初の PoC Issue だけを見る |
| `CANDIDATE-U-POCADM-021` | 負例 (AI 記入): PoC Issue の本文に `## 判定` / `結論: 採用` / 空でない `根拠:` があり、`closed`。台帳に PoC #10 を名指しする行は無い | `poc_adoption_missing` (merge admission は deny) | Issue 本文と closed 状態を採用の根拠にする |
| `CANDIDATE-U-POCADM-022` | 負例 (別対象): 台帳の行が別の PoC Issue (#99) を名指しし、#10 を名指しする行は無い。PoC Issue #10 は `closed` | `poc_adoption_missing` | 行の有無だけを見て対象の番号を照合しない |
| `CANDIDATE-U-POCADM-012` | head `poc/x`、base `main`。他の条件は既定値 | `poc_head_to_main` を含む | head の検査を削除する |
| `CANDIDATE-U-POCADM-013` | head `poc/x`、base `main`、台帳に行が無い / production Issue 無し | reasons = `poc_adoption_missing`、`poc_head_to_main`、`poc_production_issue_missing` (昇順、1 回の判定で全部) | 最初の違反で止める / 並べ替えない |
| `CANDIDATE-U-POCADM-014` | head `refs/heads/poc/x` と `origin/poc/x` (別ケース)。base `main` | 各ケース `poc_head_to_main` | 正規化を外し接頭辞で迂回できる |

### 3.3 adapter (L6 §3 / §8)

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-015` | PR 本文が `Closes #11` と `Refs #10`、`Refs #10` を重複して書く | `gh issue view` は 10 と 11 を 1 回ずつ。`linkedIssues` は 2 件 | 重複を除かない / 参照を 1 件で止める |
| `CANDIDATE-U-POCADM-016` | `gh issue view #10` が `HTTP 404` で throw (11 は成功) | `readPocAdmissionFacts` が throw する。一部だけを返さない | 読めた分だけで返す |
| `CANDIDATE-U-POCADM-017` | 応答の `labels` が配列でない / `state` が `open` / `closed` 以外 (別ケース) | 各ケース `invalid_response` で throw | 型検査を削除する |
| `CANDIDATE-U-POCADM-023` | `git ls-tree` は台帳 1 件を返し、その object id の `git cat-file blob <oid>` が throw / 空文字 (別ケース) | `readPocAdmissionFacts` が throw する。台帳なしを「採用なし」で通さず、`runPrMerge` では `poc_admission_unavailable:<detail>` | 台帳の失敗を握りつぶす |
| `CANDIDATE-U-POCADM-024` | 台帳を head 側 (PR のブランチ) から読む fake と base 側から読む fake を用意。採用の行は head 側にだけある | `git ls-tree` に渡す tree は `origin/<baseRef>` だけで、head 側の ref は渡さない。`git cat-file blob` が受けるのは、その一覧が返した object id だけである。base 側と head 側の台帳の object id は別の値にする。head 側にだけある行では `poc_adoption_missing` | 台帳を作業 tree / head から読み、PR 自身が足した行で通る |

### 3.3a 台帳の不在と取得失敗の区別 (L6 §3 / §6 / §8、裁定 #2868 c7909675046)

fake `execFileSync` は `git ls-tree -z --full-tree origin/<baseRef> -- <台帳の旧・新の path>` の応答 (出力と終了コード) も返す。一覧の各件は `<mode> blob <oid>\t<path>` を NUL で区切り、`<oid>` は 40 桁の 16 進とする。`git cat-file blob <oid>` には、一覧に載せた object id にだけ本文を返し、それ以外の object 指定 (`<ref>:<path>` を含む) は throw する。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-025` | 正例 (台帳不在): 旧・新の 2 path を渡した `git ls-tree` が終了コード 0・出力空。`gh` で読む PR 本文の参照は何でもよい | `readPocAdmissionFacts` は throw せず `ledgerAbsent: true`、`ledgerText` 空、`linkedIssues` 空を返す。`git cat-file blob` は呼ばれない。`evaluatePocMergeAdmission` は `{ target: false, ok: true, reasons: [] }`。`runPrMerge` は deny せず通常の review gate・merge に進み MERGED | 不在でも fail-close する (Pack consumer の全 merge が deny される) |
| `CANDIDATE-U-POCADM-026` | 負例 (台帳あり型不正): `git ls-tree` が出力 1 件、その object id の `git cat-file blob <oid>` が JSON でない文字列 / 配列でない JSON (`{}`) を返す。それぞれ PoC Issue を参照する PR と参照しない PR (別ケース) | 各ケース `readPocAdmissionFacts` が throw し、`runPrMerge` は DENY `poc_admission_unavailable:<detail>`、merge port 0 回。`ledgerAbsent: true` の facts も `ledgerAbsent: false` の facts も返さない | 型不正を不在と同じに扱う / 型を確かめず facts を返し、PoC を参照しない PR を通す |
| `CANDIDATE-U-POCADM-027` | 負例 (不在以外の git 失敗): `git ls-tree` が非 0 (`fatal: not a valid object name origin/main` 等) / `git ls-tree` は存在を返すが、その object id の `git cat-file blob <oid>` が非 0 / timeout / 空文字 (別ケース) | 各ケース `readPocAdmissionFacts` が throw し、`runPrMerge` は DENY `poc_admission_unavailable:<detail>`、merge port 0 回。`ledgerAbsent: true` を返さない | 不在以外の git エラーまで不在扱いにする (文言一致の緩い判定、終了コードの無視) |
| `CANDIDATE-U-POCADM-028` | 負例 (gh 失敗): 台帳が存在し読める。`gh issue view` / `gh pr view` が throw (別ケース) | `readPocAdmissionFacts` が throw し、`runPrMerge` は DENY `poc_admission_unavailable:<detail>` | gh 失敗を握りつぶして対象外にする |
| `CANDIDATE-U-POCADM-029` | 台帳が不在だが head が `poc/x`、base が `main` | admission は `target: false` で通るが、既存の `poc-no-main-merge` guard の判定は変わらない (本変更で緩めない) | 台帳不在に乗じて `poc/*` → `main` の既存 guard を迂回する |

### 3.3b 参照先が PR のとき (L6 §3、#2470)

fake の `gh issue view` は `url` も返す (Issue は `/issues/<n>`、PR は `/pull/<n>`)。台帳は存在し読める。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-030` | 正例 (合流済み PR): 本文が `Refs #20`、#20 は `/pull/20`・`MERGED`・`poc` ラベルなし。別ケースで PoC Issue #10 と、本文に行頭 `PoC: #10` を持つ合流済み PR #20 だけを参照する | 前者は `linkedIssues` 空、`{ target: false, ok: true }`、`runPrMerge` は MERGED。後者は `poc_production_issue_missing` (PR は production 側の Issue に数えない) | `MERGED` を型不正にする / PR を production 側の Issue に数える |
| `CANDIDATE-U-POCADM-031` | 正例 (open / closed の PR): `poc` ラベルなしの `/pull/<n>`、`OPEN` と `CLOSED` (別ケース) | 合流済みと同じく除く | PR を state だけで Issue と区別する |
| `CANDIDATE-U-POCADM-032` | 負例 (`poc` ラベルの PR): `/pull/20`、`poc`、`OPEN` / `CLOSED` / `MERGED` (別ケース)。台帳に `poc_issue: 20` の行があり、production 側の Issue もある | 各ケース DENY `poc_adoption_missing`、merge port 0 回 | PR を一律に除く / ラベル付き PR を採用済みにできる |
| `CANDIDATE-U-POCADM-033` | 負例 (確定できない応答): PR の未知の state (`DRAFT`)、Issue の `MERGED`、`url` の欠落、`/discussions/<n>`、番号の違う `url`、`gh issue view` の throw (別ケース) | 各ケース `readPocAdmissionFacts` が throw し、`runPrMerge` は DENY `poc_admission_unavailable:<detail>` | 読めない参照を除いて通す / `url` を見ずに state が `MERGED` なら除く |

### 3.3c 台帳の配置 (L6 §3、#2470・#2868)

034〜038 は一時の git repo を作り、`origin/main` の commit に台帳を置く。`git` の呼び出しは実物を通し、`gh` だけを fake にする。台帳に採用の行は無く、PR は head `feat/x`、本文 `Refs #10` で、#10 は `poc` ラベルの `OPEN` の Issue とする。旧 path と新 path は `dualRootPlacements` に `DECISION_LEDGER_PATH` を渡して得る。test に片方の配置を前提とする条件を書かない。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-034` | 負例 (移動の前後): 台帳が (a) 旧 path だけ、(b) 新 path だけにある | (a)・(b) とも `ledgerAbsent: false`、本文は置いた台帳と一致。判定は両方とも `target: true`、`ok: false`、reasons = `poc_adoption_missing`、`poc_production_issue_missing`。`runPrMerge` は DENY、merge port 0 回 | `DECISION_LEDGER_PATH` だけを探す (定数と反対側の配置が不在になり、対象外で通る)。旧 → 新か新 → 旧の片方だけに対応する |
| `CANDIDATE-U-POCADM-035` | 正例 (移動後の採用済み): 新 path だけに台帳があり、#10 を採用する行がある。#10 は `CLOSED`、production Issue #11 も参照する | `{ target: true, ok: true, reasons: [] }`、`runPrMerge` は MERGED | 新 path にある台帳を常に拒否する |
| `CANDIDATE-U-POCADM-036` | 正例 (consumer): どちらの path にも台帳が無い。同名の file を `docs/v4-decision-ledger.json` に置く | `ledgerAbsent: true`、`{ target: false, ok: true, reasons: [] }`、`runPrMerge` は通常の review gate へ進み MERGED | 両方に無いときも取得失敗にする。file 名だけで台帳を探す |
| `CANDIDATE-U-POCADM-037` | 両方の path に台帳がある。(a) 内容が違い、採用の行は旧側だけ、(b) 内容が違い、採用の行は新側だけ、(c) 内容が同じで採用の行がある。どれも #10 は `CLOSED` で production Issue #11 も参照する | (a)・(b) は `ledger_placement_conflict` で throw し、`runPrMerge` は DENY `poc_admission_unavailable:<detail>`、merge port 0 回。(c) は `ok: true` | どちらかの配置を優先して読む ((a) か (b) が通る)。両方にあるだけで拒否する |
| `CANDIDATE-U-POCADM-038` | 負例 (git の取得失敗): 台帳は新 path だけにある。(a) `origin/main` の ref が無い、(b) `git ls-tree` は成功し、一覧が返した object id の `git cat-file blob <oid>` だけが失敗する (この呼び出しだけを throw に差し替える) | 各ケース throw し、`runPrMerge` は DENY `poc_admission_unavailable:<detail>`、merge port 0 回。`ledgerAbsent: true` を返さない | git の失敗を「その配置には無い」と読み替えて不在にする |
| `CANDIDATE-U-POCADM-039` | 負例 (読めない一覧): fake の `git ls-tree` が終了コード 0 で、(a) 形の合わない行、(b) 探していない path の行、(c) `tree` の行、(d) 正しい 1 行と形の合わない 1 行、(e) object id が 40 桁・64 桁の 16 進でない行を返す | 各ケース throw し、`ledgerAbsent: true` を返さない | 読めない行を読み飛ばし、残りが空なら不在にする |

### 3.3d 共通 reader の状態と、呼び出し側の判断 (L6 §3、#2470・#2868)

040・041・043・044 は 3.3c と同じく一時の git repo を使う。043・044 の ref の移動は、git の port を包み、決めた呼び出しが返った後に `git update-ref` で行う。041 の台帳は 1 つの本文に、段 A・段 B が採用する `policy_changes` の行と、#10 を採用する `poc_adoptions` の行を持つ。PoC 側の PR は #10 (`CLOSED`) と production Issue #11 を参照する。3 つの呼び出し側に同じ commit を読ませ、状態ごとに表の 3 列をすべて確かめる。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-040` | `readPlacedFile` に、(a) どちらにも無い、(b) 旧だけ、(c) 新だけ、(d) 両方で同じ本文、(e) 両方で違う本文、(f) 本文が空 / 空白と改行だけ (それぞれ 1 つの配置だけに有る場合と、両方に有って旧側だけ・新側だけがそうである場合の別ケース)、(g) commit が無い、(h) 両方に違う本文が有り、旧側だけ / 新側だけの `git cat-file blob <oid>` が失敗する (別ケース)、を渡す | (a) `absent`、(b)・(c) `found` と有る方の path・本文、(d) `found` と先の path、(e) `conflict` と両方の path (本文なし)、(f)・(g)・(h) は全ケース throw。(b)〜(e) は旧 path を渡しても新 path を渡しても状態が同じ | 不一致を `absent` や `found` にする。空や git の失敗を `absent` にする。空の配置や読めない配置を除き、残りの 1 つで `found` にする |
| `CANDIDATE-U-POCADM-041` | 下の状態ごとの判定表の各行 | 表のとおり。`conflict` を `absent` に変えた変異では、ポリシーの 2 列は変わらず、PoC の列だけが `{ target: false, ok: true }` に変わって失敗する | `conflict` を `absent` に変える。呼び出し側が `found` 以外をまとめて対象外にする |
| `CANDIDATE-U-POCADM-042` | `policy-guard-cli.ts`、`review-policy.ts`、`poc-merge-admission.ts` と、`src/restructure/` の全 source を静的に読む | 前の 3 つは `ls-tree` を自分で呼ばず、`path-at-commit.ts` を import する。`src/restructure/` の source は `path-at-commit.ts` を import しない | 呼び出し側に取得処理を複製する。独立照合を共通 reader に依存させる |
| `CANDIDATE-U-POCADM-043` | git の呼び出しを記録し、台帳を (a) 新だけ、(b) 両方に置いて読む。(c)・(d) 負例 (一覧の分割): 最初の `git ls-tree` が返った直後に `origin/main` を別の commit へ動かす。(c) は新だけ → 旧だけ、(d) は旧だけ → 新だけ。採用の行は無く、#10 は `OPEN` とする | 全ケースで `git ls-tree` は厳密に 1 回で、`--` の後ろに旧・新の 2 path を同時に渡す。(c)・(d) は `absent` にならず、一覧の時点の配置と本文で `found`。PoC は `ledgerAbsent: false` で `poc_adoption_missing` を含み、`runPrMerge` は DENY、merge port 0 回 | 配置ごとに一覧を呼ぶ ((c) は旧→新の順、(d) は新→旧の順に呼ぶ変異が両方不在と誤認し、PoC を対象外で通す) |
| `CANDIDATE-U-POCADM-044` | 一覧の後に `origin/main` を動かす。(a) 誤拒否の例: 旧・新とも本文 1 の commit を一覧し、1 回目の `git cat-file` の直後に、旧・新とも本文 2 の commit へ動かす。(b) 誤通過の例: 旧が本文 2・新が本文 1 の commit を一覧し、その直後に、旧・新とも本文 2 の commit へ動かす。本文 1・2 はどちらも #10 を採用する行を持ち、別の行だけが違う。(c) `readBlobAtCommit` で本文 1 の path を一覧し、その直後に本文 2 の commit へ動かす | (a) `found` で本文 1。PoC は `{ target: true, ok: true, reasons: [] }`。(b) `conflict`。PoC は `ledger_placement_conflict` で throw し、`runPrMerge` は DENY、merge port 0 回。(c) 本文 1。全ケースで `git cat-file blob` の引数は一覧が返した object id だけ | `<ref>:<path>` で読む ((a) は誤って拒否し、(b) は誤って通す) |

041 の判定表:

| 台帳の状態 | 段 A | 段 B の request | PoC |
|---|---|---|---|
| どちらにも無い | `provenance_rejected` | 台帳の行なし (「該当する行なし」) | `ledgerAbsent: true`、`{ target: false, ok: true, reasons: [] }` |
| 旧だけ / 新だけ (別ケース) | finding なし | 採用した行が入る | `{ target: true, ok: true, reasons: [] }` |
| 両方で同じ本文 | finding なし | 採用した行が入る | `{ target: true, ok: true, reasons: [] }` |
| 両方で違う本文 (採用の行は旧側だけ / 新側だけの別ケース) | `provenance_rejected` | 台帳の行なし (「該当する行なし」) | `ledger_placement_conflict` で throw、`runPrMerge` は DENY、merge port 0 回 |
| 本文が空 / 空白だけ / 両方に有って片方だけが空 (旧側・新側の別ケース。もう片方には採用の行がある) | `provenance_rejected` | `unavailable` | throw、`runPrMerge` は DENY、merge port 0 回 |
| 台帳の blob の読み取りだけが失敗する / 両方に有って片方の読み取りだけが失敗する (旧側・新側の別ケース。もう片方には採用の行がある) | `provenance_rejected` | `unavailable` | throw、`runPrMerge` は DENY、merge port 0 回 |

### 3.4 `runPrMerge` への組み込み (L6 §6)

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-018` | review は `merge_ready`、台帳に採用の行が無い | DENY、merge port 0 回、`merge_intent` receipt なし、`merge_result` receipt の reason = `poc_adoption_missing` | admission を merge の判定に使わない (配線の欠落) |
| `CANDIDATE-U-POCADM-019` | `readPocAdmissionFacts` が throw / 既定値 (別ケース) | 前者は DENY `poc_admission_unavailable:<detail>`、merge port 0 回。後者は MERGED | 例外を握りつぶして対象外にする |
| `CANDIDATE-U-POCADM-020` | review が deny (`FLAG`)、かつ台帳に採用の行が無い | reason = review の token と `poc_adoption_missing` の和集合、昇順、`,` 区切り | review が deny のとき admission を呼ばない |

## 4. 既存 oracle との関係

`dev/tests/github-ops-guard.test.ts` の `poc-no-main-merge` の行と `U-RVMG-*` は変えない。`runPrMerge` の fake port に `readPocAdmissionFacts` を足す必要があるため、既存テストの fixture は「対象でない」facts を返す既定の fake を持つ。これは fixture の追加であって oracle の改訂ではない。

ポリシー側の既存の oracle (`CANDIDATE-U-HPG-002`・`005`〜`007`・`038`) の期待は変えない。これらの test の fake git は `ls-tree` に渡された path のうち最後の 1 つだけに応答するので、実装 PR で渡されたすべての path に応答させる。一覧の object id も、path ごとに異なる 40 桁の 16 進にし、`git cat-file blob <oid>` に応答させる。`<commit>:<path>` の読み取りを記録して PR head の本文を読んだことを確かめる `CANDIDATE-U-HPG-038` の test は、PR head を渡した `git ls-tree` と、それが返した object id の読み取りで同じことを確かめる形にする。PoC 側の fake は `git show` の代わりに、3.3a の形で応答させる。どれも git の呼び方の変更に合わせた観測方法の更新であり、期待する判定は弱めない。
