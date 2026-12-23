---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_provider_stop_fallback_deny
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-provider-stop-fallback-deny-test-design.md
related_l0: dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md
created: 2026-12-18
issue: 902
---

# 利用上限停止記録の無い fallback の拒否 (1.0.0) - 機能設計 (Issue #902)

## 1. 目的と適用範囲

UTV4-AC-034 (b) は negative の受入である。期待値は「利用上限による停止の record なしに hybrid から fallback へ下げる」操作を deny することだけで、record がある場合の admission は 1.0.0 の受入に含まれない (`dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の UTV4-AC-034 行)。

確定済みの対 `provider-stop-fallback-admission.md` (以下「admission 設計」) は、record がある場合の一度限りの admission を定めたうえで、§6 で「認証済み stop record を生成できるまで fallback admission を有効化してはならない」としている。provider ごとの利用上限の検出方式 (field 名、認証方式、reset 形式) は現行 adapter から確認できず、admission 設計 §2 は発明を禁じている。

本書は admission 設計を改訂しない。1.0.0 で実装する deny 側だけを、実装できる粒度で固める。admission 設計の positive 側 (stop event の生成、`fallback_linked` の消費、recovery) は、provider ごとの mapper 契約が凍結されるまで後続とする。

## 2. 現行の格下げ経路 (2026-12-18 origin/main の実測)

| 経路 | 現状 | 1.0.0 での扱い |
|---|---|---|
| review custody の reviewer 起動 | `reviewerAdmissionDenial` (`src/feedback/review-admission-check.ts`) が author と同じ family の reviewer を `same_family_reviewer_denied` で拒否する。`review-verdict-custody.ts` と `review-attestation.ts` も strict request で同じ reason を返す。 | 既に deny。本書は AC-034 (b) の証跡として oracle を付けるだけで、挙動を変えない。 |
| merge gate | `review-dispatch.ts` は同族 reviewer の verdict だけがある場合に `same_family_reviewer` を reason に積み、`evaluateMergeGate` (`src/feedback/review-merge-gate.ts`) はそれを deny にする。 | 既に deny。変更しない。 |
| hybrid の reviewer model 選択 | live review (`consumeLiveReview`) は `REVIEW_LANE_MODELS` の model を渡し、利用上限で止まっても別 model へ降格しない。 | 既に格下げしない。変更しない。 |
| `ut-tdd gate <id> --mode <mode>` | `cli.ts` は `opts.mode ?? detectMode().mode` で mode を決める。検出が `hybrid` でも、呼び出し元が `--mode claude-only` / `codex-only` を宣言すると `evaluateGateReview` は single-runtime の規則 (checklist と `intra_runtime_subagent`) で判断ゲートを pass させる。 | **未対策の格下げ経路**。本書 §3 で deny にする。 |

`detectMode` は provider CLI の起動可能性で判定するため、利用上限で止まった provider も起動可能のままで、検出結果は `hybrid` に留まる。従って gate で hybrid から single-runtime へ下がる経路は、呼び出し元の `--mode` 宣言だけである。

## 3. gate の mode 格下げの拒否

### 3.1 判定

判断ゲート (`isJudgmentGate(gate)` が真) について、次の両方を満たす場合は stop record が無いものとして deny する。

1. 実行環境から検出した mode (`detectedMode`) が `hybrid`。
2. 評価に使う mode (`mode`、呼び出し元の宣言) が `claude-only` または `codex-only`。

1.0.0 には認証済み stop record を作る主体が無いので、この組み合わせは常に deny となる。gate に stop record を渡す option は追加しない。caller が `--review-kind intra_runtime_subagent` と合格した checklist を揃えても結果は変わらない。

deny の結果は次のとおり。

- `passed: false`
- `deny_reason: "provider_stop_record_missing"` (admission 設計 §7 の候補 reason 名を使う)
- `detected_mode: "hybrid"`
- `messages` の先頭は `provider_stop_record_missing: ` で始まる 1 件。人間向けの説明 (hybrid から宣言 mode への fallback には利用上限停止の record が要ること、1.0.0 では record を作れないこと、上限解除後に cross_agent review を取り直すこと) を続ける。
- single-runtime の checklist 検査は行わない。gate run evidence の書き込みは既存どおり行い、verdict は deny を記録する。

### 3.2 対象外

- `detectedMode` が `hybrid` 以外: 既存の判定を変えない。single-runtime 環境での `intra_runtime_subagent` は正規の経路である。
- 宣言 mode が `hybrid` または `standalone`: 既存の判定を変えない。`standalone` は人間の承認を要求し、AI の同族 review へ下げる fallback ではないため、AC-034 (b) の対象に含めない。
- 判断ゲートでない gate: 既存どおり review tier を要求しない。
- `--mode` を指定しない呼び出し: `mode` は検出値そのものなので格下げは起こらない。

### 3.3 残る経路 (閉じたとは主張しない)

PATH や環境変数を操作して provider CLI を起動不能にすれば、`detectMode` 自体が single-runtime を返す。これは呼び出し元の宣言ではなく環境の変更であり、本書の範囲では閉じない。review custody と merge gate の同族拒否 (§2) は mode に依存しないので、この経路でも merge には到達しない。

## 4. 運用規則との関係

`dev/docs/governance/operating-rules-claude.md` §唯一の回避条件 は、利用上限で担当 family が止まったときの作業の回避を許し、その review を `intra_runtime_subagent` として記録し、上限解除後に cross review を取り直すよう定めている。本書はこの規則を変えない。1.0.0 では、そうして記録した fallback review は hybrid の判断ゲートと merge gate を通らず、上限解除後の cross_agent review を待つ。

## 5. 実装の置き場所

| 対象 | 変更 |
|---|---|
| `src/gate/review-tier.ts` | `GateReviewInput` に任意の `detectedMode?: ExecutionMode` を足す。`GateReviewResult` に任意の `deny_reason?: "provider_stop_record_missing"` と `detected_mode?: ExecutionMode` を足す。`evaluateGateReview` は判断ゲートの判定の冒頭 (naive self-review の検査の後) で §3.1 を判定する。 |
| `src/cli.ts` の `gate` command | `--mode` が指定されたときだけ `detectMode().mode` を `detectedMode` として渡す。未指定のときは渡さない。deny のときは既存の不合格と同じく非 0 で終了し、gate run evidence に `status: "failed"` を残す。 |

検出器に新しい注入口は足さない。`detectMode` は provider 実体を `UT_TDD_CLAUDE_BIN` / `UT_TDD_CODEX_BIN` (`src/runtime/adapter.ts`) から解決して `--version` を probe するので、CLI 境界の test はこの既存の上書きで fake provider を指して検出を `hybrid` にする。`detectedMode` は省略可能な入力なので、純関数の oracle だけでは CLI が検出値を渡さない変異を検出できない。CLI 境界の `CANDIDATE-U-PSFD-004` でこれを塞ぐ。

stop record の型、custody event kind、`admitFallbackFromProviderStop` は 1.0.0 では作らない。呼び出し元の無い型や関数を先に置かない (最小実装)。

## 6. 単体契約

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `evaluateGateReview` | `evaluateGateReview(input: GateReviewInput) => GateReviewResult` | `input.gate` と `input.mode` が与えられる。`input.detectedMode` は任意で、CLI は `--mode` 指定時だけ検出値を渡す。 | 判断ゲートで `detectedMode === "hybrid"` かつ `mode` が `claude-only` / `codex-only` なら `passed: false`、`deny_reason: "provider_stop_record_missing"`、`detected_mode: "hybrid"`。それ以外の入力では既存の結果と同じで、`deny_reason` を持たない。 | 1.0.0 では hybrid 検出下の single-runtime 宣言を判断ゲートで pass させない。review kind、checklist、model の入力でこの deny を覆せない。 | `CANDIDATE-U-PSFD-001` 格下げの拒否; `CANDIDATE-U-PSFD-002` 対象外の入力で既存挙動を保つ; `CANDIDATE-U-PSFD-004` CLI が検出値を渡し、宣言による格下げを非 0 終了と failed evidence で拒否 |
| `reviewerAdmissionDenial` | `reviewerAdmissionDenial(input) => string \| undefined` | 既存どおり。 | author と同じ family の reviewer には `same_family_reviewer_denied` を返す (既存の挙動)。 | 利用上限を理由にしても同族 reviewer を受理しない。 | `CANDIDATE-U-PSFD-003` custody 入口の同族拒否 |

## 7. 後続 (1.0.0 の対象外)

admission 設計の positive 側 (`CANDIDATE-U-PSFA-001`, `003`〜`015`) は、stop event を作れる fixture または producer を要するため、1.0.0 では実装しない。`CANDIDATE-U-PSFA-002` (record が無いと fail-close) の意図は本書の `CANDIDATE-U-PSFD-001`、`003`、`004` で満たす。provider ごとの mapper 契約が凍結された後、stop record を gate と custody に渡す経路を admission 設計に沿って追加し、そのとき本書の §3.1 の「常に deny」を「認証済み record があれば admission 設計の判定へ進む」に改める。
