---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_live_review_author_model
pair_artifact: docs/test-design/harness/L7-live-review-author-model-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2480
owner: PM
---

> **L6 contract marker**: `authorModelDenial(authorFamily, authorModel) => string | undefined`、`reviewIdentityObject(request)` の拡張、`dispatchLiveReview` と `consumeLiveReview` の author model の検査は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は live review の request が author の model を持ち、`requestDigest` に束縛される規則を凍結する。reviewer の選定と tier の比較は `blind-review-packet.md` §4.3 が持つ。oracle は `docs/test-design/harness/L7-live-review-author-model-test-design.md` の `CANDIDATE-U-RVAUM-001`〜`009` が固定する。

# live review の author model の記録と束縛 - 機能設計 (Issue #2480)

## 1. 目的と範囲

reviewer の tier は author 以上でなければならない (UTV4-AC-063 e)。live review の経路 (`review live-dispatch` から `review live-consume`) は author の family しか持たず、tier を比較する材料が無い。固定値や仮定値で埋めると検査が働かない。本書は、dispatch の時点で author model を記録し、canonical request の `requestDigest` に束縛する。

**author model は自己申告である。** 既存の `--author-family` も `live-dispatch` の手入力であり、本書は同じ信頼の水準で model を足す。委譲の記録 (audit) から機械的に取る仕組みは別の成果であり、Issue #2522 が持つ。本書の検査が今より弱くなることはない。

範囲外:

- reviewer の選定と tier の比較 (`blind-review-packet.md` §4.3)。
- 委譲の記録からの機械的な取得 (Issue #2522)。
- inbox の envelope の schema の変更。envelope は `requestDigest` と `requestPath` で canonical request を指しており、request の digest に author model が入れば envelope も束縛される。envelope に欄を足す必要は無い。

## 2. 現状 (origin/main で実測)

- `review live-dispatch` は `--author-family` を必須の手入力で受け、request を `{ memoryId, pr, exactHead, reviewRevision, authorFamily, requestedAt }` で作る (`src/cli/review-live.ts`)。
- `reviewIdentityObject` (`src/feedback/review-verdict-custody.ts`) は `schemaVersion` (`review-request/v1`)、`memoryId`、`pr`、`exactHead`、`authorFamily` から `requestDigest` と `rv1-` の revision を導く。author model は含まれない。
- `loadCanonicalLiveReviewRequest` (`src/feedback/live-review-projection.ts`) は persisted request の鍵を 7 個の完全一致で検査する。
- 委譲の記録に author の model を残す場所は無い。

## 3. 方式

### 3.1 request の欄

`ReviewAttestationRequest` と `ReviewCustodyRequest` に任意の `authorModel` を足す。任意にするのは、live 以外の既存の経路 (委譲 CLI の `--review-*`) の request を変えないためである。live の経路では必須とする (§3.3)。

### 3.2 identity と schema 版

`reviewIdentityObject` は `authorModel` があるとき、`schemaVersion` を `review-request/v2` にし、`authorModel` を identity に含める。`authorModel` が無い request は `review-request/v1` のままで、digest も変わらない。これにより `requestDigest` と `rv1-` の revision が author model に束縛され、persisted request の `authorModel` を書き換えると digest の不一致で検出される。

### 3.3 dispatch の検査

`live-dispatch` は `--author-model <model>` を受ける。default は持たない。

- 不在 (空白のみを含む) は `review_author_model_required` で拒否する。request は書かない。
- `authorModelDenial(authorFamily, authorModel)` が拒否した場合は、その reason で拒否する。`authorModel` が `MODEL_IDS[authorFamily]` に無ければ、他の family の model なら `review_author_model_family_mismatch`、どの family にも無ければ `review_author_model_unknown` とする。rank 表の継承キー (`toString` 等) は unknown として扱う。
- 通った値を request の `authorModel` に入れる。

### 3.4 consume の検査

`consumeLiveReview` は canonical request を読んだ後に次を行う。

- `authorModel` が無い request (旧 `review-request/v1`) は `review_author_model_required` で止め、provider を起動しない。処理中の旧 request は無効になり、`live-dispatch` からやり直す。
- `authorModelDenial` が拒否する request は同じ reason で止める。
- persisted request の鍵は、`authorModel` を含む 8 個、または含まない 7 個の完全一致とする。余分な鍵は拒否する。

### 3.5 委譲の入口までの identity の保持

`consumeLiveReview` は `--review-author-model=<request の authorModel>` を委譲 CLI へ渡す。委譲 CLI (`ut-tdd claude|codex --role blind-reviewer --review-*`) は `--review-author-model` を request の組み立て (`canonicalizeReviewRequest`) に含める。これにより、dispatch が `authorModel` を含む v2 の digest から導いた `rv1-` の revision を、委譲の入口が同じ identity で検証できる。**authorModel を落として組み立てると v1 の digest になり、`invalid_review_revision` で全ての live review が止まる。** 公開済みの `blind-review-packet.md` が「authorModel は request の identity digest に含めない」と書いていた箇所は、本書の規則 (identity に含める) に合わせて改訂する (Issue #2480、同文書 §4.3 の改訂を担う PR)。

## 4. 不変条件

1. 固定値・仮定値の author model を渡さない。値は dispatch の申告だけである。
2. author model は `requestDigest` に束縛され、改ざんは digest の不一致で検出される。
3. 不在、family 不一致、未知の model は fail-close である。
4. `authorModel` を持たない既存の request の digest と挙動は変わらない。

## 5. 単体契約 (unit contract)

### DbC

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `authorModelDenial` | family と model の文字列 | 空白のみ・未知・他 family の model に reason を返す。正しい組は undefined | 純粋関数。継承キーを通さない |
| `reviewIdentityObject` | request | `authorModel` ありは v2 で author model を含む。無しは v1 で従来と同一 | v1 の digest を変えない |
| `dispatchLiveReview` (CLI 経由) | `--author-model` | 不在・不一致・未知は request を書かずに拒否する | default を持たない |
| `consumeLiveReview` | persisted request と envelope | authorModel が無い・不一致の request は provider を起動せず止める。委譲 CLI へ `--review-author-model` を渡す | digest の不一致は従来の `invalid_review_envelope` |
| 委譲 CLI (`--review-author-model`) | strict の `rv1-` revision | authorModel を含めて request を組み立て、revision を v2 の identity で検証する | 落とすと `invalid_review_revision` |

### oracle (L7 pair で固定する)

| ID | 検査 |
|---|---|
| CANDIDATE-U-RVAUM-001 | `live-dispatch` で `--author-model` が不在なら `review_author_model_required` で拒否し、request を書かない |
| CANDIDATE-U-RVAUM-002 | author family の model でない値は `review_author_model_family_mismatch`、未知・継承キーは `review_author_model_unknown` で拒否する |
| CANDIDATE-U-RVAUM-003 | authorModel ありの request は v2 の identity で digest に束縛され、無しの request の digest は従来と同一 |
| CANDIDATE-U-RVAUM-004 | authorModel が無い旧 request を `consumeLiveReview` が `review_author_model_required` で止め、provider を起動しない |
| CANDIDATE-U-RVAUM-005 | persisted request の authorModel を書き換えると digest が一致せず `invalid_review_envelope` で止まる |
| CANDIDATE-U-RVAUM-006 | persisted request の鍵は authorModel を含む 8 個か含まない 7 個の完全一致で、余分な鍵は拒否する |
| CANDIDATE-U-RVAUM-007 | dispatch と同じ strict 発行の v2 request を、実際の委譲 CLI まで同じ identity で通すと receipt が立つ (`invalid_review_revision` にならない) |
| CANDIDATE-U-RVAUM-008 | 委譲の入口へ authorModel を渡さない組み立ては v1 の digest となり、`invalid_review_revision` で止まる |
| CANDIDATE-U-RVAUM-009 | consume は未知・別 family・空白の authorModel を、一致する v2 digest と envelope でも `review_author_model_unknown` / `review_author_model_family_mismatch` / `review_author_model_required` で拒否し、provider を起動しない |

## 6. 実装順序 (別 PR)

1. L7 oracle の Red (`CANDIDATE-U-RVAUM-*` を引用する test)。
2. `src/team/author-model.ts` (新規)、`review-verdict-custody.ts` の identity、`live-review-projection.ts` の検査、`src/cli/review-live.ts` の `--author-model`。
