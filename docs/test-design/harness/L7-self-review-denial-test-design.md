---
title: "L7 self review denial test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/self-review-denial.md
status: confirmed
updated: 2026-12-18
issue: 2480
owner: PM
---

# author 自身の review の拒否 テスト設計 (issue #2480)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/self-review-denial.md` の §4 方式、§5 不変条件、§6 単体契約である。共有の `docs/test-design/harness/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-SRDEN-001`〜`015` を記録する。正式 ID `U-SRDEN-*` への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 純粋関数と `projectReviewVerdict` の test。実 provider CLI・実ネットワークは使わない。`projectReviewVerdict` は一時 repo の root と、既存 test (`tests/review-attestation.test.ts`) と同じ strict request (`rv1-` の revision) の組み立てを使う。
- 保存先の導出 (005、014、015) は一時 directory を home に見立て、`<home>/.claude/projects/<slug>/memory` と `<home>/.codex/memories` を test 内で作る。
- 委譲の配線 (012) は `executeAdapterPlanForCli` に `spawnSync` の差し替えを渡し、実 provider は起動しない。環境は test 内で設定して元へ戻す。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-SRDEN-001` | (a) 同 family 宛ては packet を生成しない | 入力: author が claude、宛先 provider が claude (sonnet) の `buildBlindReviewPacketForReviewer` に正しい 3 項目の packet。期待: `{ ok: false, reasons: ["same_family_reviewer_denied"] }` で、`value` を持たず、diff・oracle の値が reason に出ない。反例: 拒否の後も本文を返す実装、packet の検査を先に行い拒否の reason が入力の誤りに隠れる実装 (入力が不正でも reason は同 family の拒否が先)。レベル: unit。 |
| `CANDIDATE-U-SRDEN-002` | (a) 対照: 反対 family は通る | 入力: author が codex、宛先が claude の floor を満たす model (opus 以上)、同じ packet。期待: ok で、本文は `buildBlindReviewPacket` の結果と一致する。反例: 常に拒否する実装、本文を変える実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-003` | (a) 下限と tier も生成前に止まる | 入力: author が codex、宛先が claude sonnet (floor 未満)。author が codex の sol、宛先が claude opus (tier が下、`authorModel` 指定)。期待: 順に `reviewer_model_below_floor`、`reviewer_tier_below_author` で、どちらも本文を持たない。反例: tier を見ない実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-004` | (a) 判定が `reviewerAdmissionDenial` と一致する | 入力: 001〜003 と `authorModel` 無しの入力の集合。期待: 各入力で、入口の拒否の reason が `reviewerAdmissionDenial` の戻りと一致し、戻りが undefined の入力は入口が ok になる。反例: 判定を再実装して食い違う実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-005` | (c) 保存先の導出 | 入力: `resolvePrivateMemoryStore` に (claude、home に `.claude/projects/<slug>/memory` が実在)、(claude、project dir が不在)、(codex、`.codex/memories` が実在)、(codex、不在)、(未対応の family)、(claude、home が空)。期待: 順に `{ ok: true, store: <正規化した実在 path> }`、`{ ok: false }`、`{ ok: true, store }`、`{ ok: false }`、`{ ok: false }`、`{ ok: false }`。別名 (symlink か大文字小文字違い) で同じ実体を指す入力は同じ store になる。反例: 不在を通す実装 (fail open)、per-session の label を返す実装、未対応 family を推測する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-006` | (c) 同じ namespace は共有 | 入力: `reviewMemoryNamespaceDenial` に (author と reviewer の namespace が同じ store、両方 resolved)、片方の前後に空白がある同じ store。期待: どちらも `review_memory_namespace_shared`。reason に namespace の値が出ない。反例: 空白の違いで共有を見逃す実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-007` | (c) 業務用 memory の流用は共有 | 入力: reviewer の namespace が `workMemoryId` と一致する。author の namespace は別の store。期待: `review_memory_namespace_shared`。対照: reviewer が author と別の store、`workMemoryId` が別の値なら undefined。反例: `workMemoryId` を共有の判定に使わない実装、`workMemoryId` と一致しない値まで共有とする実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-008` | (c) 解決不能は拒否 (fail closed) | 入力: (a) `authorResolved` が false、(b) `reviewerResolved` が false、(c) reviewer の namespace が空文字列か空白のみ。期待: いずれも `review_memory_namespace_unresolvable`。反例: 解決不能を通す実装 (「不明なら通す」)、空の namespace 同士を一致と見て shared にする実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-009` | (c) 実経路: 族が違っても保存先が共有なら attestation は不成立 | 入力: `projectReviewVerdict` に、strict request (author が codex)、provider が claude の attestation、reviewer の namespace が author の namespace と一致する (両方 resolved)、有効な verdict file。期待: `ok: false`、reason は `review_memory_namespace_shared`、receipt の file は書かれない。反例: 族の違いだけで通す実装、拒否した後に receipt を書く実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-010` | (c) 対照: 別の保存先なら成立 | 入力: 009 と同じ request と verdict file で、reviewer の namespace が author と別の実在する store (両方 resolved)。期待: `ok: true` で receipt が書かれる。009 との差は namespace だけ。反例: namespace があれば常に拒否する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-011` | (c) 順序と欠落 | 入力: (a) 同 family で保存先も共有の attestation、(b) namespace の欄が無い strict の attestation。期待: (a) は `same_family_reviewer_denied` (族が先)、(b) は `review_memory_namespace_unresolvable` で receipt なし (旗は無く、strict は常に検査する)。反例: 順序が逆の実装、欄が無いものを通す実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-012` | (c) 委譲の配線と共有保存先の拒否 | 入力: `executeAdapterPlanForCli` に strict の `review` を渡し、`spawnSync` は verdict file を書いて終了する。author は claude で、author の home の `.claude/projects/<slug>/memory` が実在する。(a) reviewer の子 process へ渡す環境の home を author と同じにする (同じ private memory を読む構成。reviewer の family は codex でも、導出された reviewer の store が author の store と一致する構成を含む)。(b) reviewer の子 process へ別の home (別の実在する store) を渡す。期待: (a) は結果の `review.reason` が `review_memory_namespace_shared` で receipt なし。(b) は `ok: true`。(a) は旧設計の `review-context:<session id>` では成立してしまった構成であり、拒否が成立の固定になっていないことを確認する。反例: reviewer の namespace を新規の session label から作る実装、namespace を呼び出し元の手入力で受ける実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-013` | (b) 自己評価の余分な鍵 | 入力: `buildBlindReviewPacket` に `{ diff, oracle, exactHead }` に加えて `selfAssessment`、`confidence`、`summary`、`testsPass` のいずれか 1 つずつを持たせた入力 (各鍵の値は検出できる固有の文字列)。期待: いずれも `blind_packet_free_field` と `unexpected_key:<鍵>` で拒否され、reason に値が出ない。反例: 既知の名前だけを許可リストから外す実装、値を含める実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-014` | (c) 負例: 導出した reviewer の namespace が author と一致 | 入力: author と reviewer の双方を `resolvePrivateMemoryStore` で導出する (手入力しない)。同じ home と repoRoot で family だけ違う場合は別の store (`.claude` と `.codex`)。同じ family で同じ home の場合、symlink 越しの別名の home の場合は同じ store。その導出結果を `reviewMemoryNamespaceDenial` に渡す。期待: 同じ store のものは `review_memory_namespace_shared`、別の store のものは undefined。反例: 手で同値にしたときだけ拒否する実装、別名 path を別物と見る実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-015` | (c) 解決不能は拒否 (導出を通した経路) | 入力: reviewer 側の home に保存先が無い (project dir 不在) 構成で `executeAdapterPlanForCli` を呼ぶ。未対応 family の reviewer も同様。期待: `review.reason` が `review_memory_namespace_unresolvable`、receipt なし、reviewer の子 process は起動前に拒否される。反例: 解決できないとき namespace を空のまま通す実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `tests/blind-review-packet.test.ts` | `buildBlindReviewPacket` の既存 case は不変。013 は同じ拒否の負例を足す |
| `tests/review-request-admission.test.ts` (`reviewerAdmissionDenial` の既存 case) | 入口が結果を再利用するので、004 が一致を固定する。既存 case は変えない |
| `tests/review-attestation.test.ts` | strict の既存 fixture は namespace の欄が無いと拒否されるようになるので、解決できる namespace を持つ形へ更新する (実装 PR)。欄が無い形の拒否は 011 (b) が固定する |
