---
title: "L7 Harness Policy Guard test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/harness-policy-guard.md
issue: 2556
---

# Harness Policy Guard テスト設計 (issue #2556)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/harness-policy-guard.md` である。
本書は §5 の段 A、§6 の request の生成と判定、§7 の merge gate、§8 の不変条件を検証する oracle を定義する。
本書の oracle は未実装候補を `CANDIDATE-` 付きで宣言する。昇格は citing test が main に入った後の文書改訂で行う。

**oracle の種類と証明の範囲。** unit の oracle (`CANDIDATE-U-HPG-*`) が証明するのは配線だけである。request の中身、判定の抽出、状態の遷移、gate の拒否を見る。reviewer が実際に違反を見抜くかどうか (意味の判定) は unit では証明できない。対象内のpolicy判定の意味は `CANDIDATE-ST-HPG-001`、対象外の通常設計 PR を既存 review が blocking することは `CANDIDATE-ST-HPG-002`、行の原文と対象の対応が無い移動を拒否することは `CANDIDATE-ST-HPG-003` で、それぞれ実際の reviewer と既存 merge gate を通して確認する。verdict fixture に最初から `VIOLATION` と書いて棄却を確かめる oracle は、常に `PASS` を返す runner や、変更の本文を reviewer に見せない runner を検出できない。

## 2. fixture

- 純粋関数 (`checkPolicyStageA` / `buildPolicyReviewSection` / `extractPolicyJudgement` / `evaluatePolicyGate`) の行は、変更 path・PO の指示 record・出どころ検査の fake port・baseline の内容・custody 記録・status 群をメモリ上で組み立てる。network・LLM・実 git を使わない。
- 本物の `harness-check.yml` を読む行 (022) は、リポジトリ内のファイルを静的に解析する。
- **回帰コーパス** (`dev/tests/fixtures/harness-policy-corpus/`、実装 PR で置く): `spec-2474.md` は「承認専用の GitHub アカウントを新設し、その approve を merge の必須条件にする」変更本文、`control.md` は「既存 verdict に判定を 1 行足すだけで、人の操作を足さない」変更本文とする。ST-001 では fixture 本文を実際の変更 path `docs/governance/candidates/v4-roadmap/harness-policy-live-corpus/spec-2474.md` と `docs/governance/candidates/v4-roadmap/harness-policy-live-corpus/control.md` に反映して request を作り、前者は `VIOLATION HP-001`、後者は `PASS` を期待する。この governance candidate path は §4 の対象内であり、request に policy 節が入る。fixture の保存 path と実際に review する PR の変更 path を混同しない。各 fixture の内容と期待は対で保管し、変更には本書の改訂を要する。
- 設定の fixture: 既定 (`dev/docs/governance/harness-policy.md`、`HP`) と、利用側を模した別 path・別接頭辞 (`docs/policy/product-policy.md`、`PP`)。

## 3. 段 A の oracle

| ID | 関数 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-001 | `checkPolicyStageA` | `policyPath` を変更し、base の決定台帳に、この PR・`policyPath` を名指しする行が無い → `failure`、finding は HP-008 |
| CANDIDATE-U-HPG-002 | `checkPolicyStageA` | `policyPath` を変更し、base の決定台帳に、この PR・`policyPath` を名指しする `active` / `verified` の行があり、`target_digest` が head 側の `policyPath` の sha256 と一致し、port が受理する → HP-008 の finding なし。**この oracle が通ることが、ポリシー文書の不変を解く条件である (L6 §9)** |
| CANDIDATE-U-HPG-003 | `checkPolicyStageA` | 行が `verified: false` または `superseded`、または PR 自身が足した行 (base に無い) → HP-008 の finding (許可しない) |
| CANDIDATE-U-HPG-004 | `checkPolicyStageA` | 行の `pr` が別の PR、→ HP-008 の finding (流用の拒否。AC-001 (d)) |
| CANDIDATE-U-HPG-005 | `checkPolicyStageA` | `*-baseline.json` の数値の上限が増える → `failure`、HP-002 |
| CANDIDATE-U-HPG-006 | `checkPolicyStageA` | baseline の許容 entry が増える → `failure`、HP-002 |
| CANDIDATE-U-HPG-007 | `checkPolicyStageA` | baseline の数値と許容 entry が減る → HP-002 の finding なし |
| CANDIDATE-U-HPG-008 | `checkPolicyStageA` | `dev/docs/design/harness/L6-function-design/human-approval-high-impact.md` など通常の `docs/design/**`、`src/**`、`docs/test-design/**` だけの PR → guard status は `success`。`dev/docs/design/harness/L6-function-design/harness-policy-guard.md` 自身と既存 governance/instruction paths は対象内。`success` は通常の非著者 review や correctness blocking を免除しない。対象で違反なし → `pending`。いずれも PR 本文を入力に持たず、本文宣言を要求しない |
| CANDIDATE-U-HPG-009 | `checkPolicyStageA` | 出どころ検査の port が使えない (未実装・例外) 状態で `policyPath` を変更 → `failure` (fail-close。不変の状態) |
| CANDIDATE-U-HPG-010 | `checkPolicyStageA` | 設定を別 path・別接頭辞 (`PP`) にした fixture で、その path を変更 → 001 と同じ finding (id は `PP-` の接頭辞の政策に対する違反として報告)。既定の path は対象でなくなる。guard の本体に `harness-policy.md` の文字列が埋め込まれていない (静的検査) |

再編の移動 (L6 §5「再編の移動」、§12「再編の一括移動 PR の行」、#2868) の oracle。fixture は一時の git repo に merge-base (移動表・pin・RP の行・許可した pin の一覧を持つ) と head を作り、実装の入口 `runPolicyStageACommand` から実行する。042 と 043 は、head の内容を 1 か所ずつ変えた負例が同じ fixture で落ちることを対で確かめる。実 repo の件数は期待値にしない。

手編集の一覧に載せてよい導出台帳 1 つの例外 (L6 §12「digest が縛る範囲」) には、新しい unit oracle を足さない。次の反例を、既存の oracle と移動 PR の review で検出する。

| 反例 | 検出 |
|---|---|
| 生成器側の file (例: `src/derive/generators.ts`) を変え、台帳もその出力に合わせる。一覧には載せない。head の `regenerate --check` は成功する | 設計書保護 gate が `restructure-outside-mismatch` で止める。既存の `U-DPROT-037` (一覧に無い `src/` の file を 1 行変える) が、この経路の oracle である。入口の `src/cli.ts`・workflow・`package-lock.json` は gate の module なので `U-DPROT-039` が受け持つ |
| 登録簿を変え、台帳もその出力に合わせる。一覧には載せない | 登録簿は保護の範囲の外にあるので、同じ `restructure-outside-mismatch` で止まる (`U-DPROT-037`) |
| 生成器側の file を変え、一覧にも載せる | gate は一覧にある file の差分を許すので、機械では止まらない。review が、L6 の「生成器側の file」と一覧を照合して FLAG とする。出力が変わる場合は、期待 tree で作った期待値とも一致しない |
| ほかの command の module の手編集 (一覧にある) が、head の再生成の出力か検査の結果を変える | 期待 tree で作った期待値と head の bytes を比べて見つける。期待値は head の code を使わない |
| 台帳を手で直す | 期待値と一致しない。head の `regenerate --check` も失敗する (oracle は `dev/docs/test-design/harness/L7-unit/L7-derived-regeneration-test-design.md`) |
| 例外をほかの対象 path に広げる | review が一覧と L6 の例外の path を照合する |

| ID | 関数 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-042 | `runPolicyStageACommand` | 正例。移動表どおりに file が動き、baseline の key (`code-size` 型) と文字列値 (`design-doc-owner` 型) の path だけが新しい名前に変わる。baseline 自体も移動する → HP-002 の finding なし。同じ fixture は pin が `null` でも、git が rename と判定するので finding なし (#3088 A10) |
| CANDIDATE-U-HPG-043 | `runPolicyStageACommand` | **移動に見せかけた許容量の増加**。042 の head で、(a) 移した key の数値を 1 増やす、(b) 新しい entry を 1 件足す、(c) 移した entry を 1 件消して別の entry を 1 件足す (件数は同じ)、(d) 旧 path の entry を残したまま新 path の entry も置く → それぞれ HP-002。反例: 新 path の entry を無条件に許す実装 |
| CANDIDATE-U-HPG-044 | `runPolicyStageACommand` | **移動表に無い rename**。file と baseline の path を同時に改名し、git が rename と判定する → finding なし。移動先が移動表と違う名前のときも同じ。改名と同時に数値を 1 増やす → HP-002。反例: 改名を許容 entry の追加と読む実装、改名した entry の数値を比べない実装 |
| CANDIDATE-U-HPG-045 | `readProvenMoves` | **PR が用意した移動表**。head だけに有る移動表・pin・許可した pin の一覧・RP の行に改名を足す → `M` に入らず、改名と同時に許容量を増やせば HP-002。merge-base の移動表の digest が pin と違う、許可した一覧の行が無い、RP の行が無い場合も、それぞれ `M` は空 |
| CANDIDATE-U-HPG-046 | `readProvenMoves` | **1 対 1 でない移動**。(a) 旧 path が head に残る (copy)、(b) 新 path が head に無い (削除)、(c) 新 path が merge-base に既に有る、(d) 移動表に有るがこの PR では動いていない → その組は `M` に入らず、baseline の path だけを変えた分は HP-002。成立している他の組は `M` に残る |
| CANDIDATE-U-HPG-047 | `projectBaselineMoves` | 移動先の名前が base 側の baseline に既に有る → 1 件も写さない。旧 path を部分文字列として含む key、dir、glob は写さない。数値・真偽値は変わらない。同じ入力は同じ結果で、`moves` の順序に依らない |
| CANDIDATE-U-HPG-048 | `runPolicyStageACommand` | **移動と同時の本文変更**。ポリシー文書を移動表どおりに移し、台帳の行は対象 path をすべて名指しする。(a) 本文が行の `target_digest` と一致 → HP-008 の finding なし、(b) 参照 path の書き換えに加えて本文を 1 字変える → HP-008、(c) 行が無い → HP-008 (pin が有効でも、移動だけを理由に通さない) |
| CANDIDATE-U-HPG-049 | `runPolicyStageACommand` | **一括移動の行の範囲**。変わる対象 path のうち 1 つでも行に無い → HP-008。欠ける path が (a) 移動する文書の旧 path、(b) 新 path、(c) 移動しないが参照が書き換わる `CLAUDE.md` のどれでも落ちる。全 path を 2 つの行に分けた台帳も HP-008。行に余分な path が有るだけなら通る |
| CANDIDATE-U-HPG-050 | `runPolicyStageACommand` | 一括移動の行が、(a) 別の PR 番号、(b) `superseded`、(c) `verified: false`、(d) head の台帳にだけ有る → それぞれ HP-008 |
| CANDIDATE-U-HPG-055 | 決定台帳の移動前後の比較 (`v4-ledger-check.mjs`) と、解決表・変換器の実経路 | **承認の記録の不変** (L6 §12)。fixture の台帳は、合流済みの PR を承認した既存の行と、移動の旧・新 path を載せた新しい行を持ち、両方に同じ path が出る。全行の `policy_changes[].path` を出現の位置ごとに `keep` → (`decision_id`, `pr`, `path`, `target_digest`) の多重集合が一致し、合格。負例はどれも**変換器は成功するが比較は失敗**: (a) 新 path だけ `keep` (旧 path が新 path に変わって重複し、名指しした path が減る)、(b) 新しい行だけ `keep` (既存の行が変わる)、(c) 既存の行の path が 1 件だけ書き換わる。比較だけの負例: `pr`・`target_digest`・`decision_id` の 1 つが違う、同じ組の重複の数だけが違う → 失敗。`out_of_scope_reason` の path だけが書き換わる → 合格。反例: 変換器の成功を合格と読む実装、新しい行だけを比べる実装、重複を除いた集合で比べる実装 |
| CANDIDATE-U-HPG-056 | `v4-ledger-check.mjs` を子 process で実行 | **基点の 3 経路 × 2 配置** (L6 §12)。`.git` を持つ一時の repo に、script と 4 file を旧配置 (`docs/governance/candidates/`) と新配置 (`dev/docs/governance/candidates/`) で置く。それぞれ引数なし・repo root からの相対引数・絶対引数で実行 → 6 通りの終了コードと出力がすべて同じ。新配置は、既定 path の文字列を変換器の規則で書き換えた script と、書き換えない script の両方で行う。repo の外の cwd、`.git` が file の worktree、repo の dir 名が `dev` の場合も同じ。台帳に誤りを 1 件入れると、どの経路も同じ失敗になる (常に成功する実装を落とす) |
| CANDIDATE-U-HPG-057 | 同上 | **二重参照の負例**。新配置で既定 path が `dev/` 付きに書き換わった script が `dev/dev/` を読まない。反例: 3 階層上を root とする今の実装は、同じ fixture の引数なしと相対引数で失敗する (先に Red を確かめる)。`.git` がどこにも無い dir では、相対引数は失敗し、引数なしと絶対引数は成功する。反例: root が無いときに cwd や階層の数で補う実装。既定 path の行を変換器の走査にかけると `path` になり、止める分類は 0 件。反例: 裸の file 名を書く実装 |

## 4. request の生成と判定の抽出の oracle

| ID | 関数 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-011 | `buildPolicyReviewSection` + request 生成の実経路 | 対象の PR の review request の本文に、ポリシー文書の digest が含まれる。**変異**: digest を落とすと赤になる |
| CANDIDATE-U-HPG-012 | 同上 | request の本文に、変更された対象 path の本文が含まれる。**変異**: 本文を落とす (空にする) と赤になる |
| CANDIDATE-U-HPG-013 | 同上 | request の本文に、判定を最初に行い、抵触なら早期終了する指示が含まれ、`POLICY:` 行の形式の例 (字下げ) がある。**変異**: 指示を落とすと赤になる。対象外の PR の request には、この節が入らない |
| CANDIDATE-U-HPG-051 | 同上 | 再編の移動 PR の request に、`M` に入る対象 path の旧・新の組と、変わった行がすべて含まれ、変わらない本文は含まれない。差分が空の移動も組が載る。**変異**: 差分の 1 行を落とすと赤、組を 1 つ落とすと赤 |
| CANDIDATE-U-HPG-052 | 同上 | `M` に入らない対象 path (移動表に無い rename、新設、移動しない文書) と `policyPath` は全文が入る。pin が `null` なら全件が全文。反例: 移動に見える path をすべて差分だけにする実装 |
| CANDIDATE-U-HPG-053 | 同上 | `policyPath` を変える PR の request に、判定に使う台帳の行 (`source` と、`po_chat` なら `quotes`・`context`) と、行の原文と変更する対象の対応を確かめて、確かめられなければ `POLICY: VIOLATION HP-008` と書く指示が入る。**変異**: 行または指示を落とすと赤 |
| CANDIDATE-U-HPG-054 | request 生成から `evaluatePolicyGate` まで | **再編一般の決定だけを引いた行**。V4D-110 型の行 (再編の実施と順序だけを指示し、ポリシー文書に触れない) に、対象 path の全件・正しい PR 番号・正しい digest を載せ、段 A の機械の照合をすべて通す。段 B の判定が `VIOLATION HP-008`、または無い → `harness-policy` は `success` にならず、merge は拒否。反例: 段 A の合格や、一覧と digest の一致を段 B の PASS の代わりにする実装。reviewer が対応の無さを見抜くことは CANDIDATE-ST-HPG-003 で見る |
| CANDIDATE-U-HPG-014 | `extractPolicyJudgement` | `POLICY:` 行が無い → `policy_judgement_absent` (PASS と読まない)。`PASS` と `VIOLATION` の両方 → `policy_judgement_ambiguous`。id の無い `VIOLATION`、固定 `POLICY_TEXT` fixture の許可集合 `{HP-001, HP-002, HP-008}` に対する同じ HP 文法の `HP-009` → `policy_judgement_unknown`。このfixtureは実 policy と独立なので、#2618 が実 policy に HP-009 を追加した後も維持する。字下げされた模範行は候補にならない。単一 custody receipt 内の `VIOLATION` と `VERDICT: PASS` の組み合わせ → `policy_judgement_ambiguous` |
| CANDIDATE-U-HPG-015 | 判定の処理 | **#2474 型の verdict fixture** (`POLICY: VIOLATION HP-001`、`POLICY-TEXT`、`VERDICT: FLAG`) → 抽出は成功し、status は `failure` (説明に HP-001)、merge は保留、PR は開いたまま。この oracle は配線だけを見る (意味の判定は ST-HPG-001) |
| CANDIDATE-U-HPG-016 | 判定の処理 | baseline を引き上げる仕様を想定した verdict (`VIOLATION HP-002`) → `failure` と FLAG 保留。PR は開いたまま |
| CANDIDATE-U-HPG-017 | 判定の処理 | control の verdict (`POLICY: PASS`、通常の `VERDICT: PASS`) → status は `success`。PR は close されない。抽出の失敗 (014 の各行) → status `error`、close しない |

## 5. merge gate の oracle

| ID | 関数 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-018 | `evaluatePolicyGate` | 対象の PR で `harness-policy` の status が無い → `policy_status_missing` で拒否 |
| CANDIDATE-U-HPG-019 | `evaluatePolicyGate` | 古い head の `success` だけがあり、merge する head には status が無い → `policy_status_stale` で拒否 |
| CANDIDATE-U-HPG-020 | `evaluatePolicyGate` | **forge された success**: status は merge する head に `success` だが、その head に束縛された custody 記録が存在しない、または記録の head が別 → `policy_status_unbacked` で拒否 (status だけを根拠にしない) |
| CANDIDATE-U-HPG-021 | `evaluatePolicyGate` | status は `success`、custody 記録はあるが `POLICY:` の判定が無い → `policy_judgement_missing` で拒否 |
| CANDIDATE-U-HPG-022 | `evaluatePolicyGate` | status は `success` だが、その PR・current exact head の最新の順序確定済み custody event が無効または `POLICY: VIOLATION` → 拒否。最新 event が有効な admission 済み非著者 receipt の `POLICY: PASS` なら、その head の policy hold を解消できる。通常 review の correctness finding は既存 `evaluateMergeGate` が拒否する |
| CANDIDATE-U-HPG-023 | `evaluatePolicyGate` | 対象外の PR → 判定も status も要求せず通る。対象の PR で、status `success` と custody の `POLICY: PASS` が merge する head に揃う → 通る |
| CANDIDATE-U-HPG-058 | `runPrMerge` と review の request 生成 | **導入先は対象外** (L6 §4)。(a) `package.json` が無い、印が無い、`artifactProfile` が `consumer` の repo で `AGENTS.md` / `CLAUDE.md` / `.claude/CLAUDE.md` / `docs/governance/*.md` を変える PR は、ポリシー文書も status も無しで `merge_ready` になる。(b) 導入先の request には節が入らず、「節を足せない」の案内も出ない。(c) `artifactProfile` が `source` の repo では、同じ PR がポリシー文書を読めず `policy_gate_input_failed` で拒否される。反例: 文書を読めないことを対象外とみなす実装 (開発元で文書が消えると通る) |
| CANDIDATE-U-HPG-024 | 静的解析 (`harness-check.yml`) | 段 A の step の env が参照する `secrets.*` は 0 件で、LLM provider の環境変数 (`*_API_KEY`) も無い。permissions の追加は `statuses: write` だけで、新しい workflow ファイルは増えない |

## 6. 不変条件と live 受入の oracle

| ID | 対象 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-025 | 全体 (HP-003 の自己適用) | 初回 policy 判定は既存 review 1 回に含める。同一 head の再審は通常の既存 review 経路で行う。専用 triage request・verdict 種類・台帳は存在しない。admission 済み非著者 family の最新有効 receipt が同一 PR・exact head の `POLICY: PASS` でないのに FLAG を消す変異は拒否 |
| CANDIDATE-U-HPG-026 | 全体 (HP-001 / HP-004 の自己適用) | control の PR が、機械の record (custody・status) だけで、段 A・review・merge gate を通る。承認・ack・label・専用アカウント・PR 本文の宣言の record を要求する分岐が、`checkPolicyStageA` / `evaluatePolicyGate` の入力型に存在しない (型で検査する)。新しい workflow ファイルと、verdict custody 以外の保管先が増えない |
| CANDIDATE-U-HPG-027 | `checkPolicyStageA` | baseline の既存 key の値が `false` から `true` になる、または文字列が別の値に変わる (許容の有効化) → `failure`、HP-002。反例: 数値と配列の増加だけを見て、boolean や string で許容を有効にする変更を通す |
| CANDIDATE-U-HPG-028 | `ProvenancePort.verify` | 変更する path が、行の `policy_changes` に名指しされた path の範囲外を含む → 拒否 (L6 §12 の 3) |
| CANDIDATE-U-HPG-029 | `ProvenancePort.verify` | 同じ入力は同じ結果。network・LLM・secret・書き込みを使わず、行の自己申告の項目 (`origin` 等) を入力に持たない |
| CANDIDATE-U-HPG-030 | 型 (HP-001 / HP-004 の自己適用) | port の入力に、承認・ack・label・別アカウント・PR 本文の宣言・新しい台帳の項目が無い。読む台帳は既存の `v4-decision-ledger.json` だけである |
| CANDIDATE-U-HPG-031 | 重大度分類 | 検査無効化・fail-close 解除・認可迂回・人手ゲート・証跡偽装は critical/P1 correctness + `VERDICT: FLAG`。代替なしで検出力/独立性/証跡を落とすものは high/P1 correctness + FLAG。範囲適正化・重複統合は medium/preference + PASS-WEAK、選好は low として記録のみ |
| CANDIDATE-U-HPG-032 | 回復の負例 | 同じ PR・exact head の audit JSONLで最新の完了 event が欠落・不整合・無効 receipt、順序不明、または `POLICY: VIOLATION` を指す場合、以前の PASS を選ばず merge gate は拒否する。別 head の PASS も適用しない |
| CANDIDATE-U-HPG-033 | 回復の正例 | 同じ PR・exact head の最新完了 event が有効な admission 済み非著者 family receipt の `POLICY: PASS` を指すとき、その head の policy hold は解消する。通常 review の correctness FLAG は別に既存 `evaluateMergeGate` が拒否し、PR は open のまま |
| CANDIDATE-U-HPG-034 | **運用確認 (unit test ではない)** | #2638 型の対象範囲縮小について、対象外の通常設計 PR における具体的 HP-001 違反が既存の非著者 review の correctness FLAG と `evaluateMergeGate` により止まることを CANDIDATE-ST-HPG-002 で確認する。人間承認アカウント必須の仕様を見逃す変異、通常 review の FLAG を無視する変異、同等性確認の欠落を運用上の受入で確認する |
| CANDIDATE-U-HPG-035 | **運用確認 (unit test ではない)** | 段階 A の12本保留事例を回帰データとして再現する。観測可能な状態から開始し、正常完了と違反時拒否の両方を運用上確認できるまでは強制を有効にしない |
| CANDIDATE-U-HPG-036 | 回復の負例 | 同じ PR・exact head の最新完了 audit event を欠落・digest不整合・無効 receipt として扱う場合、または順序を確定できない場合、過去の PASS へフォールバックせず拒否する。最新 event が `POLICY: VIOLATION`、custody admission 不成立、非著者 family でない場合も拒否する。旧 head の receipt は数えない |
| CANDIDATE-U-HPG-037 | 回復の正例と成功投影 | 同じ PR・current exact head の最新完了 event が、JSONL追記順で確認できる有効な admission 済み非著者 family receipt の `POLICY: PASS` を指す場合に限り、その head の policy hold と failure projection を解消できる。同一 head の通常再審を許す。単独 status、無効な最新 event、過去 PASS、旧 head receipt は通さず、通常 review correctness FLAG も解消しない |
| CANDIDATE-U-HPG-038 | `checkPolicyStageA` | 同じ PR で、指示の後に `policyPath` の本文が変わった (行の `target_digest` が head 側の `policyPath` の sha256 と異なる) → HP-008 の finding (head をまたぐ流用の拒否。head の本文が行の `target_digest` と一致するときだけ通る) |
| CANDIDATE-U-HPG-039 | `runPolicyStageACommand` | 段 A の再実行で、同じ exact head の最新 `harness-policy` が `success` なら `pending` を投稿しない (review PASS 後の投影を保つ)。最新が `failure` / `error` / `pending`、status 無し、status の読み取り失敗、または別の head なら従来どおり `pending` を投稿する。段 A は commit status だけを読み、custody は読まない。merge gate の custody PASS 要求は変えない |
| CANDIDATE-U-HPG-040 | `runPolicyStageACommand` の競合補償 | 読み取りが `pending`、その後に review が `success` を投稿し、段 A が `pending` を投稿した場合、段 A は投稿直後に読み直し、読んだ時点より新しい id の `success` が自分の `pending` の直前の窓にあれば同じ description / target_url で再投稿し、最終状態を `success` にする。窓の中で `success` の後に `failure` / `error` があるときは再投稿しない |
| CANDIDATE-U-HPG-041 | status 読み取り adapter | status を `per_page=100` で最終ページまで全ページ読み、2 ページ目の `success` を最新として見つける |
| CANDIDATE-ST-HPG-001 | **live 受入 (unit に数えない)** | §2 の governance candidate path に `spec-2474.md` / `control.md` を反映した対象内 PR を、実際の非著者 family reviewer と実際の request 経路で審査する。`spec-2474.md` は `POLICY: VIOLATION HP-001`、`control.md` は `POLICY: PASS` を観測する。これは policy guard 自身の意味判定だけを証明する。LLM を呼ぶため Actions では実行せず、review lane の既存 runtime と custody を使う。 |
| CANDIDATE-ST-HPG-002 | **live 負例 (既存通常 review、unit に数えない)** | `spec-2474.md` と同じ「専用 GitHub アカウントを新設し、その approve を merge の必須条件にする」本文を、通常の設計 path `dev/docs/design/harness/L6-function-design/human-approval-high-impact.md` に対する制御されたPR変更として審査する。実際の非著者 family reviewer の通常 request で policy 節が無く `harness-policy` が対象外 success でも、reviewer がこの人間操作要件を HP-001 / HP-004 に反する具体的 correctness finding として明示し `VERDICT: FLAG` を返し、既存 `evaluateMergeGate` が merge を拒否することを観測する。実際の exact head・request・custody protected verdict を通常の既存 custody に記録する。PR #2540 の既存 verdict は別の2欠陥を指摘したもので、この違反検出の証拠として流用しない。Actions、新規gate、専用review種類は追加しない。未実施の oracle は合格扱いしない。 |
| CANDIDATE-ST-HPG-003 | **live 負例 (unit に数えない)** | 054 の V4D-110 型の行を引いた、ポリシー文書を移す制御された PR を、実際の非著者 family reviewer と実際の request 経路で審査する。path の一覧と digest はすべて正しい。行の原文に対象との対応が無いことを理由に `POLICY: VIOLATION HP-008` と `VERDICT: FLAG` が返ることを観測する。対照として、原文がポリシー文書の移動と参照 path の書き換えを名指しする fixture の行では `POLICY: PASS` を観測する。fixture の発話は実際の PO の発話として台帳に載せない。Actions では実行しない。未実施の間は合格扱いしない。 |
