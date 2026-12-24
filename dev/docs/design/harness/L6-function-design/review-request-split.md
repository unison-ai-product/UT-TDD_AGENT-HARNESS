---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_review_request_split
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-review-request-split-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 421
owner: PM
---

> **L6 contract marker**: `findSplitReviewRequest(input) => ReviewRequestSplitVerdict` と `reviewInputRoots(repoRoot) => string[]` は unit-test-granularity contract である。本書は、同じ PR / exact HEAD に非終端の別 memoryId の review request があるとき、新しい request の mint と provider 起動の前に typed に拒否する規則を凍結する (UTV4-AC-010、Issue #421)。oracle は `dev/docs/test-design/harness/L7-unit/L7-review-request-split-test-design.md` の `CANDIDATE-U-RVSPLIT-001`〜`011` が固定する。

# review request の分裂 (同一 PR/HEAD の異 memoryId) の実行前拒否 - 機能設計 (Issue #421)

## 1. 目的と範囲

PR #417 の closing review で、同じ `(pr, exactHead, reviewRevision)` に対し memoryId の命名規則が異なる request が 2 本生成された。canonical 依頼 (`memory:project:pr-410-...`) と reviewer wrapper 生成 (`review:410:<head>:<revision>`) である。request identity は `(memoryId, pr, exactHead, reviewRevision)` なので両者は競合せず、片方が PASS でも他方が verdict 待ちのまま残り、merge gate は `pending_request_for_head` で拒否する。本書は、この 2 件目を実行の前に拒否する。

範囲外:

- 同一 identity の timestamp だけが違う replay (Issue #412、PR #417 で PASS 済み)。再実装しない。
- live Claude workspace への wake の配送 (Issue #416)。配送は変えない。
- request identity の弱体化。memoryId を無視する方式は採らない。別 memoryId は別 request のままである。
- merge gate の判定規則 (pending を数える規則)。同じ memoryId の誤った依頼の置き換えは `review-verdict-rejection-recovery.md` §4.7 が定める。

## 2. 検査の関数契約

### 2.1 findSplitReviewRequest

入力は `repoRoot` と、これから出す request の `memoryId` / `pr` / `exactHead` である。出力は `{ ok: true }` または `{ ok: false; reason }` である。

1. 探索対象は `reviewInputRoots(repoRoot)` が返す全 root の `.ut-tdd/review/requests/*.json` である。
2. 同じ `pr` かつ同じ `exactHead` の request のうち、`memoryId` が入力と同じものは対象にしない (同じ memoryId の再入力は既存 request の再利用経路であり、拒否しない)。
3. `memoryId` が異なる request について、終端かどうかを custody で判定する。request ファイルから `ReviewCustodyRequest` (`memoryId` / `pr` / `exactHead` / `reviewRevision` / `authorFamily` と任意の `invocationNonce`) を復元し、いずれかの root で `hasTerminalReviewReceipt(root, request)` (`review-verdict-custody.ts`) が真なら「終端」とする。それ以外はすべて「非終端」とする。非終端が 1 件でもあれば `review_request_split:non_terminal_other_memory_for_head:memoryId=<既存>` で拒否する。
4. receipt ファイルの存在だけでは終端としない。`hasTerminalReviewReceipt` は attempt_completed の audit 事象、receipt の digest、supersede / conflict の不在を検証するので、空の receipt (`{}`)、対応する audit 事象の無い孤立 receipt、digest が一致しない receipt は非終端であり、拒否の対象のままである。receipt file が無い root では audit の控え (`review-verdict-rejection-recovery.md` §4.6) で判定する。終端の別 memoryId の request、別 PR、別 HEAD の request は対象にしない。
5. request ファイルが JSON として読めない、JSON のトップレベルがオブジェクトでない、または同じ PR / exactHead の request で `memoryId` が文字列でない、あるいは `ReviewCustodyRequest` を復元できないとき、判定できないので `review_request_split_unreadable:<file>` で fail-close する。理由には、file の場所と直し方 (`review-verdict-rejection-recovery.md` §4.8) を続ける。新しい request の mint、provider 起動、wake は行わない。
6. `reviewInputRoots` が失敗したら (§2.2.3)、例外を伝播せず `review_request_split_roots_failed:<git_timeout:worktree_list | review_input_worktree_enumeration_failed>` で fail-close する。新しい request の mint、provider 起動、wake は行わない。

### 2.2 reviewInputRoots

`reviewInputRoots(repoRoot)` は、同じ Git common dir に属する全 worktree の root を返す。request と receipt は runtime の証跡であり、依頼を受けた worktree と実行する worktree が別でありうるためである。

1. 返す順序は決定的で、重複 (Windows では大文字小文字違い) は 1 件にする。
2. `.git` が無い root (fixture) は渡された root だけを返す (従来の単一 root の挙動)。
3. `git worktree list` が timeout したら `git_timeout:worktree_list`、それ以外の列挙失敗は `review_input_worktree_enumeration_failed` で失敗する。単一 root へ黙って退避しない。
4. `review-merge-gate.ts` が持っていた同名の実装をこのモジュール (`src/feedback/review-input-roots.ts`) へ移し、merge gate と本検査が同じ実装を使う (判定を 2 箇所に書き分けない)。

## 3. 呼び出し位置 (実行前)

拒否は provider の起動と request / receipt の書き込みの前に行う。

1. `ut-tdd claude|codex --execute` の review 委譲 (`src/cli/delegation.ts`) は、`issueReviewRequest` の前に呼ぶ。拒否は reason を stderr へ出し exit 1 で終える。
2. `dispatchLiveReview` (`src/feedback/live-review-projection.ts`) は、`issueRequest` と wake の前に呼び、`{ ok: false, reason }` を返す。
3. canonical の memoryId が一致する呼び出しは拒否せず、既存 request を再利用する。request の件数は変わらない。

## 4. 不変条件

1. 拒否した呼び出し (非終端の別 memoryId、判定不能、root 列挙の失敗) は provider を起動せず、wake せず、request も receipt も増やさない。
2. 同じ memoryId の再入力は拒否されず、request の件数が変わらない。
3. 別 worktree から呼んでも、同じ Git common dir の canonical request を解決して拒否する。
4. merge gate は canonical の PASS receipt だけで merge-ready に到達できる (分裂した 2 件目が存在しないため)。
5. #412 の timestamp-only replay の回帰を維持する。
6. 新しい設定項目・環境変数・差し替え口を足さない。
