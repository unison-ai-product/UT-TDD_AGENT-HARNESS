---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_self_review_denial
pair_artifact: docs/test-design/harness/L7-self-review-denial-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-18
issue: 2480
owner: PM
---

> **L6 contract marker**: `buildBlindReviewPacketForReviewer(input) => Outcome<string>`、`reviewMemoryNamespaceDenial(input) => string | undefined`、`deriveAuthorContextNamespace(input) => string | undefined` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は UTV4-AC-063 のうち (a) author が自分の review 用に組んだ packet の拒否と、(c) author と reviewer が review memory namespace を共有する場合の attestation 拒否を凍結する。oracle は `docs/test-design/harness/L7-self-review-denial-test-design.md` の `CANDIDATE-U-SRDEN-001`〜`013` が固定する。`blind-review-packet.md` (b)(d)(e) の設計は変えない。

# author 自身の review の拒否 (packet と review memory namespace) - 機能設計 (Issue #2480)

## 1. 目的と範囲

受入正本 (`docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の UTV4-AC-063) は、(a) single-provider で author が packet を組むこと、(c) reviewer の session が author と memory namespace を共有することを、どちらも拒否の対象とする。`blind-review-packet.md` §1 は両方を範囲外としたが、受入正本の要求を免除する根拠にはならない (Codex 非著者確認、Issue #2480 コメント)。本書がこの 2 点を引き受ける。

範囲:

- blind review の入口で、packet を生成する前に同 family 等の reviewer を拒否する (§4.1)。
- attestation を作る時点で、author と reviewer が namespace を共有していれば拒否する (§4.2、§4.3)。
- 共有してよい業務用 memory と、共有しない private な review context の境界 (§3)。
- (b) の追加の負例: 自己評価の余分な鍵 (§4.4)。

範囲外 (理由つき):

- single-provider の正式な対応。1.0.0 の保証は hybrid だけで、single-provider の確認は範囲に無い (UTV4-AC-062)。本書は「single-provider では author が packet を組めない」ことを拒否として固定するだけで、代替の経路は作らない。
- 新しいアカウント、署名鍵、provider 側の隔離機能。namespace の共有は、既存の実行 context から導く。
- `attackTrials` の配線と、`blind-review-packet.md` §4.2〜§4.4 の判断。

## 2. 現状 (origin/main で実測)

- `buildBlindReviewPacket` (`src/feedback/blind-review-packet.ts`) は 3 項目の検査だけで、reviewer の family も author の family も受け取らない。呼び出し元が `reviewerAdmissionDenial` を先に呼ぶ保証は型にも検査にも無い。
- `reviewerAdmissionDenial` (`src/feedback/review-admission-check.ts`) は同 family を `same_family_reviewer_denied` で拒否し、model の下限と tier を検査する。既存 case は `tests/review-request-admission.test.ts` にある。
- `ReviewAttestationRequest.memoryId` (`src/feedback/review-attestation.ts`) は canonical な業務用 memory の識別で、reviewer も `--task-file` と `--review-memory-id` で正当に受け取る。`ReviewAttestation` には reviewer の context を示す欄が無く、author と reviewer の namespace が共有かどうかを判別する証拠が無い。族が違うだけでは共有を否定できない (reviewer が author の session や work memory へ書く経路を、族の違いは閉じない)。
- 委譲 (`src/cli/delegation.ts` の `runAdapterPlan`) は reviewer の子 process を `sessionPrefix-<Date.now()>` の session id で起動する。author の runtime の session id は `CLAUDE_CODE_SESSION_ID` として環境に出る。子 process の環境は親の環境を継承する (`adapterExecutionEnv`)。

## 3. 境界: 業務用 memory と private な review context

- **共有してよいもの (業務用 memory)**: `request.memoryId` が指す canonical memory。reviewer は読み取りの入力としてこれを受け取ってよい。比較の対象にせず、共有の有無の判定にも使わない。
- **共有してはいけないもの (private な review context)**: reviewer の判断が行われる実行 context。author が自分の session で書き込む場所と、reviewer が判断を組み立てる場所が同じなら、blind の前提 (author の claim が入らない) が成り立たない。
- 区別のために、reviewer の context に **review context namespace** という識別子を持たせる。形は文字列で、author 側の識別子 (§4.2) と比較する。
- review context namespace は業務用 memory の識別子ではない。reviewer の namespace が `request.memoryId` と一致するなら、業務用 memory を private な context として流用したことになるので、共有として拒否する。

## 4. 方式

### 4.1 (a) blind 入口の拒否

`buildBlindReviewPacketForReviewer` は `{ packet, authorFamily, provider, model, authorModel? }` を受ける。`provider` と `model` は packet の宛先 reviewer である。

1. `reviewerAdmissionDenial({ authorFamily, provider, model, authorModel })` を **先に** 呼ぶ。拒否の reason があれば `{ ok: false, reasons: [reason] }` を返し、`buildBlindReviewPacket` を呼ばない。packet の本文は生成されず、入力の値は reason に出ない。
2. 拒否が無いときだけ `buildBlindReviewPacket(packet)` の結果を返す。
3. 判定を再実装しない。同 family (`same_family_reviewer_denied`)、model の下限 (`reviewer_model_below_floor`)、tier (`reviewer_tier_below_author`) は `reviewerAdmissionDenial` の結果をそのまま使い、入口と custody の入口で判定が分岐しない。

これで「author が自分の review のために組んだ packet」は、author と同 family の reviewer 宛てでは生成されない。single-provider (反対 family の reviewer が居ない) では宛先が同 family になるので、同じ規則で止まる。

### 4.2 (c) namespace の証拠

共有の判定は、比較できる 2 つの識別子から行う。どちらも既存の実行 context から導き、新しい仕組みは足さない。

- **author の namespace**: `deriveAuthorContextNamespace({ authorFamily, env })`。`authorFamily` が `claude` で環境に `CLAUDE_CODE_SESSION_ID` が空でなければ `claude:<その値>`。それ以外 (codex を含む。環境の識別子を確認できていない) は `undefined`。推測しない。
- **reviewer の namespace**: 委譲が reviewer を起動する時点で決める `review-context:<session id>`。session id は `runAdapterPlan` が reviewer の子 process ごとに作るもので、author の session とは別になる。reviewer を既存の context の中で動かす呼び出し元は、`review.reviewerContextNamespace` で自分の context の識別子を明示して渡す。

`ReviewAttestation` に任意の欄 `authorContextNamespace` と `reviewerContextNamespace` を足す。どちらも `request` の identity digest には含めない (既存の receipt の digest を変えないため)。

### 4.3 (c) attestation の拒否

`reviewMemoryNamespaceDenial({ workMemoryId, authorContextNamespace, reviewerContextNamespace, required })` は次の順で判定する。

1. `reviewerContextNamespace` が無く、`required` が true なら `review_memory_namespace_missing`。
2. `reviewerContextNamespace` を trim した値が `authorContextNamespace` (あれば) と一致するなら `review_memory_namespace_shared`。
3. `reviewerContextNamespace` を trim した値が `workMemoryId` と一致するなら `review_memory_namespace_shared` (§3、業務用 memory の流用)。
4. それ以外は `undefined`。

`projectReviewVerdict` は strict custody (`rv1-` の revision) で、同 family の拒否 (`same_family_reviewer_denied`) の **直後**、verdict file を読む前に `reviewMemoryNamespaceDenial` を呼び、reason があれば `rejectedVerdict` で拒否する。receipt は書かれない。入力に `requireContextNamespace?: boolean` を足す。委譲 (`src/cli/delegation.ts`) の本番経路は `true` を渡し、namespace が無い attestation を拒否する。手組みの呼び出し (既存の fixture) は既定の `false` で従来どおり、namespace が無ければ検査しない。

族の違いは第 1 の関門で、namespace は第 2 の関門である。両方を通ったときだけ receipt になる。

### 4.4 (b) の追加の負例

`buildBlindReviewPacket` は余分な鍵を既に拒否する (`blind-review-packet.md` §4.1)。自己評価を表す鍵 (`selfAssessment`、`confidence`、`summary`、`testsPass`) を持つ入力も、同じ `blind_packet_free_field` で拒否され、鍵の名前だけが reason に出て、値は出ないことを負例で固定する。挙動の変更は無い。

### 4.5 既知の限界 (解かない)

- 検査できるのは、author の runtime が環境に出す識別子と、委譲が決める reviewer の識別子の比較である。reviewer が自分で別の場所から author の context を読むことは、識別子の比較では検出できない。それは read-only role の契約 (`isReadOnlyDelegationRole`) と tree の改変検査が受け持つ。
- codex の author の識別子は確認できていないので、author の namespace は `undefined` になり、§4.3 の第 3 の検査 (業務用 memory の流用) だけが働く。
- 委譲の既定の経路では reviewer の namespace が子 process ごとの新しい session id になり、author の識別子と一致しない。この検査が実際に止めるのは、reviewer を既存の context の中で動かすと明示した呼び出し元 (`review.reviewerContextNamespace`) と、業務用 memory の流用である。既定の経路で止まる共有は、同 family の拒否 (§4.1、§4.3 の第 1 の関門) が受け持つ。
- `requireContextNamespace` の既定は false である。本番の委譲経路は true を渡すので、本番で namespace の欠落は拒否される。手組みの呼び出しは、この検査の対象外である。

## 5. 不変条件

1. blind の packet は、`reviewerAdmissionDenial` が拒否する宛先に対して生成されない。
2. 族が違っても、author と reviewer の namespace が一致するなら attestation は成立しない。
3. 業務用 memory の識別子は reviewer の private な context の識別子にならない。
4. namespace の欄は identity digest に入らず、既存の receipt の digest と reason を変えない。
5. 新しいアカウント、署名鍵、設定項目、CLI の option を足さない。

## 6. 単体契約 (unit contract)

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `buildBlindReviewPacketForReviewer` | packet の入力、author の family、宛先の provider と model | 拒否のとき ok=false で packet 本文を持たない。許可のとき `buildBlindReviewPacket` と同じ結果 | 判定は `reviewerAdmissionDenial` の結果と一致する。拒否のとき `buildBlindReviewPacket` を呼ばない |
| `deriveAuthorContextNamespace` | author の family と環境 | claude で識別子があれば `claude:<id>`、他は undefined | 純粋関数 |
| `reviewMemoryNamespaceDenial` | 業務用 memory の識別子、2 つの namespace、required | §4.3 の順で reason か undefined | 純粋関数。値を reason に含めない |
| `projectReviewVerdict` (strict) | attestation に namespace | 共有なら拒否、receipt なし | 同 family の拒否が先。namespace が無く required が false なら従来と同じ |

### oracle (L7 pair で固定する)

| ID | 検査 |
|---|---|
| CANDIDATE-U-SRDEN-001 | 正本: L7 |
| CANDIDATE-U-SRDEN-002 | 正本: L7 |
| CANDIDATE-U-SRDEN-003 | 正本: L7 |
| CANDIDATE-U-SRDEN-004 | 正本: L7 |
| CANDIDATE-U-SRDEN-005 | 正本: L7 |
| CANDIDATE-U-SRDEN-006 | 正本: L7 |
| CANDIDATE-U-SRDEN-007 | 正本: L7 |
| CANDIDATE-U-SRDEN-008 | 正本: L7 |
| CANDIDATE-U-SRDEN-009 | 正本: L7 |
| CANDIDATE-U-SRDEN-010 | 正本: L7 |
| CANDIDATE-U-SRDEN-011 | 正本: L7 |
| CANDIDATE-U-SRDEN-012 | 正本: L7 |
| CANDIDATE-U-SRDEN-013 | 正本: L7 |

## 7. 実装順序 (別 PR)

1. L7 oracle の Red (`CANDIDATE-U-SRDEN-*` を引用する test)。
2. `src/feedback/blind-review-packet.ts` の入口、`src/feedback/review-context-namespace.ts` (新規。2 つの純粋関数)、`review-attestation.ts` の任意の欄と検査、`src/cli/delegation.ts` の配線。
