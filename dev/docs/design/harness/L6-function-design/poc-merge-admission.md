---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_poc_merge_admission
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-poc-merge-admission-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-15
issue: 2470
---

> **L6 contract marker**: `evaluatePocMergeAdmission(facts: PocAdmissionFacts) => PocAdmissionDecision`、`isPocAdopted(ledgerText: string, pocIssue: number) => boolean`、`readPocAdmissionFacts(pr: number, runGh: ExecFileSync) => PocAdmissionFacts` は unit-test 粒度の contract である。DbC は §8 にまとめる。決定台帳を読む共通 reader `readPlacedFile(git: GitRead, commit: string, path: string) => PlacedFile` の contract も本書に置く (§3)。oracle は `dev/docs/test-design/harness/L7-unit/L7-poc-merge-admission-test-design.md` の `CANDIDATE-U-POCADM-001`〜`044` が固定する。本書は契約だけであり、実装は別の実装 PR (Red → Green → Refactor) で入れる。

# PoC の成果物を main へ merge する条件 - 機能設計 (Issue #2470、AC-027 / FR-018)

## 1. 目的と範囲

FR-018 は「PoC の成果物 (branch / path) は、判定記録が採用を示し、production 側の作業が別の Issue として発行されるまで main へ merge しない」と定める。AC-027 は (a) 採用の前の merge と (b) 採用の後でも production 側の別 Issue が無い merge を、merge admission が deny することを求める。

現状 (2026-12-15 実測) は `src/github/ops-guard.ts` の `poc-no-main-merge` が、head が `poc/*` で base が `main` の PR を無条件で拒否するだけである。この guard は CI の branch-type guard から呼ばれるが、`runPrMerge` (`src/feedback/run-pr-merge.ts`、`ut-tdd pr merge` の中核) は呼ばない。PoC の採用の記録 (§4) も production 側の Issue も読まない。

本書が足すのは、`runPrMerge` が merge の前に呼ぶ admission の関数 1 つ、その入力を読む adapter、決定台帳を旧・新の配置から読む共通 reader である。

範囲外:

- **`poc-no-main-merge` の変更**: head が `poc/*` の PR を無条件で拒否する既存 guard は変えない。PoC の成果を production へ昇格する経路は、production 側の別 Issue から切った feature branch である。本書の admission はその feature branch の PR が、PoC を参照するときに見る。
- **path による検出**: PoC 成果物の path を表す規約が repo に無いため、path 単位の検出はしない。対象は §2 の 2 つの印だけである。印を付けずに PoC の内容を feature branch へ持ち込む迂回は、本 admission では検出できず、reviewer の判断に残る (§7)。
- **判定欄の記入の強制**: PoC Issue の「判定」欄 (FR-017 / AC-026) の記入と lint は本書の範囲外である。判定欄は人間向けの記録であり、本書の admission は採用の根拠として読まない (§4)。

## 2. 対象の判定

PR が PoC admission の対象になるのは、次のどちらかのときである。

1. PR の base が `main` で、head の先頭 segment が `poc` (`normalizeBranchRef` と同じ正規化)。
2. PR 本文の closing / reference keyword (`Closes` / `Fixes` / `Resolves` / `Refs` / `Related` の後ろの `#<n>`) が指す Issue のうち 1 件以上が、ラベル `poc` を持つ。

どちらでもなければ `{ target: false, ok: true, reasons: [] }` を返す。

## 3. 入力 (`PocAdmissionFacts`)

`headRef`、`baseRef`、`ledgerText: string`、`linkedIssues: LinkedIssue[]`。`LinkedIssue` は `number`、`state` (`open` / `closed`)、`labels: string[]`、`body: string`。`ledgerText` は base 側 (`origin/<baseRef>`) の `dev/docs/governance/candidates/v4-decision-ledger.json` の本文で、`readPocAdmissionFacts` が下の「台帳の配置」の共通 reader で読む。PR 自身が head で足した行は base に無いので数えない。`linkedIssues` は PR 本文が指す Issue を重複なしで全件並べたもので、`readPocAdmissionFacts` が `gh issue view <n> --json number,state,labels,body,url` で 1 件ずつ読む (参照先の種類は下の「参照先が PR のとき」で決める)。git も `ExecFileSync` で呼ぶ。

**台帳の不在と取得失敗の区別 (#2470、control 裁定 #2868 c7909675046)**: `PocAdmissionFacts` に `ledgerAbsent: boolean` を足す。台帳ファイルが base 側に「存在しない」と確定したときだけ `true` (このとき `ledgerText` は空文字、`linkedIssues` は読まず空配列)。台帳を持たない Pack consumer の repo では PoC 採択の記録がそもそも無いので、PoC 対象外として扱う。不在の確定は blob の読み取りの失敗文言に頼らず、先に `git ls-tree -z --full-tree origin/<baseRef> -- <旧・新の配置の path>` を 1 回呼んで行う (下の「台帳の配置」)。終了コード 0 で出力が空 (どちらの配置にも無い) なら不在、出力が 1 件以上なら存在する (その後、一覧が返した object id で `git cat-file blob <oid>` を呼んで読む)。`origin/<baseRef>` の解決失敗などで `git ls-tree` が非 0 で終わるときは不在ではなく取得失敗である (`git cat-file -e <ref>:<path>` は path 不在と ref 不正がともに 128 で区別できないため使わない)。台帳が存在する場合、`readPocAdmissionFacts` は読んだ本文が JSON として parse できて最上位が配列であることも確かめ、満たさなければ型不一致として throw する (facts を返さない)。

**台帳の配置 (#2470、#2868)**: 再編で台帳は `docs/governance/candidates/` から `dev/docs/governance/candidates/` へ移る。読む側の code と base の commit は別々に進むので、片方の配置だけを見ると、台帳が有るのに不在と確定し、PoC の PR を対象外として通す (実測: 移動後の commit に移動前の path で照会すると `ledgerAbsent: true` になり、拒否されるはずの PR が通った。#2868 c7940459762)。

同じ台帳は、ポリシーの段 A (`policy-guard-cli.ts`) と段 B (`review-policy.ts`) も読む。今の `readUniquePlacement` は「どちらにも無い」と「両方に有って内容が違う」を同じ `null` で返す。ポリシー側はどちらも拒否なので安全だが、PoC 側では不在が「対象外」を意味するので、そのまま共有すると不一致の台帳が素通りする。そこで責務を 3 つに分ける。

| 責務 | 持ち主 | 内容 |
|---|---|---|
| 取得 | `readBlobAtCommit` と `readPlacedFile` が使う一覧と blob の読み取り | git を呼び、失敗は throw する |
| 状態の判別 | `readPlacedFile` | 不在・確定・不一致のどれかを返す。採否は決めない |
| 業務判断 | 呼び出し側 | 状態ごとの扱いを決める (下の表) |

`readPlacedFile` は次のとおり動く。`src/shared/path-at-commit.ts` に置き、新しい対応表・設定は足さない。

- 探す path は、既存の `dualRootPlacements` (`src/shared/dual-root-docs.ts`) が渡された path から返す旧・新の配置とする。`git ls-tree -z --full-tree <commit> -- <path…>` を 1 回だけ呼ぶ。配置ごとに分けて呼ぶと、間に ref が動いたとき、台帳が有るのにどちらでも「無い」と読むおそれがある。
- 一覧の各件から種別・object id・path を取る。種別が `blob`、object id が 40 桁か 64 桁の 16 進、path が探した path のどれか、のすべてを満たさない件が 1 つでもあれば throw する。
- 一覧が空なら `absent`。有る配置はすべて、一覧が返した object id で `git cat-file blob <oid>` を呼んで読む。`<commit>:<path>` では読まない。`<commit>` に可変の ref (`origin/<baseRef>`) を渡すと、間の fetch で一覧と別の版を読み、一致している台帳を不一致と誤って拒否したり、不一致の台帳を一致と誤って通したりするためである (再現: #2868 c7941756176)。object id で読めば、状態は一覧の時点の内容で決まる。git の呼び出しは増えない。本文が空 (空白だけを含む) なら throw する。
- 本文が 1 種類なら `found` とし、本文と採用した path を返す。両方に有って同じ本文なら、`dualRootPlacements` の並びで先の path とする。
- 本文が異なれば `conflict` とし、両方の path を返す。片方を優先すると、古い台帳の行で採用と認めるおそれがあるため、本文は返さない。
- git の失敗と timeout は throw のまま伝え、`absent` にしない。`null` で状態を表さない。

呼び出し側は 3 つの状態を漏れなく分岐する。

| 状態 | 段 A (`policy-guard-cli.ts`) | 段 B (`review-policy.ts`) | PoC (`readPocAdmissionFacts`) |
|---|---|---|---|
| `absent` | 拒否 (`provenance_rejected`) | 採用できる行なし | `ledgerAbsent: true` (対象外) |
| `found` | 行を照合する | 行を照合する | 行を照合する |
| `conflict` | 拒否 (`provenance_rejected`) | 採用できる行なし | `ledger_placement_conflict` で throw (拒否) |
| throw | 拒否 (`provenance_rejected`) | 判定できない (`unavailable`) | throw (拒否) |

- ポリシー側の拒否条件の正本は `harness-policy-guard.md` §12 のままで、本書は変えない。両者が `PoLedgerEvidence` に渡す `null` は「照合に使える台帳が無い」という判断の結果であり、状態の表現ではない。ポリシー文書を旧・新の配置から読む箇所も同じ reader を使い、`found` 以外は今と同じく拒否または `unavailable` にする。今との差は、台帳やポリシー文書の本文が空のときに、空の本文として照合せず読み取りの失敗とすることだけである。段 A は拒否、段 B は `unavailable` になり、今より緩くはならない。
- `policy-guard-cli.ts` と `review-policy.ts` に重複する `readBlob` は、共通の `readBlobAtCommit` に置き換える。これも一覧の検証と object id での読み取りを `readPlacedFile` と共有する。1 つの path だけを読み、無ければ `null`、空の本文はそのまま返す (baseline と変更本文の読み取りの結果を変えない)。ポリシー側は git の出力を、今と同じく不正な UTF-8 で失敗する decoder で文字列にしてから渡す。
- 台帳を持たない consumer の結果は変わらない。
- `src/restructure/` の独立照合は、この reader と `path-at-commit.ts` に依存しない。同じ誤りを両方が見落とすのを避けるためである。
- code-size と doc-split の基準値は対象にしない。これらは作業木の path に当たる比較元を引くもので、既存の `pathAtCommit` (#2964) で足りる。`pathAtCommit` は渡された path が有ればそれを返し、両方の配置に有る状態を区別しないので、台帳には使わない。

**参照先が PR のとき (#2470)**: `Refs #<n>` などは PR 番号を指すことがあり、`gh issue view <n>` は PR にも応答する。種類は応答の `url` だけで確定する。番号・state・本文の内容からは推測しない。

| `url` の末尾 | 認める `state` | 扱い |
|---|---|---|
| `/issues/<n>` | `OPEN` / `CLOSED` | Issue。`linkedIssues` に入れる |
| `/pull/<n>`、`poc` ラベルなし | `OPEN` / `CLOSED` / `MERGED` | PR と確定したので `linkedIssues` から除く。§5 の PoC Issue にも production 側の Issue にも数えない |
| `/pull/<n>`、`poc` ラベルあり | `OPEN` / `CLOSED` / `MERGED` | 除かない。採用済みになり得ない PoC 参照として `state: "open"` の `LinkedIssue` にする。§5 により必ず `poc_adoption_missing` になる |

上のどれにも当たらない応答 (`url` の欠落・別の形・番号の不一致、表に無い `state`、Issue なのに `MERGED`、`labels` / `body` の型不正) と `gh` の失敗は、PR と確定していないので `invalid_response` などで throw する (fail-close)。`poc` ラベルの PR を除かないのは、PR を指すことで PoC の判定を抜けないためである。

## 4. 採用の記録 (出どころの検査)

採用は **PO の指示の出どころを機械で照合できる記録**でだけ認める (HP-005、policy §5: product scope の判断は PO の指示が根拠)。Issue 本文の `結論: 採用` や `根拠:`、Issue の closed 状態は AI でも書けるので、採用の根拠にしない。

記録は、既存の PO 決定台帳 `dev/docs/governance/candidates/v4-decision-ledger.json` の行である (`policy-guard-provenance.ts` が #2619 / #2647 で使う台帳と同じ。新しい台帳・署名・hook・記録形式は作らない)。行に任意の項目 `poc_adoptions` (配列) を足す。1 要素は `{ "poc_issue": <PoC Issue の番号> }` で、PO が採用を指示した対象の PoC Issue を名指しする。`policy_changes` と同じく、行の `source` が PO の発話の参照、`verified: true` がその照合済みを表す。

`isPocAdopted(ledgerText, pocIssue)` は、台帳 (JSON 配列) に `status: active` かつ `verified: true` の行があり、その `poc_adoptions` に `poc_issue` が `pocIssue` と等しい要素があるときだけ `true` を返す。台帳が読めない・JSON でない・配列でない・行の形が合わないときは `false` (fail-close)。これは純粋関数単体の契約である。`runPrMerge` の経路では、JSON でない・配列でない台帳は adapter が先に throw する (§3)。行の形が合わないことは本関数の `false` が扱う。別の PoC Issue を名指しする行、`active` でない行・`verified` でない行は数えない。`ledgerText` は base 側で読むので、PR が自分で行を足しても通らない。

`poc_adoptions` の形の検査は、`policy_changes` と同じく `v4-ledger-check.mjs` に実装 PR で足す。

## 5. 判定

対象 (§2) のとき、次の順に reason を集める。

| reason | 条件 |
|---|---|
| `poc_head_to_main` | §2 の 1 に当たる (head が `poc/*` で base が `main`)。既存 guard と同じ結論を `runPrMerge` でも出す |
| `poc_adoption_missing` | `poc` ラベルの linked Issue が 0 件、または 1 件でも `state` が `closed` でない、または `isPocAdopted(ledgerText, <その Issue の番号>)` が `false` (台帳に PO の指示の行が無い。Issue 本文の記入は見ない) |
| `poc_production_issue_missing` | `poc` ラベルを持たない linked Issue のうち、本文に `PoC: #<poc Issue の番号>` の行 (行頭) を持つものが、`poc` ラベルの linked Issue ごとに 1 件も無い |

reason が 0 件なら `{ target: true, ok: true, reasons: [] }`。reasons は重複なしの昇順。

## 6. `runPrMerge` への組み込み

1. `getPullRequest` と hold の判定は既存のまま。その直後に `readPocAdmissionFacts(pr)` (`GhPrMergePorts.readPocAdmissionFacts`、必須の port。省略は型で許さない) を呼ぶ。throw したら `poc_admission_unavailable:<detail>` で deny する。「分からない」を対象外にしない。ただし §3 のとおり台帳の不在が確定した (`ledgerAbsent: true`) 場合は「分からない」ではなく「採択記録が無い」と分かっているので、`evaluatePocMergeAdmission` は `{ target: false, ok: true, reasons: [] }` を返し、通常の review gate・merge に進む (PoC 対象外の PR と同じ扱い。`poc/*` head の既存 guard `poc-no-main-merge` は別経路のまま変えない)。台帳が存在するのに読めない・空・JSON/型が不正、旧・新の配置で内容が異なる、`git ls-tree` / `git cat-file` の不在以外の失敗と timeout、`gh` の失敗は従来どおり fail-close (`poc_admission_unavailable:<detail>`) である。PoC を参照しない PR でも同じく deny する。
2. `evaluatePocMergeAdmission` が deny なら、review gate の結果に関わらず merge port を呼ばず、`merge_result` receipt (`decision: "deny"`) に reasons を記録する。review gate の reason がある場合は両方の和集合 (昇順、`,` 区切り)。
3. ok のときだけ、既存の review gate・merge に進む。既存の判定と reason (`U-RVMG-*`) は変えない。

## 7. 残る限界

§1 のとおり path 検出はしない。PoC Issue を参照せず、`poc/*` でもない feature branch に PoC の内容を持ち込む PR は対象にならない。これは FR-018 の「(branch / path)」のうち path を機械で見る規約が無いための限界であり、非著者 reviewer が PR 本文と diff で確かめる。採用は台帳の行 (§4) で機械照合するが、`PoC: #<n>` の行は production Issue 側の自己申告であり、番号の実在と `poc` ラベルの付与だけを機械で見る。

## 8. DbC

| 関数 | 区分 | 内容 |
|---|---|---|
| `isPocAdopted(ledgerText, pocIssue)` | pre | `ledgerText` は文字列、`pocIssue` は正の整数。 |
| | post | §4 の規則で boolean を返す。読めない・形が合わない入力は `false`。 |
| | invariant | Issue 本文・state を読まない。他の PoC Issue 番号の行を流用しない。純粋関数。 |
| `evaluatePocMergeAdmission(facts)` | pre | `facts.linkedIssues` は番号の重複が無い。 |
| | post-1 | §2 に当たらない、または `facts.ledgerAbsent` が `true` なら `{ target: false, ok: true, reasons: [] }`。 |
| | post-2 | 対象で §5 の reason があれば `ok: false` と reasons (昇順、重複なし)。 |
| | post-3 | 対象で reason が無ければ `{ target: true, ok: true, reasons: [] }`。 |
| | invariant | 他の PR の facts や網羅できない入力を安全側 (ok) に倒さない。純粋関数。 |
| `readPocAdmissionFacts(pr, runGh)` | pre | `pr` は正の整数。 |
| | post | PR 本文の参照を全件読み、§3 の表で Issue (と `poc` ラベルの PR) を `LinkedIssue[]` にし、base 側の台帳の本文を `ledgerText` に入れる。台帳は旧・新の両方の配置から探し、どちらにも無いと §3 の方法で確定したときだけ `ledgerAbsent: true` の facts を返す。Issue・台帳の取得失敗 (不在以外の git エラー・timeout・空文字・配置の不一致を含む)・型不一致 (台帳の本文が JSON でない、最上位が配列でない場合を含む) は throw する (一部だけ読んで返さない)。 |
| `readPlacedFile(git, commit, path)` | pre | `commit` は git が解決できる ref または commit。`path` は repo 相対。`git` は失敗を throw する。 |
| | post | §3 の規則で `absent` / `found` / `conflict` のどれかを返す。`found` の本文は空でない。`found` と `conflict` は、1 回の一覧が返した object id の内容だけで決める。 |
| | invariant | git の失敗・空の本文・読めない一覧を状態に変えず throw する。採否を決めない。 |
| `readBlobAtCommit(git, commit, path)` | post | 一覧が返した object id の blob の本文。一覧が空なら `null`。git の失敗と読めない一覧は throw する。 |
| `runPrMerge` (変更分) | post | §6 の順に動く。`readPocAdmissionFacts` の throw は deny。 |

## 9. 関数 signature

```ts
// src/github/poc-merge-admission.ts (新しい source module)
export interface LinkedIssue { number: number; state: "open" | "closed"; labels: string[]; body: string }
export interface PocAdmissionFacts { headRef: string; baseRef: string; ledgerText: string; ledgerAbsent: boolean; linkedIssues: LinkedIssue[] }
export interface PocAdmissionDecision { target: boolean; ok: boolean; reasons: string[] }
export function isPocAdopted(ledgerText: string, pocIssue: number): boolean;
export function evaluatePocMergeAdmission(facts: PocAdmissionFacts): PocAdmissionDecision;
export function readPocAdmissionFacts(pr: number, runGh: ExecFileSync): PocAdmissionFacts;

// src/shared/path-at-commit.ts (既存 module に足す。GitRead は既存の型)
export type PlacedFile =
  | { state: "absent" }
  | { state: "found"; path: string; text: string }
  | { state: "conflict"; paths: string[] };
export function readPlacedFile(git: GitRead, commit: string, path: string): PlacedFile;
export function readBlobAtCommit(git: GitRead, commit: string, path: string): string | null;
```

## 10. 採らなかった案

| 案 | 内容 | 採らない理由 |
|---|---|---|
| A | 無条件拒否を 1.0.0 の挙動とし、AC-027 の文面を「PoC branch は直接 merge しない」へ改訂する | 受入文の (a)(b) は判定記録と別 Issue の確認を求めており、文面の改訂は PO の承認が要る (#2471)。本書は文面どおりに実装する案を採る |
| B | PoC 成果物の path 規約を新設し、path 単位で検出する | 規約が repo に無く、新設は範囲が大きい。印 (branch と Issue のラベル) で足りる範囲に絞り、限界を §7 に書く |
| C | `readUniquePlacement` をそのまま PoC でも使う | 不在と不一致が同じ `null` になり、不一致の台帳を対象外として通す |

## 11. oracle 対応

`CANDIDATE-U-POCADM-001`〜`044` を `dev/docs/test-design/harness/L7-unit/L7-poc-merge-admission-test-design.md` に置く。実テストは `dev/tests/poc-merge-admission.test.ts` (判定・adapter) と `dev/tests/review-merge-gate.test.ts` (`runPrMerge` への組み込み) に置く。`040`〜`044` は `dev/tests/placed-file-at-commit.test.ts` に置く。
