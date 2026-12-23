---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_self_review_denial
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-self-review-denial-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-18
issue: 2480
owner: PM
---

> **L6 contract marker**: `buildBlindReviewPacketForReviewer(input) => Outcome<string>`、`reviewMemoryNamespaceDenial(input) => string | undefined`、`resolvePrivateMemoryStore(input) => { ok, store } | { ok: false }` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は UTV4-AC-063 のうち (a) author が自分の review 用に組んだ packet の拒否と、(c) author と reviewer が private memory の保存先 (store) を共有する場合の attestation 拒否を凍結する。oracle は `dev/docs/test-design/harness/L7-unit/L7-self-review-denial-test-design.md` の `CANDIDATE-U-SRDEN-001`〜`025` が固定する。`blind-review-packet.md` (b)(d)(e) の設計は変えない。

# author 自身の review の拒否 (packet と review memory namespace) - 機能設計 (Issue #2480)

## 1. 目的と範囲

受入正本 (`dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の UTV4-AC-063) は、(a) single-provider で author が packet を組むこと、(c) reviewer の session が author と memory namespace を共有することを、どちらも拒否の対象とする。`blind-review-packet.md` §1 は両方を範囲外としたが、受入正本の要求を免除する根拠にはならない (Codex 非著者確認、Issue #2480 コメント)。本書がこの 2 点を引き受ける。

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
- `reviewerAdmissionDenial` (`src/feedback/review-admission-check.ts`) は同 family を `same_family_reviewer_denied` で拒否し、model の下限と tier を検査する。既存 case は `dev/tests/review-request-admission.test.ts` にある。
- `ReviewAttestationRequest.memoryId` (`src/feedback/review-attestation.ts`) は canonical な業務用 memory の識別で、reviewer も `--task-file` と `--review-memory-id` で正当に受け取る。`ReviewAttestation` には reviewer の context を示す欄が無く、author と reviewer の namespace が共有かどうかを判別する証拠が無い。族が違うだけでは共有を否定できない (reviewer が author の session や work memory へ書く経路を、族の違いは閉じない)。
- 実際に読まれる private memory の保存先は、既存の 2 箇所で測れる。Claude は `<home>/.claude/projects/<project-slug>/memory/` で、project-slug の解決は `resolveClaudeProjectDir` (`src/state-db/token-tracker.ts`、実在するディレクトリを大文字小文字無視で照合し、無ければ null) が持つ。Codex は `<home>/.codex/memories` である。どちらも `evaluateProviderMemoryWrite` (`src/runtime/work-guard.ts`) が「provider 標準メモリ」として同じ形で扱っている。`src/memory/project-memory-root.ts` の `projectNamespace` は ut-tdd の業務用 corpus の識別で、provider の private memory とは別物であり、比較の根拠にしない。
- 委譲 (`src/cli/delegation.ts` の `runAdapterPlan`) は reviewer の子 process を `sessionPrefix-<Date.now()>` の session id で起動する。author の runtime の session id は `CLAUDE_CODE_SESSION_ID` として環境に出る。子 process の環境は親の環境を継承する (`adapterExecutionEnv`)。

## 3. 境界: 業務用 memory と private な review context

- **共有してよいもの (業務用 memory)**: `request.memoryId` が指す canonical memory。reviewer は読み取りの入力としてこれを受け取ってよい。比較の対象にせず、共有の有無の判定にも使わない。
- **共有してはいけないもの (private な review context)**: reviewer の判断が行われる実行 context。author が自分の session で書き込む場所と、reviewer が判断を組み立てる場所が同じなら、blind の前提 (author の claim が入らない) が成り立たない。
- 区別のために、author と reviewer がそれぞれ実際に読む private memory の **保存先 (store)** を識別子 (以下 namespace) とする。値は §4.2 の関数が実在の保存先から導いた正規化済みの path 文字列で、新しく作った per-session の label ではない。両側を同じ関数で導くので、同じ保存先なら同じ値になり、比較できる。
- namespace は業務用 memory の識別子ではない。reviewer の namespace が `request.memoryId` と一致するなら、業務用 memory を private な context として流用したことになるので、共有として拒否する。

## 4. 方式

### 4.1 (a) blind 入口の拒否

`buildBlindReviewPacketForReviewer` は `{ packet, authorFamily, provider, model, authorModel? }` を受ける。`provider` と `model` は packet の宛先 reviewer である。

1. `reviewerAdmissionDenial({ authorFamily, provider, model, authorModel })` を **先に** 呼ぶ。拒否の reason があれば `{ ok: false, reasons: [reason] }` を返し、`buildBlindReviewPacket` を呼ばない。packet の本文は生成されず、入力の値は reason に出ない。
2. 拒否が無いときだけ `buildBlindReviewPacket(packet)` の結果を返す。
3. 判定を再実装しない。同 family (`same_family_reviewer_denied`)、model の下限 (`reviewer_model_below_floor`)、tier (`reviewer_tier_below_author`) は `reviewerAdmissionDenial` の結果をそのまま使い、入口と custody の入口で判定が分岐しない。

これで「author が自分の review のために組んだ packet」は、author と同 family の reviewer 宛てでは生成されない。single-provider (反対 family の reviewer が居ない) では宛先が同 family になるので、同じ規則で止まる。

**本番の委譲入口での packet 組み立て (§4.1.1、改訂、未実装)**

§4.1 の入口と `blind-review-packet.md` の builder は、本番の呼び出し元が無い (origin/main で呼び出しは test だけ)。`src/cli/delegation.ts` は blind-review lane でも `--task` / `--task-file` の自由文を出力契約と連結して子 process へ渡すので、(b) は本番で成立していない。次の契約で閉じる。

1. 対象は lane が `blind-review` の委譲すべてである (`claude` / `codex` の両方、dry-run を含む)。他の lane (`reviewer` 等) の task の扱いは変えない。
2. review の識別 (`--review-pr` / `--review-head` / `--review-revision`) が無い blind の委譲は `blind_review_identity_required` で拒否する。
3. 呼び出し元の task は JSON で、鍵は `oraclePaths` (空でない path の配列) だけである。JSON でない task、他の鍵を持つ task は `blind_packet_free_field` で拒否し、reason には鍵の名前だけを出す。
4. oracle の path は `docs/design/`、`docs/test-design/`、`docs/governance/` 配下の `.md` に限り、本文は CLI が **merge-base(`origin/main`, review head)** の版から読む。呼び出し元は本文を指定できない。対象外の path、`..` を含む path、merge-base に無い path、空の配列は `blind_oracle_unavailable` で拒否する。
5. diff は CLI が同じ merge-base から review head までを git で取得する。取得できない場合は `blind_diff_unavailable` で拒否する。exact head は `--review-head` の値である。
6. CLI は 3 項目を `buildBlindReviewPacketForReviewer` へ渡し、戻りの本文を task にする。子 process へ渡すのはこの本文と、CLI 自身が足す review policy の節、再検対象の節 (§4.1.2) と出力契約だけである。呼び出し元の task の文字列は渡さない。
7. 1〜6 の拒否は、review request の発行、attempt の開始、子 process の起動より前に行う。

diff と oracle は呼び出し元から受け取らず CLI が組むので、照合ではなく生成で一致を保証する。

**再検対象を custody から導く (§4.1.2、改訂、未実装)**

同じ `oraclePaths` の packet だけでは、reviewer は前回指摘の未是正と無関係な既存欠陥を区別できず、`operating-rules-review-merge.md` §FLAG 後の限定是正と merge の項 7 を実行できない。再検対象は呼び出し元から受け取らず、CLI が前回の review の記録から導く。

1. 記録: strict の `attempt_completed` の audit event (git common dir の `review-custody.jsonl`。linked worktree で共有し、review worktree を消しても残る) に、任意の欄 `pr` と `blockingFindings` を足す。identity digest と receipt の形は変えない。
2. 導出: 同じ `pr` で、`exactHead` が今回と違う completed (superseded と conflict を除く) のうち、追記順で最後の 1 件を前回とする。前回の `blockingFindings` が 1 件以上なら再検で、それが対象である。前回が無いか、指摘が 0 件なら通常の review とする。
3. 再検では、CLI が packet (3 項目、変更なし) の外に「再検対象」の節を足す。内容は、番号 (`prev-1`、`prev-2`、…) を付けた前回の指摘、前回の head、前回の head から今回の head までの git 差分と、次の指示だけである。前回の verdict、`ATTACK:` 行、review の散文、著者の claim は入れない。
4. 指示: `FINDING[correctness]:` にできるのは、未是正の前回指摘 (本文の先頭を `prev-N:` にする) と、是正差分が起こした回帰 (`regression:`) だけである。新しく見つけた無関係な指摘は `FINDING[preference]:` (non-blocking) で書き、別 Issue へ回す。
5. 検査: 再検の verdict で、どちらの接頭辞も無い、または存在しない番号を指す `FINDING[correctness]:` があれば、`rereview_finding_unscoped` で拒否し、receipt を書かない。`POLICY: VIOLATION` を含む verdict は policy の早期終了なので、この検査の対象外とする。
6. audit が読めない、または前回の head の object が手元に無い場合は `blind_rereview_unavailable` とし、子 process を起動しない。

限界: 欄の追加より前の completed には指摘が無いので、通常の review になる。記録は clone 単位で、別の端末の review は導けない。`regression:` の当否は機械では判定しない。前回の head の後に `origin/main` を merge すると、是正差分に main の変更も入る。同じ文書の項 4 は「前回 verdict を除いて」packet を組むと定めるので、非著者の指摘の列だけは再検対象として渡すことを、実装 PR の後続の docs で同項に書き足す。

既存の呼び出し元:

この契約では自由文の task が拒否される。実装 PR は次を同時に扱う。

- `review live-consume` (`consumeLiveReview`) は、review 依頼 memory の本文を `--task-file` に渡している。改修後は、本文の行頭 `blind-oracle: <path>` の path だけを取り出し、`{"oraclePaths":[...]}` を task にする。本文の他の行は渡さない。該当行が無ければ `blind_oracle_missing` を返し、委譲を起動しない。memory の識別 (`--review-memory-id`) は変えない。依頼を書く側は `blind-oracle:` 行を足す。
- control の review 補助 script (repo 外の `rv.sh`。`--role blind-reviewer --task-file` に PR 本文と追記を渡す) は、実装 PR の merge **より前に**、実行する CLI が本契約を持つかで task の形を切り替える (持つ場合は `oraclePaths` の JSON、持たない場合は従来の自由文)。script は実行する CLI を `origin/main` に追従させるので、切り替えが無いと merge の直後から review が起動しない。
- 観点の指示は blind lane では渡せない。指示つきの review は `--role reviewer` で行い、AC-063 の blind review の証拠には数えない。
- `operating-rules-codex.md` の blind review role の節は `--task "<packet>"` を案内しているので、実装 PR の後続の docs で本契約に合わせる。

自由文を拒否した後も動くもの:

- docs だけの PR: 対応する test oracle は要らない。oracle は文書の path であり、改訂する文書の merge-base の版、上位の設計、または受入正本 `dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` を指定する (上の 4。受入正本は merge-base に常にある)。
- harness-policy の `POLICY:` 判定: 指示は呼び出し元の task ではなく、CLI の `reviewPolicyForCli` (`src/cli/review-policy.ts` の `prepareReviewPolicy`) が merge-base の policy 文書から節として作る (上の 6)。status の投稿条件は変わらない。

限界:

- path の選択は呼び出し元にある。本文は merge-base の版に固定するので claim は混入しないが、弱い oracle を選ぶことは検出しない。
- 変更で新設する設計文書は oracle にできない (diff には入る)。上位の設計か受入正本を oracle に指定する。
- reviewer が worktree の外 (PR 本文など) を自分で読むことは、この入口では止めない。

### 4.2 (c) namespace の導出 (実際の保存先に束ねる)

author と reviewer の namespace は、同じ関数 `resolvePrivateMemoryStore({ family, homeDir, repoRoot, platform? })` で導く。戻りは `{ ok: true, store }` か `{ ok: false }` (解決不能) である。

- `family` が `claude`: `resolveClaudeProjectDir(<homeDir>/.claude/projects, repoRoot)` が実在のディレクトリを返したときだけ、`<その path>/memory` を store とする。null (不在) は解決不能。`resolveClaudeProjectDir` は他の用途では fail-open (null を許す) だが、本関数は null を `{ ok: false }` として扱い、通さない。
- `family` が `codex`: `<homeDir>/.codex/memories` が実在のディレクトリなら store とする。不在は解決不能。
- 上記以外の family、`homeDir` が空、`repoRoot` が空は解決不能。推測しない。
- store は、実在する path を `realpath` で解決してから、`evaluateProviderMemoryWrite` と同じ規則で正規化する (区切りは `/`、末尾の区切りは除く、win32 は大文字小文字を畳む)。symlink や junction で同じ実体を指す別名は、同じ値になる。

author 側の入力は author の実行環境の `homeDir` と `repoRoot`、reviewer 側の入力は、委譲が **reviewer の子 process へ実際に渡す** 環境 (`adapterExecutionEnv` の結果の `HOME` / `USERPROFILE`) と cwd である。呼び出し元が namespace の文字列を手で渡す経路は設けない (`review.reviewerContextNamespace` は廃止)。author と同じ private memory を使う子 process (同じ home、同じ repo) は、導出の結果が author の store と一致するので、family が違っても、別 process でも拒否される。

`ReviewAttestation` に任意の欄 `authorContextNamespace` と `reviewerContextNamespace` を足し、値は上の store とする。どちらも `request` の identity digest には含めない (既存の receipt の digest を変えないため)。解決不能のときは欄を空にし、`authorResolved` / `reviewerResolved` を false にして §4.3 の第 1 の検査へ渡す。

### 4.2.1 解決できる識別子が無い場合 (fail closed)

author か reviewer のどちらかの store が解決不能なら、共有でないことを証明できないので **拒否** する (unresolvable → deny)。「不明なら通す」にはしない。実測では claude と codex の 2 family は §4.2 のとおり解決できる。それ以外の family (将来の provider) は、保存先を測って関数に足すまで、常に解決不能として拒否される。

### 4.3 (c) attestation の拒否

`reviewMemoryNamespaceDenial({ workMemoryId, authorContextNamespace, reviewerContextNamespace, authorResolved, reviewerResolved })` は次の順で判定する。

1. `authorResolved` か `reviewerResolved` が false、または namespace が空なら `review_memory_namespace_unresolvable`。
2. reviewer の namespace が author の namespace と一致するなら `review_memory_namespace_shared`。
3. reviewer の namespace が `workMemoryId` と一致するなら `review_memory_namespace_shared` (§3、業務用 memory の流用)。
4. それ以外は `undefined`。

`projectReviewVerdict` は strict custody (`rv1-` の revision) で、同 family の拒否 (`same_family_reviewer_denied`) の **直後**、verdict file を読む前に `reviewMemoryNamespaceDenial` を呼び、reason があれば `rejectedVerdict` で拒否する。receipt は書かれない。strict の custody では namespace の欄が無い attestation も第 1 の検査 (解決不能) で拒否される。`requireContextNamespace` の旗は設けない。既存の strict fixture (`dev/tests/review-attestation.test.ts`) は、解決できる namespace を持つ形へ更新する (別 PR の実装で行う)。

族の違いは第 1 の関門で、namespace は第 2 の関門である。両方を通ったときだけ receipt になる。

### 4.4 (b) の追加の負例

`buildBlindReviewPacket` は余分な鍵を既に拒否する (`blind-review-packet.md` §4.1)。自己評価を表す鍵 (`selfAssessment`、`confidence`、`summary`、`testsPass`) を持つ入力も、同じ `blind_packet_free_field` で拒否され、鍵の名前だけが reason に出て、値は出ないことを負例で固定する。挙動の変更は無い。

### 4.5 既知の限界 (解かない)

- 検査できるのは、導出された保存先の一致である。reviewer が環境や設定を使わずに、author の保存先を直接 path で読むことは、識別子の比較では検出できない。それは read-only role の契約 (`isReadOnlyDelegationRole`) と tree の改変検査が受け持つ。
- family が違えば、既定の保存先 (`.claude` と `.codex`) の path は異なる。族の違う reviewer が author と同じ保存先を共有するのは、reviewer の子 process に author の home を渡すなど、保存先の解決が重なる構成だけである。この構成は §4.2 の導出が一致として検出する。
- 保存先の解決は実在するディレクトリに依存する。不在は fail closed で拒否なので、保存先がまだ作られていない新規環境の reviewer は、先に保存先を作るまで拒否される (安全側の割り切り)。

## 5. 不変条件

1. blind の packet は、`reviewerAdmissionDenial` が拒否する宛先に対して生成されない。
2. 族が違っても、author と reviewer の保存先 (導出した namespace) が一致するなら attestation は成立しない。どちらかが解決不能でも成立しない。
   namespace は両側とも実在の保存先から導出し、手入力の文字列では成立しない。
3. 業務用 memory の識別子は reviewer の private な context の識別子にならない。
4. namespace の欄は identity digest に入らず、既存の receipt の digest と reason を変えない。
5. 新しいアカウント、署名鍵、設定項目、CLI の option を足さない。
6. blind の子 process が受ける本文に、呼び出し元の自由文は入らない (§4.1.1)。

## 6. 単体契約 (unit contract)

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `buildBlindReviewPacketForReviewer` | packet の入力、author の family、宛先の provider と model | 拒否のとき ok=false で packet 本文を持たない。許可のとき `buildBlindReviewPacket` と同じ結果 | 判定は `reviewerAdmissionDenial` の結果と一致する。拒否のとき `buildBlindReviewPacket` を呼ばない |
| `resolvePrivateMemoryStore` | family、home、repoRoot | 実在する保存先の正規化 path か、解決不能 | 同じ実体は同じ値。不在・未対応 family は解決不能 |
| blind lane の委譲入口 (§4.1.1) | lane が blind-review | 許可のとき task は CLI が組んだ packet。拒否のとき request・attempt・子 process が無い | 呼び出し元の文字列は子 process へ渡らない。値を reason に含めない |
| `reviewMemoryNamespaceDenial` | 業務用 memory の識別子、2 つの namespace と解決の可否 | §4.3 の順で reason か undefined | 純粋関数。値を reason に含めない。解決不能は拒否 |
| `projectReviewVerdict` (strict) | attestation に namespace | 共有・解決不能なら拒否、receipt なし | 同 family の拒否が先 |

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
| CANDIDATE-U-SRDEN-014 | 正本: L7 |
| CANDIDATE-U-SRDEN-015 | 正本: L7 |
| CANDIDATE-U-SRDEN-016 | 正本: L7 |
| CANDIDATE-U-SRDEN-017 | 正本: L7 |
| CANDIDATE-U-SRDEN-018 | 正本: L7 |
| CANDIDATE-U-SRDEN-019 | 正本: L7 |
| CANDIDATE-U-SRDEN-020 | 正本: L7 |
| CANDIDATE-U-SRDEN-021 | 正本: L7 |
| CANDIDATE-U-SRDEN-022 | 正本: L7 |
| CANDIDATE-U-SRDEN-023 | 正本: L7 |
| CANDIDATE-U-SRDEN-024 | 正本: L7 |
| CANDIDATE-U-SRDEN-025 | 正本: L7 |

## 7. 実装順序 (別 PR)

1. L7 oracle の Red (`CANDIDATE-U-SRDEN-*` を引用する test)。
2. `src/feedback/blind-review-packet.ts` の入口、`src/feedback/review-context-namespace.ts` (新規。`resolvePrivateMemoryStore` と `reviewMemoryNamespaceDenial`)、`review-attestation.ts` の任意の欄と検査、`src/cli/delegation.ts` の配線。
