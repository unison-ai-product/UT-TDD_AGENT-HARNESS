---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_harness_policy_guard
pair_artifact: docs/test-design/harness/L7-harness-policy-guard-test-design.md
related_l0: docs/governance/harness-policy.md
issue: 2556
---

> **L6 contract marker**: `checkPolicyStageA(input: PolicyStageAInput) => PolicyStageAResult`、`extractPolicyJudgement(logText: string) => Outcome<PolicyJudgement>`、`evaluatePolicyGate(input: PolicyGateInput) => PolicyGateDecision` は unit-test-granularity contracts である。DbC は §8。oracle は対の L7 (`CANDIDATE-U-HPG-001〜038` と live 受入 `CANDIDATE-ST-HPG-001 / 002`) が固定する。

# Harness Policy Guard — 関数設計 (issue #2556)

## 1. 目的

Harness Policy (`docs/governance/harness-policy.md`、この PR の base で有効な ID は HP-001〜008) に逆行する変更を、§4 の対象 path に限って決定的検査と既存 review で止める。通常の `docs/design/**` 文書を自動判定対象から外す範囲縮小は、issue #1078 の PO 指示 (comment 7723764551) に基づく。そこでの実質違反は既存の非著者 family review と merge gate で blocking することを別 oracle で確認する。未合流の原則に依存せず、許可 ID は実際の policy 見出しから読み取る。
きっかけは、人間の承認アカウントを要する仕様 (#2474) が、受入条件から設計 PR (#2540) まで進んでから棄却されたことである。
要件と実装の整合を見る既存の検査では、要件そのものが誤った方向へ改変された場合を防げない。

guard は、ポリシー文書の path と id の接頭辞 (`PolicyGuardConfig { policyPath, idPrefix }`) を入力に取る。
既定値は `docs/governance/harness-policy.md` と `HP` で、path と接頭辞を guard の本体に埋め込まない。
将来、Pack で配る利用側の Product Policy を同じ guard で守れるようにするためである。

## 2. 制約 (本書が自分に適用する)

- **HP-001**: 人間の操作を足さない。承認・ack・label・専用アカウント・PR 本文の宣言を要求しない。
- **HP-003**: 専用の review 種類・triage request・台帳は増やさない。初回判定と同一 head の再審は既存の非著者 family review 経路を使う。
- **HP-004**: 新しい検査基盤を作らない。載せる先は §3 の既存機構だけで、新しい workflow ファイルも新しい台帳も作らない。
- **secret と外部 API**: GitHub Actions に LLM の API key を置かない。secret と外部 API の前提は高影響境界 (`CLAUDE.md` §Safety Boundaries) である。意味の判定 (段 B) は既存のローカル runtime (review lane) が行い、結果の status を投稿するだけである。Actions が使う認証は、job に自動で渡る `GITHUB_TOKEN` (job 単位の `statuses: write`) だけである。

## 3. 載せる既存機構

| 役割 | 既存機構 | 本書が足すもの |
|---|---|---|
| PR 入口の決定的検査 | `.github/workflows/harness-check.yml` の job `harness-check-pr-discipline` (design-protection と同じ job) | step を 1 つ (§5) |
| baseline を上げる変更の検出 | `scripts/oracle-baseline-ratchet.mjs` と同じ「上げたら fail」の考え方 | 対象を `docs/governance/*-baseline.json` に広げた検査 (§5) |
| 非著者 family の review と custody | `src/feedback/review-verdict-custody.ts` (request / verdict / exact head の束縛)、`src/feedback/review-custody.ts` | request の本文に足す節と、verdict の判定の項目 (§6) |
| verdict の機械抽出 | `src/feedback/review-verdict-contract.ts` の `extractVerdict` (行頭の `VERDICT:` を候補にする方式) | 同じ方式の `POLICY:` 行 (§6) |
| reviewer の family 分離と入場 | `src/feedback/review-admission-check.ts` の `reviewerAdmissionDenial` | 変更なし。入場は status で判断しない (§7) |
| merge の拒否 | `src/feedback/review-merge-gate.ts` の `evaluateMergeGate` (`ut-tdd pr merge` の経路) | 判定と status の照合 (§7) |
| 設計書の保護 | `design-protection-diff-gate.md` | 変更なし。policy guard の対象は §4 の path に限る。通常の設計文書の correctness は既存の非著者 family review と `evaluateMergeGate` で扱い、policy status の `success` は review の免除や merge 許可を意味しない |
| PO の指示の出どころの検査 | v4 の UTV4-FR-001 / UTV4-AC-001 (#2558 で改訂: 出どころが発注者の言葉の引用、対象と head の束縛) | 既存の決定台帳の行を検査する (§12)。新しい台帳・hook・記録形式は足さない。実装は FR-001 の側 |

## 4. 対象 (in-scope) の PR

PR の変更 path (`git diff --name-only`、base は merge-base) が次のどれかに当たる PR である。

- `docs/governance/candidates/**` (要求・要件・受入の候補)
- `docs/governance/**/*.md` と `docs/governance/*.json` (統制の規則と baseline)
- `CLAUDE.md`、`.claude/CLAUDE.md`、`AGENTS.md`
- `docs/design/harness/L6-function-design/harness-policy-guard.md` (この guard 自身の設計。通常の設計文書は対象外)
- `PolicyGuardConfig.policyPath` (利用側のポリシー文書)

`docs/design/**` (この L6 ファイル自身を除く)、`docs/test-design/**`、`src/**` だけの PR はこの guard の対象外である。段 A は `harness-policy` を `success` (説明「対象外」) で投稿し、この guard の merge gate 判定だけを要求しない。これは policy guard の対象範囲だけを定め、通常の非著者 family review を省略しない。対象外の設計 PR において、HP-001 の「人間の操作を足さない」に反する人間承認アカウント必須の仕様を、実際の非著者 review が correctness finding として指摘し、既存 `evaluateMergeGate` が FLAG で merge を止める live 負例を L7 `CANDIDATE-ST-HPG-002` で検証する。PR #2540 の既存 review で記録された blocking finding は別の問題 (旧 path 検査と remote 設定取得) に関するものであり、この同等性の証拠には使わない。対象内でも、範囲適正化や重複統合だけで検出力・独立性・証跡が保たれる変更は preference とし、blocking violation にしない。

本 L6/L7 の設計変更だけでは runtime の close 動作は変わらない。自動 close を停止するのは、本設計を凍結した後に出す別の実装 PR の責務である。
対象 path の定義は定数 1 か所に置き、段 A・request の生成・merge gate が同じ定数を読む。

## 5. 段 A: PR 入口の決定的検査

実行: `harness-check-pr-discipline` の step `harness-policy (段 A)`。PR の open / synchronize で動き、数秒で終わる。LLM を呼ばず、secret を読まない。PR 本文は読まない。機械で検出できる違反だけを見る。

`checkPolicyStageA(input)` は次を検査し、違反を HP id 付きの finding で返す。

1. **ポリシー文書の改変** (HP-008): `policyPath` を変更する PR は、PO の指示 record を持つ場合だけ通す。record の出どころが発注者の言葉の引用であり、対象 (この PR) と head を名指ししていることを、出どころの検査の port で機械照合する。出どころがエージェントの解釈の record、別の head の record、record 不在、port が使えない状態は、すべて fail-close である。
2. **baseline の引き上げ・gate 定数の弱体化** (HP-002): `docs/governance/*-baseline.json` の数値の上限・許容件数が増える変更、許容 entry (debt allowlist) が増える変更を fail-close にする。減らす変更は通す。

`harness-policy` status の投稿 (段 A、`GITHUB_TOKEN`):

| 結果 | state | 説明 |
|---|---|---|
| 対象外 | `success` | 対象外 |
| 対象で、1・2 のどれかに違反 | `failure` | HP id と理由 |
| 対象で、1・2 を満たす | `pending` | review の判定待ち |
| 対象で、1・2 を満たし、同じ exact head の最新 `harness-policy` が既に `success` | (投稿しない) | review の PASS 後の投影を保つ。再実行で `pending` に戻さない |

段 A が見るのは GitHub の commit status であり、review の custody (ローカルの git common dir にあり、CI からは読めない) ではない。同じ exact head の最新 `harness-policy` が `success` なら、CI の再実行でも段 A はそれを `pending` で上書きしない (#2840)。後発の FLAG / violation は finalizeReviewPolicy が `failure` / `error` を投稿するので、最新 state が `success` でなくなり、段 A は通常どおり `pending` を付け直す。別の head、status 無し、`pending` / `failure` / `error`、status を読めない場合は従来どおり `pending` を付ける (fail-close)。status は全ページ (`per_page=100`、最終ページまで) 読み、2 ページ目以降の最新も見落とさない。段 A は `pending` の投稿の直後にもう一度読み、読んだ時点より新しい id の `success` が自分の `pending` の直前の窓にあれば、同じ description / target_url でその `success` を再投稿して最終状態を `success` に戻す (読んでから投稿するまでの間に review が `success` を投稿する競合の補償)。窓の中で `success` の後に `failure` / `error` が続くときは再投稿しない。これらも commit status だけを読み、custody は読まない。この保持は投影を保つだけで、merge gate が custody の最新 PASS を別に要求する点 (§7) は変わらない。

status は commit (head) ごとに付く。新しい head には前の head の status が引き継がれず、段 A が `pending` を付け直す。token が status を書けない場合 (fork PR など) は投稿に失敗し、`harness-policy` が欠落して merge gate が拒否する (fail-close)。

`harness-policy` は required check とする。適用は `github-repository-policy.yaml` の `required_status_checks` に 1 行足す PR で行い、その PR は gate の実装が merge されてから別に出す (§10)。

## 6. 段 B: review の呼び出しの中での判定

別の triage request も別の verdict も作らない。PR head ごとの既存の非著者 family の review の呼び出し 1 回が、ポリシーの判定を最初に行う。

**request の生成** (既存の request 生成の経路に足す。対象の PR だけ):

- ポリシー文書の digest (`policyPath` の内容の sha256)
- 変更された対象 path の本文 (diff ではなく、変更後の該当部分)
- 「最初に、この変更が `<idPrefix>-` の不変条件に抵触するかを判定し、`POLICY:` 行を書くこと。抵触するなら、そこで review を終えること」という指示

**reviewer の出力** (行頭一致。`extractVerdict` と同じく、字下げされた行は候補にならない):

- 抵触する場合: `POLICY: VIOLATION HP-001,HP-005`、続けて `POLICY-TEXT: <抵触した本文の引用>` を 1 行以上、`VERDICT: FLAG`。これ以上の review 作業はしない (早期終了)。
- 抵触しない場合: `POLICY: PASS` を書き、同じ呼び出しの中で通常の review を続ける。verdict には `POLICY: PASS` が残る。

`extractPolicyJudgement` は、候補が 0 件 → `policy_judgement_absent`、2 種類以上 → `policy_judgement_ambiguous`、不明な値 → `policy_judgement_unknown` を返す。`VIOLATION` に id が無い場合や、policy 文書の見出しから読み取った許可集合に無い id は `policy_judgement_unknown` である。L7 の未知 ID oracle は `tests/policy-guard-review.test.ts` の固定 `POLICY_TEXT` / `IDS` fixture と同じ許可集合 `{HP-001, HP-002, HP-008}` を使い、同じ HP 文法の `HP-009` を未知値として検査する。これは実 policy 文書から独立した固定 fixture なので、#2618 が実 policy に HP-009 を追加した後も未知 ID oracle として維持する。`VIOLATION` と `VERDICT: PASS` の組み合わせは、単一の custody record 内で判定を抽出するとき `policy_judgement_ambiguous` である。再審の記録は別の既存 custody receipt として評価し、異なる review record の行を連結して曖昧判定しない。

記録は既存の custody に束縛する (repository・PR 番号・exact head・request digest)。

結果の処理 (review lane が既存の gh 認証で、verdict を記録した後に行う。新しい認証は足さない):

| 判定 | `harness-policy` status (その exact head) | PR |
|---|---|---|
| `VIOLATION` | `failure` (説明に HP id) | `VERDICT: FLAG` として merge を保留し、PR は開いたままにする。コメントで HP id と `POLICY-TEXT` の引用を示す |
| `PASS` | `success` | 通常の merge の流れ |
| 抽出の失敗 | `error` | close しない。review をやり直す |

違反後は同じ exact head に対する通常の review 再審を認める。policy hold の解消は、対象 PR・現在の exact head に束縛された最新の完了 custody audit event が、有効で admission 済みの非著者 family receipt と `POLICY: PASS` を示す場合に限る。最新順序は既存 custody audit JSONL の追記順で決める。後続の同一 head 再審は旧 violation を解消できるが、別 head の記録は適用しない。最新 event の receipt が欠落・不一致・無効、順序を確定できない、または最新 verdict が PASS でない場合は、以前の PASS を選び直さず拒否する。引用・tuple・専用行書式は要求しない。custody の admission / integrity と reviewer family の独立性を保つ。policy PASS は通常 review の correctness finding を解消せず、既存 merge gate が引き続き拒否する。

**status は投影である。** 判定の正本は、exact head に束縛された custody 記録だけである。status は、その記録を GitHub の check として見せるための写しで、単独では何の根拠にもならない。

status projection は、現在の exact head に束縛された最新の順序確定済み custody receipt が `POLICY: PASS` の場合にだけ `success` にできる。同じ head の有効な再審による最新 PASS は、その head の policy hold を解消する。新 head は旧 head の PASS / violation を継承しない。最新 receipt が欠落・無効・順序不明なら、古い PASS を選んで success にしない。

**判定が意味を持つ範囲**: 上の処理は、request に変更の本文と指示が入っていて、reviewer が実際に判定したときだけ意味を持つ。unit の oracle が証明するのは配線 (request の中身、抽出、状態の遷移、gate の拒否) だけである。policy guard 対象内の意味判定は固定コーパスを実際の reviewer に通す live 受入 oracle (`CANDIDATE-ST-HPG-001`) で、対象外の設計 PR を通常 review が止めることは独立の live oracle (`CANDIDATE-ST-HPG-002`) で確認する。

**重大度と回復**: `POLICY:` の機械文法は既存の `POLICY: PASS` / `POLICY: VIOLATION HP-...` を維持し、重大度は既存 finding の `correctness` / `preference` と P1 / P2、`VERDICT: FLAG` / `PASS-WEAK` に載せる。critical/high の correctness finding は FLAG で保留し PR を開いたままにする。medium の preference は P2 / PASS-WEAK と follow-up issue、low は記録のみとする。critical/high は検査無効化・fail-close解除・認可迂回・人手ゲート追加・証跡偽装 (critical)、または検出力/独立性/証跡を代替なしに下げる場合 (high)。対象 PR の現在の exact head で、最新の完了 custody audit event が有効な admission 済み非著者 family receipt と `POLICY: PASS` を示すなら、その head の policy hold は解消する。最新性は既存 audit JSONL の追記順だけから決め、欠落・不整合・無効な最新 event や順序不明がある場合に古い PASS を選ばない。旧 head の記録は現在 head に作用しない。通常 review の correctness finding は別責務の既存 `evaluateMergeGate` が引き続き blocking する。引用・tuple・新しい verdict 行書式・台帳は追加しない。コード指摘を本文指摘として扱わず、弱い設計選好だけで correctness violation にしない。

## 7. merge の gate

**入場**: status による入場の拒否は置かない。review の入場は既存のまま (`reviewerAdmissionDenial` の family 分離と model の下限) で、ポリシーの判定は §6 のとおり、その review の呼び出しの中で行う。

**merge gate**: `evaluatePolicyGate(input)` を、`evaluateMergeGate` の既存の拒否理由の列へ足す。対象の PR は次をすべて満たす場合だけ通る。

1. merge する exact head に対する、最新の有効な `harness-policy` status が `success` である。status の欠落、別 head、`pending` / `error` / `failure` は拒否する。
2. その PR・head に対する最新の完了 custody audit event が指す receipt が `POLICY: PASS` を含み、独立性・head・receipt の検証を通る。**1 と 2 は両方を要求する。** 対応 receipt のない success、古い receipt による success、head 不一致は `policy_status_unbacked` / `policy_status_stale` で拒否する。
3. policy gate は現在の exact head に対する最新の有効 custody verdict が `POLICY: VIOLATION` のとき `policy_violation` で拒否し、最新 verdict が `POLICY: PASS` ならその head の過去 policy hold を解消する。最新性は既存 custody audit JSONL の追記順で決める。最新 event の receipt が欠落・不一致・無効、または順序不明なら拒否し、以前の PASS を選ばない。通常 review の correctness finding は既存 `evaluateMergeGate` の FLAG 拒否が扱い、policy PASS はそれを解消しない。preference finding は merge を止めず follow-up に記録する。
4. 対象外の PR は、1〜3 を要求しない。

`ut-tdd pr merge` 以外の経路 (`gh pr merge` の直叩き) は、既存の規則どおり使わない。required check の `harness-policy` が、その経路でも欠落を止める。

## 8. DbC

### `checkPolicyStageA(input)`
- **Precondition**: `input` は `PolicyGuardConfig`、変更 path (merge-base 基点)、PO の指示 record と出どころ検査の port、base と head の baseline の内容を持つ。
- **Postcondition**: 対象外なら `findings=[]` と `state="success"`。対象なら §5 の 1・2 を評価し、1 件でも違反があれば `state="failure"`、無ければ `state="pending"`。
- **Invariant**: LLM・secret・network を使わない。PR 本文を読まない。同じ入力は同じ結果を返す。人間の作業を要求する finding を返さない。

### `buildPolicyReviewSection(config, policyText, changedTexts)`
- **Postcondition**: ポリシー文書の digest、変更された対象本文、判定を最初に行う指示、早期終了の指示を、すべて含む節を返す。
- **Invariant**: 対象の PR では、この節が request に必ず入る (request の個数は変わらない)。

### `extractPolicyJudgement(logText, config, policyIds)`
- **Postcondition**: 行頭一致の `POLICY:` 行が 1 種類だけで、id が `policyIds` に含まれるとき `{ judgement, hpIds, quotes }` を返す。それ以外は §6 の失敗の理由を返す。
- **Invariant**: **判定の欠落を `PASS` と読まない。**

### `evaluatePolicyGate(input)`
- **Precondition**: merge する PR と head SHA、その head の `harness-policy` status 群、既存 custody audit JSONL を追記順のまま読めること、同じ PR・exact head に束縛された完了済み receipt とその integrity / reviewer-admission 事実、対象判定。
- **Postcondition**: 対象で §7 の 1〜3 を満たすときだけ `ok=true`。success 投影は最新 status が exact head のもので、同じ PR・exact head の最新 audit event が指す有効な非著者 receipt が `POLICY: PASS` の場合だけ許す。latest receipt が missing/invalid、順序が不明、単独status、old-head receipt は拒否する。拒否の理由は既存 `policy_status_missing` / `policy_status_stale` / `policy_status_unbacked` / `policy_judgement_missing` / `policy_violation` を使う。
- **Invariant**: 同じ PR・同じ exact head の JSONL追記順で最新の完了 audit event が指す、有効な admission 済み非著者 receipt の `POLICY: PASS` だけが、その head の policy hold を解消する。新 head には旧 head の receipt を適用しない。欠落・不整合の最新 eventや順序不明を飛ばして以前の PASS を使わない。通常 review correctness finding と custody の独立性は既存規則のまま保つ。
- **Invariant**: status の head sha と merge する head の sha が一致しなければ受理しない。custody 記録が正本である。
- **完了 event の定義**: `readReviewCustodyAudit` が返す JSONL 追記順のうち、`isAttemptCompletedEvent(event)` が真となる `attempt_completed` だけを完了済み custody audit event とし、後続の未完了 attempt は完了順序を上書きしない。

L7 の追加候補 `CANDIDATE-U-HPG-031〜037` は、本書で定義した回復・代替同等性の oracle である。#2619 由来の `028〜030` と `038` は §12 の出どころ検査を固定する。

## 9. 依存と設計上の疑義

**依存 (#2556 の前提項目)**: 段 A の 1 は、UTV4-FR-001 の出どころの検査 (#2558 で改訂、§12) に依る。UTV4-FR-001 の要件改訂自体は既に main に入っているが、その検査 port は未実装で、現状 `src/github/policy-guard-cli.ts` の `poRecord` / `provenance` は null である。#2619 は既存の V4 決定台帳を使う L6/L7 設計を扱い、その後の実装 PR が配線する。ポリシー文書は出どころの検査が merge され `CANDIDATE-U-HPG-002` が通るまで変更できない。必要が生じた場合も、検査の実装を先に進める。本設計は HP-008 の機械拒否を変更・迂回せず、policy 本文にも触れない。段階導入ではまず判定を観測可能にし、正常完了と違反時拒否の双方を既存検証で確認した後に強制する。既存の運用規律8および `strict=false` は上書きせず、更新往復への運用影響は候補 AC 実装時に解決する。

疑義:

1. **status は forge され得る**。書き込み権限のある主体は status を投稿できる。このため merge gate は §7 の 1 と 2 の両方を要求し、判定の正本を custody 記録に置く。
2. **fork PR**。token が status を書けず、`harness-policy` が欠落して拒否される。社内の運用では fork を使わない前提であり、使う場合は別の設計が要る。
3. **対象外の PR が実質ポリシーに触れる場合**。対象 path の定義 (§4) の外にある変更は、この検査では見ない。後段の review の通常の判断に任せる。
4. **早期終了の信頼**。reviewer が早期終了の指示に従わず review を続けても、判定の行が正しければ gate は通らない。判定の質は live 受入 oracle で測る。
5. subcommand 名や `POLICY:` 行の形式は設計案である。

## 10. 適用の順序 (本書の範囲外の作業)

1. 本書と対の L7 を review して凍結する。
2. 出どころの検査 (UTV4-FR-001) の実装を merge する (§9 の依存)。
3. 実装 PR: 段 A の step、`checkPolicyStageA`、`buildPolicyReviewSection`、`extractPolicyJudgement`、`evaluatePolicyGate`、判定後の status 投稿と FLAG 保留。
4. `harness-policy` を required check にする PR (`github-repository-policy.yaml` に 1 行)。実装の merge より後に出す。

## 11. 範囲外

- 要件の変更を提案する **Issue** に対する同じ判定は、後続の作業とする。
- 利用側の Product Policy を Pack で配る作業は、後続の作業とする。本書は path と接頭辞を入力にするだけで、そのための仕組みは作らない。
- v4 の要求候補・要件候補の改訂 (別 PR)。

## 12. PO の指示 record の出どころの検査 (UTV4-FR-001 / UTV4-AC-001)

**record は、既存の PO 決定台帳 `docs/governance/candidates/v4-decision-ledger.json` の行である** (HP-004: 新しい台帳・hook・記録形式を作らない)。PO の指示は、台帳の `source` を持つ V4D 行として、通常の PR で記録する (例: V4D-117)。台帳は既存の `v4-ledger-check.mjs` が形を検査する。

`source` は、Issue / comment の参照に加え、PO が chat で出した指示を control lane が書き写したもの (`kind: "po_chat"`) でよい。`po_chat` の行は、runtime が既に記録している原本を参照する: `transcript` (runtime の session transcript の path と `session_id`) と、`quotes` の各要素に PO の発話の message の `uuid`・`timestamp`・原文 `text`・`text` の SHA-256 (`text_sha256`)、および `context` (その発話の直前の assistant の message の `uuid`・`timestamp`・原文・SHA-256。対象 (HP id・PR 番号など) を名指しし、発話が何への答えかを確かめられるもの) を持つ。transcript そのものは local の runtime state であり、commit しない。個人情報 (メールアドレスなど) は行に書かない。**PO に GitHub への書き込みや record の手書きを求めない** (HP-001。PO 指示 2026-12-16、V4D-118)。行を足すのは AI の lane であり、守るのは「AI が自分の解釈を PO の指示として書かない」ことである。`quotes` は発話の原文そのもので、要約・言い換え・AI の解釈は `quotes` にならない (HP-005)。行は通常の PR で base に入り、その PR の既存の非著者 family の review が、`quotes` と `context` を transcript の該当 message (uuid と SHA-256) と照合し、`context` が `policy_changes` の対象を名指ししていることと、`policy_changes` の digest を見る。照合できない `po_chat` の行 (transcript の参照・uuid・SHA-256・`context` のどれかが欠ける、または一致しない) は採用しない (FLAG)。新しい台帳・hook・reviewer・人の操作は足さない。

行に任意の項目 `policy_changes` (配列) を足す。1 要素は `{ "path": <policyPath>, "pr": <PR 番号>, "target_digest": <変更後 (PR の head) の policyPath の sha256> }` で、対象 (PR) と、変更後の本文 (revision) を名指しする。

段 A の出どころの検査 (`ProvenancePort.verify`) は、次をすべて機械で照合する。1 つでも欠ければ fail-close である。

1. **base 側の台帳**に `status: active` かつ `verified: true` の行があり、その `policy_changes` に、変更する `policyPath`・この PR の番号の要素がある (出どころは、PO の発話 (GitHub 上の発話、または chat の発話の原文の書き写し) を参照する既存の決定行である。AI の解釈・memory・session summary は台帳の行にならない。PR 自身が足した行は base に無いので数えない)。
2. その要素の `target_digest` が、PR の head 時点の `policyPath` (head 側の blob) の sha256 と一致する (revision の束縛。指示は変更後の本文そのものを名指しするので、同じ PR で本文が変わった後の head、別の変更への流用はできない: AC-001 (d))。
3. 変更する対象 path が、その行に名指しされた path の範囲内である。

発話が変更の内容に対応するか (意味) は、本書 §6 の `POLICY:` 行が既存の review の中で判定する。追加の呼び出し・人の操作は足さない。判定に使う台帳の行は、段 B の request に変更の本文と一緒に入れる (§6 の既存の入口)。

**実装 PR がすること**: (1) `ProvenancePort.verify` の入力を、base の台帳の本文と、head 側の `policyPath` の sha256 に置き換え、`PoInstructionRecord` の `origin` / `quote` / `headSha` を削除する (自己申告の項目は使わない)。(2) `policy-guard-cli.ts` が base の台帳を `git show` で読み、port に渡す。(3) `v4-ledger-check.mjs` に `policy_changes` の形の検査を足す。hook・台帳・保管場所の新設はしない。
