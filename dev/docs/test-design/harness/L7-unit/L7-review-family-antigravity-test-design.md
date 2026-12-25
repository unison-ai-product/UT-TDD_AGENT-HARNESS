---
title: "L7 review family antigravity test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/review-family-antigravity.md
status: draft
updated: 2026-12-25
issue: 2274
owner: PM
---

# Google Antigravity を第 3 の lane にする テスト設計 (issue #2274)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/review-family-antigravity.md` である。本書は候補の oracle `CANDIDATE-U-AGFAM-001`〜`013` を定める。正式 ID への昇格は、citing test が main に入った後の docs PR で行う。実装テストは `dev/tests/review-family-antigravity.test.ts` である。

2 family の挙動が変わらないことは、既存の `CANDIDATE-U-GUIRV-001`〜`017` と review custody の既存テストが受け持つ。

## 2. fixture

- `CANDIDATE-U-GUIRV` と同じ一時 repo・一時 home・command の呼び出しを使う。home に、AG の会話の記録 (実物と同じ欄の `transcript.jsonl`) と保存先 `knowledge` を足す。
- custody と `evaluateMergeGate` は実物を使う。`agy` も reviewer の process も起動しない。
- AG の記録の形は 2026-12-25 の実物に合わせた。環境変数が shell に渡ることは仮定で、テストは値を直接設定する。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-AGFAM-001` | 審査者の候補 | 入力: 著者が 1 つ、2 つ、3 つ、未知。期待: L6 §7 の順で、著者を含まない。3 family の共著は空。未知の著者と審査者は独立としない。反例: 2 値の反対側を返す実装、主の著者だけを見る実装。レベル: unit。 |
| `CANDIDATE-U-AGFAM-002` | 著者の宣言 | 入力: 1 つ、順の違う 3 つ、空、末尾の区切り、重複、空白入り、lane の名前。期待: 正規形か null。正規形でない `coAuthorFamilies` は `isReviewAuthorship` が false。反例: 未知の要素を捨てて続ける実装。レベル: unit。 |
| `CANDIDATE-U-AGFAM-003` | identity の互換 | 入力: 共著の無い依頼 (author model の有無) と、共著の依頼。期待: 共著の無い依頼の revision は変更前の実装で得た固定値と一致し、版は v1 / v2。共著は v3 で revision が変わる。反例: 既存の依頼の digest を変える実装、共著を digest に含めない実装。レベル: unit。 |
| `CANDIDATE-U-AGFAM-004` | Gemini の下限 | 入力: planner の 3 系列、`helium`、`hydrogen`、`-tiered`、未知の系列、他 family の名前、継承キー。期待: planner の 3 系列だけ true。反例: 未知の Gemini を通す実装。レベル: unit。 |
| `CANDIDATE-U-AGFAM-005` | 会話の model と family | 入力: Gemini だけ、Gemini の系列の切り替え、Claude だけ、GPT だけ、Claude と Gemini の混在、未知の model、model の無い応答 (先頭・末尾)、応答なし。期待: 前の 4 つは提供元の family と最後の model。以後は `reviewer_session_family_mixed`、`reviewer_session_family_unknown`、`reviewer_session_model_missing`。反例: AG の会話を常に `gemini` とする実装、最後の応答だけを見る実装。レベル: unit。 |
| `CANDIDATE-U-AGFAM-006` | 会話の特定 | 入力: AG と Claude、AG と Codex の値が両方ある環境。記録の無い id、path 区切りを含む id。期待: `reviewer_session_ambiguous`、`reviewer_session_record_missing`。反例: 一方を優先する実装。レベル: unit。 |
| `CANDIDATE-U-AGFAM-007` | AG が審査して合流できる | 入力: Claude 著と Codex 著の依頼に、AG の会話が PASS を提出する。期待: receipt は 1 件で `reviewerFamily` は `gemini`、audit の model は実測の値、`evaluateMergeGate` が ok。反例: custody か gate の片方だけを 3 値にした実装。レベル: integration。 |
| `CANDIDATE-U-AGFAM-008` | Gemini 著を他 family が審査できる | 入力: Gemini 著の依頼に、Claude と Codex のセッションが提出する。期待: どちらも `evaluateMergeGate` が ok。反例: Gemini 著の審査者を 1 つに固定する実装。レベル: integration。 |
| `CANDIDATE-U-AGFAM-009` | 数えない審査 | 入力: Gemini 著を Gemini、Claude 著を AG の中の Claude、下限未満の Gemini と Claude、model の無い会話、Gemini 著を AG の中の Claude。期待: 順に `same_family_reviewer_denied` (2 件)、`reviewer_model_below_floor` (2 件)、`reviewer_session_model_missing`、`review_memory_namespace_shared`。custody への書き込みなし。反例: lane の名前で family を決める実装。レベル: integration。 |
| `CANDIDATE-U-AGFAM-010` | 共著の PR | 入力: Claude と Codex の共著の依頼に、Claude、Codex、AG の順で提出する。期待: 前の 2 つは `same_family_reviewer_denied` で書き込みなし、AG は合流可能。反例: 主の著者だけと比べる実装。レベル: integration。 |
| `CANDIDATE-U-AGFAM-011` | 止まった family の代わり | 入力: Claude 著の依頼を Codex 宛てに出し、AG の会話が同じ依頼に提出する。期待: 依頼を作り直さずに合流可能。反例: 依頼の宛先以外の提出を拒否する実装。レベル: integration。 |
| `CANDIDATE-U-AGFAM-012` | 依頼側の表示 | 入力: 共著の依頼の `live-dispatch` と、未知の family を含む宣言。期待: 前者は exit 0 で AG の会話で打つ `review submit` を示す。後者は `unknown_author_family`。反例: 共著を Codex 宛てに出す実装。レベル: integration。 |
| `CANDIDATE-U-AGFAM-013` | 他の入口 | 入力: 入場の検査、evidence tier、commit の trailer、文書の owner。期待: `gemini` を既知として扱い、別 family は `cross_agent`、同 family は拒否。trailer が `Antigravity` だけなら `unknown`。反例: 入口ごとに family の列挙が違う実装。レベル: unit。 |
