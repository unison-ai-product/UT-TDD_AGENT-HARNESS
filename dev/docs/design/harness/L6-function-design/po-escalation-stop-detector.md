---
title: "PO への過剰エスカレーションの Stop hook 検出 (#1554)"
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_po_escalation_stop_detector
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-po-escalation-stop-detector-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1554
---

> **L6 contract marker**: 本書は 3 つの関数境界の unit-test-granularity contract である。(1) `classifyPoEscalation(input: EscalationInput) => EscalationClassification` (純関数)、(2) `hasAdvisorAttempt(turnEntries: TranscriptEntry[]) => boolean` (純関数、同 session の transcript の当該ターンだけを入力とする)、(3) `decidePoEscalation(c: EscalationClassification, ctx: StopContext, mode: PoEscalationMode) => EscalationDecision` (純関数)。副作用は `runPoEscalationStopCheck` (Stop 境界の薄い配線) だけが持つ。DbC は §7 に置く。

> **状態**: 設計のみの PR である。実装 (Red → Green) は別 PR で行い、実装 PR は本書の方式を変えない。

# PO への過剰エスカレーションの Stop hook 検出 — 関数設計 (issue #1554)

## 1. 目的

`CLAUDE.md` §PO 判断への反射的エスカレーション禁止 は、「PO 判断必須」で止まる前に `ut-tdd advisor` で第三者判断を得ることを定める。それでも Claude の control lane は、advisor に掛けないまま PO へ判断や作業を求めることを繰り返している (#1554 の実例: 4 ターン連続の (a)/(b)/(c) 質問、削除可否の聞き直し)。2026-12-11 には、PO に承認用アカウントの作成を求める発話が出た (#2474 型。`dev/docs/governance/harness-policy.md` HP-001 が棄却する型である)。

規律が文章にしかなく、機械で検出していないことが再発の原因である (`CLAUDE.md` §教訓はメモリではなく仕組みにして改善する)。本書は、Stop 境界で最終 assistant 出力を決定的に分類し、advisor を経ない PO への依頼を検出する契約を定める。ハーネスは AI が自走するための基盤であり、PO に日常の判断や作業を求めることは逆走である。この検出は、その PO の作業を減らす。

## 2. 範囲と範囲外

範囲: Stop 境界での検出・判定・記録。検出対象は「最終 assistant 出力が PO に判断・承認・作業を求めている」ことと、「同じターンに advisor の相談記録がない」ことの組である。

範囲外:

- LLM による意味判定 (hook の中で LLM を呼ばない。決定的な検出だけを行う)。
- 質問の内容の正否の判定。advisor の回答の妥当性の検証。
- 高影響境界の承認を PO から奪う変更 (§5)。
- 新しい hook の追加 (§6)。
- PO への新しい操作の追加。本検出は PO に何も求めない (HP-001・HP-003・HP-004)。

## 3. 前提 (実測)

- advisor の実行は `src/cli.ts` の `advisor` コマンドが `sessionPrefix: advisor-<provider>` で専用の session log (`.ut-tdd/logs/session/advisor-<provider>-<ms>.jsonl`) に残すが、その行は呼び出し元の session ID を持たない。時刻だけで照合すると、別 session の相談を自分の相談と取り違える (session A の発話 10:00、無関係な session B の相談 10:01、A の依頼 10:02 が通る)。そのため、相談の証拠にこの全体 log は使わない。
- 相談は、呼び出した session の transcript に、Bash の tool_use (`command` に `ut-tdd advisor` と `--execute` を含む) として残る。transcript は session ごとなので、これが session とターンの両方への最も強い結び付きである。実装 PR の Red で、この tool_use が transcript に出ることを実測する (§8)。
- 一次相談先が失敗しても fallback が走るが、相談の試行は同じ 1 回の Bash 呼び出しである。成功・失敗は問わない。`--dry-run` は相談と数えない。
- Stop hook の入力は `session_id`、`transcript_path`、`stop_hook_active` を持つ。最終 assistant 出力は入力の `last_assistant_message` か、無ければ `transcript_path` の末尾から取る。
- Stop は既に `.claude/settings.json` に `node ${CLAUDE_PROJECT_DIR}/src/cli.ts session summary` として登録済みである (`.claude/CLAUDE.md` §Hooks)。

## 4. 方式

### 4.1 型

```ts
type PoEscalationMode = "observe" | "block";

interface EscalationInput {
  finalMessage: string;          // 最終 assistant 出力 (無ければ "")
  askUserQuestionText: string | null; // 同ターンの AskUserQuestion の question・header・option の label/description を連結した本文 (呼んでいなければ null)
}

type HighImpactCategory =
  | "production_infrastructure" | "destructive_data_operation"
  | "authentication_authorization" | "payment" | "pii" | "secret"
  | "licensing" | "external_api_assumption";

interface EscalationClassification {
  asksPo: boolean;                       // PO へ判断・承認・作業を求めているか
  requestKinds: ("decide" | "approve" | "act")[];
  patternIds: string[];                  // 一致した検出規則の ID (本文は持たない)
  highImpact: HighImpactCategory[];      // 依頼の段落が名指した高影響境界
  requestHash: string | null;            // 依頼文を正規化した hash (繰り返しの計数用)
}

interface TranscriptEntry { role: "user" | "assistant"; toolName?: string; toolInput?: unknown }

interface StopContext { stopHookActive: boolean; turnResolved: boolean; advisorConsulted: boolean; runtime: "claude" | "other" }

interface EscalationDecision {
  verdict: "pass" | "report" | "block";
  reason: "no_request" | "advisor_consulted" | "high_impact_boundary"
        | "loop_guard" | "indeterminate" | "not_applicable" | "unconsulted_request";
}
```

### 4.2 分類 (`classifyPoEscalation`、決定的)

1. 前処理: コードフェンス内・引用行 (`>` 始まり) を除く。残りを文に分け、依頼文の候補にする。
2. 依頼文の判定は、次の「依頼の形」の規則だけで行う。語 `PO` の出現だけでは検出しない。
   - 日本語: `決めて` / `決めてください` / `どれにしますか` / `どれにする` / `どちらにしますか` / `ご判断(ください|をお願い)` / `判断を(お願い|仰)` / `(承認|許可|確認)して(ください|ほしい|もらえ)` / `(作成|設定|登録|実行|クリック|押)して(ください|ほしい|もらえ)` (PO への作業依頼) / `PO 判断必須` / `PO 承認待ち` / `PO が決める` / `意見(を)?ちょうだい` / 文末が `でよいですか` `でしょうか` `いかがですか` の選択の質問。
   - 英語: `please (approve|confirm|decide|choose|create|set up|configure|run|click)` / `which (option|one|approach) (do you|would you|should)` / `do you want me to` / `let me know (which|if)` / `awaiting (PO|your) (decision|approval)` / `need(s)? (your|PO) (decision|approval)`。
3. 報告文は検出しない。完了・過去の形 (`決まった` `承認済み` `指示どおり` `approved by` `decided`) と、依頼の形を持たない文は対象外である。「PO の指示で X を行った」「PO 判断は不要と判断した」は検出しない。
4. `askUserQuestionText` が非 null なら、本文に依頼の形がなくても `asksPo = true`、`patternIds` に `ask-user-question` を足す。手順 5 の高影響境界の語の判定は、`finalMessage` と `askUserQuestionText` の両方に対して行う (tool で聞いた質問が高影響境界を名指していれば、同じく `highImpact` に入る)。本文は transcript の当該ターンの AskUserQuestion の tool_use の入力から取る。
5. 高影響境界: 依頼文を含む段落が、8 カテゴリの語 (`本番` `production` `認証` `認可` `authentication` `authorization` `決済` `payment` `PII` `個人情報` `secret` `シークレット` `API key` `ライセンス` `license` `破壊的` `destructive` `外部 API` `external API` 等、実装の表で持つ) を名指すとき `highImpact` に入れる。
6. `requestHash` は、最初の依頼文を空白・記号・番号を除いて正規化した hash である。本文は記録しない。

規則は実装の表 (規則 ID と正規表現) に持ち、本書に網羅の正規表現を固定しない。実装 PR が規則を足すときの条件は、L7 の回帰 oracle (正例と負例の両方) を足すことである。

### 4.3 advisor 記録の照合 (`hasAdvisorAttempt`)

入力 `turnEntries` は、当該 session の transcript のうち、最後の人間の user 発話 (tool 結果ではないもの) より後の assistant の entry である。そのうち、Bash の tool_use で `command` が `ut-tdd advisor` と `--execute` を含み、`--dry-run` を含まないものが 1 件でもあれば真。結果 (成功・失敗) は問わない。前のターンの tool_use は `turnEntries` に入らないので数えない。別 session の相談は、その session の transcript にしか無いので、数えようがない。全体の advisor log は読まない (§3)。subagent が相談した場合は、親の transcript に Task の結果として現れる相談だけを数え、親の transcript に無いものは数えない (取りこぼしは block の誤検知の方向であり、lane が相談し直せば足りる)。

### 4.4 判定 (`decidePoEscalation`)

順に評価する。

0. `ctx.runtime !== "claude"` → `pass / not_applicable` (記録しない。§4.8)。
1. `!asksPo` → `pass / no_request`。
2. `highImpact` が非空 → `pass / high_impact_boundary`。**高影響境界を名指した依頼は、mode にかかわらず検出も阻止もしない** (§5)。
3. `!ctx.turnResolved` (transcript が読めない・ターンの境界が定まらない) → `pass / indeterminate`。
4. advisor の記録がある → `pass / advisor_consulted`。
5. `ctx.stopHookActive` → `pass / loop_guard` (記録は残す。無限の再停止を作らない)。
6. 上記のいずれでもない → mode が `observe` なら `report / unconsulted_request`、`block` なら `block / unconsulted_request`。

### 4.5 配線 (`runPoEscalationStopCheck`)

`session summary` の action に、既存の処理の後ろへ 1 呼び出しを足す。

1. 入力から最終 assistant 出力を取り、`transcript_path` の当該ターンの entry (§4.3) と AskUserQuestion の本文 (§4.2) を作る。
2. 分類・照合・判定を行い、判定が `pass / no_request` 以外なら `.ut-tdd/logs/session/po-escalation.jsonl` に 1 行追記する (§4.6)。
3. `block` のときだけ exit code 2 で終了し、stderr に理由を出す (§4.7)。それ以外は exit 0。
4. 例外・読み取り失敗はすべて握りつぶし、exit 0 とする (fail-open)。この検出の失敗が、既存の `session summary` の処理や session の終了を妨げてはならない。

### 4.6 記録

1 行 = `{ ts, session_id, mode, verdict, reason, patternIds, requestKinds, highImpact, requestHash, repeatCount }`。本文・依頼文は記録しない (credential・PII を残さない)。`repeatCount` は、直近 24 時間の同 `session_id` の記録に同じ `requestHash` が何件あるかである (#1554 の「同じ質問の繰り返し」の計数)。

**4.8 適用条件 (runtime の識別)**

`.codex/hooks.json` の Stop も同じ `session summary` を呼ぶので、配線は Claude と Codex の両方で動く。本検出は **Claude runtime だけに適用する**。runtime は、Claude Code が hook に与える環境変数 `CLAUDE_PROJECT_DIR` の存在で識別する (`.claude/settings.json` の command が使う変数で、Codex の hook command は使わない)。`CLAUDE_PROJECT_DIR` が無い、または Codex を示す環境変数 (`CODEX_*`) がある場合は `runtime="other"` とし、検出・記録・block のいずれも行わない。識別できないときも `other` とする (Codex の Stop を block しないことを優先する。Codex lane は別の経路で判断を扱う)。

### 4.7 stderr の理由 (block のとき)

lane が次に何をすればよいかを 1 つに決められる文面にする。

> PO への判断依頼を検出しました。まず `ut-tdd advisor --decision <design|progress|uiux|implementation|troubleshooting> --current-model <model> --execute --task "<判断内容>"` で相談し、その判断で作業を続けてください。高影響境界 (認証・認可・決済・PII・secret・ライセンス・破壊的なデータ操作・本番基盤・外部 API の前提) の承認を求める場合は、その境界名を依頼文に明記してください。

## 5. block か warn か (決定と理由)

**決定: 定常は「1 回だけ block」する。導入期間 (最初の 1 週間) は observe (`report`、exit 0) とし、計測のあとに block へ切り替える。**

理由:

- warn だけでは、PO の作業は減らない。Stop hook の exit 0 の出力は lane の次の行動を変えず、警告は誰にも読まれない。#1554 が「PO から毎回指摘されても再発する」と述べる事象が、そのまま残る。
- block は、PO ではなく lane に作業を戻す。exit 2 の stderr で lane は同じターンのうちに advisor へ相談し、一意に決まれば作業を続ける。誤検知の費用は「lane が advisor を 1 回呼ぶ」ことに限られ、PO の作業を増やさない。これは HP-001 に沿う。
- 高影響境界の質問は、阻止も検出もしない (§4.4 の 2)。block の対象は「高影響境界を名指さず、advisor も呼んでいない依頼」だけである。真に高影響の質問は、境界名を含むので通る。含まなければ 1 回 block され、lane が境界名を明記して出し直せる (§4.7)。出し直しは `stop_hook_active` の再停止で必ず通る (§4.4 の 5)。block は質問を握りつぶさず、必ず 1 回で通す。
- 「1 回だけ」にするのは、検出の誤りで lane が停止できなくなる事故を避けるためである。advisor に掛けたうえで PO に残る真の product-scope の判断は、2 回目の停止で必ず PO に届く。
- 導入期間を observe にするのは、#1554 の受け入れ条件 (1 週間の発火数と誤検知数を記録して block の可否を決める) と、`CLAUDE.md` §着手前 advisor 合意形成 の「未計測のままゲート化しない」に従うためである。observe の間も記録 (§4.6) は取る。

block への切り替えの条件は機械で判定でき、人の操作を足さない。

1. observe の開始から 7 日以上が経つ。
2. `po-escalation.jsonl` から、発火数・`repeatCount >= 2` の件数・`reason` ごとの件数を集計する (集計は `summarizePoEscalationLog(entries)` の純関数)。
3. 検出した件のうち最大 20 件を、非著者 family の reviewer が (依頼文の本文は記録に無いので、同じ時刻の transcript を照合して) 「高影響境界の真の質問を誤って検出していないか」判定する。誤検知 (高影響の真の質問) が 0 件であれば、`PO_ESCALATION_MODE` を `block` へ変える PR を出す。1 件でもあれば、その型を回帰 oracle にして規則を直し、観察を延長する。

この切り替えの判定は、通常の review の中で行い、専用の review の周回は足さない (HP-003)。

## 6. hook 一覧への影響

新しい hook は足さない。既存の Stop の `session summary` (`.claude/CLAUDE.md` §Hooks の `Stop: node ${CLAUDE_PROJECT_DIR}/src/cli.ts session summary`) の action に呼び出しを足す。したがって `.claude/settings.json` と `.claude/CLAUDE.md` §Hooks の一覧は変わらず、`U-RDRIFT-007` の機械照合は影響を受けない。block へ切り替える PR では、`settings.json` の `statusMessage` (現状 `fail-open` を含む) を、実装 PR が `U-RDRIFT-007` の照合対象かどうかを確かめたうえで更新する。timeout は現状の 60 秒に収まる (分類は純関数、記録は小さな jsonl の走査である)。Codex の Stop (`.codex/hooks.json`) も `session summary` を呼ぶが、§4.8 の適用条件により本検出は Claude runtime だけを対象とする。

## 7. 不変条件 (DbC)

- **I1 (決定性)**: 同じ入力は常に同じ判定を返す。LLM・ネットワーク・時刻への依存はない。入力は `EscalationInput`、`turnEntries`、`StopContext` だけである。
- **I2 (高影響の保護)**: `highImpact` が非空の入力 (最終出力・AskUserQuestion の本文のどちらで名指しても) は、どの mode・どの `stopHookActive` でも `block` にならない。
- **I3 (有界)**: `stopHookActive` が真の入力は `block` にならない。1 ターンに block は最大 1 回である。
- **I4 (fail-open)**: 例外・入力の欠落・読み取り失敗は exit 0 で、`session summary` の既存の出力と副作用を変えない。
- **I5 (observe)**: mode が `observe` のとき exit 2 を返さない。
- **I6 (記録の秘匿)**: 記録に最終出力・依頼文の本文を含めない。
- **I8 (session 束縛)**: 相談の証拠は、同 session の transcript の当該ターンの tool_use だけである。別 session・前のターンの相談は `pass` の根拠にならない。
- **I9 (runtime)**: Claude 以外の runtime では、検出・記録・block を行わない。
- **I7 (人の操作なし)**: 本検出は PO に新しい操作 (承認・ack・label・アカウント) を求めない。

## 8. 実測が要る点

- 規則の検出率と誤検知率は、observe の 1 週間の記録で測る (§5)。初版の規則は #1554 の実例 (4 ターンの (a)/(b)/(c) 質問、削除可否の聞き直し、承認用アカウントの作成依頼) を正例とする。
- advisor の呼び出しが transcript に Bash の tool_use として出ること、AskUserQuestion の入力の形 (question・options) を実測する。出ない場合は、advisor の log に呼び出し元 session ID を足す案 (`src/cli.ts` の advisor コマンドの記録に `caller_session_id` を足す) へ切り替える。その場合も、照合は同じ session ID の行に限る。
- `last_assistant_message` が Stop の入力に常にあるかは、実装 PR の Red で実測する。無い場合は `transcript_path` の末尾を読む。

## 9. 実装の要点 (Green の PR)

- 追加: `src/runtime/po-escalation.ts` (純関数 3 つと `summarizePoEscalationLog`、規則の表)。
- 変更: `src/cli.ts` の `session summary` の action (`runPoEscalationStopCheck` の 1 呼び出し)。
- 検査: `code-size` (関数サイズ・引数数) と `oracle-test-trace` を、対になる L7 の `CANDIDATE-U-PEH-*` で通す。
- 受け入れ条件 (#1554): 本書と対の L7 を置く (本 PR)。advisor なしの依頼で検出し、ありで通すことを test で示す (実装 PR)。1 週間の記録で block の可否を決める (§5)。
