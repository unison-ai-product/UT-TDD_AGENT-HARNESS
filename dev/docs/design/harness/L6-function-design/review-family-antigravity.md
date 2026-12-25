---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_review_family_antigravity
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-review-family-antigravity-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-25
issue: 2274
owner: PM
---

> **L6 contract marker**: `isIndependentReviewer(author, reviewer) => boolean`、`reviewerCandidates(author) => readonly ReviewFamily[]`、`parseReviewAuthorship(text) => ReviewAuthorship | null`、`antigravityReviewerModel(transcript) => AntigravityReviewerModel` は unit-test-granularity contract である。oracle は `dev/docs/test-design/harness/L7-unit/L7-review-family-antigravity-test-design.md` の `CANDIDATE-U-AGFAM-001`〜`013` が固定する。

# Google Antigravity を第 3 の lane にする - 機能設計 (Issue #2274)

## 1. 目的と範囲

PO の方向 (2026-12-25): Google Antigravity (以下 AG) を Claude・Codex と同等に扱う。実装も、合流に使う審査も担う。やりとりは GUI lane を基本とし、CLI (`agy -p`) は補助とする。

本書は次を定める。

- 審査者を「著者の反対側」から「著者のどの family とも違う family」に変える (§3)。
- AG の GUI の会話が、自分の判定を `review submit` (#907、`gui-review-submit.md`) で提出できるようにする (§4)。
- model の下限 (§5)、受領証と合流 gate (§6)、止まった family の代わり (§7)、AG が無い環境と既存の記録との互換 (§8)。

新しい gate、台帳、必須の宣言は足さない。既存の判定の family を 2 値から 3 値に広げる。範囲外は §10 に挙げる。

## 2. 用語

| 語 | 意味 | 値 |
|---|---|---|
| lane (runtime) | 作業や審査をする常駐の GUI セッション | `claude` / `codex` / `antigravity` |
| family | **実際に動いた model の提供元** | `claude` (Anthropic) / `codex` (OpenAI) / `gemini` (Google) |

lane と family は一致しないことがある。AG は Google 以外の model も動かす。この PC の AG の GUI の記録 (2026-12-01〜25、250 会話、20,232 応答) では、157 応答が `claude-opus-5-5-*` で動いていた。AG で動いた Claude の審査は `claude` の審査であり、Claude 著の PR では同じ family として拒否する。

## 3. 著者と審査者の分離

`src/shared/review-family.ts` を、family の列挙と分離の判定の唯一の置き場とする。

1. 審査者は、成果物を書いたどの family とも違う。著者か審査者の family が未知なら、独立とみなさない。
2. **著者が複数の family の PR**: 依頼に `coAuthorFamilies` を足す。主の著者は従来どおり `authorFamily` に置く。審査できるのは、どちらにも入らない family だけである。3 family すべてが書いた PR には審査者が居ない (`opposite_provider_unavailable`)。審査の規則は緩めず、PR を分けて出し直す。
3. 入力は既存の option に書く。`--author-family claude,codex` (先頭が主の著者)。未知・重複・空の要素は拒否する。
4. 著者に数えるのは、成果物の内容を書いた family である。merge commit と、記録だけの commit は数えない (control の補助 script の今の扱いと同じ)。commit の trailer は、lane の名前ではなく model の名前で書く (`Co-Authored-By: Gemini …`)。`Antigravity` とだけ書かれた trailer からは family を決めない。

依頼の `authorFamily` と実際の commit の照合は、従来どおり行わない (#437)。

## 4. AG の会話から判定を提出する

command、依頼の選び方、envelope、custody への書き込みは `gui-review-submit.md` のままで、審査者の特定 (同 §3.3) だけを広げる。PR コメントの判定を control が custody へ書き写すことは、従来どおり禁止する。

### 4.1 会話と model の特定

1. `ANTIGRAVITY_CONVERSATION_ID` があれば AG の会話とみなす。Claude か Codex の値も同時にあれば `reviewer_session_ambiguous`。
2. `~/.gemini/antigravity/brain/<会話 ID>/.system_generated/logs/transcript.jsonl` を読む。無ければ `reviewer_session_record_missing`。
3. `PLANNER_RESPONSE` の行の `model` を根拠にする。次のどれかなら審査に数えない。
   - 応答が無い、または `model` の無い応答が 1 つでもある: `reviewer_session_model_missing`
   - 提供元の分からない model がある: `reviewer_session_family_unknown`
   - 提供元の違う model が混ざっている: `reviewer_session_family_mixed`
4. family は model の提供元で決め、model は最後の応答の値を採る。AG が ID の末尾に付ける推論の強さ (`-high` など) は外す。

3 の「混ざった会話を数えない」は、どの応答が判断を書いたかを記録から決められないためである。途中で提供元の違う model に切り替えた会話は、新しい会話で審査し直す。実測では 250 会話のうち 2 つが該当した。

この知識は `src/runtime/antigravity-session.ts` に閉じる。AG の記録の形が変わったら、ここだけを直す。

### 4.2 private memory の分離

AG の保存先は `~/.gemini/antigravity/knowledge` とする。AG の会話は、中で動いた model に依らずこの保存先を使う。したがって、Gemini が著者に居る PR を AG の中の Claude が審査しようとすると、保存先が同じなので `review_memory_namespace_shared` で拒否する。保存先が無い環境では、他の family と同じく `review_memory_namespace_unresolvable` で拒否する。

AG の中で Claude や Codex 系の model が書いた PR では、著者がどの lane で書いたかは依頼に無いので、著者側は既定の保存先とみなす。family の分離はこの場合も効く。

## 5. model の下限

Gemini の系列の表を `src/shared/gemini-model-series.ts` に置く。

| 系列 | 審査 |
|---|---|
| `argon`、`carbon`、`neon` | できる |
| `helium`、`hydrogen`、表に無いもの | できない (`reviewer_model_below_floor`) |

線は、AG の公式文書 (`https://antigravity.google/docs/models`、2026-12-25 確認) が計画と審査を担う planner に挙げる系列で引いた。AG の中の Claude と Codex 系には、それぞれの既存の下限 (`opus`、`sol`) を使う。

## 6. 受領証、custody、合流 gate

- 受領証、audit、verdict の envelope の形は変えない。`reviewerFamily` と `provider` が `gemini` を取れるようになるだけである。AG の中の Claude の審査は `claude` と記録する。
- 合流 gate は「著者のどの family でもない審査者の PASS」を条件にする。tier は `cross_agent` になる。
- `coAuthorFamilies` のある依頼は identity の版を `review-request/v3` にし、値を digest に含める。後から著者の宣言を差し替えられない。
- GitHub の review-attestation workflow の選択肢に `gemini` を足す。この workflow は `review-request/v1` だけを扱うので、共著の依頼は対象にならない (v2 と同じ)。

## 7. 依頼先と、止まった family の代わり

`live-dispatch` は次の順で、使える最初の family に依頼する。先頭は 2 family のときの割り当てと同じである。

| 著者 | 1 番目 | 2 番目 |
|---|---|---|
| `codex` | `claude` | `gemini` |
| `claude` | `codex` | `gemini` |
| `gemini` | `claude` | `codex` |
| 共著 | 上の表の主の著者の行から、共著の family を除いた順 | |

- 依頼は審査者を指定しない。著者と違う family なら、どの lane も同じ依頼に提出できる。そのため、利用上限で止まった family 宛ての依頼は**作り直さず**、別の lane が同じ `review submit` を打てば閉じる。
- 上限の検出は自動にしない。既存の設計 (`provider-stop-fallback-admission.md` §6) のとおり、上限を機械で確かめる方法が無いためである。引き取りは control が指示する。
- 引き取っても審査は別 family のままなので、同書の `intra_runtime_subagent` への格下げには当たらない。
- AG には、Codex と同じく wake の配線が無い。依頼は保存され、`review submit` の command が表示される。
- `live-consume` は CLI で審査者を起動する経路なので、AG を選ばない。

作業 (実装) の引き取りも同じ考え方で、PR の著者 family は実際に書いた model の提供元になる。

## 8. 互換

- **AG が無い環境**: `~/.gemini/antigravity` が無ければ AG は候補に入らず、2 family のときと同じ結果になる。`detectMode`、`hybrid` の計数、`doctor`、`status`、`gate` は変えない。
- **既存の受領証と依頼**: `coAuthorFamilies` の無い依頼の digest は、版 v1 / v2 とも変わらない。変更前の関数と出力を比べて確かめた。
- **広がる受理**: これまで `gemini` は未知の値として拒否されていた。受理に変わるのは §9 の箇所だけである。

## 9. 2 値に固定されていた箇所と扱い

基準は `c509c207b`。

| 種類 | 箇所 | 扱い |
|---|---|---|
| 著者の反対側で審査者を導く | `review-admission-check`、`review-context-namespace`、`review-receipt-match`、`review-verdict-custody` (4 か所)、`provider-judgment`、`provider-judgment-composition`、`live-review-projection`、`stall-detection`、`author-model` | §3 の判定に置き換える |
| 依頼・受領証・証跡の family | `review-attestation`、`review-identity`、`review-dispatch`、`review-merge-gate`、`merge-evidence-tier`、`review-request-split`、`review-verdict-contract`、`review-custody` と `-canonical` と `-runner`、`post-merge-backstop`、`blind-review-packet`、`release-promotion-rollback-gate`、wake の envelope 2 つ、`review-attestation.yml` | 3 値にする |
| 著者や審査者の family を記録する他の仕組み | `redteam/contract`、`discrepancy-register`、`curation-ledger`、`forward-compat-record-provenance`、`forward/domain`、`design-freeze-owner`、`schema` の `modelProviderFromId` | 3 値にする。Gemini 著の PR がここで止まらないようにする |
| lane の名前 | `roadmap` の `lane` | `antigravity` を足す |
| CLI で起動する runtime | `adapter`、`detect`、`delegation-routing`、`delegation-record`、`tier-router`、`advisor-policy`、`provider-handover`、`token-tracker`、`redteam/rerun` | 変えない (§10) |
| repo の外の補助 script | `rvq.sh`、`rv.sh` | 本書では変えない。§10 |

確定済みの文書のうち、family を 2 値とする次の記述は、本書が置き換える。本文の改訂は本書の凍結のときに行う。

- `gui-review-submit.md` §3.3、`self-review-denial.md` §4.2、`merge-receipt-evidence-tier.md` §2、`review-request-admission.md` §4.1・§4.2、`design-freeze-owner-gate.md` §3、`redteam-mechanism.md`、`l8-discrepancy-register.md`、`forward-compat-reservation.md` の family の値。
- `U-FCR-004`、`U-DSR-010`、`U-RVMG-TIER-006`、`U-REDTEAM-007` の L7 で、未知の family の例に使う `gemini` は `mistral` と読み替える。`U-REDTERUN-004` は変えない (AG は CLI で起動しない)。

## 10. 範囲外と、後に回すもの

- **CLI の委譲入口** (`ut-tdd` から `agy -p` を起動する経路): 補助なので後に回す。実測 (agy 1.6.4) では、出力の JSON に model の欄が無く、答えが無くても `status=SUCCESS`、終了コード 0 になる。作るときは、この 2 つを成功や family の根拠にせず、`~/.gemini/antigravity-cli/brain/<conversation_id>/…/transcript.jsonl` の `model` と、verdict file の有無で判定する。
- **AG 用の規則 file と hook**: AG の lane が読む規則 (`.agents/rules/`) と、work-guard などに当たる hook の配線。AG の hook の契約は未確認である。
- **control の補助 script**: `rvq.sh` は Claude の trailer が無い PR を Codex 著とみなすので、Gemini 著の PR を誤る。`rv.sh` は審査者を反対側に固定している。
- **使用量の集計**: `token-tracker` は AG の記録を読まない。

## 11. 仮定と保証しないこと

| # | 仮定 | 外れたとき |
|---|---|---|
| 1 | AG の GUI は、会話の中で動かす shell に `ANTIGRAVITY_CONVERSATION_ID` を渡す。名前は `agy` 1.6.4 の実行 file にあるが、shell へ渡ることは未実測 | `reviewer_session_unresolved` で提出できない。誤って受理することは無い |
| 2 | `transcript.jsonl` の `model` は、要求した model ではなく実際に応答した model である | 代わりの model が動いても分からない |
| 3 | 提出の command を打つ時点で、それまでの応答が記録に書かれている | 応答が無ければ拒否、遅れていれば 1 つ前までで判定する |
| 4 | AG の subagent は別の会話として記録される | 親の会話に subagent の model が混ざると、提供元が違えば拒否になる |
| 5 | `knowledge` が会話を跨ぐ記憶の保存先のすべてである | 分離の判定が保存先の一部しか見ない |

環境変数と記録の偽装、blind の前提、判定の本文を書いた model については、`gui-review-submit.md` §5 と同じ水準で、保証しない。

## 12. 単体契約

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `isIndependentReviewer` | 著者の family (共著を含む) と審査者の値 | 著者が正規形で、審査者が既知で、著者のどれとも違うときだけ true | 例外を投げない。未知は false |
| `reviewerCandidates` | 著者の family | 独立な family を §7 の順で返す。居なければ空 | 著者の family を含まない |
| `parseReviewAuthorship` | option の文字列 | 正規形の著者、または null | 推測で補わない |
| `antigravityReviewerModel` | 会話の記録の本文 | 提供元と model、または §4.1 の理由 | 読み取りだけ。model の無い応答や提供元の混在を通さない |

| ID | 検査 |
|---|---|
| CANDIDATE-U-AGFAM-001〜013 | 正本: L7 |
