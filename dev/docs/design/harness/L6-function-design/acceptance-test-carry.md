---
title: "リリース受入の選択と事前検査 (FR-065 / AC-078)"
layer: L6
sub_doc: function-spec
artifact_type: design_doc
status: confirmed
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-acceptance-test-carry-test-design.md
related_l0: dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md
next_pair_freeze: L7
issue: 2470
owner: PM
---

> **L6 contract marker (draft):** `classifyAcceptanceSource(documents)`, `readAcceptanceSource(sourceInventory, baseline, ciRecord)`, `deriveAcceptanceRunPlan(input, impactGraph)`, `preflightAcceptanceEnvironment(at, observed)`, `executeAcceptancePlan(...)` は UTV4-FR-065 / UTV4-AC-078(a,c,d) の判定境界である。読み取り関数と計画関数は純粋、実行調整関数だけが登録済みexecutorを呼ぶ。ツール導入、権限変更、catalog生成、GitHub操作、release判定の永続記録は行わない。候補 oracle の詳細は対の L7 文書に置く。

## 関数契約

以下は未実装の目標契約であり、実装時に名前や内部表現を変える場合も入出力の意味と安全条件を保つ。各関数は入力を変更しない。reader・planner・preflightは純粋で外部I/Oを行わず、executorを呼ぶのは実行調整関数だけとする。GitHub操作やrelease判定の永続記録は行わない。

```ts
type DeclarationFindingCode =
  | "source_document_missing"
  | "baseline_declaration_missing"
  | "duplicate_declaration_id"
  | "invalid_declaration_row"
  | "acceptance_ci_mismatch"
  | "unresolved_source_at_id"
  | "missing_required_field"
  | "invalid_requirement"
  | "invalid_dependency_path"
  | "unknown_execution_kind"
  | "invalid_condition";
type DeclarationFinding = Readonly<{ id: string | null; code: DeclarationFindingCode; fields: readonly string[] }>;
type LegacyDeclaration = Readonly<{ id: string; rowDigest: string; missingFields: readonly string[] }>;
type AcceptanceSourceDocument = Readonly<{ path: string; markdown: string; graphMentionIds: readonly string[] }>;
type CiAcceptanceRecord = Readonly<{ expectedAts: readonly string[]; executedAts: readonly string[] }>;
type PriorAcceptanceResult = Readonly<{
  atId: string;
  outcome: "PASS" | "PASS-WEAK" | "FAIL";
  releaseHead: string;
  declarationDigest: string;
  dependencyFingerprints: ReadonlyMap<string, string>; // keyは正規化済みdependency path
  inputFingerprint: string;
  environmentFingerprint: string;
  evidenceBinding: "exact" | "weak" | "missing";
}>;
type RegisteredExecutionKind = string; // 登録済みexecutor registryのキー。未登録値はfinding。
type DeclarationValidation = Readonly<{
  valid: readonly ValidDeclaration[];
  legacyUnclassified: readonly LegacyDeclaration[];
  invalid: readonly DeclarationFinding[];
  findings: readonly DeclarationFinding[];
  sourceAtInventory: SourceAtInventory; // CI照合の唯一の分母は declaredAtIds
  expectedAts: readonly string[];
  executedAts: readonly string[];
}>;
type ValidDeclaration = Readonly<{
  id: string;
  requirements: readonly string[];
  dependencyPaths: readonly string[];
  dependencyCompleteness: "complete" | "unknown";
  executionKind: RegisteredExecutionKind;
  environment: Readonly<Record<string, unknown>>;
  inputContract: Readonly<Record<string, unknown>>;
  mandatoryWhen: Readonly<Record<string, unknown>>;
  acceptanceConditions: readonly Readonly<Record<string, unknown>>[];
  declarationDigest: string;
}>;
type Baseline = Readonly<{ commit: string; rowDigests: ReadonlyMap<string, string> }>; // keyは documentPath#AT-ID

type SourceDeclaration = Readonly<{ id: string; documentPath: string; rowText: string; cells: readonly string[]; syntax: "bold_table" | "backtick_table" | "consumer_checklist" }>;
type SourceAtInventory = Readonly<{
  documentPaths: readonly string[];
  declarations: readonly SourceDeclaration[];
  declaredAtIds: readonly string[]; // declarationsから導出。CI照合の唯一の分母
  graphMentionIds: readonly string[]; // buildImpactGraphの本文regexが得た生ID集合
  referenceOrExampleAtIds: readonly string[]; // 文中・例・旧手順として言及されたID
  unresolvedAtIds: readonly string[]; // 宣言位置のように見えるが有効な宣言行へ解決できないID
}>;
classifyAcceptanceSource(
  documents: readonly AcceptanceSourceDocument[],
) => SourceAtInventory;
readAcceptanceSource(
  sourceInventory: SourceAtInventory,
  baseline: Baseline,
  ciRecord: CiAcceptanceRecord,
) => DeclarationValidation;

type RunPlanInput = Readonly<{
  currentBase: string;
  candidateHead: string;
  changedPaths: readonly string[] | null;
  declarations: DeclarationValidation;
  priorAcceptedHead: string | null;
  priorResults: readonly PriorAcceptanceResult[];
  candidateDependencyFingerprints: ReadonlyMap<string, string>; // keyは正規化済みdependency path
  candidateInputFingerprint: string;
  candidateEnvironmentFingerprint: string;
}>;
type ImpactGraph = Readonly<{ head: string; readPathsByAt: ReadonlyMap<string, readonly string[]> }>;
type AtDisposition = "required" | "carry_eligible" | "legacy_unclassified" | "invalid" | "not_applicable";
type RunBinding = Readonly<{
  currentBase: string;
  candidateHead: string;
  priorAcceptedHead: string | null;
  priorDependencyFingerprints: ReadonlyMap<string, string> | null;
  candidateDependencyFingerprints: ReadonlyMap<string, string>;
  priorInputFingerprint: string | null;
  candidateInputFingerprint: string;
  priorEnvironmentFingerprint: string | null;
  candidateEnvironmentFingerprint: string;
}>;
type AtPlan = Readonly<{ id: string; disposition: AtDisposition; reasons: readonly string[]; binding: RunBinding }>;
type AcceptanceRunPlan = Readonly<{ ats: readonly AtPlan[]; findings: readonly DeclarationFinding[] }>;

deriveAcceptanceRunPlan(input: RunPlanInput, impactGraph: ImpactGraph) => AcceptanceRunPlan;

type EnvironmentObservation = Readonly<{ key: string; value: unknown; source: string }>;
type PreflightResult = Readonly<{ status: "ready" | "blocked"; reasons: readonly string[] }>;

preflightAcceptanceEnvironment(at: ValidDeclaration, observed: readonly EnvironmentObservation[]) => PreflightResult;

type ExecutionResult = Readonly<{ atId: string; outcome: "PASS" | "FAIL" | "BLOCKED"; reasons: readonly string[] }>;
type AcceptanceReleaseResult = Readonly<{
  results: readonly ExecutionResult[];
  carriedAtIds: readonly string[]; // carry_eligibleで今回再実行しなかったID
  complete: boolean; // すべて評価済みか。FAIL outcome自体はcompleteをfalseにしない。
  incompleteAtIds: readonly string[];
}>;
executeAcceptancePlan(
  plan: AcceptanceRunPlan,
  preflightByAt: ReadonlyMap<string, PreflightResult>,
  executors: ReadonlyMap<RegisteredExecutionKind, (at: ValidDeclaration) => ExecutionResult>,
  declarations: ReadonlyMap<string, ValidDeclaration>,
) => AcceptanceReleaseResult;
```

`classifyAcceptanceSource` は3文書のmarkdown本文と各文書から得たgraph IDを受ける純粋関数で、宣言行・本文参照/例・未解決言及の3集合を返す。宣言行は、主L12の先頭セルが `| **AT-[A-Za-z0-9-]+** |` に一致する表行、consumer/pack L12の先頭セルが `| \`AT-[A-Za-z0-9-]+\` |` に一致する表行、consumer L12の `## 未検証の確認` 節で、行頭が `- \`AT-CANARY-UPGRADE-[A-Za-z0-9-]+\` (対象:` に一致する箇条書きに限定する。IDを固定allowlistにせず、適正な宣言位置で新しいIDが出たら宣言候補として抽出し、baselineに無い場合はfindingにする。宣言位置らしいが形式不正な候補は unresolvedAtIds に残す。既存宣言IDへの通常の本文参照は宣言候補にしない。90d9e935 をこの抽出式で照合すると、主表118件、consumer表2件、pack表2件、checklist固有5 IDで計127 ID、宣言行の重複IDは0件。6番目の箇条書き `- \`AT-CANARY-UPGRADE-005\` の (3) 計測` は `(対象:` を持たず、表に既に宣言されたIDへの参照なので追加宣言にしない。基準tree `67aa70cb9904b452accc7f3d6f52cbd309844b73` は同じ3文書・同じ抽出式でrow digestを採り、keyはdocumentPath#AT-IDとする。

`readAcceptanceSource` は分類済みinventory、baseline、CI記録を検証する純粋関数である。`sourceAtInventory.declaredAtIds` だけを宣言集合およびCI照合の唯一の分母にする。graphMentionIdsは `buildImpactGraph` の本文regexによる別集合であり、宣言母数へ混ぜない。未解決IDは finding に残し、releaseをcompleteにしない。

`buildImpactGraph` の `\\bAT-[A-Za-z0-9-]+` は本文の言及抽出であり、宣言抽出ではない。90d9e935 の実測は文書別ユニーク生ID 129 / 14 / 4 (合計延べ147、union143)、主L12の太字表宣言は118件だった。生集合には `AT-ID` / `AT-NFR-XX` の例、`AT-ENGINE-*`、終了した `AT-CANARY-UPGRADE-007` などの参照・例も含まれる。したがって graphMentionIds を母数や有効ATとして数えず、宣言行から得る declaredAtIds と区別する。宣言位置外の言及は referenceOrExampleAtIds として扱い、ATの分母に含めない。宣言位置らしいがIDを宣言行へ対応づけられないもの、または基準宣言が消えたものは unresolvedAtIds と finding に残し、legacy/invalid のどちらかへ勝手に吸収しない。CI expected/executed集合は宣言ID集合と比較し、未解決IDがあればreleaseをcompleteにしない。`expectedAts` と `executedAts` が空なのに宣言集合が空でない場合もCI照合findingとする。

`readAcceptanceSource` の全findingは `AcceptanceRunPlan.findings` へ伝播する。`mandatoryWhen` が今回のreleaseに適用されない有効ATは `not_applicable` とし、実行・carryの対象にしない。`deriveAcceptanceRunPlan` は環境観測を受けないため `blocked` を返さない。環境不適合は `preflightAcceptanceEnvironment` の結果であり、必須ATの実行を止める。identity/graph不明や未解決IDは理由付きfindingを計画へ残し、関連ATは再実行可能なら `required` とするが、その実行だけで全体をcompleteにしない。`executeAcceptancePlan` はpreflight成功済みの `required` ATだけを登録済みexecutorへ渡し、carry対象やblocked/legacy/invalid/not_applicableを実行しない。未評価ATとは、必須なのにpreflight blocked/欠落、executor結果欠落、または計画findingが妨げて評価できないATを指す。carry済みIDは `carriedAtIds` に、未評価IDは `incompleteAtIds` に記録し、`not_applicable` はどちらにも含めない。plan finding、未解決ID、または未評価ATが1件でもあれば `complete=false`。

### 事前条件・事後条件・不変条件

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `classifyAcceptanceSource` | `(documents) => SourceAtInventory` | exact pathとmarkdown本文、対応するgraph ID集合を3文書分受ける。 | 上記の3形式だけを宣言として抽出し、文書別行、raw graph ID、本文参照/例、未解決IDを分離する。同じIDが宣言行に重複すれば重複を保って返し、後段のreaderがfindingにできる。 | pure/deterministic、I/O・executorなし。 | `CANDIDATE-U-ATCARRY-017–018` |
| `readAcceptanceSource` | `(sourceInventory, baseline, ciRecord) => DeclarationValidation` | inventoryはclassify関数の結果、baselineは固定基準commitと全宣言行digest、CI記録はexpected/executed ID集合。未知値・欠落値も入力として受ける。 | `declaredAtIds`を唯一のCI分母としてvalid / `legacyUnclassified` / `invalid` を返す。文書欠落、基準宣言消失、重複ID、必須項目欠落/不正、未知要件・未登録実行種別、不正path/条件、CI ID差分をfindingにする。未解決IDはreleaseをcompleteにしない。 | 入力を変更せず、例外を投げず、ファイルI/Oをしない。 | `CANDIDATE-U-ATCARRY-001–004, 014–016, 018` |
| `deriveAcceptanceRunPlan` | `(input: RunPlanInput, impactGraph: ImpactGraph) => AcceptanceRunPlan` | current base/head、変更path集合、candidate-head graph、宣言検証結果、prior head/result、candidate input/environment fingerprintを別識別値として受ける。変更pathまたはgraph headが不明/不一致でも拒否理由を作れる。 | 各ATにちょうど1 dispositionと理由を返す。mandatory_when不成立は`not_applicable`。carryはrelease適用済みの完全有効宣言、空の関連差分、candidate-headで再計算した全依存fingerprint・入力fingerprint・環境fingerprint一致、exact prior headに束縛されたPASS、同一宣言digestの全条件を満たす場合だけ。`currentBase`をprior headとして使わず、unknown/missing/weak/mismatchはcarryしない。executorを呼ばず、AT間で結果を流用せず、未分類ATを個別denyしつつ独立ATの判定を続ける。 | 出力は入力に対して決定的。変更を行わずexecutorを呼ばない。 | `CANDIDATE-U-ATCARRY-005–008, 013` |
| `preflightAcceptanceEnvironment` | `(at: ValidDeclaration, observed: readonly EnvironmentObservation[]) => PreflightResult` | atは検証済み宣言。observedは既存read-only observerの結果だけで、観測不能は省略または`unknown`。 | 全ての宣言前提が観測済みかつ適合するときだけ`ready`。欠落・unknown・false・版不適合は該当キーの理由を付けて`blocked`。 | 出力は決定的。例外を投げず、executor呼出し、install/auth/permission/host設定変更なし。宣言外runtimeへfallbackしない。入力を変更しない。 | `CANDIDATE-U-ATCARRY-009–011` |
| `executeAcceptancePlan` | `(plan, preflightByAt, executors, declarations) => AcceptanceReleaseResult` | 計画、各ATのpreflight結果、登録済みexecutor、検証済み宣言を受ける。 | preflight readyの`required`だけをexecutorへ渡す。blocked/legacy/invalid/not_applicable/carry対象は呼び出さない。未評価ATをIDで返す。`plan.findings`または未評価ATがあればcomplete=false。実行済みFAILはcompleteな結果として記録する。 | 宣言外executorを使わず、導入・認証・権限変更/fallbackをしない。結果を永続化せず、全体不完全を隠さない。 | `CANDIDATE-U-ATCARRY-009–013` |

L7候補oracleはこの対応表の各条件を実行可能な入力・期待出力へ落とす正本である。`PriorAcceptanceResult` は前回release head、宣言digest、pathをkeyとする全依存fingerprint、入力fingerprint、環境fingerprint、PASS種別、束縛強度を持つ。`RegisteredExecutionKind` は登録済みexecutor registryのkeyであり、未登録値は宣言findingとなる。上記の型名は契約を明確にするための型付き擬似署名であり、後続実装の既存ドメイン型を置き換える要求ではない。

# リリース受入の選択と事前検査 — 関数設計 (W12)

## 1. 範囲と正本

本契約は AC-078(a)(c)(d) を扱う。AT宣言を検証し、release時に既存の受入テスト正本を読み、今回の必須実行と前回 PASS の流用候補を分け、実行前にATの環境前提を検査する。受入catalogの手編集または生成である AC-078(b) は FR-065 のとおり保留する。このsliceでは生成JSON catalogを作らず、既存AT表も変更しない。

既存の正本は `docs/test-design/harness/L12-*.md` の全3ファイルである。宣言構文は §1 の主表・子表・consumer個別手順に限定し、他の本文中のAT文字列は例・参照として宣言に数えない。90d9e935 の3文書を実際の `buildImpactGraph` regexで読むと文書別の生IDは129 / 14 / 4、union143だが、これは本文言及集合であり宣言集合ではない。宣言位置の内訳は主表118件、consumer表2件、pack表2件、consumer個別手順5件の計127件。baseline `67aa70cb9904b452accc7f3d6f52cbd309844b73` もこの同じ宣言構文・3ファイルを対象にし、従来の「主表118件」を全体件数と混同しない。このcommitのAT IDと文書path込みの各宣言行digestから既存行を機械的に区別し、手書きallowlistは作らない。宣言欠落、例・参照、宣言位置の未解決IDを別状態にする。

- 必須フィールドが無い、または不正なATはすべてAT単位でdenyする。新規または意味の変わった行は `invalid`、契約導入前からあり変更されていない行は `legacy_unclassified` とする。どちらも受入済ATとして実行したり流用したりしない。AT IDと欠落/不正項目を示す。
- 移行レポートは、宣言済み・不正・未分類の旧AT・参照/例・未解決・今回必須・流用候補・実行不可の件数とAT IDを出す。現在の宣言位置規則で数えた宣言を一つの件数へ潰さず、すべてIDつきで報告する。対象範囲に未分類または未解決ATが残るrelease受入は `incomplete` とし、`complete` にしない。

既存L12表をAT IDの正本として維持する。catalog生成器や編集可能な生成物はここでは定めない。AC-078(b) の将来判断は、この宣言と検証契約を保つ。

## 2. 宣言契約

移行済みATは次の項目を宣言する。

| 項目 | 契約 |
|---|---|
| `id` | L12正本で一意に宣言される、空でないAT識別子。 |
| `requirements` | ATが検証するFR/AC/NFR/BRの完全な識別子を1件以上。 |
| `dependency_paths` | 正規化された有限のrepository-relative path集合。絶対path、上位移動、未解決glob、暗黙のcwd解釈は認めない。 |
| `dependency_completeness` | 実行時の全読取集合が既知のときだけ `complete`、それ以外は `unknown`。不明または動的依存は流用の根拠にできない。 |
| `execution_kind` | 登録済みの実行種別。不明な種別には実行器が無い。 |
| `environment` | 実行種別に必要な、機械検査可能な前提 (必要に応じてOS/ツール/版/能力)。 |
| `input_contract` | AT入力の形と取得元。不正または取得不能な入力は合格にならない。 |
| `mandatory_when` | release適用を含み、ATを必須とする条件の構造化表現。自由文を規則として解釈しない。 |
| `acceptance_conditions` | 観測可能な合格条件と必要な証跡。 |

検証は行ごとに行い、不足・不正な項目をすべて返す。別ATのメタデータを借りられない。ID重複、重複または非正規path、未知の要件参照、不正な条件形、未登録の実行種別はエラーとする。契約以前から存在することだけを理由に、旧行を有効な宣言とみなさない。

## 3. release時の分類

`deriveAcceptanceRunPlan` は宣言行、今回比較する `current_base` と `candidate_head`、既存change-range resolverが得た `current_base..candidate_head` の変更path集合、`candidate_head` treeに対する既存 `buildImpactGraph` の結果、別入力として前回releaseのexact `prior_accepted_head` と受入証跡を受け取る。`prior_accepted_head` は今回の `current_base` と同じcommitである必要はない。各ATについて `required`、`carry_eligible`、`legacy_unclassified`、`invalid`、`not_applicable` のいずれかを決定的に返し、理由と束縛した入力を含める。`blocked` は環境事前検査の結果でありplan dispositionではない。`legacy_unclassified` と `invalid` はそのAT単位のdenyであり、受入ATとして実行しない。AT自体は起動しない。

`src/github/ci-impact-graph.ts` を唯一の依存グラフ実装として再利用する。契約はそのAT識別子/read edgeと既存のchange-range結果を消費し、別のグラフ走査器を作らない。現行グラフは保守的に、各L12 ATへ宣言文書と追跡済み `src/` 全pathのedgeを付けている。既存グラフが宣言済みAT依存へ対応するまでは、この広いedgeを安全側の上限として維持する。source変更で多くのATが `required` になることはあるが、誤った流用を発生させない。宣言 `dependency_paths` は明示edgeを追加し、既存impact edgeを削除しない。

現行 `src/github/ci-unit-selection-run.ts` はAT結果照合をまだ接続しておらず、`expected_ats` と `executed_ats` を空で出す。この空出力やimpact graphの存在だけをAT受入の成功証跡として扱わない。本契約のrelease reader/分類器の実装とCI接続は後続の別実装sliceで行う。

release条件が適用され、宣言依存または既存graph edgeが変更集合と交わる場合、宣言digestが変わった場合、変更範囲を特定できない場合、graphが古い/読めない場合、依存完全性が `unknown` の場合、そのATを `required` にする。依存範囲不明とAT宣言欠落は別理由で報告する。次をすべて満たす場合だけ `carry_eligible` にする。

1. ATの宣言が完全かつ有効で、当該releaseに適用される。
2. 今回の正確な `current_base` / `candidate_head` treeと差分が既知で、宣言pathにも `candidate_head` の既存graph edgeにも今回の変更が当たらない。
3. 前回結果が前回releaseのexact `prior_accepted_head` に束縛された `PASS` (`PASS-WEAK` は不可) であり、同じAT IDと宣言digestを持つ。
4. 前回結果の依存fingerprintが、宣言された全依存pathについて `candidate_head` から再計算したfingerprintと一致し、証跡が束縛する必須入力/環境識別も一致する。

前回releaseのexact headが確認できない、証跡が欠落・weak・未束縛、またはfingerprintが不一致なら `required` とし、流用可能にしない。変更差分の比較基点 `current_base` を前回の実行headとして読み替えない。判定出力には今回の `current_base` / `candidate_head` と前回の `prior_accepted_head` を別々に保持し、正確なAT IDと理由を示す。未移行ATが件数の陰に隠れないようにする。

## 4. 環境の事前検査

`preflightAcceptanceEnvironment(at, observed)` は宣言済み前提をread-onlyなローカル観測値と比較するだけである。既存の観測器が同じ前提を測っていれば再利用する。観測器が無い場合は `unknown` とする。前提が欠落、false、版不適合、または未知なら、該当前提と理由を付けて `blocked` を返す。実行器の呼出し回数は0のまま。事前検査はツールを導入/ダウンロードせず、認証情報を要求せず、権限昇格やhost設定変更をせず、別runtimeへ切り替えない。不明な実行器や未宣言のruntime依存を利用可能と推測しない。

事前検査に成功した `required` AT だけを登録済み実行器へ渡す。`blocked` AT は合格でも流用でもなく、release reportに残す。前回PASSを適格に流用するATは実行器を呼ばない。

## 5. 境界と段階導入

- **AC-078(b)は保留する。** test-designの宣言からcatalogを生成するか、手入力catalogを追加するか、catalog不変性を検査するかは決めない。
- **AC-101とは別責務。** `human-free-acceptance.md` は人手順lint、hook timeout実行、Claude CLI session証跡を所有する。本契約はAT宣言の完全性、release選択、環境事前検査を所有し、既存機構を呼び出したり複製したりしない。
- 現行 `buildConsumerReadinessPlan` はsetup用のNode/npm/Git等のreadinessを扱うもので、個々のATの環境要件判定とは意味が異なる。一致する観測項目だけ再利用し、setup readinessをAT preflight全体の代用にしない。
- 実装は段階導入する。まず有効な宣言と未移行残件を報告し、その後ATを所有元で作業に応じて移行する。未移行IDは可視かつ未受入のままにする。対象内に `legacy_unclassified` または `blocked` がある間はAC-078完了としない。
- 未知のpath、読めないgraph入力、欠落したbase/head識別、未分類のruntime依存は流用せず、型付きfindingを残す。影響対象を絞れない場合は該当しうるATを `required` にし、全体をincompleteにする。`blocked` は環境事前検査に限る。グローバルな権限・導入許可は追加しない。
