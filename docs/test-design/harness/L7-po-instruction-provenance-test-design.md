---
title: "L7 PO instruction provenance test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
owner: PM
pair_artifact: docs/design/harness/L6-function-design/po-instruction-provenance.md
issue: 2556
---

# PO の指示の出どころの検査 テスト設計 (UTV4-FR-001 / UTV4-AC-001)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/po-instruction-provenance.md` である。本書は草案で、L6 §7 の未決の判断を解いたあとに、非著者 family の review を経て凍結する。oracle の ID は citing test が main に入るまで `CANDIDATE-` を付ける。
本書の oracle は UTV4-AC-001 の (a)〜(d) を、`verifyPoInstruction` と段 A の配線で固定する。受入 (UTV4-AC-001) の executor は negative テストと `ut-tdd doctor` である。

## 2. fixture

台帳は、メモリ上の fake port で組み立てる (network・実 hook・実 git を使わない)。台帳項目は `text` と連鎖の digest を持つ。対象は `{ prNumber, bindingDigest }` を持つ。

## 3. oracle

| ID | 対象 | oracle |
|---|---|---|
| CANDIDATE-U-POP-001 | `verifyPoInstruction` | 台帳の発話の部分文字列を `quote` とし、対象 PR と `bindingDigest` が一致 → `ok=true` |
| CANDIDATE-U-POP-002 | 同 | AC-001 (a): `quote` が台帳に無い文字列 (AI が書いた解釈・memory・session summary の文) → `quote_not_in_ledger` |
| CANDIDATE-U-POP-003 | 同 | AC-001 (c): `origin: "orderer_quote"` と申告しても、`quote` が台帳に無ければ拒否する。`origin` の値だけを変えても結果が変わらない (申告を信じない) |
| CANDIDATE-U-POP-004 | 同 | AC-001 (d): 別の PR 番号を名指しする record → `target_mismatch` |
| CANDIDATE-U-POP-005 | 同 | AC-001 (d): `bindingDigest` が、検査時に再計算した変更内容の digest と異なる (内容を変えた後の流用) → `target_mismatch` |
| CANDIDATE-U-POP-006 | 同 | record が null (不在) → `record_absent` (fail-close) |
| CANDIDATE-U-POP-007 | 同 | 台帳が読めない・port が例外 → `ledger_unavailable` (fail-close、受理しない) |
| CANDIDATE-U-POP-008 | 同 | 台帳の連鎖の digest が一致しない (項目の改竄) → `ledger_chain_broken` |
| CANDIDATE-U-POP-009 | 同 | `capturedAt` が検査時刻より未来 → `ledger_time_invalid` |
| CANDIDATE-U-POP-010 | 同 | 不変条件: 台帳へ書き込む port の呼び出しが 0 回。同じ入力は同じ結果 |
| CANDIDATE-U-POP-011 | 段 A の配線 (`checkPolicyStageA` + 実装した port) | `policyPath` を変更し、有効な record → HP-008 の finding なし (`CANDIDATE-U-HPG-002` が通る)。record 不在・`target_mismatch` → HP-008 の finding。`policyPath` を変更しない PR の結果は変わらない |
| CANDIDATE-U-POP-012 | 型 (HP-001 の自己適用) | `verifyPoInstruction` と record の入力型に、承認・ack・label・別アカウント・PR 本文の宣言を表す項目が存在しない |

## 4. 証明しない範囲

unit の oracle が証明するのは、発話の実在・対象の束縛・fail-close の配線までである。**発話が本当にこの変更を求めているか (意味の対応) と、台帳へ入った発話が PO 本人のものであること (L6 §7 の判断 1) は、unit では証明できない。** 前者は L6 §7 の判断 2 の結論に従い、既存の review の判定か、検査の範囲外の明記かで扱う。
