---
title: "L7 draft issue readiness test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/draft-issue-readiness.md
parent_doc: docs/design/harness/L6-function-design/draft-issue-readiness.md
status: draft
updated: 2026-12-14
issue: 2477
owner: PM
---

# AC-046 下書き Issue の開始可否 — テスト設計草案

## 1. 位置付け

対になる関数設計は `docs/design/harness/L6-function-design/draft-issue-readiness.md`。本書は UTV4-AC-046 / UTV4-FR-035 の `roadmap next` 開始選定ゲートについて、候補 oracle を提案する。契約はまだ draft であり、review receipt の正本、対象 Issue の範囲、`PASS-WEAK` の扱い、label remove 自体の拒否要否は control 判断待ちである。候補 ID は正式 oracle ID として扱わない。

## 2. fixture と境界

- 選定関数には Issue snapshot を直接与え、GitHub や実 Issue を読まない。
- readiness の取得・検証層は、L6 で合意した source / review evidence port の fixture を注入する。正本と join key が未決のため、その port 契約と receipt schema は確定しない。
- `draft` ラベルの既存選定規則を維持する。label write、workflow、token permission の検証は本 oracle の対象外。
- 各候補は独立した一つの条件を変え、`roadmap next` の候補一覧と除外理由を検査する。

## 3. 候補行

| ID | 入力 | 期待 (草案 oracle) | 反例 (殺す変異) |
|---|---|---|---|
| `CANDIDATE-U-DRAFTREADY-001` | `draft` label があり、source と review evidence は有効 | Issue は既存理由 `draft` で除外 | evidence が有効なら `draft` label を無視する |
| `CANDIDATE-U-DRAFTREADY-002` | label 無し、source reference 欠落または malformed | readiness は blocked、Issue は `draft-evidence` で除外 | required field の存在だけで ready にする |
| `CANDIDATE-U-DRAFTREADY-003` | label 無し、source revision 上で文書が未確定、main 外、または複数参照の一件が不適格 | readiness は blocked、候補に含めない | 参照の一部だけ検証する、現在の文書状態で過去 revision を代用する |
| `CANDIDATE-U-DRAFTREADY-004` | source は適格、review receipt 無し・読取不能・別 revision・FLAG・同 family | readiness は blocked または unknown、候補に含めない | 自己申告やラベルで review PASS とみなす |
| `CANDIDATE-U-DRAFTREADY-005` | label 無し、すべての source と receipt が同一 exact revision に束縛され、異 family `PASS` | readiness は ready となり、既存の他選定条件を適用 | valid exact-head PASS も一律除外する |
| `CANDIDATE-U-DRAFTREADY-006` | evidence resolver が unknown を返す | fail-closed で `draft-evidence` 除外 | 不明を evidence なしとして通す |
| `CANDIDATE-U-DRAFTREADY-007` | label 無し、review `PASS-WEAK`、それ以外は有効 | control が許容 verdict を定めるまで oracle 未確定 | 契約未決のまま PASS または deny を固定する |
| `CANDIDATE-U-DRAFTREADY-008` | evidence が不適格なまま `draft` label を外す | 開始選定は `draft-evidence` で拒否する。label remove 操作そのものの拒否は本 oracle では未規定 | label が無いことだけで候補へ含める、または read-only selector が label write を防げると主張する |

## 4. 未確定 oracle

`004` と `007` は review custody が exact-head receipt の正本・join key と verdict の意味を確定した後に固定する。`008` は AC の「remove できない」が label write の拒否を意味するか、開始選定時の fail-closed を意味するかを control が決めた後に分割または改訂する。label が無い既存 Issue / 非 AI Issue への適用範囲も fixture の対象母集団を固定する前に決める。

これらの候補は実行済みテストの記録ではない。実装、正式 oracle ID への昇格、AC 合格宣言を示さない。
