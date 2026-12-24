---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_provider_stop_fallback_admission
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-provider-stop-fallback-admission-test-design.md
related_l0: dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md
created: 2026-12-11
issue: 902
owner: PM
---

# 利用上限停止記録による fallback admission - 機能設計 (Issue #902)

## 1. 目的と適用範囲

UTV4-AC-034(b) / UTV4-FR-023(2) を実装可能な契約にする。hybrid を保証する運用で、routing authority が割り当てた reviewer family の provider が利用上限に達して止まった場合に限り、同じ review request に対する fallback を一度だけ受理できるようにする。author family は request identity に束縛し、停止した reviewer provider と混同しない。停止の正本は review custody に追記される構造化 stop event とする。呼び出し元の文字列、CLI option、run evidence、単独の issue/コメント、終了コードだけでは受理しない。

本書は契約案であり、実装済みを意味しない。対象は利用上限による停止から hybrid の review を fallback に切り替える admission だけである。一般の provider/GitHub outage、single-provider profile、補償統制、merge gate 全般は扱わない。

fallback review は既存の `intra_runtime_subagent` の証拠として記録する。同一 session 内 subagent は独立 review ではない。いかなる fallback event も `cross_agent` または `cross_family` に昇格させない。

## 2. 正本、作成主体、信頼境界

正本は `reviewCustodyAuditPath(repoRoot)` が返す共有 Git common dir 下の append-only `review-custody.jsonl` とする。review request と同じ custody trust boundary に置き、`run-evidence` や作業ツリー内の自由記述を権威ある停止記録にしない。既存の `ReviewCustodyAuditEvent` は failure や conflict を記録できるが、現在は上限停止を型付きで表さない。

作成主体は、reviewer provider の実際の起動と構造化応答を管理する control-plane adapter とする。admission 呼び出し元は stop event を作成・編集・再署名できない。adapter は起動に割り当てた provider、model、strict request identity、attempt を固定し、検証済み provider response を audit writer に渡す。audit writer は schema/version、identity、時刻、source provenance を検証して追記する。いずれかが欠ける、検証不能、custody を読めない/書けない場合は記録を無効とし、fallback を拒否する。

「authenticated structured event」は、control plane が実際に開始した invocation の応答として adapter が受け取り、invocation binding と custody append の整合を検証した事実を指す。provider の自由文や caller の宣言を信頼する意味ではない。provider-native 署名、コード、HTTP status、error code、reset header の具体的な形式は現行 adapter 契約から確認できないため、本設計では発明しない。実装前に provider ごとの検証可能な mapper 契約が必要であり、未対応/未知の値は `unknown` として保持し、許可根拠に使わない。

## 3. event と identity の束縛

新しい stop event は少なくとも次を持つ。文字列の canonical encoding と digest 算出は既存 strict review identity の規則に従い、provider response の機密本文は保存しない。

| 項目 | 契約 |
|---|---|
| schema version / event type | 固定 schema version と `provider_limit_stop`。未知の version/type は reject |
| event id / payload digest | canonical event payload の一意な識別子と digest。重複・内容競合を検出 |
| request identity | `requestDigest`, `memoryId`, PR, exact HEAD, author family, review revision。custody の既存 request と全フィールド一致 |
| invocation | provider invocation id, attempt number, assigned provider family, resolved model。control plane が開始時に割り当てた値と一致 |
| stop classification | 機械可読な `usage_limit` classification と mapper/provider provenance。generic failure, timeout, auth, permission, unknown は不適格 |
| cap binding | provider が識別できた上限の種類・scope・該当主体。値が未提供なら unknown を明記し、当該 cap を確定できない場合は不適格 |
| time | stop observed-at と custody recorded-at (UTC)。観測順序の検証に用いる。時刻単独で停止の真偽を証明しない |
| creator/authority | adapter identity/version、control-plane runtime、検証結果。caller-supplied authority は拒否 |
| provenance | provider-native fields の allowlisted projection と未知フィールドの名前/opaque digest。秘密値や生の自由文を複製しない |

Stop は該当する hybrid request に対し routing authority が割り当てた reviewer family/provider/model の invocation に束縛する。author family は request identity として保持し、stop の provider と取り違えない。別 family/provider、別 model、別 request、別 HEAD、別 attempt、別 provider invocation の stop は使用できない。既知の cap fields と unknown fields を分けて保存し、unknown fields を勝手に `usage_limit` 等へ写像しない。

## 4. admission と一度限りの利用

`admitFallbackFromProviderStop(request, stopEvent, fallbackInvocation) => AdmissionResult` は、provider 実行前の単一 admission boundary とする。受理条件はすべて満たすこと。

1. request は有効な strict review request で、要求時の profile が `hybrid`、review が未完了。
2. stop event は §2 の control-plane 作成・custody 記録・schema 検証を通り、上限停止が確定している。
3. event の request identity、hybrid routing で割り当てられた reviewer provider/family、resolved model、invocation/attempt が実際の失敗した hybrid review と一致する。
4. stop と fallback の間に、対象 request の exact HEAD や review identity を置き換える superseding event がない。
5. fallback runtime/provider/model は既存の routing authority が選んだ値と一致し、admission がそれらを明示的に束縛する。fallback review kind は必ず `intra_runtime_subagent`。独立 family の証拠として数えない。
6. stop event が他の fallback admission に未消費であり、custody の読み取り・消費記録の原子的追記が成功する。

消費 event `fallback_linked` は stop event id/digest、request identity、fallback attempt/invocation、source `hybrid`、target runtime、review kind、creator authority、時刻を束縛する。同じ canonical admission 操作の再送は既存の同一結果として扱ってよいが、別 attempt/request/HEAD の再利用は拒否する。異なる payload の同一 event id、複数の競合する消費、追記の部分成功・結果不明は conflict として fail-close し、再利用を許さない。並行した admission も一件だけが consume できるよう、append と状態判定は custody の既存競合検出に相当する原子的処理を要する。

拒否の順序は、request identity の検査、stop event の schema/provenance 検査、全 identity と cap 検査、既存消費/conflict の検査、消費 event の追記、fallback invocation の開始である。consume 追記が確定する前に fallback provider を起動しない。判定不能・audit unavailable・unknown field に依存する判定はすべて deny とし、merge gate は pending review を残す。

## 5. 失敗・回復・再実行

- 通常の非 0 終了、timeout、認証/権限エラー、rate-limit と判定できない provider error は stop event を作らず、fallback を admit しない。
- stop record が無い、破損、改変、重複、競合、wrong request/HEAD/provider/model/cap のいずれかなら fail-close。既存 request を消したり新しい identity に付け替えたりしない。
- fallback attempt が失敗した場合、stop event の再消費や同じ消費の別 attempt への変更を許さない。再試行するなら別の明示的な stop invocation/event と、それを消費する新しい admission が必要であり、同じ request/attempt の既存 custody 状態検査も通ること。
- replay は event digest と consume link の exact match だけを冪等とする。監査履歴の削除・上書き・成功扱いへの変換を許さない。監査状態が曖昧なら新しい cross-review を完了するまで merge を拒否する。
- provider の上限回復は現在の adapter/API で確実に観測できる契約が確認できない。期限経過、reset 推定、別プロセスの成功、caller の claim から回復を推論しない。回復後の hybrid 復帰を許す明示的かつ認証済み recovery fact は実装前の未解決要件とする。回復が確認できた後も、fallback attempt/receipt を独立 review へ昇格させない。同じ exact HEAD に通常の hybrid cross-family review を取り直し、既存 gate の条件を満たすまで merge を許可しない。

## 6. 現行 API との差と実装前提

現在の `src/runtime/adapter.ts` は child status/signal/stdout/stderr/error を正規化するが、上限種別・scope・retry/reset 情報を確定する production classifier は見当たらない。`src/runtime/adapter-policy.ts` の `rate-limit` は型にあるものの、その policy mapper は production call site で使われていない。従って現行 API だけでは AC-034(b) を満たす authenticated stop record を生成できず、fallback admission を有効化してはならない。

別実装 slice では、(a) provider ごとの structured response mapping と未知 field の保持、(b) invocation に束縛された分類結果、(c) custody event の schema/append/conflict/replay、(d) atomic one-use admission、(e) recovery observation が既存の API/CLI contracts にどう接続するかを確認する。ここで provider field 名、認証方式、reset API、TTL、再試行上限を仮定しない。

## 7. 単体契約とエラー

単体結果は `admitted` または typed deny reason とし、部分的な成功を返さない。候補 reason は `provider_stop_record_missing`, `provider_stop_record_invalid`, `provider_stop_identity_mismatch`, `provider_stop_not_usage_limit`, `provider_stop_cap_unknown`, `provider_stop_already_consumed`, `provider_stop_conflict`, `review_custody_audit_unavailable`。既存の公開 reason schema との統合は実装時に行い、本書だけで CLI の互換性を変更しない。

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `admitFallbackFromProviderStop` | `admitFallbackFromProviderStop(request, stopEvent, fallbackInvocation) => AdmissionResult` | strict review request が hybrid profile で未完了。stop event は認証済み control-plane invocation に束縛され、同じ request identity の superseding event がなく、routing authority が指定した fallback target が一致する。 | すべての条件を満たす場合に限り consume event を原子的に追記して fallback invocation を一度開始し、結果を `admitted` とする。それ以外は typed deny、custody の部分書き込みなし、fallback launch なし。 | request が non-hybrid または完了済み、superseded、fallback runtime/provider/model 不一致なら deny。stop は一回だけ消費可能で、fallback evidence は常に `intra_runtime_subagent`。 audit 不明時は fail-close。 | `CANDIDATE-U-PSFA-001` 正常な一度限りの受理; `CANDIDATE-U-PSFA-013` profile/completion; `CANDIDATE-U-PSFA-014` superseding event; `CANDIDATE-U-PSFA-015` fallback route binding; 既存拒否と競合の境界は `CANDIDATE-U-PSFA-002`〜`012`。 |

不変条件:

1. stop event なしでは fallback を起動しない。
2. stop event は一つの exact review request と一つの fallback invocation にのみ結び付く。
3. fallback の evidence kind は `intra_runtime_subagent` のままで、`cross_agent` / `cross_family` を出さない。
4. audit を読めない、追記結果が曖昧、未知の分類なら admit しない。
5. request/receipt の existing merge gate semantics と review custody history を弱めない。
