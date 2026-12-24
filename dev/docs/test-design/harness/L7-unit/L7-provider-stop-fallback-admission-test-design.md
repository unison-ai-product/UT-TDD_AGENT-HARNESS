---
title: "L7 provider stop fallback admission test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/provider-stop-fallback-admission.md
status: confirmed
updated: 2026-12-11
issue: 902
owner: PM
---

# 利用上限停止記録に基づく fallback admission テスト設計 (Issue #902)

## 1. 位置付け

対になる L6 は `dev/docs/design/harness/L6-function-design/provider-stop-fallback-admission.md`。本書は AC-034(b) の単体 oracle 候補であり、現在の実装がこれらを満たすとは主張しない。provider 固有 API/field が確定していないため fixture は provider response を adapter-neutral な structured fact に置き換え、unknown field を保持する。生ネットワーク、実 provider CLI、実 GitHub は使わない。

テスト昇格前に provider mapper と authenticated provenance contract が別途確定していることを確認する。oracle の期待値を満たすために fixture が caller claim を署名済み event に変換することは禁止する。

## 2. fixture と観測

- 一時 Git repo に strict review request、request digest、review custody audit JSONL を作る。request identity は memory id / PR / exact HEAD / revision / author family を固定する。
- injected control-plane adapter fixture が provider invocation id、provider family、resolved model、attempt を割り当てる。検証済み structured stop fact の provenance と未知 field names/digests を分けて渡す。
- `reviewCustodyAuditPath` の実ファイルを前後で比較し、stop event と `fallback_linked` の append 数、payload digest、順序、競合を観測する。audit unavailable は read/write port の失敗で作る。
- provider launch spy で admission 前後の invocation 数と review kind を観測する。merge gate は既存の request/receipt fixture に対して呼び、fallback admission だけで merge が許可されないことを確認する。
- 時刻は固定 clock を注入する。時刻経過を recovery proof として扱わない。

## 3. oracle 候補

| ID | 対象 | 入力と期待 |
|---|---|---|
| `CANDIDATE-U-PSFA-001` | 正しい上限停止で一度だけ admission | hybrid strict request に一致する authenticated `usage_limit` stop event を記録する。最初の admission は `fallback_linked` を一件追加して fallback を一度起動し、review kind は `intra_runtime_subagent`。2回目の同一 event を別 attempt に使うと拒否する。 |
| `CANDIDATE-U-PSFA-002` | record が無いと fail-close | event を作らず fallback を要求する。typed deny、custody bytes 不変、provider launch 0、request は pending のまま。caller が `usage_limit` と claim しても結果は同じ。 |
| `CANDIDATE-U-PSFA-003` | generic failure は quota record でない | timeout、nonzero、auth/permission error、未知 error をそれぞれ渡す。いずれも stop event/admission を作らず fallback launch 0。 |
| `CANDIDATE-U-PSFA-004` | strict identity mismatch | stop の request digest、PR、HEAD、author family、provider、model、invocation id、attempt、または cap scope の各々を一つずつ変える。すべて拒否し consume event を追加しない。 |
| `CANDIDATE-U-PSFA-005` | unknown provider fields を成功根拠にしない | 未知 field を含む structured result は field 名/digest を provenance に保持する。unknown のみから usage limit/cap identity を推定せず、admission は拒否する。未知値や生 stderr は audit に漏らさない。 |
| `CANDIDATE-U-PSFA-006` | 重複、改変、競合、audit unavailable | stop payload digest 不一致、同一 id 異 payload、重複消費、conflict event、audit read/write failure を個別に作る。すべて fail-close、追加 launch 0。既存履歴を削除/上書きしない。 |
| `CANDIDATE-U-PSFA-007` | 一度限りの競合 | 同一 stop を二つの admission が競合して消費する fixture では、最大一件だけが成功し、他方は already-consumed/conflict で拒否。履歴は両方を成功扱いしない。 |
| `CANDIDATE-U-PSFA-008` | replay の境界 | 同一 canonical request の同じ consume write の再送は同一結果として冪等。request/HEAD/attempt/link が異なる replay は拒否し、別 fallback invocation を起動しない。 |
| `CANDIDATE-U-PSFA-009` | fallback が独立証拠を僭称しない | admission の audit、review request、receipt に `intra_runtime_subagent` を保持する。`cross_agent` / `cross_family` を設定する入力・projection は拒否される。 |
| `CANDIDATE-U-PSFA-010` | review pending と merge gate | fallback admission/launch だけでは receipt を作らず、existing merge gate は pending request を拒否する。正規の review completion と receipt が揃うまでは merge しない。 |
| `CANDIDATE-U-PSFA-011` | recovery を推定しない | expiry/clock advance、caller recovery claim、別 invocation の成功では stop event を無効化・再利用可能化しない。recovery fact が未対応/unknown の場合は hybrid recovery state を admit しない。 |
| `CANDIDATE-U-PSFA-012` | failed fallback retry | consumed fallback attempt が失敗した後、同じ stop event の別 attempt 利用は拒否される。新しい authenticated stop invocation/event がない限り fallback を再起動しない。 |
| `CANDIDATE-U-PSFA-013` | profile と review 状態が admission 前提を満たさない | stop event が正しくても、request profile が `hybrid` 以外、または review が既に完了している各ケースを個別に作る。いずれも typed deny、custody bytes 不変、fallback launch 0。 |
| `CANDIDATE-U-PSFA-014` | superseding event が request identity を置き換えている | stop event の後、対象 request の exact HEAD または review identity を置き換える superseding event を追加する。古い stop event の消費は拒否し、custody bytes を保ち、fallback launch 0。 |
| `CANDIDATE-U-PSFA-015` | fallback target が routing authority の割当と異なる | fallback runtime、provider、resolved model をそれぞれ一つずつ routing authority の指定から変える。各ケースを拒否し、consume event を追加せず、fallback launch 0。 |

## 4. 既存契約との関係

L7 `review-request-admission` と `review-verdict-rejection-recovery` は既存 request lifecycle の入口検証と retry/replay 規則を持つ。新しい oracle はそれらを置き換えず、strict request identity と append-only custody history に従う。`U-GATE-*` の review tier 結果と既存 merge gate は変えず、`intra_runtime_subagent` を independent review と見なすテストを追加しない。

## 5. 未解決の実装前提

実 provider ごとに、利用上限停止を認証できる structured field/provenance、cap scope、unknown field の安全な保持形式、recovery を証明する signal が必要かを決める必要がある。現行 adapter API にその field/classifier があると仮定しない。これらが凍結するまでは oracle は `CANDIDATE` のままとし、実装は fallback を deny する。
