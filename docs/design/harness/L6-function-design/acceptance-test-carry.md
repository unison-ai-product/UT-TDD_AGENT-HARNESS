---
title: "リリース受入の選択と事前検査 (FR-065 / AC-078)"
layer: L6
sub_doc: function-spec
artifact_type: design_doc
status: draft
pair_artifact: docs/test-design/harness/L7-acceptance-test-carry-test-design.md
related_l0: docs/governance/candidates/ut-tdd-concept-v4-requirements.md
next_pair_freeze: L7
issue: 2470
owner: PM
---

> **L6 contract marker (draft):** `validateAcceptanceDeclarations(rows, baseline)`, `deriveAcceptanceRunPlan(input, impactGraph)`, `preflightAcceptanceEnvironment(at, observed)` は UTV4-FR-065 / UTV4-AC-078(a,c,d) の純粋な判定境界である。テスト実行、ツール導入、権限変更、catalog生成、release判定の記録は行わない。候補 oracle の詳細は対の L7 文書に置く。

## 関数契約

以下は未実装の目標契約であり、実装時に名前や内部表現を変える場合も入出力の意味と安全条件を保つ。各関数は入力を変更せず、I/O・executor呼出し・GitHub操作を行わない。

```ts
type DeclarationRow = Readonly<Record<string, unknown>>;
type DeclarationFinding = Readonly<{ id: string | null; code: string; fields: readonly string[] }>;
type LegacyDeclaration = Readonly<{ id: string; rowDigest: string; missingFields: readonly string[] }>;
type DeclarationValidation = Readonly<{
  valid: readonly ValidDeclaration[];
  legacyUnclassified: readonly LegacyDeclaration[];
  invalid: readonly DeclarationFinding[];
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
type Baseline = Readonly<{ commit: string; rowDigests: ReadonlyMap<string, string> }>;

validateAcceptanceDeclarations(rows: readonly DeclarationRow[], baseline: Baseline) => DeclarationValidation;

type RunPlanInput = Readonly<{
  currentBase: string;
  candidateHead: string;
  changedPaths: readonly string[] | null;
  declarations: DeclarationValidation;
  priorAcceptedHead: string | null;
  priorResults: readonly PriorAcceptanceResult[];
  candidateDependencyFingerprints: ReadonlyMap<string, string>;
}>;
type ImpactGraph = Readonly<{ head: string; readPathsByAt: ReadonlyMap<string, readonly string[]> }>;
type AtDisposition = "required" | "carry_eligible" | "legacy_unclassified" | "invalid" | "blocked";
type AtPlan = Readonly<{ id: string; disposition: AtDisposition; reasons: readonly string[]; binding: RunBinding }>;
type RunBinding = Readonly<{ currentBase: string; candidateHead: string; priorAcceptedHead: string | null }>;
type AcceptanceRunPlan = Readonly<{ ats: readonly AtPlan[]; complete: boolean }>;

deriveAcceptanceRunPlan(input: RunPlanInput, impactGraph: ImpactGraph) => AcceptanceRunPlan;

type EnvironmentObservation = Readonly<{ key: string; value: unknown; source: string }>;
type PreflightResult = Readonly<{ status: "ready" | "blocked"; reasons: readonly string[] }>;

preflightAcceptanceEnvironment(at: ValidDeclaration, observed: readonly EnvironmentObservation[]) => PreflightResult;
```

### 事前条件・事後条件・不変条件

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `validateAcceptanceDeclarations` | `(rows: readonly DeclarationRow[], baseline: Baseline) => DeclarationValidation` | rowsはL12 reader順。baselineは固定基準commitと行digest。未知値・欠落値も入力として受ける。 | 全行を独立に検査し、valid / `legacyUnclassified` / `invalid` の互いに排他的な集合を返す。重複ID、必須項目欠落/不正、未知要件・実行種別、不正path/条件はfindingになる。基準digest一致の未移行行は`legacyUnclassified`にIDと欠落項目を付け、valid宣言へ変換しない。 | 入力と基準を変更せず、例外を投げない。 | `U-ATCARRY-001–004` |
| `deriveAcceptanceRunPlan` | `(input: RunPlanInput, impactGraph: ImpactGraph) => AcceptanceRunPlan` | current base/head、変更path集合、candidate-head graph、宣言検証結果、prior head/resultを別識別値として受ける。変更pathまたはgraph headが不明/不一致でも拒否理由を作れる。 | 各ATにちょうど1 dispositionと理由を返す。carryは完全有効な宣言、空の関連差分、candidate-headで再計算した全依存fingerprint一致、exact prior headに束縛されたPASS、同一宣言digestと入力/環境識別一致の全条件を満たす場合だけ。`currentBase`をprior headとして使わず、unknown/missing/weak/mismatchはcarryしない。executorを呼ばず、AT間で結果を流用せず、未分類ATを個別denyしつつ独立ATの判定を続ける。 | 出力は入力に対して決定的。変更を行わずexecutorを呼ばない。 | `U-ATCARRY-005–008`, `U-ATCARRY-012` |
| `preflightAcceptanceEnvironment` | `(at: ValidDeclaration, observed: readonly EnvironmentObservation[]) => PreflightResult` | atは検証済み宣言。observedは既存read-only observerの結果だけで、観測不能は省略または`unknown`。 | 全ての宣言前提が観測済みかつ適合するときだけ`ready`。欠落・unknown・false・版不適合は該当キーの理由を付けて`blocked`。 | executor呼出し、install/auth/permission/host設定変更なし。宣言外runtimeへfallbackしない。入力を変更しない。 | `U-ATCARRY-009–011` |

L7候補oracleはこの対応表の各条件を実行可能な入力・期待出力へ落とす正本である。上記の型名は契約を明確にするための型付き擬似署名であり、後続実装の既存ドメイン型を置き換える要求ではない。

# リリース受入の選択と事前検査 — 関数設計 (W12)

## 1. 範囲と正本

本契約は AC-078(a)(c)(d) を扱う。AT宣言を検証し、release時に既存の受入テスト正本を読み、今回の必須実行と前回 PASS の流用候補を分け、実行前にATの環境前提を検査する。受入catalogの手編集または生成である AC-078(b) は FR-065 のとおり保留する。このsliceでは生成JSON catalogを作らず、既存AT表も変更しない。

既存の正本は `docs/test-design/harness/L12-acceptance-test-design.md` で、契約基準tree `67aa70cb9904b452accc7f3d6f52cbd309844b73` に過去のAT宣言117件を含む。ただし全件に FR-065 の依存範囲、実行種別、環境、入力、必須条件がそろっているわけではない。このcommitのAT IDと各行digestから既存行を機械的に区別し、手書き allowlist は作らない。宣言欠落と、契約導入前の不完全な宣言を別状態にする。

- 必須フィールドが無い、または不正なATはすべてAT単位でdenyする。新規または意味の変わった行は `invalid`、契約導入前からあり変更されていない行は `legacy_unclassified` とする。どちらも受入済ATとして実行したり流用したりしない。AT IDと欠落/不正項目を示す。
- 移行レポートは、宣言済み・不正・未分類の旧AT・今回必須・流用候補・実行不可の件数とAT IDを出す。117件すべてを1つのPRで手入力修正することも、無関係の作業を停止することも求めない。対象範囲に未分類ATが残るrelease受入は `incomplete` とし、`complete` にしない。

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

`deriveAcceptanceRunPlan` は宣言行、今回比較する `current_base` と `candidate_head`、既存change-range resolverが得た `current_base..candidate_head` の変更path集合、`candidate_head` treeに対する既存 `buildImpactGraph` の結果、別入力として前回releaseのexact `prior_accepted_head` と受入証跡を受け取る。`prior_accepted_head` は今回の `current_base` と同じcommitである必要はない。各ATについて `required`、`carry_eligible`、`legacy_unclassified`、`invalid`、`blocked` のいずれかを決定的に返し、理由と束縛した入力を含める。`legacy_unclassified` と `invalid` はそのAT単位のdenyであり、受入ATとして実行しない。AT自体は起動しない。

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
- 未知のpath、読めないgraph入力、欠落したbase/head識別、未分類のruntime依存は `required` または `blocked` 側へ倒し、流用しない。グローバルな権限・導入許可は追加しない。
