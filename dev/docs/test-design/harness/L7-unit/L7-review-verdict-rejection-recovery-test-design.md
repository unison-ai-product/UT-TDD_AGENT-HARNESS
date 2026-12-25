---
title: "L7 review verdict rejection recovery test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/review-verdict-rejection-recovery.md
status: confirmed
updated: 2026-11-26
issue: 1986
---

# verdict 拒否の表示と同一 request での再試行 テスト設計 (issue #1986)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/review-verdict-rejection-recovery.md` の §4 方式、§5 不変条件、§6 単体契約である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-RVREJ-001`〜`025` を記録する。011〜025 (L6 §4.5〜§4.7) の実体は `dev/tests/review-same-head-retry.test.ts` である。

昇格の手順: src を含まない昇格 PR で、候補を正式 ID `U-RVREJ-*` に改め、各ケースを `it.fails` として `dev/tests/` に入れる (Red の実測を同じ PR に束縛する)。実装 PR は `it.fails` を `it` に戻す最小実装 (Green) を入れ、そのあとに Refactor の commit を足す。ID の接頭辞 `RVREJ` は、既存の `RVATT` / `RVMG` / `RVADM` が verdict 拒否の表示と再試行を対象にしていないため新設した。

## 2. fixture

- 一時ディレクトリに git repo を作り、実 repo・実ネットワーク・実 provider CLI は使わない。provider の起動は `spawnSync` の差し替え (既存の `dev/tests/cli-delegation.test.ts` と同じ形) で観測する。
- strict request (`rv1-`) は `issueReviewRequest` で作り、attempt は `beginReviewAttempt` で割り当てる。reviewer の verdict.txt は stub が書く (封筒の鍵を欠く版・正しい 9 鍵の版の両方を用意する)。
- stderr は `process.stderr.write` の差し替えで捕捉し、JSON の戻り値 (`review.reason`) と分けて検査する。
- merge gate は `evaluateMergeGate` (`src/feedback/review-merge-gate.ts`) を、一時 repo の request / receipt から組んだ入力で呼ぶ。
- 「残る」「変わらない」の観測は `.ut-tdd/review/` 配下 (requests / verdicts / receipts / audit) の file の bytes と一覧の比較で行う。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-RVREJ-001` | 拒否は stderr に理由を出す | 入力: strict request に対し、封筒の鍵を欠く verdict.txt (`VERDICT: PASS` を含む) を出す stub で `executeAdapterPlanForCli` を実行する (`--json` あり・なしの両方)。期待: stderr に `review verdict rejected: reason=verdict_identity_mismatch request=<requestDigest 先頭12桁> attempt=<n>` の 1 行が出る。JSON の `review.reason` と exit 1 は不変。反例: 理由を JSON にだけ入れる実装 (現状)、`--json` のとき stderr を黙らせる実装、stdout の JSON を汚す実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-002` | 成功では拒否行を出さない | 入力: 正しい 9 鍵の封筒を出す stub で同じ呼び出しを実行する。期待: `ok: true`、stderr に `review verdict rejected` を含む行が無い、receipt が作られる。反例: 常に拒否行を出す実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-003` | 鍵の名前だけを出す | 入力: (a) 先頭が `review_pr: 1977` で `schema_version`・`request_digest`・`attempt`・`pr` を欠く verdict。(b) 知らない鍵 `foo: secret-value` を含む verdict。期待: どちらも reason は `verdict_identity_mismatch`、stderr の `detail` に足りない / 知らない鍵の名前が出て、値 (`secret-value`・verdict 本文) は出ない。新しい reason の種類は増えない。反例: 値を出す実装、`detail` を判定に使う実装、reason を新設する実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-004` | audit の失敗を見せるが primary reason は置き換えない | 入力: 拒否の verdict に対し `recordReviewAttemptVerdictRejection` が失敗を返す (例: `verdict_path_identity_mismatch`) よう fixture を作る。期待: `recordStrictVerdictRejection` が `auditRecorded=false` と audit 側 reason を返し、primary `reason` は入力のまま (`verdict_identity_mismatch`)。stderr に両方が出る。反例: 戻り値を捨てて常に成功に見せる実装 (現状)、audit の失敗で primary reason を置き換える実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-005` | 同じ request の次の attempt で取り直せる | 入力: `attempt_verdict_rejected` が 1 件記録された後、同じ identity (memoryId / pr / exactHead / authorFamily) で `ut-tdd claude\|codex --role <reviewer role> --review-*` を再実行する。期待: `superseded_attempt` (`reason: "retry"`、`oldAttemptDigest` つき) が追記され、attempt が 1 進む。旧 attempt の verdict.txt は残る。反例: 新しい request を別の digest で作る実装、旧 verdict.txt を消す実装。レベル: integration (委譲 CLI + custody)。 |
| `CANDIDATE-U-RVREJ-006` | 再試行の開始は pending を解かない | 入力: 005 の再実行の直後 (新 attempt の verdict はまだ無い)。期待: request の projection は `requested` のまま。`evaluateMergeGate` が `pending_request_for_head` で拒否する (gate を弱めない)。反例: 再試行の開始で request を完了扱いにする実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-007` | 旧 verdict の改変は再試行を止める | 入力: `attempt_verdict_rejected` の後、旧 attempt の verdict.txt を 1 byte 変えてから再実行する (digest 不一致)。加えて、outcome 2 件以上・`attempt_outcome_conflict` の 2 状態 (outcome 0 件は 011 と 012)。期待: すべて `attempt_outcome_indeterminate` (fail-close) で、`superseded_attempt` は追記されない。反例: digest を検証せず再試行を許す実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-008` | 別 request の PASS と古い依頼 | 入力: 同じ PR・同じ exactHead で memoryId が違う request B を PASS と receipt まで通す。request A (verdict 無し) は残す。期待: gate は ok (023 と同じ規則)。反例: A の審査か file の手動削除を要する実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-009` | receipt の後は再試行も metadata 更新も拒否 | 入力: valid な `attempt_completed` と receipt が揃った request に対し、同じ identity で再実行する。期待: `review_receipt_already_exists` で拒否し、request の `requestedAt` と file の bytes が変わらない。反例: 成功後の再実行で request を更新する実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-010` | 再試行を経ても履歴が残る | 入力: 拒否 → 再試行 → 成功の流れを通す。期待: 拒否された verdict の本文 (attempt-1 の verdict.txt) と `attempt_verdict_rejected` event が audit に残り、`superseded_attempt` と並ぶ。最終の receipt は最後の attempt の verdict に束縛される。反例: 再試行で旧履歴を消す・書き換える実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-011` | 途中で止まった審査を同じ head でやり直せる | 入力: attempt を始め、verdict も outcome も残さずに、同じ依頼をもう一度出す。期待: attempt 2 が始まり、完了までは `pending_request_for_head`、PASS の後は merge gate が ok。反例: outcome 0 件を一律に拒否する実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-012` | 未記録の FLAG はやり直しで消せない | 入力: attempt 1 の verdict file に FLAG を書き、記録せずに、同じ worktree と別の worktree から次の attempt を始める。期待: どちらも `attempt_outcome_indeterminate`、gate は拒否。反例: outcome 0 件を一律に許す実装、呼び出した worktree の file だけを見る実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-013` | 開始の直後の停止 | 入力: attempt 2 の `superseded_attempt` はあるが、attempt 2 の directory が無い。期待: attempt 3 が始まる。反例: 番号を directory だけから数え、`superseded_attempt` の重複で止まる実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-014` | 並んだ attempt の合成 | 入力: attempt 1 と 2 を両方完了させる (PASS と FLAG、FLAG と PASS、PASS と PASS)。期待: FLAG を含む 2 通りは `flagged` で拒否、PASS 同士は ok。反例: 先に確定した receipt だけを見る実装、時刻の違う PASS を競合として止める実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-015` | 未記録の FLAG がある間の PASS | 入力: attempt 1 と 2 を始め、attempt 1 に FLAG を書いて記録せず、attempt 2 を PASS で完了させる。期待: `attempt_outcome_indeterminate` で receipt にならず、gate は拒否。レベル: integration。 |
| `CANDIDATE-U-RVREJ-016` | PASS の後に worktree を畳む | 入力: 別の worktree で PASS まで通し、`git worktree remove` する。期待: 残った checkout で gate が ok、再依頼は `review_receipt_already_exists`、`readPolicyCustody` が verdict の本文を返す。反例: file だけを読む実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-017` | FLAG の後に worktree を畳む | 入力: 016 と同じ形で FLAG まで通して畳み、後から同じ memoryId の別 family の依頼を PASS させる。期待: 元の依頼の再実行は `review_receipt_already_exists`、gate は `flagged` で拒否。反例: PASS だけを控える実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-018` | 失敗の後に worktree を畳む | 入力: 別の worktree の attempt 1 を exit 7 で終え、畳んでから、残った checkout でやり直す。期待: attempt 2 が始まり、PASS で gate が ok。反例: 番号を 1 から数え直して前の記録と競合する実装、畳んだことを改変とみなす実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-019` | 控えの改変 | 入力: FLAG の控えの receipt 本文を PASS に書き換える。期待: digest が合わないので使わず、gate は拒否。反例: digest を照合しない実装。レベル: unit。 |
| `CANDIDATE-U-RVREJ-020` | 誤った依頼の置き換え | 入力: 著者 family を誤った依頼を始めて放置し、同じ memoryId の正しい依頼を後から PASS させる。期待: PASS の前は `pending_request_for_head`、後は ok。反例: 依頼 file の手動削除を要する実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-021` | FLAG の付いた依頼は外さない | 入力: (a) 誤った依頼に記録済みの FLAG、(b) 未記録の FLAG。同じ head の別の依頼は PASS。期待: どちらも gate が拒否する。反例: 同じ head の PASS で他の依頼をすべて外す実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-022` | 壊れた記録 | 入力: 書きかけの依頼 file と receipt file、監査の書きかけの行がある状態で審査を PASS させる。期待: gate は ok で、一時 file が残らない。反例: 1 件の破損で無関係な PR を止める実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-023` | 余分な依頼 | 入力: (a) PASS より後に出た依頼、(b) memoryId の違う依頼を、どちらも未着手で残す。期待: PASS の前は `pending_request_for_head`、後は ok。反例: 同じ memoryId の前の依頼だけを外す実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-024` | 誤判定の FLAG の訂正 | 入力: FLAG の後に、同じ head・同じ著者 family で新しい memoryId の依頼を出し、同じ family が PASS する。期待: PASS の前は `flagged`、後は ok で理由が空。反例: 空の commit で head を変えさせる実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-025` | 訂正にならない PASS | 入力: (a) FLAG より前に出た依頼の PASS、(b) 別の family の PASS。期待: どちらも `flagged` で拒否。反例: 同じ head のどの PASS でも FLAG を外す実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-026` | 理由を記録した代替 | 入力: `fallbackReason` のある依頼を、著者と同じ family が PASS する。期待: gate は ok。`readPolicyCustody` は `independent: false`。反例: family だけを見て拒否する実装、上位の統制の判定にも使う実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-027` | 理由の無い同じ family と、代替の FLAG | 入力: (a) 理由の無い依頼を同じ family が始める。(b) 理由のある依頼を同じ family が FLAG する。期待: (a) は `same_family_reviewer_denied`、(b) は `flagged` で拒否。レベル: integration。 |
| `CANDIDATE-U-RVREJ-028` | 審査の途中の利用上限 | 入力: 別 family の attempt 1 が exit 1 で失敗した後、同じ依頼に理由を付けて同じ family が PASS する。期待: attempt 2 が始まり、gate は ok。反例: 失敗した依頼が残って止まる実装。レベル: integration。 |
| `CANDIDATE-U-RVREJ-029` | 審査の途中の余分な依頼 | 入力: 別の依頼が PASS した head に、attempt を始めて結果の無い依頼を残す。その後、その attempt を失敗として記録する。期待: 記録の前は `pending_request_for_head`、後は ok。反例: 審査の途中の依頼を外して、後から出る FLAG の前に合流する実装。レベル: integration。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `dev/tests/review-attestation.test.ts` (`projectReviewVerdict` の拒否 reason) | reason の種類を足さない。退行しないことを確認する |
| `dev/tests/review-verdict-custody.test.ts` | `beginReviewAttempt` の状態遷移 (005〜007、009) は既存機構。既存 case と重なる分は、oracle を既存 test への参照で満たしてよい |
| `dev/tests/review-merge-gate.test.ts` (`pending_request_for_head`) | 006・008 と同じ判定。`evaluateMergeGate` は変えない |
| `dev/tests/cli-delegation.test.ts` | 委譲 CLI と `spawnSync` の差し替えの fixture を流用する |
