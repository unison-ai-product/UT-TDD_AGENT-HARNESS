---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_blind_review_packet
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-blind-review-packet-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2480
owner: PM
---

> **L6 contract marker**: `buildBlindReviewPacket(input) => Outcome<string>`、`applyAttackDemotion(extraction, attackTrials) => VerdictExtraction`、`reviewerTierAtLeastAuthor(authorModel, reviewerModel) => boolean` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は UTV4-AC-063 のうち (b) author の claim が packet に入る、(d) 反証試行の記録が無い PASS、(e) reviewer の tier が author より下、の 3 点を凍結する。oracle は `dev/docs/test-design/harness/L7-unit/L7-blind-review-packet-test-design.md` の `CANDIDATE-U-BLPKT-001`〜`015` が固定する (L7 pair は本書と同時に起票する)。

# blind review の packet 生成と反証の検査 - 機能設計 (Issue #2480)

## 1. 目的と範囲

blind review は「成果物を仕様と自分で走らせたテストだけで判定する」review である (`dev/docs/governance/operating-rules-claude.md` の blind-reviewer の節)。現状、packet の組み立ては orchestrator の手作業で、author の主張が混ざらない保証が型にも検査にも無い。また reviewer の verdict に反証の記録が無くても PASS として通り、reviewer の tier は model の下限 (`isReviewFloorModel`) しか見ない。

範囲:

- packet の入力を diff・oracle・exact head に限る型と検査 (§4.1)。
- verdict の `ATTACK:` 行の検査と、反証 0 件の PASS の PASS-WEAK への降格 (§4.2)。
- reviewer の tier が author 以上であることの比較 (§4.3)。
- `attackTrials` を review の経路へ配線するかの判断 (§4.4)。

範囲外 (理由つき):

- AC-063 (a) single-provider の packet 組み立ての拒否と (c) author と reviewer の memory namespace 共有の拒否。attestation の仕組みの変更を要し、本 Issue の受入項目に無い。別 Issue で扱う。
- 新しい source_module、設定項目、環境変数、CLI の追加。既存の `src/feedback/` と `src/team/` の延長で足りる。

## 2. 現状 (origin/main で実測)

- verdict の抽出は `extractVerdict` (`src/feedback/review-verdict-contract.ts`) で、`VERDICT:` と `FINDING:` だけを読む。`ATTACK:` を読む箇所は無い。
- `ReviewReceiptSource.attackTrials` (`src/kernel/github-closure-receipt.ts`) は `validCrossReviewSource` が PASS で 1 以上、PASS-WEAK で 3 以上を要求する。`attackTrials` を埋める経路は review 側に無く、`src/setup/release-promotion-rollback-gate.ts` が値の形を検査するだけである。
- `isReviewFloorModel` (`src/team/model-policy.ts`) は model が frontier 帯の下限以上かだけを見る。author の model は引数に無い。
- `reviewerAdmissionDenial` (`src/feedback/review-admission-check.ts`) は族の分離と下限だけを検査する。

## 3. 型

`BlindPacketInput` は `{ diff: string; oracle: string; exactHead: string }` の 3 項目だけを持つ。自由欄 (claim、summary、intent、author の識別、過去の verdict) を型に持たない。実行時には、入力が持つ鍵の集合がこの 3 項目と一致しない場合 (余分な鍵) も拒否する。TypeScript の型だけでは JSON 由来の入力を止められないためである。

## 4. 方式

### 4.1 packet の組み立て (builder)

`buildBlindReviewPacket` は `BlindPacketInput` を受け、reviewer へ渡す本文を返す。

- 鍵が 3 項目と一致しない入力は `blind_packet_free_field` で拒否する。値は reason に含めず、鍵の名前だけを返す。
- `diff` か `oracle` が空 (空白のみ) なら `blind_packet_input_empty`、`exactHead` が 7〜40 桁の 16 進でなければ `blind_packet_head_invalid` で拒否する。
- 本文は固定の見出しと 3 項目の値だけで組む。固定部分に `ATTACK:` を行頭で書かない (echo 汚染の回避。既存 `EXAMPLE_INDENT` と同じ理由)。反証の出力指示は `ATTACK:` を字下げ例として示す。
- 本文に author の識別・claim・過去の verdict を足す経路を作らない。

### 4.2 反証の検査と降格

`extractAttackTrials` (`extractVerdict` と別関数。`VerdictExtraction` の形を変えないため) が行頭の `ATTACK:` 行 (内容が空でないもの) を数えて返す。`FINDING:` の既存規則は変えない。`ATTACK:` 行は PASS・PASS-WEAK・FLAG のどれでも許す。

`applyAttackDemotion` は、verdict が PASS で引数の `attackTrials` が 0 のとき PASS-WEAK を返す。PASS-WEAK と FLAG は変えない。降格は blind review の lane (`blind-review`) の verdict にだけ適用する。他の lane の既存の挙動は変えない。

反証の記録の要求は packet だけでなく、live の blind 系 role (`blind` で始まる role) に注入する出力契約 (`reviewOutputContract`) にも載せる。契約は、実際に試した反証を結果とともに行頭 `ATTACK:` の行で書くこと、試みなかった PASS は PASS-WEAK になることを伝え、例は字下げして示す (§4.1 と `EXAMPLE_INDENT` と同じ理由で、契約を echo しただけでは反証に数えない)。他の role と role 省略の契約には反証の指示を足さない。その本文は、Refactor 判定欄の指示 (`merge-gate-refactor-stage.md` §3.2) を含む通常の契約を固定した fixture と byte 単位で一致させる。

### 4.3 reviewer の tier

`reviewerTierAtLeastAuthor` は `MODEL_CAPABILITY_RANK` を使い、reviewer の rank が author の rank 以上のとき true を返す。どちらかの model が rank 表に無ければ false (未知を通さない)。rank は own property の数値だけを認め、継承キー (`toString`、`__proto__` 等) は未知として扱う。引数の順は (authorModel, reviewerModel) である。族をまたぐ比較も同じ表で行う。

`reviewerAdmissionDenial` は任意の入力 `authorModel` を受ける。指定があり、tier の比較が false なら `reviewer_tier_below_author` を返す。指定が無い呼び出しの挙動は変えない。検査の順序は、族の分離、model の下限、tier の比較である。

本番の入口は `ut-tdd claude|codex --role <role> --review-*` で、`--review-author-model <model>` を追加する。lane が `blind-review` の委譲では author model を必須とし、不在は `review_author_model_required` で fail-close する (任意のままだと本番の呼び出し元が渡さず tier の検査が働かないため)。他の lane では任意で、指定があれば tier を比較する。`reviewAdmissionDenial` (CLI の入口) と `beginReviewAttempt` (custody の入口) は同じ `authorModel` を `reviewerAdmissionDenial` へ渡す。authorModel は request の identity digest に含める (`live-review-author-model.md` §3.2、v2 の identity)。委譲の入口は `--review-author-model` を request の組み立てに含め、dispatch と同じ identity を保つ (落とすと v1 の digest になり `invalid_review_revision` で止まる)。

### 4.3.1 live 経路の author model と reviewer の選定 (Issue #2480)

- live 経路 (`review live-consume`) の author model は、canonical request の `authorModel` から取る。request は `requestDigest` に author model を含み、envelope は `requestDigest` で request を指す (`live-review-author-model.md`)。**仮定値や固定値を渡してはならない。** author model は `live-dispatch --author-model` の自己申告であり、機械的な取得は Issue #2522 が持つ。
- `consumeLiveReview` は reviewer を選んで `--model` で渡す。選定は `selectReviewerModel(authorFamily, authorModel)` で、reviewer の family の model のうち、floor (`isReviewFloorModel`) を満たし、rank が author 以上で最小のものを返す。Sol 著なら Fable、luna 著なら opus、Claude 著なら Sol である。`REVIEW_LANE_MODELS` は下限であり、選定結果ではない。該当が無ければ `reviewer_model_unselectable` で止める。
- `reviewerAdmissionDenial` は `authorModel` が `authorFamily` の model であることを検査し、不一致は `review_author_model_family_mismatch` で拒否する。
- 複数の model が書いた PR は、最上位の rank の model を author model として申告する。`highestRankModel(models)` がその値を返す (未知の model が 1 つでもあれば undefined)。
- Fable が利用上限で止まったときは、opus に落とさず、provider の失敗をそのまま返して fail-close にする。降格や再試行で別の model を使わない。

### 4.4 `attackTrials` の配線の判断

判断: review の経路は `extractAttackTrials` が返す値を唯一の供給源とし、`ReviewReceiptSource.attackTrials` へはこの値をそのまま渡す。`validCrossReviewSource` の閾値 (PASS は 1 以上、PASS-WEAK は 3 以上) は変えない。降格した PASS-WEAK は `attackTrials` が 0 なので、この検査を通らず、closure receipt の根拠にならない。これが降格の効果である。receipt の書き出し側への配線 (verdict file の封筒に `attackTrials` を足す) は custody の封筒の改訂を要するため、本書では行わず、供給源の一本化と検査の結合を oracle で固定する。この `attackTrials` の供給は oracle 契約であり、本番の receipt 書き出し経路へは配線されていない。

降格の適用点: 実 verdict の経路は `projectReviewVerdict` (`src/feedback/review-attestation.ts`) である。ここで `extractVerdict` の直後に、reviewer の `role` が `blind` で始まる (`reviewLaneForRole` が `blind-review` を返す規則と同じ) ときだけ、verdict file の本文に `extractAttackTrials` と `applyAttackDemotion` を適用し、その結果の verdict を receipt に記録する。他の role では適用しない。receipt の形は変えない (`attackTrials` の欄は足さない)。

## 5. 不変条件

1. packet の入力は diff・oracle・exact head の 3 項目に限り、自由欄は型と実行時の両方で入らない。
2. 反証 0 件の PASS は PASS-WEAK に降格する。FLAG と PASS-WEAK は降格で変わらない。
3. reviewer の tier は author 以上である。未知の model は通さない。
4. 既存の reason (`verdict_absent` 等) と、`attackTrials` を使わない呼び出しの挙動は変えない。

## 6. 単体契約 (unit contract)

### DbC

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `buildBlindReviewPacket` | 入力は object | ok のとき本文は 3 項目の値を含み、それ以外の入力値を含まない。拒否のとき reason は鍵の名前だけ | 値を reason に含めない。固定部分に行頭 `ATTACK:` / `VERDICT:` を書かない |
| `extractAttackTrials` | ログ本文 | 行頭 `ATTACK:` で内容が空でない行の数を返す | `verdict` と `blockingFindings` の既存規則は不変 |
| `applyAttackDemotion` | 抽出済みの verdict と `attackTrials` | PASS かつ `attackTrials` 0 のとき PASS-WEAK を返す | PASS-WEAK と FLAG と `attackTrials` が 1 以上の PASS は不変。入力を破壊しない |
| `reviewerTierAtLeastAuthor` | model の文字列 2 つ | rank が author 以上のとき true。未知は false | 純粋関数 |
| `reviewerAdmissionDenial` (`authorModel`) | 既存の入力に任意の `authorModel` | tier が下なら `reviewer_tier_below_author` | `authorModel` 無しの挙動は不変 |

### oracle (L7 pair で固定する)

| ID | 検査 |
|---|---|
| CANDIDATE-U-BLPKT-001 | 正本: L7 |
| CANDIDATE-U-BLPKT-002 | 正本: L7 |
| CANDIDATE-U-BLPKT-003 | 正本: L7 |
| CANDIDATE-U-BLPKT-004 | 正本: L7 |
| CANDIDATE-U-BLPKT-005 | 正本: L7 |
| CANDIDATE-U-BLPKT-006 | 正本: L7 |
| CANDIDATE-U-BLPKT-007 | 正本: L7 |
| CANDIDATE-U-BLPKT-008 | 正本: L7 |
| CANDIDATE-U-BLPKT-010 | 正本: L7 |
| CANDIDATE-U-BLPKT-011 | 正本: L7 |
| CANDIDATE-U-BLPKT-012 | 正本: L7 |
| CANDIDATE-U-BLPKT-013 | 正本: L7 |
| CANDIDATE-U-BLPKT-014 | 正本: L7 |
| CANDIDATE-U-BLPKT-015 | 正本: L7 |
| CANDIDATE-U-BLPKT-009 | 正本: L7 |
| CANDIDATE-U-BLPKT-016 | 正本: L7 |
| CANDIDATE-U-BLPKT-017 | 正本: L7 |
| CANDIDATE-U-BLPKT-018 | 正本: L7 |
| CANDIDATE-U-BLPKT-019 | 正本: L7 |
| CANDIDATE-U-BLPKT-020 | 正本: L7 |

## 7. 実装順序 (別 PR)

1. L7 oracle の Red (`CANDIDATE-U-BLPKT-*` を引用する test)。
2. `src/feedback/blind-review-packet.ts` (新規)、`review-verdict-contract.ts` への `attackTrials` と `applyAttackDemotion`、`src/team/reviewer-tier.ts` (新規)、`review-admission-check.ts` の任意入力。
