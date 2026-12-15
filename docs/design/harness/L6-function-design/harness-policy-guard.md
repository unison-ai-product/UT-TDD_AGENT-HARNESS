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

> **L6 contract marker**: `checkPolicyStageA(input: PolicyStageAInput) => PolicyStageAResult`、`extractPolicyJudgement(logText: string) => Outcome<PolicyJudgement>`、`evaluatePolicyGate(input: PolicyGateInput) => PolicyGateDecision` は unit-test-granularity contracts である。DbC は §8。oracle は対の L7 (`CANDIDATE-U-HPG-001〜030、038` と live 受入 `CANDIDATE-ST-HPG-001`) が固定する。本書は草案で、非著者 family の review を経て凍結する。

# Harness Policy Guard — 関数設計 (issue #2556)

## 1. 目的

Harness Policy (`docs/governance/harness-policy.md`、HP-001〜008) に逆行する仕様を、設計工程の入口で止める。
きっかけは、人間の承認アカウントを要する仕様 (#2474) が、受入条件から設計 PR (#2540) まで進んでから棄却されたことである。
要件と実装の整合を見る既存の検査では、要件そのものが誤った方向へ改変された場合を防げない。

guard は、ポリシー文書の path と id の接頭辞 (`PolicyGuardConfig { policyPath, idPrefix }`) を入力に取る。
既定値は `docs/governance/harness-policy.md` と `HP` で、path と接頭辞を guard の本体に埋め込まない。
将来、Pack で配る利用側の Product Policy を同じ guard で守れるようにするためである。

## 2. 制約 (本書が自分に適用する)

- **HP-001**: 人間の操作を足さない。承認・ack・label・専用アカウント・PR 本文の宣言を要求しない。
- **HP-003**: review の呼び出しも request も増やさない。ポリシーの判定は、PR head ごとに 1 回だけ行う既存の非著者 family の review の呼び出しの中で、最初に行う。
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
| 設計書の保護 | `design-protection-diff-gate.md` | 変更なし。対象 path に設計書を含める |
| PO の指示の出どころの検査 | v4 の UTV4-FR-001 / UTV4-AC-001 (#2558 で改訂: 出どころが発注者の言葉の引用、対象と head の束縛) | 既存の決定台帳の行を検査する (§12)。新しい台帳・hook・記録形式は足さない |

## 4. 対象 (in-scope) の PR

PR の変更 path (`git diff --name-only`、base は merge-base) が次のどれかに当たる PR である。

- `docs/governance/candidates/**` (要求・要件・受入の候補)
- `docs/governance/**/*.md` と `docs/governance/*.json` (統制の規則と baseline)
- `CLAUDE.md`、`.claude/CLAUDE.md`、`AGENTS.md`
- `docs/design/**` (L0〜L6 の設計文書)
- `PolicyGuardConfig.policyPath` (利用側のポリシー文書)

`docs/test-design/**` と `src/**` だけの PR は対象外である。対象外の PR には、段 A が `harness-policy` を `success` (説明「対象外」) で投稿し、merge gate は判定を要求しない。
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

`extractPolicyJudgement` は、候補が 0 件 → `policy_judgement_absent`、2 種類以上 → `policy_judgement_ambiguous`、不明な値 → `policy_judgement_unknown` を返す。`VIOLATION` に id が無い場合、policy 文書に存在しない id (`HP-009` など) も `policy_judgement_unknown` である。許される id は、`policyPath` の見出しから読み取った集合である。`VIOLATION` と `VERDICT: PASS` の組み合わせは `policy_judgement_ambiguous` である。

記録は既存の custody に束縛する (repository・PR 番号・exact head・request digest)。

結果の処理 (review lane が既存の gh 認証で、verdict を記録した後に行う。新しい認証は足さない):

| 判定 | `harness-policy` status (その exact head) | PR |
|---|---|---|
| `VIOLATION` | `failure` (説明に HP id) | コメントで HP id と `POLICY-TEXT` の引用を示して close する |
| `PASS` | `success` | 通常の merge の流れ |
| 抽出の失敗 | `error` | close しない。review をやり直す |

**status は投影である。** 判定の正本は、exact head に束縛された custody 記録だけである。status は、その記録を GitHub の check として見せるための写しで、単独では何の根拠にもならない。

**判定が意味を持つ範囲**: 上の処理は、request に変更の本文と指示が入っていて、reviewer が実際に判定したときだけ意味を持つ。unit の oracle が証明するのは配線 (request の中身、抽出、状態の遷移、gate の拒否) だけである。意味の判定そのものは、固定した回帰コーパスを実際の reviewer に通す live 受入 oracle (`CANDIDATE-ST-HPG-001`) だけが証明する。

## 7. merge の gate

**入場**: status による入場の拒否は置かない。review の入場は既存のまま (`reviewerAdmissionDenial` の family 分離と model の下限) で、ポリシーの判定は §6 のとおり、その review の呼び出しの中で行う。

**merge gate**: `evaluatePolicyGate(input)` を、`evaluateMergeGate` の既存の拒否理由の列へ足す。対象の PR は次をすべて満たす場合だけ通る。

1. merge する head の sha に、`harness-policy` の status があり `success` である。status の欠落、別の head の status、`pending` / `error` / `failure` は拒否する。
2. その head に束縛された custody 記録に、`POLICY: PASS` がある。**1 と 2 は両方を要求する。** custody 記録に対応しない `success` の status (forge された success、別の head の success) は `policy_status_unbacked` で拒否する。
3. その head の verdict に `POLICY: VIOLATION` が 1 つでもあれば、status が `success` でも拒否する。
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
- **Precondition**: merge する head の sha、その sha の `harness-policy` status 群、その head に束縛された custody 記録、対象の判定。
- **Postcondition**: 対象で §7 の 1〜3 を満たすときだけ `ok=true`。拒否の理由は `policy_status_missing` / `policy_status_stale` / `policy_status_unbacked` / `policy_judgement_missing` / `policy_violation`。
- **Invariant**: status の head sha と merge する head の sha が一致しなければ受理しない。custody 記録が正本である。

## 9. 依存と設計上の疑義

**依存 (#2556 の前提項目)**: 段 A の 1 は、UTV4-FR-001 の出どころの検査 (#2558 で改訂、§12) に依る。この検査の実装が main に入るまで、ポリシー文書は変更できない (不変)。これは暗黙の状態ではなく、#2556 の前提項目である。解除の条件は「出どころの検査の実装が merge され、`CANDIDATE-U-HPG-002` が通ること」とする。それまでにポリシーを変える必要が出たら、検査の実装を先に進める。

疑義:

1. **status は forge され得る**。書き込み権限のある主体は status を投稿できる。このため merge gate は §7 の 1 と 2 の両方を要求し、判定の正本を custody 記録に置く。
2. **fork PR**。token が status を書けず、`harness-policy` が欠落して拒否される。社内の運用では fork を使わない前提であり、使う場合は別の設計が要る。
3. **対象外の PR が実質ポリシーに触れる場合**。対象 path の定義 (§4) の外にある変更は、この検査では見ない。後段の review の通常の判断に任せる。
4. **早期終了の信頼**。reviewer が早期終了の指示に従わず review を続けても、判定の行が正しければ gate は通らない。判定の質は live 受入 oracle で測る。
5. subcommand 名や `POLICY:` 行の形式は設計案である。

## 10. 適用の順序 (本書の範囲外の作業)

1. 本書と対の L7 を review して凍結する。
2. 出どころの検査 (UTV4-FR-001) の実装を merge する (§9 の依存)。
3. 実装 PR: 段 A の step、`checkPolicyStageA`、`buildPolicyReviewSection`、`extractPolicyJudgement`、`evaluatePolicyGate`、判定後の status 投稿と close。
4. `harness-policy` を required check にする PR (`github-repository-policy.yaml` に 1 行)。実装の merge より後に出す。

## 11. 範囲外

- 要件の変更を提案する **Issue** に対する同じ判定は、後続の作業とする。
- 利用側の Product Policy を Pack で配る作業は、後続の作業とする。本書は path と接頭辞を入力にするだけで、そのための仕組みは作らない。
- v4 の要求候補・要件候補の改訂 (別 PR)。

## 12. PO の指示 record の出どころの検査 (UTV4-FR-001 / UTV4-AC-001)

**record は、既存の PO 決定台帳 `docs/governance/candidates/v4-decision-ledger.json` の行である** (HP-004: 新しい台帳・hook・記録形式を作らない)。PO の指示は、台帳の `source` (Issue / comment の参照) を持つ V4D 行として、通常の PR で記録済みである (例: V4D-117)。台帳は既存の `v4-ledger-check.mjs` が形を検査する。

行に任意の項目 `policy_changes` (配列) を足す。1 要素は `{ "path": <policyPath>, "pr": <PR 番号>, "target_digest": <変更後 (PR の head) の policyPath の sha256> }` で、対象 (PR) と、変更後の本文 (revision) を名指しする。

段 A の出どころの検査 (`ProvenancePort.verify`) は、次をすべて機械で照合する。1 つでも欠ければ fail-close である。

1. **base 側の台帳**に `status: active` かつ `verified: true` の行があり、その `policy_changes` に、変更する `policyPath`・この PR の番号の要素がある (出どころは、PO の発話を参照する既存の決定行である。AI・memory・session summary は台帳の行にならない。PR 自身が足した行は base に無いので数えない)。
2. その要素の `target_digest` が、PR の head 時点の `policyPath` (head 側の blob) の sha256 と一致する (revision の束縛。指示は変更後の本文そのものを名指しするので、同じ PR で本文が変わった後の head、別の変更への流用はできない: AC-001 (d))。
3. 変更する対象 path が、その行に名指しされた path の範囲内である。

発話が変更の内容に対応するか (意味) は、本書 §6 の `POLICY:` 行が既存の review の中で判定する。追加の呼び出し・人の操作は足さない。判定に使う台帳の行は、段 B の request に変更の本文と一緒に入れる (§6 の既存の入口)。

**実装 PR がすること**: (1) `ProvenancePort.verify` の入力を、base の台帳の本文と、head 側の `policyPath` の sha256 に置き換え、`PoInstructionRecord` の `origin` / `quote` / `headSha` を削除する (自己申告の項目は使わない)。(2) `policy-guard-cli.ts` が base の台帳を `git show` で読み、port に渡す。(3) `v4-ledger-check.mjs` に `policy_changes` の形の検査を足す。hook・台帳・保管場所の新設はしない。
