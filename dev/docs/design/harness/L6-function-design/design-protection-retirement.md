---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_design_protection_retirement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-design-protection-retirement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1084
---

> **L6 contract marker**: `evaluateRetirement(input: RetirementInput) => RetirementVerdict` は unit-test-granularity contract である。DbC は §7 にまとめる。oracle は `dev/docs/test-design/harness/L7-unit/L7-design-protection-retirement-test-design.md` (CANDIDATE-U-DPROT-067〜076) が固定する。**草案 (pair-freeze 前)**: 非著者 family の review を経て凍結する。本書の関数名・理由 code は契約候補で、実装済みの API ではない。実装は Red → Green で別の PR が行う。

# 設計書保護 gate の機能退役 PR の分類 — 関数設計 (Issue #1084)

## 1. 目的と所有境界

死んだ機能を退役させるには、code・test・L6/L7 の設計項目を一緒に消す必要がある。ところが `design-protection-diff-gate.md` (以下「本体」) §4 は、実装 PR が保護 path の文書を変えることを拒否する。分割すると逆側で壊れる。設計宣言を先に消すと test が残っていて oracle / test-trace の検査が赤になる (test 数 137→136 の不一致)。code を先に消すと設計が消えた code を記述し続ける。2026-12-16 の外部監査で、退役 PR 4 本がこれで失敗した (#2700、#2702、#2703、#2705)。

本書は、本体の 2 分類 (実装 PR / 非実装 PR) に並べて、**退役 PR** の評価を足す。退役 PR は人が開ける例外ではない。PR が退役を宣言し (§2)、保護対象の変更が削除だけで (§3)、消える oracle ID の集合が設計側と test 側で一致する (§4) ときだけ、本体の違反を返さない。1 つでも満たさなければ、本体の結果をそのまま返す (BLOCK のまま)。通常の PR への保護は弱めない。

| 事項 | 正本 |
|---|---|
| 本体の分類・拒否・出力・CI 接続 | `design-protection-diff-gate.md` |
| 再編移動 PR の分類 (別の分類。互いに排他ではなく、本書は移動を扱わない) | `design-protection-restructure-move.md` |
| 退役 PR の宣言・removal-only・ID 集合の一致・理由 code | 本書 |

本書は判定 path も保護 path も足さず、PR 本文・label・環境変数・CLI option も足さない (本体 §8 の「override の入口を持たない」を保つ)。#898 の PO 決定「例外は作らない」は、本書の 3 条件を満たす範囲で改訂する (HP の policy review 対象。PR で `POLICY: PASS` を受ける)。

## 2. 宣言 (発火)

退役 PR の評価に進むのは、次の 3 つがすべて成り立つときだけである。

1. 本体 §3 の分類が `implementation` である。
2. 本体 §4 の違反が 1 件以上ある。
3. merge-base から head までの範囲 (`<merge-base>..<head>`) の commit の subject (merge commit を除く) のどれかが `^[a-z]+\(retire\)!?: ` に一致する (例 `refactor(retire): 旧 xxx を退役`)。

宣言は既存の Conventional Commits の scope 慣習を使う。新しい type・trace field・label は作らない (HP-009)。CI は head に merge commit `H`、base に `H^1` を渡す (本体 §7) ので、`H^1..H` の範囲に PR の commit がすべて入る。評価は本体と同じ merge-base を基点にし、base 側が先行しても枝自身の変更だけを読む。subject を読めない (git の失敗) ときは宣言なしとして扱い、本体の BLOCK のままにする (fail-close)。宣言だけでは何も許可しない。§3 と §4 が実際の許可を決める。

## 3. 保護対象の変更は削除だけ

保護対象 (保護 path の配下) の変更ごとに、次を要求する。

| 変更 | 判定 |
|---|---|
| deleted | 許可 |
| modified | 追加行 (`+` 行) がすべて退役注記 (下) なら許可。それ以外の追加行が 1 行でもあれば `retire-added-line` |
| added | `retire-protected-added` (新しい契約文は退役ではない) |
| renamed (`from` か `path` が保護対象) | `retire-protected-renamed` |
| 本体の違反のうち `protected-modified` / `protected-deleted` 以外 (`implementation-moved-out` など) | `retire-unsupported-violation` |

**退役注記**は、行全体が次の形に一致する 1 行である: `> 退役済み (#<Issue 番号>): <ID または節の名前>`。`<…>` は 1〜60 文字で、文末記号 `。` と `.` を含まない。文を書けない形にして、契約文を注記に偽装できないようにする。保護対象の削除行は無制限に許可する。差分は本体と同じ merge-base (CI では `H^1`) から head への `git diff -U0 --no-renames` で読み、読めなければ BLOCK にする。

## 4. 消える ID の集合の一致

oracle ID は `src/lint/oracle-test-trace.ts` の `ORACLE_ID` と同じ形 (`CANDIDATE-` 接頭辞は外して数える) とする。

- dual-root 期間の test-design roots は `docs/test-design/` と `dev/docs/test-design/`、test roots は `dev/tests/` と `dev/tests/` とする。各 commit の Git tree からその commit に存在する root だけを読む。旧のみ・新のみ・混在を許す。root path が無いことは空の一側として扱うが、指定 commit の tree/blob を読み取れないことは成功や空集合へ読み替えない。
- `docsGone` = base の旧・新 test-design roots の union に現れ、head の同じ union に現れない ID。head 側の退役注記の行に現れるだけの ID は「現れない」に数える。**配置後 document ID (`placedDocId(path)`)** は `dev/docs/design/harness/L6-function-design/target-placement-registry.md` §3.4 にある `TARGET_PLACEMENT_ROWS` と同じ対応で決める。新 path (`dev/...`) はその path 自身を ID とし、旧 path は対応する `path` row の `target + source suffix`、または `layer-files` row の `target + L<toLayer>- + source filename の残り` を ID とする。`keep` prefix、および row に対応しない旧 path は旧 path 自身を ID とする。たとえば `docs/test-design/harness/L7-featx.md` は TPR-030 により `dev/docs/test-design/harness/L7-unit/L7-featx.md` と同じ ID になる。ID が同じ旧・新 file の bytes は、その revision の `git ls-tree -r -z` が返す blob OID で比較する (同一 OID は同一 bytes)。同一文書の OID が異なる場合は `retire-read-failed` で fail-close する。
- `testsGone` = base の旧・新 test roots の union に現れ、head の同じ union に現れない ID。別々の文書に同じ oracle ID が記載されていることは文書競合ではない。ID は集合として扱うので重複は一つとなり、同じ ID が2つの設計にあるだけで失敗させない。
- `docsGone` と `testsGone` が集合として等しく、空でないことを要求する。違えば `retire-id-mismatch` (差の ID を detail に両側の向きで返す)、両方空なら `retire-no-id`。

設計宣言だけを消す (test が残る) PR、test だけを消す (設計 ID が残る) PR、どちらも退役 PR として通らない。各 root の発見と内容読取は base と head の Git tree ごとに行い、working tree や別 revision の内容を代用しない。旧・新 docs roots の列挙と配置後 document ID の算出には上記の TPR 対応を使う。同一文書 alias の OID 比較は指定 revision の tree entry だけで行い、異なる文書に同じ oracle ID があることとは独立に扱う。test ID の走査は旧・新 roots を両方指定した `git grep <commit> -- <paths...>` で行う。

## 5. 出力

評価した結果、全条件を満たせば `ok=true`、`violations=[]`、分類は `implementation` のまま、`retirement: { evaluated: true, removedIds, reasons: [] }` を足す。人が読む出力は `design-protection: PASS (retirement)` の 1 行である。満たさなければ本体の違反を全件そのまま返し、`retirement.reasons` に `{ code, path?, detail? }` を足し、理由 1 件につき 1 行を出力する。宣言が無い (§2) ときは `retirement` field を持たず、本体と同一の結果を返す。

理由 code (閉じた一覧、並びは表の順、その中は path の bytes の昇順): `retire-unsupported-violation`、`retire-protected-added`、`retire-protected-renamed`、`retire-added-line`、`retire-id-mismatch`、`retire-no-id`、`retire-read-failed` (§3・§4 の git 読み取りが失敗した)。足すときは本書を改訂する。

## 6. 実装方式

- 新しい module `src/github/design-protection-retirement.ts` に純粋寄りの `evaluateRetirement` を置く。`src/github/design-protection.ts` は違反が 1 件以上のときだけこれを呼び、結果を合成する (本体の関数は伸ばさない)。`src/cli.ts` は変えない。
- git の読み取りは既存の `GitCommandPort` だけを使う (`log`、`diff -U0`、`grep`、`ls-tree -r -z`、`cat-file blob`)。`git grep` の終了 status 1 (一致なし) を空として扱うため、`GitDiffAdapterError` に省略可能な `exitStatus` を足す (既存の code は変えない)。`ls-tree -r -z <commit> -- <old/new test-design roots>` は revision の tracked path・mode・blob OID を列挙する。alias の一致判定には `ls-tree` の OID を使い、内容比較を行う場合はその OID に対する `git cat-file blob <oid>` だけで revision-bound bytes を読み、working tree や別 revision の内容を使わない。同じ配置後 document ID の alias は bytes が一致するときだけ同じ文書として重複排除し、不一致は読み取りの不整合として fail-close する。
- 新しい subsystem・台帳・設定ファイルは作らない。

## 7. 不変条件 (DbC)

| Function | pre | post | invariant | oracle |
|---|---|---|---|---|
| `evaluateRetirement` | base / head は解決済みの commit。本体の違反が 1 件以上 | §2 の宣言が無ければ `null`。あれば §3・§4 のすべてを満たすときだけ `ok: true`、それ以外は理由 1 件以上 | git を読むだけで書かない。人の入力 (env・label・本文) で結果は変わらない。例外を捕まえて PASS に倒さない | CANDIDATE-U-DPROT-067〜076 |

## 8. 範囲外

- 退役の対象の意味判断 (本当に死んだ機能か) は review の責務で、gate は構造 (削除だけ・ID 集合の一致) だけを見る。
- 保護 path 以外の文書 (`docs/governance/` など) は本書の対象外である。
- 通常の実装 PR による設計の改訂は引き続き別 PR で行う。
