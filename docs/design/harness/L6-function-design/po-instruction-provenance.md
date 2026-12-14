---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_po_instruction_provenance
pair_artifact: docs/test-design/harness/L7-po-instruction-provenance-test-design.md
related_l0: docs/governance/harness-policy.md
issue: 2556
---

> **L6 contract marker**: `verifyPoInstruction(record: PoInstructionRecord, context: ProvenanceContext, ledger: PoLedgerPort) => ProvenanceVerdict` は unit-test-granularity contract である。型は `src/github/policy-guard.ts` の `ProvenancePort` と `PoInstructionRecord` を継ぐ。oracle は対の L7 (`CANDIDATE-U-POP-001〜016`) が固定する。**本書は草案である。§7 の判断を記録済みで、非著者 family の review を経て凍結する。実装 PR は凍結まで出さない。**

# PO の指示の出どころの検査 — 関数設計 (UTV4-FR-001 / UTV4-AC-001、issue #2556)

## 1. 目的

Harness Policy Guard 段 A (`harness-policy-guard.md` §5 の 1) は、ポリシー文書の変更を「PO の指示 record の出どころの検査」が受理したときだけ通す。
この検査の実装が main に無いため、段 A は record も port も受け取らず、ポリシー文書の変更を常に拒否している (L6 §9 の不変)。
本書は、その検査 (`ProvenancePort.verify` の実装) が何を受理し、何を拒否するかを決める。
UTV4-FR-001 / UTV4-AC-001 (#2558 で改訂) が与える要件は次の 3 つである。

- 出どころが発注者 (PO) の言葉の引用である record だけが、PO の指示として使える。AI・memory・session summary・AI の解釈は使えない。
- record は対象 (Issue / PR) と revision (head) を名指しし、別の対象・別の revision には流用できない。
- 照合は機械だけで行う。別アカウントの approve、決定コメント、freeze ごとの人間の ack は要求しない (HP-001)。

## 2. 制約

- **HP-001 / HP-003 / HP-004**: 人の操作・新しい工程・新しい台帳基盤を足さない。保管先は既存の `.ut-tdd/` の runtime 記録と既存の hook に載せる (§4)。
- **HP-005 / HP-008**: AI 著者単独で record を成立させられてはならない。AI が書ける場所にある文字列は、それだけでは PO の指示の根拠にならない。
- **secret**: 検査は secret を読まず、network を使わない。署名鍵・外部 API の前提は高影響境界であり、本書は足さない (§7.2)。

## 3. 事実 (実測)

- 本リポジトリの AI (Claude Code / Codex) と PO は、同じ GitHub アカウント (`unison-ai-product`、keyring の token 1 つ) で `gh` を使う。このため、GitHub 上の author login・コメント・commit author は、PO と AI を区別する根拠にならない。
- 段 A は GitHub Actions で動き、`GITHUB_TOKEN` 以外の secret を持たない。Actions はローカルの `.ut-tdd/` を読めない。
- `PoInstructionRecord` の `origin` は自己申告の項目である。型が `orderer_quote` と書いてあっても、AI はその値を書ける。**検査は `origin` の申告を信じず、record の `quote` を、AI が書けない記録と突き合わせる。**

## 4. 提案する機構 (最小案)

### 4.1 PO 発話台帳 (PO ledger)

PO が chat に入力した発話を、runtime の hook (`UserPromptSubmit`。Claude Code と Codex のどちらにもある event) が、AI の tool 呼び出しとは別の経路で `.ut-tdd/po-ledger/` へ追記する。1 件は次の項目を持つ。

`{ seq, session, capturedAt, text, prevDigest, digest }` (`digest = sha256(prevDigest + canonical(text, session, capturedAt))`、追記専用のハッシュ連鎖)。

- AI の `Edit` / `Write` / `Bash` による `.ut-tdd/po-ledger/` の書き込みは、既存の `work-guard.ts` が deny する (path 保護)。hook だけが書く。
- memory・session summary・AI の出力は、台帳に入らない。入口が `UserPromptSubmit` の発話本文だけだからである。
- 委譲 wrapper・advisor・lane 間依頼・wakeup 由来の prompt は有効な項目にしない (interactive 由来だけを有効にする。§7.1)。
- 台帳は git common dir 基準の単一の場所に置き、追記は lock を取る (§7.5)。

### 4.2 record の形

record は `{ quote, ledgerSeq, ledgerDigest, target: { pr, bindingDigest } }` とする。

- `quote`: 台帳の該当発話からの、**一字一句の部分文字列** (正規化は空白の畳み込みだけ)。
- `target.bindingDigest`: PR の head sha そのものではなく、**対象の変更内容の digest** (保護対象 path の変更後の内容の sha256 と、保護対象の変更 path の集合の sha256 の組。record 自身は含めない)。head sha は record を含む commit 自身を指せない (自己参照) ため、束縛に使えない。内容 digest ならば、別の変更への流用は digest の不一致で拒否され、同じ内容の変更だけが通る (UTV4-AC-001 (d) の「別の head / revision の流用」を、内容の束縛で満たす。§7.4)。

### 4.3 検査 `verifyPoInstruction` (純粋関数)

次をすべて満たすときだけ `ok=true`。順に評価し、最初の違反で拒否する。

1. record が存在する (不在は `record_absent`)。
2. `ledgerSeq` の台帳項目が存在し、`ledgerDigest` が連鎖の再計算と一致する (`ledger_entry_missing` / `ledger_chain_broken`)。台帳が読めない状態は fail-close (`ledger_unavailable`)。
3. `quote` が 20 文字以上で (`quote_too_short`)、台帳項目の `text` の部分文字列である (`quote_not_in_ledger`)。`origin` の申告は見ない。
4. `target.pr` と `bindingDigest` が、検査時に再計算した対象 PR と変更内容の digest に一致する (`target_mismatch`)。
5. 台帳項目の `capturedAt` が、対象 PR の作成時刻以前でない場合も受理する (指示が PR より後でもよい)。ただし未来の時刻は拒否する (`ledger_time_invalid`)。

`quote` が指示の内容に対応するか (PO の発話が本当にこの変更を求めているか) は、機械では判定できない。この点は §7.3 のとおり検査の範囲外とし、本書は機械で測れる束縛 (発話の実在・対象の一致) だけを検査として約束する。

### 4.4 どこで動くか

台帳はローカルにあり、Actions は読めない。そのため、本検査は 2 か所で動かす。

- **ローカルの merge gate** (`ut-tdd pr merge` の経路、`evaluateMergeGate` に足す): 台帳を読み、`verifyPoInstruction` を完全に実行する。ここが正本である。
- **段 A (Actions)**: record の形と `bindingDigest` の一致だけを見て、台帳の照合は `pending` (ローカルの gate が確かめる) とする。ポリシー文書を変更する PR が、record 不在のまま `success` にならないことだけを保証する。

## 5. DbC

### `verifyPoInstruction(record, context, ledger)`
- **Precondition**: `context` は `{ prNumber, bindingDigest, now }`。`ledger` は読み取り専用の port。
- **Postcondition**: §4.3 の 1〜5 をすべて満たすときだけ `{ ok: true }`。それ以外は理由コード付きの `{ ok: false }`。
- **Invariant**: network・LLM・secret を使わない。`record.origin` の値で結果が変わらない。台帳に書き込まない。例外・port の不在は拒否である (fail-close)。

## 6. 範囲外

- 高影響境界の変更全般 (認証・決済など) への適用は、同じ検査を呼ぶ別の consumer である。本書は段 A のポリシー文書の変更だけを対象にする。
- 複数人の PO を人ごとの identity で分離する作業 (UTV4-FR-090、2.0.0)。
- 台帳へ記録される発話の、PO 本人性そのもの (§7.7 の限界)。

## 7. 判断の記録 (凍結前に解いた 5 点)

2026-12-14、`ut-tdd advisor --decision design` (相談先 claude-fable-5-2、呼び出し元 claude-sonnet-5-5) に 5 点をまとめて諮り、前提を repo の実測で検証したうえで AI ランタイムが決めた。高影響境界 (署名鍵・認証・新アカウント) には触れない決定だけを採り、PO の人の操作は足さない (HP-001)。

### 7.1 advisor が指摘した前提の検証結果

- 「UserPromptSubmit は PO の発話だけ」は誤り。委譲 wrapper (`ut-tdd claude --role`)・advisor・lane 間依頼・wakeup も同じ入口を通りうる。**実測**: `.claude/settings.json` に `UserPromptSubmit` hook は現状無く (Codex 側の adapter は event として持つ)、hook は実装 PR で新設する。そのため §4.1 に、wrapper 由来を除く origin 判定を要件として足した。
- 「work-guard が守る」は Edit / Write 系に限られる (実測: `PreToolUse(Edit|Write|MultiEdit)`)。Bash 経由の書き込みと、外部 anchor の無いハッシュ連鎖の全書き換えは防げない。主たる統制を「防止」ではなく「連鎖検証による検知」と位置付ける。
- `.ut-tdd/` は worktree ごとに別になりうる。hook と merge gate が別 checkout を見ると台帳が消える。台帳は git common dir 基準の単一の場所に解く (§7.5)。

### 7.2 判断 1: 台帳の改竄耐性 = 現行の保護だけ (案 b)

- 決定: 署名鍵 (案 a) は採らない。別アカウント (案 c) は HP-001 により採らない。現行の path 保護と hook の経路分離に、連鎖検証による検知を加えた保護だけを採る。
- 相談: claude-fable-5-2 (推奨 b)。
- 理由: 案 a は鍵の保管・外部の前提・PO の操作を増やし、高影響境界 (認証・licensing・secret 相当) に当たる。AI ランタイムが決められない。案 c は HP-001 の棄却例そのもの。案 b は、AI が誤って・安易に PO の発話を捏造・誤引用する事故を防ぐ。
- 保証の文言: 本検査が示すのは「台帳との整合」までで、同一 OS ユーザーの悪意ある AI に対する真正性ではない (§7.7 の残余リスク)。

### 7.3 判断 2: 発話が変更に対応する判定 = 機械の範囲外と明記し、既存 review の判定行に載せる

- 決定: 意味の対応は検査 (`verifyPoInstruction`) の範囲外と明記する。既存の非著者 family の review verdict に判定を 1 行足す (追加の呼び出し・工程なし、HP-003)。機械側は、その判定行が verdict に存在することだけを見る。
- 相談: claude-fable-5-2。reviewer には `quote` だけでなく台帳項目の全文を渡す (部分文字列だけでは「変更しない」から「変更する」を切り出せるため)。`quote` には最小長 (20 文字) を課し、1 語の切り出しを拒否する (`quote_too_short`)。
- 理由: 意味判断は機械で測れない。review に任せる案は既存の機構で足り、HP-004 に反しない。

### 7.4 判断 3: 束縛の単位 = 内容 digest

- 決定: head sha ではなく内容 digest を採る。digest の対象は保護対象 path (`harness-policy.md` とその改訂を要する path) の変更後の内容と変更 path の集合に限り、PR 全体の diff と record ファイル自身は含めない (他の commit で毎回失効しないため)。merge gate が merge 時点の head で再計算するので、head への束縛も保たれる。
- 相談: claude-fable-5-2。
- 理由: head sha は record を含む commit 自身を指せない (自己参照)。HP-005 / HP-008 の「対象 PR と head を名指し」は、「対象 PR と、merge 時点の head で再計算した変更内容の digest」と読む。**同じ改訂で HP-005 / HP-008 の許容例の文言を合わせる必要がある**。ただしこの文言改訂は HP-008 の保護対象であり、本検査が main に入るまで変更できない (L6 §9)。そのため、改訂は本検査の実装 PR で、新検査を通った PO の指示 record 付きで行う後続項目とする。

### 7.5 判断 4・5: 分担と保管場所

- 判断 4 の決定: ローカルの merge gate (`ut-tdd pr merge`) が正本で、台帳を完全に照合する。段 A (Actions) は record の形と `bindingDigest` の一致だけを見る。台帳の連鎖先頭を PR に commit する案は、AI が書ける場所に証拠を置くため採らない。段 A の結果は provenance の合格に見えない名前 (`shape_ok`、台帳照合は `pending`) にし、Green の偽装を避ける。
- 判断 5 の決定: 台帳は追跡しないローカル (`.ut-tdd/po-ledger/`) に置く。ただし位置は git common dir 基準の単一の場所に解く (worktree を畳んでも消えず、別 checkout の gate からも読める)。追記は lock を取り、seq の衝突と連鎖の破損を避ける。追跡する案は、PO の生の発話 (secret・PII が混ざりうる) が repo に入るため採らない。複数 PC・複数人は UTV4-FR-090 (2.0.0) に送る。
- 相談: claude-fable-5-2 (推奨どおり)。
- `quote` は PR に commit されるため、最小限にし、既存の secret 検査の対象に入れる。

### 7.6 本書の検査を通らない経路

`gh pr merge` の直叩きや GitHub UI の merge は、ローカルの gate を通らない。これは既存の `ut-tdd pr merge` 経由の規律 (CLAUDE.md) と既存の検知に委ね、本書は新たな統制を足さない。

### 7.7 PO に報告する残余リスク (既知の限界、PO の承認ではない)

1. 同一 OS ユーザー・同一 GitHub アカウントで動く悪意ある AI は、hook の設定変更、Bash / PowerShell 経由の書き込み、外部 anchor の無いハッシュ連鎖の全書き換えにより、台帳を偽造しうる。本検査は誤引用・捏造の事故を防ぐが、この攻撃は防げない。強める手段 (署名鍵・別アカウント) は高影響境界または HP-001 違反のため、本書は採らなかった。強化するなら PO の判断を要する。
2. 台帳へ入った発話が PO 本人のものであることは、origin の判定 (wrapper・委譲由来の除外) でしか保てない。判定の漏れは偽の出どころを成立させうる。
3. 意味の対応は review の判定行に依存する (機械では測れない)。
4. ローカルの gate を通らない merge は、本検査の対象外である。

### 7.8 実測が済んでいない点 (実装 PR の着手前に測る)

wrapper / headless 起動時の `UserPromptSubmit` の発火と origin を区別できる項目の有無、Codex 側 hook の発話取得、PostToolUse が Bash 経由の台帳改変を検知できるか。結果で §4.1 の origin 判定の方式が変わりうるが、決定 (台帳は interactive 由来のみ有効) は変わらない。
