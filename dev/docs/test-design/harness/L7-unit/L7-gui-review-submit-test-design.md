---
title: "L7 GUI review submit test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/gui-review-submit.md
status: draft
updated: 2026-12-24
issue: 907
owner: PM
---

# GUI セッションの判定の提出 テスト設計 (issue #907)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/gui-review-submit.md` の §3 方式、§4 不変条件、§6 単体契約である。本書は候補の oracle `CANDIDATE-U-GUIRV-001`〜`018` を定める。正式 ID への昇格は、citing test が main に入った後の docs PR で行う。実装テストは、001〜014 と 017 の `dev/tests/gui-review-submit.test.ts`、015・016 の `dev/tests/gui-review-journey.test.ts`、018 の `dev/tests/review-live-wake-failure.test.ts` である。015・016 は L6 §7 の前提 (#2480 と #3088 の変更) が入った tree で通る。

## 2. fixture

- 一時 git repo と一時 home を使う。home には、両 family の private memory の保存先と、実物と同じ形の session 記録 (Claude の transcript、Codex の rollout) を置く。
- command は `registerLiveReviewCommands` に登録したものを引数列で呼ぶ。GitHub の head の照合と、receipt の公開だけを差し替える。custody と `evaluateMergeGate` は実物を使う。
- 実 provider は起動しない。`runReview` は、呼ばれたら失敗する関数にする。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-GUIRV-001` | Codex 著 → Claude GUI が 1 回で完結 | 入力: Codex 著の request、Claude の環境変数と transcript、PASS の判定 file。期待: receipt 1 件 (`reviewerFamily` は claude)、`evaluateMergeGate` が ok、`runReview` の呼び出し 0 回。反例: 委譲を起動する実装、receipt の形が gate に合わない実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-002` | Claude 著 → Codex GUI が 1 回で完結 | 入力: Claude 著の request を `live-dispatch` で発行し、Codex の環境変数と rollout で提出する。期待: dispatch は exit 0 で、`published` と表示せず `review submit` を示す (`--request` は依頼の digest の 64 桁)。JSON は `ok: false` のまま。提出後は 001 と同じで `reviewerFamily` は codex。反例: 片方向だけの実装、wake が無いのに発行済みと表示する実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-018` | Claude への通知の失敗から先へ進める | 入力: Claude への通知の置き場に書けない状態で、Codex 著の PR を `live-dispatch` する。続けて同じ引数に `--json` を付けて出し直す。期待: どちらも exit 1 で理由は `review_wake_publish_failed`。stdout の文は変わらず、`review submit` の command (`--request` は digest の 64 桁) が stderr と JSON の `next` に出る。request は 1 件のまま。反例: 残った request の扱い方を示さない実装、失敗を成功と表示する実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-003` | 同 family の拒否 | 入力: Claude 著の request を Claude のセッションで、Codex 著を Codex のセッションで提出する。期待: `same_family_reviewer_denied`。attempt・receipt・audit は増えない。反例: attempt を消費してから拒否する実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-004` | 古い head の拒否 | 入力: request の後に PR の head が進んだ状態で、古い head を提出する。期待: `pull_request_head_mismatch`、custody への書き込みなし。反例: request との一致だけを見る実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-005` | 依頼の無い判定の拒否 | 入力: request が無い PR と head の組。期待: `review_request_not_found`、request を作らない。反例: 提出の時に request を作る実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-006` | 再送で重複しない | 入力: 001 の提出をもう一度行う (別の判定の本文を含む)。期待: `review_receipt_already_exists`。receipt と request の bytes は不変で、`attempt_completed` は 1 件。反例: 後の判定で上書きする実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-007` | 書式の誤りは attempt を消費しない | 入力: `VERDICT:` の無い文章 (PR コメントの写しを含む)、`FINDING` の無い FLAG。期待: `verdict_absent`、`flag_without_findings` で、attempt は 0 件。直後の正しい提出は attempt 1 で通る。反例: 失敗の attempt や終端の receipt を残す実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-008` | 審査者のセッションの特定 | 入力: Claude だけ、Codex だけ、両方、どちらも無し、記録の無い id、path 区切りを含む id、model の無い記録。期待: 前の 2 つは provider と最後の model。以後は順に `reviewer_session_ambiguous`、`reviewer_session_unresolved`、`reviewer_session_record_missing` (2 件)、`reviewer_session_model_missing`。`<synthetic>` と sidechain の行は採らない。反例: 環境変数だけで受理する実装。レベル: unit。 |
| `CANDIDATE-U-GUIRV-009` | model の下限 | 入力: 記録の最後の model が下限未満 (haiku)。期待: `reviewer_model_below_floor`、書き込みなし。対照: 著者の model の順位が審査者より上でも、下限を満たせば通る。反例: 順位を比較する実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-010` | 契約の表示 | 入力: `--verdict-file` なし。期待: 出力契約と、依頼の digest の 64 桁を `--request` に付けた提出の command を表示し、custody へ何も書かない。反例: 表示だけで attempt を始める実装、候補が 1 件のときに `--request` を省く実装、指定や digest を短く切って示す実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-011` | FLAG は合流を止める | 入力: `FINDING[correctness]:` を持つ FLAG。期待: receipt は 1 件で、`evaluateMergeGate` は拒否する。反例: 提出できた判定を合格とみなす実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-012` | 別 worktree の request と、曖昧な request | 入力: (a) request は linked worktree にあり、main の checkout から提出する。(b) 同じ PR と head に、審査できる未終端の request が 2 種類ある。(c) 読めない request file がある。期待: (a) は通り、request のある root に receipt が 1 件。(b) は `review_request_ambiguous`、(c) は `review_request_unreadable`。反例: 実行した checkout だけを見る実装、どれかを勝手に選ぶ実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-013` | 誤った著者 family の依頼が残っていても提出できる | 入力: 同じ PR・head・memoryId に、Claude 著 (誤り) と Codex 著の依頼があり、Claude のセッションが提出する。期待: Codex 著の依頼に receipt が 1 件。再送は `review_receipt_already_exists` で、誤った依頼へ流れない。反例: 未終端が 2 件あるだけで拒否する実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-014` | 決まらないときは選べる | 入力: 審査できる依頼が 2 種類と、同じ family の著者の依頼が 1 種類。期待: `review_request_ambiguous` と、審査できる 2 件だけの `--request` の値。`--request` で選んだ依頼に receipt が付く。同じ family の依頼を選ぶと `same_family_reviewer_denied`、形の誤りは `review_request_id_invalid`、該当なしは `review_request_not_found`。続けて、選んだ依頼へ同じ `--request` (12 桁と 64 桁) で別の本文を再送する。審査できるもう 1 件は未終端のまま残す。期待: `review_receipt_already_exists` で、receipt と request の bytes は不変、receipt は増えない。12 桁の再送のこの期待は、ほかの未終端の依頼の digest と先頭 12 桁が重複しないことを前提とする (重複する場合は、L6 §3.2 のとおり未終端の依頼の側が選ばれる)。見知らぬ値は、この状態でも `review_request_not_found`。反例: 勝手に選ぶ実装、選択で family の検査を飛ばす実装、提出済みの依頼を見知らぬ依頼と同じに扱う実装、再送を残った依頼へ届ける実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-015` | 利用者の手順が両方向で通る | 入力: 委譲の記録が無い repo で、`live-dispatch` (著者 model の申告なし)、契約の表示、PASS の提出。Codex 著 → Claude と Claude 著 → Codex。期待: 各 command が exit 0 で、`evaluateMergeGate` が ok。`runReview` は 0 回。反例: 著者 model の記録や申告を求める実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-016` | 誤った依頼の後の出し直しで合流できる | 入力: 著者 family を誤った依頼の後に、同じ memoryId で正しい依頼を出し、PASS を提出する。両方向。期待: `evaluateMergeGate` が ok。反例: 誤った依頼が pending のまま残る実装。レベル: integration。 |
| `CANDIDATE-U-GUIRV-017` | Claude の保存先の名前 | 入力: `_` と `.` を含む path。期待: どちらも `-` になる。反例: 区切り文字だけを置き換える実装。レベル: unit。 |
