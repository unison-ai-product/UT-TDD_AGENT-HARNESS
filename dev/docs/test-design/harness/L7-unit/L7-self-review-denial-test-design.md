---
title: "L7 self review denial test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/self-review-denial.md
status: confirmed
updated: 2026-12-22
issue: 2480
owner: PM
---

# author 自身の review の拒否 テスト設計 (issue #2480)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/self-review-denial.md` の §4 方式、§5 不変条件、§6 単体契約である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-SRDEN-001`〜`025` を記録する。正式 ID `U-SRDEN-*` への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 純粋関数と `projectReviewVerdict` の test。実 provider CLI・実ネットワークは使わない。`projectReviewVerdict` は一時 repo の root と、既存 test (`dev/tests/review-attestation.test.ts`) と同じ strict request (`rv1-` の revision) の組み立てを使う。
- 保存先の導出 (005、014、015) は一時 directory を home に見立て、`<home>/.claude/projects/<slug>/memory` と `<home>/.codex/memories` を test 内で作る。
- 本番入口 (016〜020) は委譲 command (`src/cli/delegation.ts` に登録する command) を引数列で呼び、`spawnSync` を差し替える。diff と oracle は一時 git repo (`origin/main` の ref を持つ) で作る。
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
| `CANDIDATE-U-SRDEN-016` | (b) 本番入口で自由文を拒否する | 入力: `claude` / `codex` の委譲 command に `--role blind-reviewer`、正しい review 識別、claim を含む自由文の `--task` と `--task-file` (それぞれ)、`--execute`。期待: `blind_packet_free_field` で終了 code は非 0、`spawnSync` の呼び出しは 0 回、review request と attempt の file は作られず、出力に claim の文字列が出ない。反例: 自由文を黙って捨てて起動する実装、request を書いてから拒否する実装、builder だけを直接呼んで検査する test で通る未配線。レベル: unit。 |
| `CANDIDATE-U-SRDEN-017` | (b) 余分な鍵の拒否 | 入力: 016 と同じ入口に `oraclePaths` と `summary` (固有の文字列) を持つ JSON。期待: `blind_packet_free_field` と `unexpected_key:summary`、値は出ず、起動 0 回。反例: 未知の鍵を無視する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-018` | (b) 子 process の本文は CLI が組んだ packet だけ | 入力: 一時 repo で head 側が oracle の文書に自己評価の行を足した変更と、正しい `oraclePaths`。期待: 起動は 1 回で、stdin の oracle 節は merge-base の本文と一致して足した行を含まず、diff 節は merge-base から head の差分で、呼び出し元の task の JSON 文字列は含まれない。反例: oracle を head か作業 tree から読む実装、呼び出し元の task を連結する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-019` | (b) oracle と diff が取れなければ拒否する | 入力: 空の配列、`docs/` の対象外の path、`..` を含む path、merge-base に無い path (head で新設した文書)、手元に無い head。期待: 順に前の 4 件が `blind_oracle_unavailable`、最後が `blind_diff_unavailable` で、起動 0 回。反例: 読めない oracle を空にして起動する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-020` | (b) 識別の無い blind 委譲と対照 | 入力: review 識別の無い `--role blind-reviewer`、および `--role reviewer` の自由文。期待: 前者は `blind_review_identity_required` で起動 0 回。後者は従来どおり自由文が渡る。反例: 識別を外すと自由文が通る実装、全 lane を拒否する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-021` | (b) live 経路は oracle の path だけを渡す | 入力: `consumeLiveReview` に、claim の行と `blind-oracle:` の行を持つ依頼 memory、および `blind-oracle:` の行が無い memory。期待: 前者の `runReview` の task は `oraclePaths` の JSON だけで claim を含まない。後者は `blind_oracle_missing` で `runReview` は 0 回。反例: memory の file をそのまま `--task-file` に渡す現状の実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-022` | (b) 再検対象は custody から導く | 入力: head H1 で指摘 A の FLAG を `projectReviewVerdict` で記録し、その worktree を消してから、別の linked worktree の本番入口で H2 を review する。H1 の verdict は `ATTACK:` 行と固有の散文を持つ。期待: 子の stdin の再検対象の節は `prev-1` の A、H1、H1 から H2 の差分を持ち、`ATTACK:` の内容と散文を含まない。packet の 3 項目は初回と同じ形である。反例: 呼び出し元の task から指摘を受ける実装、worktree 内の receipt だけを読む実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-023` | (b) A は是正済み、無関係な B は non-blocking | 入力: 022 の再検で (a) `VERDICT: PASS` と `FINDING[preference]:` の B (既存欠陥)、(b) `VERDICT: FLAG` と接頭辞の無い `FINDING[correctness]:` の B。期待: (a) は receipt が PASS か PASS-WEAK で `blockingFindings` は空。(b) は `rereview_finding_unscoped` で receipt なし。反例: B を blocking の receipt にする実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-024` | (b) 未是正と回帰は blocking のまま | 入力: 再検で `prev-1:` の FLAG、`regression:` の FLAG、`prev-9:` の FLAG、`POLICY: VIOLATION` を持つ接頭辞なしの FLAG。期待: 順に receipt は FLAG、FLAG、`rereview_finding_unscoped`、FLAG。反例: 再検の FLAG を全部落とす実装、policy の早期終了を拒否する実装。レベル: unit。 |
| `CANDIDATE-U-SRDEN-025` | (b) 前回の記録が導けない場合 | 入力: (a) 壊れた行を持つ audit、(b) 前回の head の object が無い repo、(c) 記録が無い PR、他の PR の FLAG だけがある audit。期待: (a)(b) は `blind_rereview_unavailable` で起動 0 回。(c) は再検対象の節なしで起動し、接頭辞の検査をしない。反例: 読めない audit を初回扱いにする実装、他の PR の指摘を混ぜる実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `dev/tests/blind-review-packet.test.ts` | `buildBlindReviewPacket` の既存 case は不変。013 は同じ拒否の負例を足す |
| `dev/tests/review-request-admission.test.ts` (`reviewerAdmissionDenial` の既存 case) | 入口が結果を再利用するので、004 が一致を固定する。既存 case は変えない |
| `dev/tests/live-review-*` / blind 委譲の既存 case | 自由文の task を渡す case は、実装 PR で `oraclePaths` の形へ更新する (021 と 016 が拒否を固定する) |
| `dev/tests/review-attestation.test.ts` | strict の既存 fixture は namespace の欄が無いと拒否されるようになるので、解決できる namespace を持つ形へ更新する (実装 PR)。欄が無い形の拒否は 011 (b) が固定する |
