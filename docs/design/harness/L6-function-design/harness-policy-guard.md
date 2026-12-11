---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_harness_policy_guard
pair_artifact: docs/test-design/harness/L7-harness-policy-guard-test-design.md
related_l0: docs/governance/harness-policy.md
issue: 2556
---

> **L6 contract marker**: `checkPolicyStageA(input: PolicyStageAInput) => PolicyStageAResult`、`extractPolicyJudgement(logText: string) => Outcome<PolicyJudgement>`、`evaluatePolicyGate(input: PolicyGateInput) => PolicyGateDecision` は unit-test-granularity contracts である。DbC は §8。oracle は対の L7 (`CANDIDATE-U-HPG-001〜024`) が固定する。本書は草案で、非著者 family の review を経て凍結する。

# Harness Policy Guard — 関数設計 (issue #2556)

## 1. 目的

Harness Policy (`docs/governance/harness-policy.md`、HP-001〜008) に逆行する仕様を、設計工程の入口で止める。
きっかけは、人間の承認アカウントを要する仕様 (#2474) が、受入条件から設計 PR (#2540) まで進んでから棄却されたことである。
要件と実装の整合を見る既存の検査では、要件そのものが誤った方向へ改変された場合を防げない。

## 2. 制約 (本書が自分に適用する)

- **HP-001**: 人間の操作を足さない。承認・ack・label・専用アカウントを要求しない。PR の著者 (AI の lane) が足す行は、PR 本文の宣言 1 行だけである。
- **HP-003**: 新しい review の周回・reviewer を足さない。判定は既存の非著者 family の review が行う。
- **HP-004**: 新しい検査基盤を作らない。載せる先は §3 の既存機構だけで、新しい workflow ファイルも作らない。
- **secret と外部 API**: GitHub Actions に LLM の API key を置かない。secret と外部 API の前提は高影響境界 (`CLAUDE.md` §Safety Boundaries) である。意味の判定 (段 B) は、既存のローカル runtime (review lane) が行い、結果の status を投稿するだけである。Actions が使う認証は、job に自動で渡る `GITHUB_TOKEN` (job 単位の `statuses: write`) だけである。

## 3. 載せる既存機構

| 役割 | 既存機構 | 本書が足すもの |
|---|---|---|
| PR 入口の決定的検査 | `.github/workflows/harness-check.yml` の job `harness-check-pr-discipline` (design-protection と同じ job) | step を 1 つ (§5) |
| baseline を上げる変更の検出 | `scripts/oracle-baseline-ratchet.mjs` と同じ「上げたら fail」の考え方 | 対象を `docs/governance/*-baseline.json` に広げた検査 (§5) |
| 非著者 family の review と custody | `src/feedback/review-verdict-custody.ts` (request / verdict / exact head の束縛)、`src/feedback/review-custody.ts` | 判定の項目 1 つ (§6) |
| verdict の機械抽出 | `src/feedback/review-verdict-contract.ts` の `extractVerdict` (行頭の `VERDICT:` を候補にする方式) | 同じ方式の `POLICY:` 行 (§6) |
| reviewer の family 分離と入場 | `src/feedback/review-admission-check.ts` の `reviewerAdmissionDenial` | 入場の拒否理由 `policy_triage_not_passed` (§7) |
| merge の拒否 | `src/feedback/review-merge-gate.ts` の `evaluateMergeGate` (`ut-tdd pr merge` の経路) | 判定と status の照合 (§7) |
| 設計書の保護 | `design-protection-diff-gate.md` (実装 PR の設計書書き換え拒否) | 変更なし。ポリシー判定の対象 path に設計書を含める |
| PO の指示の出どころの検査 | v4 の UTV4-FR-001 / UTV4-AC-001 (#2548 で改訂済み: 出どころが発注者の言葉の引用、対象と head の束縛) | 呼び出すだけ。実装は FR-001 の側 (§9 の疑義 1) |

## 4. 対象 (in-scope) の PR

PR の変更 path (`git diff --name-only`、base は merge-base) が次のどれかに当たる PR である。

- `docs/governance/candidates/**` (要求・要件・受入の候補)
- `docs/governance/**/*.md` と `docs/governance/*.json` (統制の規則と baseline)
- `CLAUDE.md`、`.claude/CLAUDE.md`、`AGENTS.md`
- `docs/design/**` (L0〜L6 の設計文書)

`docs/test-design/**` と `src/**` だけの PR は対象外である。対象外の PR には、段 A が `harness-policy` を `success` (説明「対象外」) で投稿し、merge gate は判定を要求しない。
対象 path の定義は定数 1 か所に置き、段 A・入場・merge gate が同じ定数を読む。

## 5. 段 A: PR 入口の決定的検査

実行: `harness-check-pr-discipline` の step `harness-policy (段 A)`。PR の open / synchronize で動き、数秒で終わる。LLM を呼ばず、secret を読まない。

`checkPolicyStageA(input)` は次を検査し、違反を HP id 付きの finding で返す。

1. **ポリシー正本の改変** (HP-008): `docs/governance/harness-policy.md` を変更する PR は、PO の指示 record を持つ場合だけ通す。record の出どころが発注者の言葉の引用であり、対象 (この PR) と head を名指ししていることを機械で照合する。出どころがエージェントの解釈の record、別の head の record、record 不在は fail-close である。
2. **baseline の引き上げ・gate 定数の弱体化** (HP-002): `docs/governance/*-baseline.json` の数値の上限・許容件数が増える変更、許容 entry (debt allowlist) が増える変更を fail-close にする。減らす変更は通す。
3. **宣言の欠落** (HP-001): 対象の PR の本文に、行頭の宣言が無い。宣言は次のどちらかである。
   - `HARNESS-POLICY: no-violation`
   - `HARNESS-POLICY: touches HP-<番号> <根拠 1 行>` (ポリシーに触れる変更を、根拠付きで申告する)

`harness-policy` status の投稿 (段 A、`GITHUB_TOKEN`):

| 結果 | state | 説明 |
|---|---|---|
| 対象外 | `success` | 対象外 |
| 対象で、1〜3 のどれかに違反 | `failure` | HP id と理由 |
| 対象で、1〜3 を満たす | `pending` | 段 B 待ち |

status は commit (head) ごとに付く。新しい head には前の head の status が引き継がれず、段 A が `pending` を付け直す。fork PR のように token が書けない場合は投稿に失敗し、`harness-policy` が欠落して merge gate が拒否する (fail-close)。

`harness-policy` は required check とする。適用は `github-repository-policy.yaml` の `required_status_checks` に 1 行足す PR で行い、その PR は gate の実装が merge されてから別に出す (§10)。

## 6. 段 B: 意味のトリアージ

実行: review lane (既存のローカル runtime) が、非著者 family として、完全な closing review の前に行う。Actions では動かさない。

- 依頼 (request) は既存の verdict custody の形式に従い、request の本文は「この変更は HP-001〜008 に抵触するか」だけを問う。実装の正しさ・設計の妥当性は問わない (完全な review の仕事)。
- reviewer は verdict 本文に、行頭の判定を 1 行残す (`extractVerdict` と同じ行頭一致。字下げされた模範行は候補にならない)。
  - `POLICY: PASS`
  - `POLICY: VIOLATION HP-001,HP-005` (抵触する HP id をカンマ区切りで)
  - violation の場合、続けて `POLICY-TEXT: <抵触した本文の引用>` を 1 行以上残す。
- `extractPolicyJudgement` は、候補が 0 件 → `policy_judgement_absent`、2 種類以上 → `policy_judgement_ambiguous`、不明な値 → `policy_judgement_unknown` を返す。HP id の無い `VIOLATION`、`HP-001〜008` の外の id も `policy_judgement_unknown` である。
- 記録は既存の custody に束縛する (repository・PR 番号・exact head・request digest)。専用の台帳は作らない。

結果の処理 (review lane が既存の gh 認証で行う。新しい認証は足さない):

| 判定 | `harness-policy` status (その exact head) | PR |
|---|---|---|
| `PASS` | `success` | 通常の closing review が進んでよい |
| `VIOLATION` | `failure` (説明に HP id) | コメントで HP id と `POLICY-TEXT` の引用を示して close する。完全な review の周回は使わない |
| 欠落・曖昧・不明 (抽出の失敗) | `error` | close しない。入場は拒否される。トリアージをやり直す |

同じ判定の行は、完全な closing review の verdict にも残す (同じ出力契約)。後段の review が抵触を見つけた場合も、merge gate が拒否する (§7)。

## 7. 入場と merge gate

**review 入場**: 対象の PR の head に `harness-policy = success` が無ければ、完全な closing review を始めない。拒否理由は `policy_triage_not_passed` である。`reviewerAdmissionDenial` の family 分離・model の下限の検査は変えず、同じ入口に並べる。

**merge gate**: `evaluatePolicyGate(input)` を、`evaluateMergeGate` の既存の拒否理由の列へ足す。対象の PR は次をすべて満たす場合だけ通る。

1. merge する head の sha に、`harness-policy` の status があり `success` である。status の欠落、別の head の status、`pending` / `error` / `failure` は拒否する。
2. その head に束縛された custody 記録に、`POLICY: PASS` がある。status は通知であり、forge され得る。判定の正本は custody 記録で、status だけを根拠に通さない。
3. その head の verdict に `POLICY: VIOLATION` が 1 つでもあれば、status が `success` でも拒否する。
4. 対象外の PR は、1〜3 を要求しない。

`ut-tdd pr merge` 以外の経路 (`gh pr merge` の直叩き) は、既存の規則どおり使わない。required check の `harness-policy` が、その経路でも欠落を止める。

## 8. DbC

### `checkPolicyStageA(input)`
- **Precondition**: `input` は変更 path (merge-base 基点)、PR 本文、PO の指示 record の集合 (空でよい)、base と head の baseline の内容を持つ。
- **Postcondition**: 対象外なら `findings=[]` と `state="success"`。対象なら §5 の 1〜3 を評価し、1 件でも違反があれば `state="failure"`、無ければ `state="pending"`。
- **Invariant**: LLM・secret・network を使わない (純粋関数)。同じ入力は同じ結果を返す。人間の作業を要求する finding を返さない。

### `extractPolicyJudgement(logText)`
- **Precondition**: reviewer の verdict の全文。
- **Postcondition**: 行頭一致の `POLICY:` 行が 1 種類だけのとき `{ judgement, hpIds, quotes }` を返す。それ以外は §6 の失敗の理由を返す。
- **Invariant**: 字下げされた行は候補にならない。**判定の欠落を `PASS` と読まない。**

### `evaluatePolicyGate(input)`
- **Precondition**: `input` は merge する head の sha、その sha の `harness-policy` status 群、その head に束縛された custody 記録、対象の判定。
- **Postcondition**: 対象で §7 の 1〜3 を満たすときだけ `ok=true`。拒否のときは理由 (`policy_status_missing` / `policy_status_stale` / `policy_judgement_missing` / `policy_violation`) を返す。
- **Invariant**: status の head sha と merge する head の sha が一致しなければ受理しない。判定は custody 記録の exact head と照合する。

## 9. 設計上の疑義 (review で確かめる)

1. **PO の指示 record の実装が未着地**。段 A の 1 は、v4 の UTV4-FR-001 が提供する出どころの検査に依る。実装が merge されるまでは、record を検証できないので、ポリシー正本への変更を一律で拒否する。HP-008 の側へ倒れる (fail-close)。本書は FR-001 を前提にするが、実装は足さない。
2. **status は forge され得る**。書き込み権限のある主体は status を投稿できる。このため merge gate は status を通知として扱い、判定の正本を custody 記録に置く (§7 の 2)。
3. **fork PR**。token が status を書けず、`harness-policy` が欠落して拒否される。社内の運用では fork を使わない前提であり、使う場合は別の設計が要る。
4. **対象外の PR が実質ポリシーに触れる場合**。対象の path の定義 (§4) の外にある変更は、この検査では見ない。後段の closing review の通常の判断に任せる。

## 10. 適用の順序 (本書の範囲外の作業)

1. 本書と対の L7 を review して凍結する。
2. 実装 PR: 段 A の step と `checkPolicyStageA`、`extractPolicyJudgement`、`evaluatePolicyGate`、入場の理由、トリアージの runner。
3. `harness-policy` を required check にする PR (`github-repository-policy.yaml` に 1 行)。実装の merge より後に出す。

## 11. 範囲外

- 要件の変更を提案する **Issue** に対する同じトリアージは、後続の作業とする (本 PR の対象外)。
- v4 の要求候補・要件候補の改訂 (別 PR)。
