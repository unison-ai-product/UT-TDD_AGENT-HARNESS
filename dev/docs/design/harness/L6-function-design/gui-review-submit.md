---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_gui_review_submit
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-gui-review-submit-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-24
issue: 907
owner: PM
---

> **L6 contract marker**: `resolveReviewerSession(input) => ReviewerSessionResult`、`prepareReviewSubmission(input) => ReviewSubmissionPreparation`、`submitReviewVerdict(input) => ReviewVerdictProjectionResult` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は、既に開いている GUI セッションが自分の判定を 1 回の審査で custody へ提出する入口を定める。oracle は `dev/docs/test-design/harness/L7-unit/L7-gui-review-submit-test-design.md` の `CANDIDATE-U-GUIRV-001`〜`018` が固定する。

# GUI セッションの判定の提出 - 機能設計 (Issue #907)

## 1. 目的と範囲

GUI セッション (Claude の VS Code session、Codex の GUI root lane) が PR を審査しても、判定は PR コメントにしか残らず、`ut-tdd pr merge` は `no_request_for_current_head` などで拒否する。合流には、別の CLI プロセスで同じ head をもう一度審査する必要がある (#907、Pack #48)。本書は、開いている GUI セッションが自分の判定を提出し、request・verdict・receipt が 1 回の審査で揃う入口を 1 つ足す。

足すのは入口だけである。request / verdict / receipt の形、custody の audit、merge gate の判定、family の分離の規則は変えない。新しい台帳、schema、必須の宣言、人の操作は足さない。

範囲外:

- reviewer と author の順位の比較。PO の指示 (2026-12-24、#437) で撤去が決まっており、本書の経路は比較に依存しない。request の `authorModel` は identity の一部としてそのまま運ぶだけである。
- request の `authorFamily` と実際の commit の著者の照合 (#437、#1231)。
- receipt を clone の間で共有すること (#907 の 2026-10-08 の追記)。custody は従来どおり同じ Git common dir の中で有効である。
- 委譲 CLI と `review live-consume` の経路。どちらも残し、挙動を変えない。

## 2. 現状 (00855658b で実測)

- custody へ verdict を入れる `projectReviewVerdict` の本番の呼び出し元は `src/cli/review-delegation-projection.ts` だけで、子 process の終了後に呼ばれる。`review live-consume` も委譲 CLI を `--execute` で起動する。既存の command だけで、GUI セッション自身の判定を custody へ入れる手順は無い。
- `review live-dispatch` は canonical request を保存してから wake を発行する。Claude 著の PR (reviewer は Codex) では wake の配線が無く、request を保存した後に必ず `codex_review_wake_unavailable` で exit 1 になる。
- merge gate (`evaluateMergeGate`) は全 worktree の request と receipt を読み、判定を誰が実行したか (GUI か子 process か) は区別しない。receipt が custody に入れば、gate の変更は要らない。
- 実行中のセッションを示す値は次のとおり実測した。Claude Code は shell に `CLAUDECODE=1` と `CLAUDE_CODE_SESSION_ID` を渡し、`~/.claude/projects/<slug>/<id>.jsonl` に各応答の model を残す。Codex は shell に `CODEX_THREAD_ID` を渡し、`~/.codex/sessions/**/rollout-*-<id>.jsonl` に `turn_context` の model を残す。Claude の中から起動した Codex には両方の値が渡る。
- memory の producer と target、`.ut-tdd/logs/session/` は family の根拠にできない。wake の producer は固定値 `codex` と `UT_TDD_SESSION_ID` (無ければ `cli:unknown-session`) で作られ、session log には provider の欄が無い。

## 3. 方式

### 3.1 command

`ut-tdd review submit --pr <n> --head <sha> [--request <digest>] [--verdict-file <path>] [--json]`

- `--verdict-file` が無いときは、審査の出力契約 (`reviewOutputContract` と、対象 PR なら policy の節) と、次に打つ command を表示する。何も書かない。
- `--verdict-file` があるときは、その file の判定を custody へ入れる。
- どちらも §3.2 の準備を先に行い、拒否なら理由を stderr へ出して exit 1 で終える。reviewer の process は起動しない。

- `--request` は、依頼の digest の先頭 (8 桁以上) で依頼を 1 つ指定する。候補が複数のときの選択に使う。
- 表示する次の command には、§3.2 で決めた依頼の digest を `--request` で必ず付ける。同じ command の再送が、別の未終端の依頼へ届かないようにするためである。
- command や候補の一覧が自動で示す `--request` の値は、digest の 64 桁をそのまま使う。先頭が同じ別の依頼があると、短い値での再送はその未終端の依頼を選ぶ。手入力の短い指定は受け付ける。

family、model、session の指定は option に置かない。手入力の宣言を根拠にしないためである。

### 3.2 準備 (`prepareReviewSubmission`)

次の順で判定し、最初の拒否を返す。どの拒否でも attempt・verdict・receipt を書かない。

1. **request の収集**: `reviewInputRoots` の全 root から、`pr` と `exactHead` が一致する strict な request を集め、終端 (`hasTerminalReviewReceipt`) とそれ以外に分ける。読めない request file があれば `review_request_unreadable` (読み飛ばさない)。
2. **審査者の特定**: §3.3。
3. **request の決定**: 終端でない request のうち、著者が審査者と別 family のものを候補とする。著者 family を誤った依頼が残っていても、正しい依頼の審査を止めない。
   - 候補が 1 種類なら、それを使う。以後の custody の読み書きは、request が保存されている root で行う。
   - 2 種類以上なら `review_request_ambiguous` とし、候補ごとに `--request` の値、著者 family、著者 model、memoryId、依頼の時刻を表示する。どれが正しいかは推測しない。
   - 候補が無く、別 family の著者の依頼が終端なら `review_receipt_already_exists`。同じ family の著者の依頼しか無ければ `same_family_reviewer_denied`。依頼が無ければ `review_request_not_found`。
   - `--request` があれば、終端でない全ての request から digest の先頭で選ぶ。選んだ依頼が同じ family の著者なら、入場の検査で拒否する。終端でない request に無く、終端の request にあれば `review_receipt_already_exists`、どちらにも無ければ `review_request_not_found` とする。ほかに未終端の request が残っていても変わらない。
   - 最後に、既存の `validateLiveReviewSubject` で PR の現在の head が `--head` と一致することを確かめる。不一致は `pull_request_head_mismatch`。
4. **入場**: 既存の `reviewerAdmissionDenial` (同 family の拒否と model の下限)。`authorModel` は渡さない (順位を比較しない)。
5. **private memory の分離**: 既存の `resolveReviewContextNamespaces` と `strictReviewerDenial`。command を実行した checkout の root から導く。

### 3.3 審査者の特定 (`resolveReviewerSession`)

1. `CLAUDECODE=1` なら Claude、`CODEX_THREAD_ID` があれば Codex のセッションとみなす。両方なら `reviewer_session_ambiguous`、どちらも無ければ `reviewer_session_unresolved`。委譲で起動された子 process は両方を持ちうるが、そちらは従来の verdict file の経路を使う。
2. その id を file 名に持つ session 記録を、該当する provider の保存先から 1 件だけ引く。無い、読めない、複数ある場合は `reviewer_session_record_missing`。
3. model は記録の最後の値を採る。Claude は sidechain でない assistant 応答の `message.model` (`<synthetic>` を除く)、Codex は `turn_context` の `model`。無ければ `reviewer_session_model_missing`。この値は提出の時点の観測で、本文を生成した model の証明ではない (§5)。

### 3.4 提出 (`submitReviewVerdict`)

1. 判定の本文を `extractRoleVerdict` で検査する。不正なら attempt を始めずに、その理由で拒否する。policy の対象 PR では `extractPolicyJudgement` も同じ位置で検査する。書式の誤りで終端の receipt や失敗の attempt を作らないためである。
2. `beginReviewAttempt` を呼ぶ。
3. attempt の `verdict.txt` へ、CLI が作った custody envelope、空行、本文の順に書く。envelope を審査者に転記させない (#386 の nonce の欠落の再発防止)。
4. `projectReviewVerdict` を呼ぶ。receipt の書き込み、audit、競合の判定は既存の実装に任せる。
5. 対象 PR なら `finalizeReviewPolicy` で status を投稿し、既存の `publishReceipt` で HARNESS メモリと PR コメントへ写す。写しの失敗は receipt を取り消さない。`derived_verdict_publish_failed` を警告として stderr に出し、exit 0 とする。

審査の規則は `live-consume` と同じ `blind-reviewer` のものを使う (反証 `ATTACK:` が無い PASS は PASS-WEAK になる)。検査の強さを、経路によって変えない。

### 3.5 依頼側の表示

`review live-dispatch` は、理由が `codex_review_wake_unavailable` で request が保存済みのときだけ、exit 0 とし、request を保存したこと、wake は無いこと、Codex のセッションで打つ `review submit` を表示する (依頼の digest の 64 桁を `--request` で付ける)。JSON は `ok: false` と理由をそのまま残し、`next` を足す。`published` とは表示しない。他の失敗は exit 1 のままである。

Claude 宛ての review の wake の本文に、判定の提出に使う command を 1 行で示す。

Claude 宛ての wake の失敗 (通知の置き場に書けないなど) も、request は保存済みである。残った request は `review submit` か `live-consume` で審査して閉じられるので、書き込みの前には断らない。結果は exit 1 と失敗の理由のままとし、提出の command を stderr と JSON の `next` に示す。stdout の文は変えない。

## 4. 不変条件

1. 1 回の提出で reviewer の process を起動しない。
2. 同じ request に receipt は 1 件だけである。digest の 64 桁を `--request` に付けた再送は `review_receipt_already_exists` で、receipt と request の bytes を変えない。`--request` を省くと §3.2 の候補の規則で依頼を選び直すので、審査できる別の未終端の依頼があれば、その依頼への提出になる。
3. 同じ family、古い head、依頼の無い判定は、custody に何も書かずに拒否される。
4. 審査者の family と model は session 記録から導き、手入力を受け付けない。
5. 委譲 CLI と `live-consume` の挙動は変わらない。

## 5. 保証しないこと

- **環境変数の偽装**: 同じ OS user は、環境変数を差し替えて相手 family の実在する session id を名乗れる。これは `--review-author-family` などの既存の経路と同じ信頼の水準で、本書は強めも弱めもしない。session 記録に request digest があることを必須にする案は採らない。偽装できる者は digest も書き込めるので、強さが上がらない。
- **コメントの転記**: receipt の無いコメントを gate が読むことは無く、著者の family が転記しても同 family として拒否される。ただし、審査者のセッション自身が、審査せずに別の文章を写して提出することは、機械では見分けられない。
- **本文を生成した model**: `--verdict-file` の本文と、§3.3 で session 記録から採る最新の model は、別の入力である。最新の model は提出の時点の観測であり、その model が本文を生成したことまでは証明しない。審査の後に model を変えた場合は、変えた後の model で同じ head を確認し直し、その結果を判定の本文にしてから提出する。この手順は運用の規則で、機械では検査しない。
- **subagent**: Claude の subagent は親と同じ session id を持つので、親の model として記録される。subagent が closing の権限を持たないこと (`.claude/CLAUDE.md` §Subagent Guard) は、運用の規則のままである。
- **blind の前提**: GUI セッションは、それまでの会話で著者の説明を読んでいることがある。receipt からは、新しい process での blind な審査と区別できない。PO の条件 (別の family が見ること) は満たすが、文脈の遮断は保証しない。

## 6. 単体契約 (unit contract)

### DbC

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `resolveReviewerSession` | 環境変数と home | provider、session id、model を返すか、§3.3 の理由で拒否する | 読み取りだけ。値を推測しない |
| `prepareReviewSubmission` | PR 番号、head、審査者のセッション | 未終端の request 1 件と審査者を返すか、最初の拒否を返す | custody に書かない |
| `submitReviewVerdict` | 準備の結果と判定の本文 | receipt 1 件、または理由 | envelope は CLI が作る。書式の誤りは attempt を消費しない |

### oracle (L7 pair で固定する)

| ID | 検査 |
|---|---|
| CANDIDATE-U-GUIRV-001〜018 | 正本: L7 |

## 7. 導入先の手順 (Pack #48) と前提

依頼 (`review live-dispatch`)、契約の表示 (`review submit`)、提出 (`review submit --verdict-file`)、合流 (`pr merge`) の 4 つで完結する。次の 3 つがそろって成り立つ。

- **著者 model を求めない**: `live-dispatch` が委譲の記録から著者 model を導くと、GUI で直接書いた PR は `review_author_model_record_missing` で依頼を出せない。順位の比較の撤去 (#2480) が、この導出を外す。本書は著者 model を申告させる代わりの経路を足さない。
- **誤った依頼の置き換え**: 著者 family を誤った依頼は、同じ `memoryId` で後から出した正しい依頼の PASS が置き換える (`review-verdict-rejection-recovery.md` §4.7)。§3.2 は正しい依頼へ判定を届けるだけで、置き換えの条件は変えない。`memoryId` を変えて出し直した依頼は、同書のとおり置き換えの対象にならない。
- **保存先の名前**: Claude Code は path の英数字以外の文字をすべて `-` にした directory を使う (2026-12-24 に、実在する 1,185 件に例外が無いことを確かめた)。`claudeProjectSlug` は区切り文字だけを置き換えていたので、名前に `_` や `.` を持つ repo で保存先を引けず、`review_memory_namespace_unresolvable` になる。置き換えの規則を実物に合わせる。

保存先そのもの (`~/.claude/projects/<slug>/memory`、`~/.codex/memories`) が無い環境では、`self-review-denial.md` §4.3 のとおり拒否される。本書はこの規則を変えない。
