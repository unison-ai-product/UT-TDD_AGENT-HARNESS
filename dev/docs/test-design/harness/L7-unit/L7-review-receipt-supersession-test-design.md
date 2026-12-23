---
title: "L7 review receipt supersession test design"
layer: L7
executed_at_layer: L7
status: confirmed
plan_id: PLAN-L7-520-review-receipt-supersession-contract
updated: 2026-08-28
---

# Review receipt supersession test design

対になる契約は `docs/plans/PLAN-L7-520-review-receipt-supersession-contract.md`。
実装PRではcandidateを `dev/tests/review-receipt-supersession.test.ts` の現物検査へ束縛し、
Red/Greenの実測後に正式oracleへ昇格する。

## `CANDIDATE-U-RVATT-040` independent mutation matrix

| Candidate | Stimulus / mutation | 独立oracle |
| --- | --- | --- |
| case A | non-zero attemptで `attempt_execution_failed` appendを削除 | audit現物が0件のattemptは途中停止として扱い、次attemptを許す。verdict fileがFLAGなら `attempt_outcome_indeterminate` (`review-verdict-rejection-recovery.md` §4.5)。project関数の戻り値はoracleに使わない |
| case B | 既存canonical receiptを置いた後、成功retryのwriteをcreate-exclusiveからoverwriteへ変更 | 既存bytes/digest不変とtyped conflictを直接検査しRed。audit検査に依存しない |
| case C | 成功retry後に旧attempt fileまたはfailed/superseded eventを削除 | 各path/event identityの残存検査がRed。canonical receipt件数だけでは通らない。cleanup後も旧attemptのfailure digestとsuperseded targetを再読する |
| case D | failed attemptのoutcomeを重複させたまま次attemptを開始可能にする | `attempt_outcome_indeterminate` と新attempt write 0の検査がRed。成功receipt生成には到達させない |

exit 0 の verdict 拒否（file欠落、envelope/identity/parser rejection、同族reviewer）は、
`attempt_verdict_rejected`（`exitCode: 0`、typed reason）として append-only に記録する。
この terminal outcome が一意なら次 attempt を許可し、canonical receiptは生成しない。
attestation自体がeventを安全に構成できない場合は、元のtyped reasonを保持して retry authorityを捏造しない。

複数 retry chain は attempt-1 failure → attempt-2 failure → attempt-3 success を実走し、
attempt-2 が attempt-1 を supersede した履歴を attempt-3 開始時に誤って拒否しないことを検査する。
同一 attempt の異なる exit code を再投影した場合は `attempt_outcome_conflict` をそのまま返し、
append-only conflict marker を残し、次 attempt と receipt の write を 0 件にする。

## composition fixture

1. attempt-1へidentity-bound verdictを書き、provider exit 7を入力する。
2. canonical receiptが0、failed outcome eventが1、attempt-1 fileが残ることを現物で検査する。
3. terminal outcome（`attempt_execution_failed` または `attempt_verdict_rejected`）を照合してattempt-2を開始し、`superseded_attempt` eventを1件生成する。
4. attempt-2をexit 0で成功させ、canonical receiptをcreate-exclusiveで1件生成する。
5. receipt後に`cleanupReviewAttempt`を直接呼び出し、削除能力を持つhelper自身が成功attempt-2のverdictを
   元のbytesのまま保持することを現物で検査する。過去のattempt-1 file、failed outcome、superseded eventも残り、
   canonical receiptが成功内容から不変であることを再読する。callerがcleanup呼び出しを省略するだけでは合格にしない。

040-A〜Dは別fixtureまたはmutation対象を限定したtable testとして実装する。一つのfixture初期化失敗で
全caseが同時にRedになる構造、戻り値だけのassertion、実装関数をoracleとして再利用する構造は禁止する。

## negative boundaries

| Candidate | Stimulus | Oracle |
| --- | --- | --- |
| `CANDIDATE-U-RVATT-045` | canonical receipt存在後に同一/次attemptを開始 | `review_receipt_already_exists`、attempt/audit delta 0 |
| `CANDIDATE-U-RVATT-043` | canonical receipt pathへ異payloadを再投影 | `verdict_identity_conflict`、既存bytes/digest不変 |
| `CANDIDATE-U-RVATT-044` | audit event重複、順序逆転、request/attempt digest改竄 | typed deny、次attempt/receipt write 0 |
| `CANDIDATE-U-RVATT-046` | exit 0 の verdict file欠落、envelope/identity/parser rejection、同族reviewer | `attempt_verdict_rejected`の現物を残し、次attemptで回復。eventを構成不能な不正attestationは元のtyped reasonを保持 |

## 実装時の接地

`CANDIDATE-U-RVATT-040` は composition fixture と case A〜D の独立変異を同一の
review custody APIへ接続する。case A/D は audit event の欠落・重複を現物で検査し、
case B は canonical receipt bytes の不変性と conflict を直接検査する。receipt後に
`cleanupReviewAttempt`を呼んでもhelper自身が削除せず、成功 attempt の verdict bytesを保持する。
旧 attempt file と `attempt_execution_failed` / `attempt_verdict_rejected` / `superseded_attempt` も保持する。
戻り値・件数だけを oracle とせず、audit JSONL、attempt pathとbytes、receipt bytesを再読する。
