---
title: "L7 self review denial test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/self-review-denial.md
status: draft
updated: 2026-12-18
issue: 2480
owner: PM
---

# author 自身の review の拒否 テスト設計 (issue #2480)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/self-review-denial.md` の §4 方式、§5 不変条件、§6 単体契約である。共有の `docs/test-design/harness/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-SRDEN-001`〜`013` を記録する。正式 ID `U-SRDEN-*` への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 純粋関数と `projectReviewVerdict` の test。実 provider CLI・実ネットワークは使わない。`projectReviewVerdict` は一時 repo の root と、既存 test (`tests/review-attestation.test.ts`) と同じ strict request (`rv1-` の revision) の組み立てを使う。
- 委譲の配線 (012) は `executeAdapterPlanForCli` に `spawnSync` の差し替えを渡し、実 provider は起動しない。環境は test 内で設定して元へ戻す。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-SRDEN-001` | (a) 同 family 宛ては packet を生成しない | 入力: author が claude、宛先 provider が claude (sonnet) の `buildBlindReviewPacketForReviewer` に正しい 3 項目の packet。期待: `{ ok: false, reasons: ["same_family_reviewer_denied"] }` で、`value` を持たず、diff・oracle の値が reason に出ない。反例: 拒否の後も本文を返す実装、packet の検査を先に行い拒否の reason が入力の誤りに隠れる実装 (入力が不正でも reason は同 family の拒否が先)。レベル: unit。 |
| `CANDIDATE-U-SRDEN-002` | (a) 対照: 反対 family は通る | 入力: author が codex、宛先が claude の floor を満たす model (opus 以上)、同じ packet。期待: ok で、本文は `buildBlindReviewPacket` の結果と一致する。反例: 常に拒否する実装、本文を変える実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-003` | (a) 下限と tier も生成前に止まる | 入力: author が codex、宛先が claude sonnet (floor 未満)。author が codex の sol、宛先が claude opus (tier が下、`authorModel` 指定)。期待: 順に `reviewer_model_below_floor`、`reviewer_tier_below_author` で、どちらも本文を持たない。反例: tier を見ない実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-004` | (a) 判定が `reviewerAdmissionDenial` と一致する | 入力: 001〜003 と `authorModel` 無しの入力の集合。期待: 各入力で、入口の拒否の reason が `reviewerAdmissionDenial` の戻りと一致し、戻りが undefined の入力は入口が ok になる。反例: 判定を再実装して食い違う実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-005` | (c) author の namespace の導出 | 入力: `deriveAuthorContextNamespace` に (claude, `CLAUDE_CODE_SESSION_ID=abc`)、(claude, 空)、(claude, 未設定)、(codex, `CLAUDE_CODE_SESSION_ID=abc`)。期待: 順に `claude:abc`、undefined、undefined、undefined。反例: 空の識別子を通す実装、他の family が claude の識別子を使う実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-006` | (c) 同じ namespace は共有 | 入力: `reviewMemoryNamespaceDenial` に (author = `claude:abc`、reviewer = `claude:abc`)、前後に空白のある reviewer。期待: どちらも `review_memory_namespace_shared`。reason に namespace の値が出ない。反例: 空白の違いで共有を見逃す実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-007` | (c) 業務用 memory の流用は共有 | 入力: reviewer の namespace が `workMemoryId` と一致する。author の namespace は undefined。期待: `review_memory_namespace_shared`。対照: reviewer が `review-context:s1`、author が `claude:abc`、`workMemoryId` が別の値なら undefined。反例: `workMemoryId` を共有の判定に使わない実装、`workMemoryId` と一致しない値まで共有とする実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-008` | (c) 欠落の扱い | 入力: reviewer の namespace が無く、`required` が true の入力と false の入力。期待: true は `review_memory_namespace_missing`、false は undefined。空文字列と空白のみは無いものとして扱う。反例: required でも欠落を通す実装、required でなくても欠落を拒否する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-009` | (c) 実経路: 族が違っても共有なら attestation は不成立 | 入力: `projectReviewVerdict` に、strict request (author が codex)、provider が claude の attestation、reviewer の namespace が author の namespace と一致する、有効な verdict file。期待: `ok: false`、reason は `review_memory_namespace_shared`、receipt の file は書かれない。反例: 族の違いだけで通す実装、拒否した後に receipt を書く実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-010` | (c) 対照: 別の namespace なら成立 | 入力: 009 と同じ request と verdict file で、reviewer の namespace が author と別の `review-context:s1`。期待: `ok: true` で receipt が書かれる。009 との差は namespace だけ。反例: namespace があれば常に拒否する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-011` | (c) 順序と従来の挙動 | 入力: (a) 同 family で namespace も共有の attestation、(b) namespace の欄が無く `requireContextNamespace` が未指定の既存形、(c) `requireContextNamespace: true` で欄が無い attestation。期待: (a) は `same_family_reviewer_denied` (族が先)、(b) は従来どおり `ok: true`、(c) は `review_memory_namespace_missing`。反例: 順序が逆の実装、既存形を拒否する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-012` | (c) 委譲の配線 | 入力: `executeAdapterPlanForCli` に strict の `review` を渡し、`spawnSync` は verdict file を書いて終了する。(a) `review.reviewerContextNamespace` に `request.memoryId` を渡す。(b) 渡さず環境の `CLAUDE_CODE_SESSION_ID` を author と同じにする (author の family は claude、reviewer の namespace は既定の `review-context:<session id>`)。期待: (a) は結果の `review.reason` が `review_memory_namespace_shared`。(b) は既定の namespace が author の識別子と一致しないので `ok: true` (反例ではなく、既定の経路が誤って拒否しないことの対照)。いずれの場合も、本番の経路は `requireContextNamespace: true` で呼ぶので、欄が無い attestation は作られない。反例: 委譲が namespace を渡さない実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-013` | (b) 自己評価の余分な鍵 | 入力: `buildBlindReviewPacket` に `{ diff, oracle, exactHead }` に加えて `selfAssessment`、`confidence`、`summary`、`testsPass` のいずれか 1 つずつを持たせた入力 (各鍵の値は検出できる固有の文字列)。期待: いずれも `blind_packet_free_field` と `unexpected_key:<鍵>` で拒否され、reason に値が出ない。反例: 既知の名前だけを許可リストから外す実装、値を含める実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `tests/blind-review-packet.test.ts` | `buildBlindReviewPacket` の既存 case は不変。013 は同じ拒否の負例を足す |
| `tests/review-request-admission.test.ts` (`reviewerAdmissionDenial` の既存 case) | 入口が結果を再利用するので、004 が一致を固定する。既存 case は変えない |
| `tests/review-attestation.test.ts` | strict の既存 fixture は `requireContextNamespace` 未指定で従来どおり通ることを 011 (b) で固定する |
