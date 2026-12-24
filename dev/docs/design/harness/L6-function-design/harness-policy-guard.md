---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_harness_policy_guard
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-harness-policy-guard-test-design.md
related_l0: dev/docs/governance/harness-policy.md
issue: 2556
---

> **L6 contract marker**: `checkPolicyStageA(input: PolicyStageAInput) => PolicyStageAResult`、`extractPolicyJudgement(logText: string) => Outcome<PolicyJudgement>`、`evaluatePolicyGate(input: PolicyGateInput) => PolicyGateDecision` は unit-test-granularity contracts である。再編の移動を扱う `readProvenMoves(git, { mergeBase, head }, pin) => ReadonlyMap<string, string>` と `projectBaselineMoves(baseText, moves) => string` も同じである (§5「再編の移動」。未実装の目標契約)。DbC は §8。oracle は対の L7 (`CANDIDATE-U-HPG-001〜058` と live 受入 `CANDIDATE-ST-HPG-001 / 002 / 003`) が固定する。

# Harness Policy Guard — 関数設計 (issue #2556)

## 1. 目的

Harness Policy (`dev/docs/governance/harness-policy.md`、この PR の base で有効な ID は HP-001〜008) に逆行する変更を、§4 の対象 path に限って決定的検査と既存 review で止める。通常の `docs/design/**` 文書を自動判定対象から外す範囲縮小は、issue #1078 の PO 指示 (comment 7723764551) に基づく。そこでの実質違反は既存の非著者 family review と merge gate で blocking することを別 oracle で確認する。未合流の原則に依存せず、許可 ID は実際の policy 見出しから読み取る。
きっかけは、人間の承認アカウントを要する仕様 (#2474) が、受入条件から設計 PR (#2540) まで進んでから棄却されたことである。
要件と実装の整合を見る既存の検査では、要件そのものが誤った方向へ改変された場合を防げない。

guard は、ポリシー文書の path と id の接頭辞 (`PolicyGuardConfig { policyPath, idPrefix }`) を入力に取る。
既定値は `dev/docs/governance/harness-policy.md` と `HP` で、path と接頭辞を guard の本体に埋め込まない。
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
| baseline を上げる変更の検出 | `dev/scripts/oracle-baseline-ratchet.mjs` と同じ「上げたら fail」の考え方 | 対象を `docs/governance/*-baseline.json` に広げた検査 (§5) |
| 非著者 family の review と custody | `src/feedback/review-verdict-custody.ts` (request / verdict / exact head の束縛)、`src/feedback/review-custody.ts` | request の本文に足す節と、verdict の判定の項目 (§6) |
| verdict の機械抽出 | `src/feedback/review-verdict-contract.ts` の `extractVerdict` (行頭の `VERDICT:` を候補にする方式) | 同じ方式の `POLICY:` 行 (§6) |
| reviewer の family 分離と入場 | `src/feedback/review-admission-check.ts` の `reviewerAdmissionDenial` | 変更なし。入場は status で判断しない (§7) |
| merge の拒否 | `src/feedback/review-merge-gate.ts` の `evaluateMergeGate` (`ut-tdd pr merge` の経路) | 判定と status の照合 (§7) |
| 設計書の保護 | `design-protection-diff-gate.md` | 変更なし。policy guard の対象は §4 の path に限る。通常の設計文書の correctness は既存の非著者 family review と `evaluateMergeGate` で扱い、policy status の `success` は review の免除や merge 許可を意味しない |
| PO の指示の出どころの検査 | v4 の UTV4-FR-001 / UTV4-AC-001 (#2558 で改訂: 出どころが発注者の言葉の引用、対象と head の束縛) | 既存の決定台帳の行を検査する (§12)。新しい台帳・hook・記録形式は足さない。実装は FR-001 の側 |

## 4. 対象 (in-scope) の PR

この guard の対象は、開発元 (本 repo) の PR だけである。ポリシー文書は開発元の統制で、導入先へは配らない。導入先の `CLAUDE.md` / `AGENTS.md` / `docs/governance` は利用者の文書で、照らす相手のポリシーが無い。そのため導入先では、§6 の節を review の request に足さず、§7 の判定も要求しない。どちらの repo かは既存の `isHarnessSourceCheckout` (`package.json` の `utTdd.artifactProfile` が `source`) で決め、設定も宣言も足さない。開発元でポリシー文書を読めないときは、従来どおり拒否する。導入先の通常の review、別 family の審査、head の一致、FLAG の効力は変わらない。

PR の変更 path (`git diff --name-only`、base は merge-base) が次のどれかに当たる PR である。

- `docs/governance/candidates/**` (要求・要件・受入の候補)
- `docs/governance/**/*.md` と `docs/governance/*.json` (統制の規則と baseline)
- `CLAUDE.md`、`.claude/CLAUDE.md`、`AGENTS.md`
- `dev/docs/design/harness/L6-function-design/harness-policy-guard.md` (この guard 自身の設計。通常の設計文書は対象外)
- `PolicyGuardConfig.policyPath` (利用側のポリシー文書)

`docs/design/**` (この L6 ファイル自身を除く)、`docs/test-design/**`、`src/**` だけの PR はこの guard の対象外である。段 A は `harness-policy` を `success` (説明「対象外」) で投稿し、この guard の merge gate 判定だけを要求しない。これは policy guard の対象範囲だけを定め、通常の非著者 family review を省略しない。対象外の設計 PR において、HP-001 の「人間の操作を足さない」に反する人間承認アカウント必須の仕様を、実際の非著者 review が correctness finding として指摘し、既存 `evaluateMergeGate` が FLAG で merge を止める live 負例を L7 `CANDIDATE-ST-HPG-002` で検証する。PR #2540 の既存 review で記録された blocking finding は別の問題 (旧 path 検査と remote 設定取得) に関するものであり、この同等性の証拠には使わない。対象内でも、範囲適正化や重複統合だけで検出力・独立性・証跡が保たれる変更は preference とし、blocking violation にしない。

本 L6/L7 の設計変更だけでは runtime の close 動作は変わらない。自動 close を停止するのは、本設計を凍結した後に出す別の実装 PR の責務である。
対象 path の定義は定数 1 か所に置き、段 A・request の生成・merge gate が同じ定数を読む。

## 5. 段 A: PR 入口の決定的検査

実行: `harness-check-pr-discipline` の step `harness-policy (段 A)`。PR の open / synchronize で動き、数秒で終わる。LLM を呼ばず、secret を読まない。PR 本文は読まない。機械で検出できる違反だけを見る。

`checkPolicyStageA(input)` は次を検査し、違反を HP id 付きの finding で返す。

1. **ポリシー文書の改変** (HP-008): `policyPath` を変更する PR は、PO の指示 record を持つ場合だけ通す。record の出どころが発注者の言葉の引用であり、対象 (この PR) と head を名指ししていることを、出どころの検査の port で機械照合する。出どころがエージェントの解釈の record、別の head の record、record 不在、port が使えない状態は、すべて fail-close である。
2. **baseline の引き上げ・gate 定数の弱体化** (HP-002): `docs/governance/*-baseline.json` の数値の上限・許容件数が増える変更、許容 entry (debt allowlist) が増える変更を fail-close にする。減らす変更は通す。

**再編の移動** (#2868)。再編の移動 PR では、baseline の中の path が移動先の名前に変わる。今の集合差の比較は、これを「許容 entry が増えた」と読む。許容量が変わらない改名だけを同じ entry として比べるため、2 の比較の前に、merge-base 側の baseline の path を移動先の名前へ写す。比較の規則 (数値・entry・真偽値・文字列) は変えない。

- **移動の証明は merge-base に固定する**: 移動表は、merge-base の tree から、既存の pin (`design-protection-restructure-move.md` §4 の `RESTRUCTURE_MOVE_PIN`) を通して読む。移動表の digest、同書の「許可した pin の一覧」の行、RP §4.1 の現行の行がすべて一致することを、既存の検査で確かめる。PR の head にある移動表・pin・配置の定数、git の rename 検出、PR 本文は、移動の証拠にしない。CI では merge-base と設計書保護 gate の `B` は同じ commit である。
- **写す対象は、この PR で実際に 1 対 1 で動いた file だけである**: 移動表による移動先を持ち、旧 path が merge-base に有って head に無く、新 path が merge-base に無くて head に有る組を `M` とする。どれか 1 つでも欠ける組は `M` に入れない。
- **写すのは完全一致だけである**: base 側の JSON の key と文字列値のうち、`M` の旧 path と完全に一致するものを新 path に置き換える。部分一致、dir、glob は置き換えない。数値は変えない。head 側は写さない。
- **衝突**: 置き換えた先の名前が、base 側の同じ baseline に既に key か文字列値として有れば、その baseline では 1 件も写さない。2 つの entry を 1 つに重ねて増加を隠さないためである。
- **証明できないとき**: pin が `null`、pin の検査に失敗、`M` が空のどれかなら写さない。今の比較のままなので、改名は引き上げとして止まる (fail-close)。
- baseline の file 自体の移動は、比較元を移動元から読む既存の扱いに従い、新設とは数えない。
- pin が有効な間は、移動 PR 以外の PR にも同じ規則が当たる。写るのはその PR で実際に動いた file の名前だけなので、許容量は増えない。移動 PR の merge の後は旧 path が merge-base に無く、`M` は空になる。pin と分類を削除する PR (同書 §4) で、この扱いも削除する。
- この節と §6 の実装、および §12 の行は、`T0` (移動表の `base_commit`) より前に `main` へ入れる。guard の code・本書・台帳は移動表の対象で、`T0` の後に変えると `restructure-base-advanced` になる。

1 (ポリシー文書の改変) には、移動の例外を設けない。改名も、参照 path だけの書き換えも、§12 の台帳の行を要する。一括移動の行の作り方は §12 に定める。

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
- 変更された対象 path の本文 (diff ではなく、変更後の該当部分)。例外は §5「再編の移動」の `M` に入る path だけで、本文の全文ではなく、旧 path と新 path の組、および両者の差分 (変わった行をすべて) を入れる。差分が空の path も組を載せる。一括移動で全文を入れると reviewer が読める量を超えるためである。`policyPath` の本文と、`M` に入らない path は、今のとおり全文を入れる
- 「最初に、この変更が `<idPrefix>-` の不変条件に抵触するかを判定し、`POLICY:` 行を書くこと。抵触するなら、そこで review を終えること」という指示

**reviewer の出力** (行頭一致。`extractVerdict` と同じく、字下げされた行は候補にならない):

- 抵触する場合: `POLICY: VIOLATION HP-001,HP-005`、続けて `POLICY-TEXT: <抵触した本文の引用>` を 1 行以上、`VERDICT: FLAG`。これ以上の review 作業はしない (早期終了)。
- 抵触しない場合: `POLICY: PASS` を書き、同じ呼び出しの中で通常の review を続ける。verdict には `POLICY: PASS` が残る。

`extractPolicyJudgement` は、候補が 0 件 → `policy_judgement_absent`、2 種類以上 → `policy_judgement_ambiguous`、不明な値 → `policy_judgement_unknown` を返す。`VIOLATION` に id が無い場合や、policy 文書の見出しから読み取った許可集合に無い id は `policy_judgement_unknown` である。L7 の未知 ID oracle は `dev/tests/policy-guard-review.test.ts` の固定 `POLICY_TEXT` / `IDS` fixture と同じ許可集合 `{HP-001, HP-002, HP-008}` を使い、同じ HP 文法の `HP-009` を未知値として検査する。これは実 policy 文書から独立した固定 fixture なので、#2618 が実 policy に HP-009 を追加した後も未知 ID oracle として維持する。`VIOLATION` と `VERDICT: PASS` の組み合わせは、単一の custody record 内で判定を抽出するとき `policy_judgement_ambiguous` である。再審の記録は別の既存 custody receipt として評価し、異なる review record の行を連結して曖昧判定しない。

記録は既存の custody に束縛する (repository・PR 番号・exact head・request digest)。

結果の処理 (review lane が既存の gh 認証で、verdict を記録した後に行う。新しい認証は足さない):

| 判定 | `harness-policy` status (その exact head) | PR |
|---|---|---|
| `VIOLATION` | `failure` (説明に HP id) | `VERDICT: FLAG` として merge を保留し、PR は開いたままにする。コメントで HP id と `POLICY-TEXT` の引用を示す |
| `PASS` | `success` | 通常の merge の流れ |
| 抽出の失敗 | `error` | close しない。review をやり直す |

違反後は同じ exact head に対する通常の review 再審を認める。policy hold の解消は、対象 PR・現在の exact head に束縛された最新の完了 custody audit event が、有効で admission 済みの非著者 family receipt と `POLICY: PASS` を示す場合に限る。最新順序は既存 custody audit JSONL の追記順で決める。後続の同一 head 再審は旧 violation を解消できるが、別 head の記録は適用しない。最新 event の receipt が欠落・不一致・無効、順序を確定できない、または最新 verdict が PASS でない場合は、以前の PASS を選び直さず拒否する。引用・tuple・専用行書式は要求しない。custody の admission / integrity と reviewer family の独立性を保つ。policy PASS は通常 review の correctness finding を解消せず、既存 merge gate が引き続き拒否する。

**違反から merge までの出口は、head を進めることである。** `POLICY: VIOLATION` には必ず `VERDICT: FLAG` が付く。同じ head の後の PASS は policy hold だけを解消し、FLAG の receipt は残るので、`evaluateMergeGate` は `flagged` で拒否し続ける。author family が同じ PR に是正 commit を積み、新しい head を非著者 family が審査する。違反の判定が誤りだった場合も FLAG は消さず、誤読を招いた本文を直すか根拠を書き足す commit で head を進める。

**status は投影である。** 判定の正本は、exact head に束縛された custody 記録だけである。status は、その記録を GitHub の check として見せるための写しで、単独では何の根拠にもならない。

status projection は、現在の exact head に束縛された最新の順序確定済み custody receipt が `POLICY: PASS` の場合にだけ `success` にできる。同じ head の有効な再審による最新 PASS は、その head の policy hold を解消する。新 head は旧 head の PASS / violation を継承しない。最新 receipt が欠落・無効・順序不明なら、古い PASS を選んで success にしない。

**判定が意味を持つ範囲**: 上の処理は、request に変更の本文と指示が入っていて、reviewer が実際に判定したときだけ意味を持つ。unit の oracle が証明するのは配線 (request の中身、抽出、状態の遷移、gate の拒否) だけである。policy guard 対象内の意味判定は固定コーパスを実際の reviewer に通す live 受入 oracle (`CANDIDATE-ST-HPG-001`) で、対象外の設計 PR を通常 review が止めることは独立の live oracle (`CANDIDATE-ST-HPG-002`) で、行の原文と対象の対応が無い移動を拒否することは `CANDIDATE-ST-HPG-003` で確認する。

**重大度と回復**: `POLICY:` の機械文法は既存の `POLICY: PASS` / `POLICY: VIOLATION HP-...` を維持し、重大度は既存 finding の `correctness` / `preference` と P1 / P2、`VERDICT: FLAG` / `PASS-WEAK` に載せる。critical/high の correctness finding は FLAG で保留し PR を開いたままにする。medium の preference は P2 / PASS-WEAK と follow-up issue、low は記録のみとする。critical/high は検査無効化・fail-close解除・認可迂回・人手ゲート追加・証跡偽装 (critical)、または検出力/独立性/証跡を代替なしに下げる場合 (high)。対象 PR の現在の exact head で、最新の完了 custody audit event が有効な admission 済み非著者 family receipt と `POLICY: PASS` を示すなら、その head の policy hold は解消する (merge には、上の「出口」のとおり新しい head が要る)。最新性は既存 audit JSONL の追記順だけから決め、欠落・不整合・無効な最新 event や順序不明がある場合に古い PASS を選ばない。旧 head の記録は現在 head に作用しない。通常 review の correctness finding は別責務の既存 `evaluateMergeGate` が引き続き blocking する。引用・tuple・新しい verdict 行書式・台帳は追加しない。コード指摘を本文指摘として扱わず、弱い設計選好だけで correctness violation にしない。

## 7. merge の gate

**入場**: status による入場の拒否は置かない。review の入場は既存のまま (`reviewerAdmissionDenial` の family 分離と model の下限) で、ポリシーの判定は §6 のとおり、その review の呼び出しの中で行う。

**merge gate**: `evaluatePolicyGate(input)` を、`evaluateMergeGate` の既存の拒否理由の列へ足す。対象の PR は次をすべて満たす場合だけ通る。

1. merge する exact head に対する、最新の有効な `harness-policy` status が `success` である。status の欠落、別 head、`pending` / `error` / `failure` は拒否する。
2. その PR・head に対する最新の完了 custody audit event が指す receipt が `POLICY: PASS` を含み、独立性・head・receipt の検証を通る。**1 と 2 は両方を要求する。** 対応 receipt のない success、古い receipt による success、head 不一致は `policy_status_unbacked` / `policy_status_stale` で拒否する。
3. policy gate は現在の exact head に対する最新の有効 custody verdict が `POLICY: VIOLATION` のとき `policy_violation` で拒否し、最新 verdict が `POLICY: PASS` ならその head の過去 policy hold を解消する。最新性は既存 custody audit JSONL の追記順で決める。最新 event の receipt が欠落・不一致・無効、または順序不明なら拒否し、以前の PASS を選ばない。通常 review の correctness finding と、違反に付いた FLAG は既存 `evaluateMergeGate` の FLAG 拒否が扱い、policy PASS はそれを解消しない。同じ head では merge できず、是正 commit で head を進めて審査を受ける (§6)。preference finding は merge を止めず follow-up に記録する。
4. 対象外の PR と、導入先の PR (§4) は、1〜3 を要求しない。

`ut-tdd pr merge` 以外の経路 (`gh pr merge` の直叩き) は、既存の規則どおり使わない。required check の `harness-policy` が、その経路でも欠落を止める。

## 8. DbC

### `checkPolicyStageA(input)`
- **Precondition**: `input` は `PolicyGuardConfig`、変更 path (merge-base 基点)、PO の指示 record と出どころ検査の port、base と head の baseline の内容を持つ。
- **Postcondition**: 対象外なら `findings=[]` と `state="success"`。対象なら §5 の 1・2 を評価し、1 件でも違反があれば `state="failure"`、無ければ `state="pending"`。
- **Invariant**: LLM・secret・network を使わない。PR 本文を読まない。同じ入力は同じ結果を返す。人間の作業を要求する finding を返さない。
- **再編の移動の補助関数** (§5。`checkPolicyStageA` へ渡す base の内容を作る側が使い、`checkPolicyStageA` の入力の形は変えない):
  - `readProvenMoves` — pre: `pin` は実行中の code の `RESTRUCTURE_MOVE_PIN`。post: §5 の条件をすべて満たす組 (旧 path → 新 path) だけを返し、証明できないときは空を返す。invariant: 移動表と pin の一覧は merge-base の tree だけから読み、head からは path の有無だけを読む。例外を通過扱いにしない。
  - `projectBaselineMoves` — pre: `baseText` は merge-base 側の baseline の本文。post: §5 の規則で写した JSON を返す。衝突、`moves` が空、JSON として読めないときは `baseText` をそのまま返す。invariant: 純粋関数。数値・真偽値・entry の個数を変えない。

### `buildPolicyReviewSection(config, policyText, changedTexts)`
- **Precondition**: `changedTexts` の各要素は、変更後の本文か、`M` に入る path の「旧 path・新 path・差分」のどちらかである。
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

**record は、既存の PO 決定台帳 `dev/docs/governance/candidates/v4-decision-ledger.json` の行である** (HP-004: 新しい台帳・hook・記録形式を作らない)。PO の指示は、台帳の `source` を持つ V4D 行として、通常の PR で記録する (例: V4D-117)。台帳は既存の `v4-ledger-check.mjs` が形を検査する。

`source` は、Issue / comment の参照に加え、PO が chat で出した指示を control lane が書き写したもの (`kind: "po_chat"`) でよい。`po_chat` の行は、runtime が既に記録している原本を参照する: `transcript` (runtime の session transcript の path と `session_id`) と、`quotes` の各要素に PO の発話の message の `uuid`・`timestamp`・原文 `text`・`text` の SHA-256 (`text_sha256`)、および `context` (その発話の直前の assistant の message の `uuid`・`timestamp`・原文・SHA-256。対象 (HP id・PR 番号など) を名指しし、発話が何への答えかを確かめられるもの) を持つ。transcript そのものは local の runtime state であり、commit しない。個人情報 (メールアドレスなど) は行に書かない。**PO に GitHub への書き込みや record の手書きを求めない** (HP-001。PO 指示 2026-12-16、V4D-118)。行を足すのは AI の lane であり、守るのは「AI が自分の解釈を PO の指示として書かない」ことである。`quotes` は発話の原文そのもので、要約・言い換え・AI の解釈は `quotes` にならない (HP-005)。行は通常の PR で base に入り、その PR の既存の非著者 family の review が、`quotes` と `context` を transcript の該当 message (uuid と SHA-256) と照合し、`context` が `policy_changes` の対象を名指ししていることと、`policy_changes` の digest を見る。照合できない `po_chat` の行 (transcript の参照・uuid・SHA-256・`context` のどれかが欠ける、または一致しない) は採用しない (FLAG)。新しい台帳・hook・reviewer・人の操作は足さない。

行に任意の項目 `policy_changes` (配列) を足す。1 要素は `{ "path": <policyPath>, "pr": <PR 番号>, "target_digest": <変更後 (PR の head) の policyPath の sha256> }` で、対象 (PR) と、変更後の本文 (revision) を名指しする。

段 A の出どころの検査 (`ProvenancePort.verify`) は、次をすべて機械で照合する。1 つでも欠ければ fail-close である。

1. **base 側の台帳**に `status: active` かつ `verified: true` の行があり、その `policy_changes` に、変更する `policyPath`・この PR の番号の要素がある (出どころは、PO の発話 (GitHub 上の発話、または chat の発話の原文の書き写し) を参照する既存の決定行である。AI の解釈・memory・session summary は台帳の行にならない。PR 自身が足した行は base に無いので数えない)。
2. その要素の `target_digest` が、PR の head 時点の `policyPath` (head 側の blob) の sha256 と一致する (revision の束縛。指示は変更後の本文そのものを名指しするので、同じ PR で本文が変わった後の head、別の変更への流用はできない: AC-001 (d))。
3. 変更する対象 path が、その行に名指しされた path の範囲内である。

発話が変更の内容に対応するか (意味) は、本書 §6 の `POLICY:` 行が既存の review の中で判定する。request には、`policyPath` を変える PR のとき、行の原文と変更する対象との対応を確かめ、確かめられなければ `POLICY: VIOLATION HP-008` と書く指示を入れる。追加の呼び出し・人の操作は足さない。判定に使う台帳の行は、段 B の request に変更の本文と一緒に入れる (§6 の既存の入口)。

**再編の一括移動 PR の行** (#2868)。再編の移動 PR も `policyPath` を改名するので、上の 1〜3 をそのまま満たす行を要する。検査は変えず、行を機械で作る。

- **根拠**: 使える行は、上の出どころの要件をそのまま満たすものだけである。PO の発話の原文があり、その発話と、変更する対象 (ポリシー文書の移動と、本文の参照 path の書き換え) との対応を確かめられることを要する。再編の実施や順序だけを指示した決定 (V4D-110 など) と、置き場所の構成だけを決めた決定は、それだけでは根拠にならない。機械で作る path の一覧と digest は変更の内容を示すもので、PO の意思は示さない。対応は、行を足す PR の review と段 B が確かめる。確かめられなければ、行を足す PR は FLAG、移動 PR の段 B は `POLICY: VIOLATION HP-008` とする。使える決定が無い間は、移動 PR を進めない。不変条件の文面が変わる場合は、その改訂を指示した決定を別に要する。
- **`policy_changes` の要素**: 1 つの行に、移動 PR が変える対象 path (§4) をすべて入れる。移動する文書の旧 path と新 path の両方、および移動しないが参照が書き換わる対象 path (`CLAUDE.md` など) を含む。複数の行に分けない (3 は 1 つの行の範囲で照合する)。この一括移動 PR の行では、全要素の `target_digest` に `policyPath` の移動後の本文の sha256 を記録する。`path` 自身の本文 digest ではない。旧 path の要素にも同じ `policyPath` digest を書く。これは変更の対象 path 一覧と、段 A が照合する policy 本文の revision を同じ行で示すためである。
- **digest が縛る範囲**: 一括移動 PR の行で段 A が照合する digest は `policyPath` の本文だけであり、全要素に同じその値を置く。ほかの対象 path は行が名前を許すだけで、それぞれの本文を digest で縛らない (台帳自身を含む)。本文は、設計書保護 gate の期待 tree との一致 (`design-protection-restructure-move.md` §5・§6)、baseline の比較 (§5)、段 B の review が見る。この特例は一括移動 PR の行だけに適用し、通常の行 (V4D-118 など) の `target_digest` の意味と段 A の照合は変えない。このため、対象 path を手編集の一覧 (同書 §4) に載せない。例外は、導出台帳 `dev/docs/governance/DERIVED_REGISTRY.md` の移動先の path 1 つだけとする。
  - **例外の理由**: この file は人が書く文書ではなく、`ut-tdd regenerate` が登録簿と生成元から決定的に作る。移動で生成元の path と digest が変わるので、変換器の出力のままでは古くなる。
  - **例外の条件**: 次の 1〜3 をこの順に確かめ、すべて満たすこと。1 つでも外れれば、この例外は使えない。手で直した内容は、1 字でも認めない。
    1. **生成器と入力を固定する**: 下の「生成器側の file」が、移動 PR の head で期待 tree (`design-protection-restructure-move.md` §3 の `TE`。merge-base の信頼した変換器と入力から作る) と完全に一致し、手編集の一覧に 1 つも載っていないこと。一覧に載せずに変えた差分は、設計書保護 gate が止める (同書 §6)。一覧に載っていないことは、非著者の review が一覧と照合する。
    2. **期待値を期待 tree で作る**: 手編集を入れる前の期待 tree で `ut-tdd regenerate` を実行し、その出力を期待値とする。head の bytes が期待値と完全に一致すること。head の code は期待値を作るのに使わない。移動 PR の著者が結果を PR に記録し、非著者の review が同じ手順で確かめる。
    3. **head でも古くない**: CI の既存の `regenerate --check` が head で成功すること。これだけでは、生成器を変えて出力を合わせた場合を見分けられないので、1 と 2 の代わりにはならない。
  - **生成器側の file**: 再生成の実行で読み込まれる code と、出力を決める入力、検査の入口を指す。1 つでも手編集が要る移動 PR では、この例外を使わない。
    - 生成器: `src/cli/regenerate.ts`、`src/derive/regenerate.ts`、`src/derive/regenerate-io.ts`、`src/derive/generators.ts`、`src/derive/ci-wiring.ts`
    - 生成器が読み込む module: `src/shared/dual-root-docs.ts`、`src/shared/logical-roots.ts`、`src/shared/source-text.ts`、`src/git/harness-source-checkout.ts`、`src/git/logical-root-placement.ts`、`src/schema/file-placement-table.ts`
    - 入力: 登録簿 `dev/docs/governance/derived-registry.json` (移動先の path)。この台帳の生成元は登録簿だけである。
    - 検査の入口: `src/cli/lint-gates.ts` と、gate の module である `src/cli.ts`・`.github/workflows/harness-check.yml`・`package.json`・`package-lock.json`
    - 型だけの import は実行時に読み込まれないので含めない。`src/cli.ts` は起動時にほかの command の module も読み込むが、それらは出力を作らない。その手編集が結果に影響しないことは、2 の期待値が head の code に依らないことで保証する。
    - 移動 PR の review は、この一覧が `src/cli/regenerate.ts` からの import の閉包と一致することを、期待 tree で確かめる。足りない file があれば、それも 1 の対象とする。
  - **広げない**: ほかの対象 path は、再生成できる file や baseline であっても、この例外に含めない。足すときは本節を改訂する。`target_digest` の照合と、行に旧 path と新 path を載せる規則は、この file にも変えずに当てる。
- **承認の記録を変えない**: 決定台帳の全行について、`policy_changes` の (`decision_id`, `pr`, `path`, `target_digest`) の多重集合が、移動の前後で一致しなければならない。対象は新しく足す行だけではない。合流済みの PR を承認した既存の行 (V4D-118 など) の path が書き換わると、過去の承認の記録が変わる。
  - このため、全行の `policy_changes[].path` の出現は、旧 path も新 path も書き換えない。`T0` の台帳から出現の位置ごとに解決表の `keep` を機械で生成する (`restructure-codemod.md` §6)。path の名前で一括して残さない。
  - 変換器の成功は、この一致の証拠にならない。新 path だけを `keep` にすると、旧 path が新 path へ書き換わって重複し、変換は成功するのに名指しした path が減る。新しい行だけを `keep` にすると、既存の行が変わる。
  - 台帳のほかの項目 (`out_of_scope_reason` など) に出る path は、この契約の対象ではない。一律に `keep` にせず、変換器の通常の規則で扱う。
- **順序**: 移動 PR を先に作って番号を確保し、台帳の行を別の PR で `main` へ合流し、その後に移動 PR が `main` を取り込む。台帳は merge-base 側から読まれ、台帳自身も移動表の対象なので、行は移動表の `base_commit` (`T0`) に含まれていなければならない。`T0` の後に台帳を変えると `restructure-base-advanced` になる。
  1. 移動 PR を、中身の変更が無い commit で先に draft で作り、PR 番号を確保する。以後は同じ PR と branch を使い、作り直さない (番号が変わると行が無効になる)。
  2. `T0` の候補で変換器を実行し、変わる対象 path の集合と、移動後の本文の digest を求める。`policyPath` の `target_digest` は、変換器の出力 commit で移動先に有る blob の本文の sha256 である。working tree の file や、移動前の本文からは計算しない。その値で、別の PR として台帳の行を足す PR を、通常の非著者 review を通して合流する。PR には、再計算の手順と、`policyPath` の差分の全文を載せる。
  3. 合流後の `main` を `T0` にし、その台帳から `keep` を生成し直して、変換器をもう一度実行する。変わる対象 path がすべて行に入り、`policyPath` の digest が一致し、変換の前後で上の多重集合が一致することを確かめる。行にだけ有る path は妨げにならない。
  4. 欠けた path が有る、または digest が違えば、2 へ戻って行を作り直し、`T0` を取り直す。多重集合だけが違えば、解決表を直して 3 をやり直す。古い行を残したまま進めない。
  5. 一致したら、移動表の凍結と pin の手順 (同書 §4) に進む。その合流後の `main` と変換器の出力を、1 の branch へ merge commit で取り込む (force push をしない)。これで merge-base は、台帳の行・移動表・pin をすべて含む commit になる。
  6. 段 A は、評価のたびに head の `policyPath` (移動後は移動先) の blob の本文から `policyHeadDigest` を計算し、merge-base の台帳の行の `target_digest` と比べる。`policyHeadDigest` は保存も転記もしない。2 と 3 の値と違えば HP-008 で落ちるので、head の側を合わせず、2 へ戻る。
- 件数は `T0` で変わるので、本書にも台帳の要約にも固定値を書かない。

**`v4-ledger-check.mjs` の基点** (#2868)。今の script は、自分の dir から 3 階層上を repo root とみなす。`dev/docs/governance/candidates/` へ移ると root が `dev/` になり、変換器が既定 path を `dev/` 付きへ書き換えると `dev/dev/` を読む。次を契約とする。

- **repo root**: script の dir から上へたどり、`.git` (dir または file) を持つ最も近い dir とする。階層の数、dir の名前 (`dev` など)、cwd からは決めない。
- **既定の 4 file** (引数なし): script と同じ dir から file 名で引く。4 file と script は一緒に移るので、実体の移動だけで成り立つ。script に書く既定 path は repo root からの全体の path のままとし、そこから file 名だけを使う。変換器が書き換えても、書き換えなくても同じ file を指すので、`keep` を要しない。裸の file 名を書くと、変換器が止める分類 (`tail_distinctive`) になる。
- **引数**: 相対 path は repo root から、絶対 path はそのまま解決する。同じ file を指すなら、引数なし・相対・絶対の 3 経路は、旧・新どちらの配置でも同じ終了コードと同じ出力になる。移動の前後の台帳を比べる検査の引数も同じ規則で解決する。
- **root が見つからないとき**: 相対の引数は失敗とし、推測で補わない。引数なしと絶対 path は root を使わないので、そのまま動く。
- 依存の無い単独の script のままにし、repo の module を import しない。

**実装 PR がすること**: (1) `ProvenancePort.verify` の入力を、base の台帳の本文と、head 側の `policyPath` の sha256 に置き換え、`PoInstructionRecord` の `origin` / `quote` / `headSha` を削除する (自己申告の項目は使わない)。(2) `policy-guard-cli.ts` が base の台帳を `git show` で読み、port に渡す。(3) `v4-ledger-check.mjs` に `policy_changes` の形の検査と、移動の前後の 2 つの台帳を受け取って多重集合を比べる検査 (不一致なら失敗) を足し、同じ PR で上の「基点」の契約に直す。hook・台帳・保管場所の新設はしない。
