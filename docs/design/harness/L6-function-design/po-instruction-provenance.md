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

> **L6 contract marker**: `verifyPoInstruction(record: PoInstructionRecord, context: ProvenanceContext, ledger: PoLedgerPort) => ProvenanceVerdict` は unit-test-granularity contract である。型は `src/github/policy-guard.ts` の `ProvenancePort` と `PoInstructionRecord` を継ぐ。oracle は対の L7 (`CANDIDATE-U-POP-001〜012`) が固定する。**本書は草案である。§7 の未決の判断を解いてから、非著者 family の review を経て凍結する。実装 PR は凍結まで出さない。**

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
- **secret**: 検査は secret を読まず、network を使わない。署名鍵・外部 API の前提は高影響境界であり、本書は足さない (§7 の判断 1)。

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

### 4.2 record の形

record は `{ quote, ledgerSeq, ledgerDigest, target: { pr, bindingDigest } }` とする。

- `quote`: 台帳の該当発話からの、**一字一句の部分文字列** (正規化は空白の畳み込みだけ)。
- `target.bindingDigest`: PR の head sha そのものではなく、**対象の変更内容の digest** (policy 文書の変更後の内容の sha256 と、変更 path の集合の sha256 の組)。head sha は record を含む commit 自身を指せない (自己参照) ため、束縛に使えない。内容 digest ならば、別の変更への流用は digest の不一致で拒否され、同じ内容の変更だけが通る (UTV4-AC-001 (d) の「別の head / revision の流用」を、内容の束縛で満たす。§7 の判断 3)。

### 4.3 検査 `verifyPoInstruction` (純粋関数)

次をすべて満たすときだけ `ok=true`。順に評価し、最初の違反で拒否する。

1. record が存在する (不在は `record_absent`)。
2. `ledgerSeq` の台帳項目が存在し、`ledgerDigest` が連鎖の再計算と一致する (`ledger_entry_missing` / `ledger_chain_broken`)。台帳が読めない状態は fail-close (`ledger_unavailable`)。
3. `quote` が台帳項目の `text` の部分文字列である (`quote_not_in_ledger`)。`origin` の申告は見ない。
4. `target.pr` と `bindingDigest` が、検査時に再計算した対象 PR と変更内容の digest に一致する (`target_mismatch`)。
5. 台帳項目の `capturedAt` が、対象 PR の作成時刻以前でない場合も受理する (指示が PR より後でもよい)。ただし未来の時刻は拒否する (`ledger_time_invalid`)。

`quote` が指示の内容に対応するか (PO の発話が本当にこの変更を求めているか) は、機械では判定できない。この点は §7 の判断 2 とし、本書は機械で測れる束縛 (発話の実在・対象の一致) だけを検査として約束する。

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
- 台帳へ記録される発話の、PO 本人性そのもの (後述の限界)。

## 7. 未決の判断 (凍結前に解く)

1. **台帳の改竄耐性と信頼の根拠**。AI は PO と同じ OS ユーザー・同じ GitHub アカウントで動くため、`work-guard` の path 保護と hook の経路分離は「AI が誤って・安易に偽造できない」ことは守るが、悪意ある AI の迂回 (hook の設定変更や別プロセスからの直接書き込み) までは守れない。守る強さを上げる選択肢は (a) PO が保有する鍵による署名 (鍵の保管と外部の前提が増える。高影響境界であり、PO の人の操作も増える)、(b) 現行の保護だけ (採用案。残る限界を明記する)、(c) PO を別アカウントにする (HP-001 により不可)。推奨は (b)。限界の受け入れは PO の判断である。
2. **発話が変更に対応する判定の範囲**。機械で測れるのは、発話の実在と対象の束縛までである。発話の意味の対応は、既存の非著者 family の review が段 B の判定の中で見る案 (追加の呼び出しなし) を推奨する。review に任せない場合は、意味の対応を検査から外すと明記する。
3. **束縛の単位**。head sha は自己参照で使えないため、内容 digest (§4.2) を採る案を推奨する。代案は、record を PR の外 (台帳側のみ) に置き head sha を直接束縛する方式だが、段 A (Actions) が record を見られず、段 A の役割が失われる。
4. **段 A の分担**。Actions は台帳を読めないため `pending` 止まりにする案 (§4.4) を推奨する。代案は、台帳の要約 (digest 連鎖の先頭) を PR に commit する方式で、AI が書ける場所に置くため偽造の耐性を保てない。
5. **台帳の保管場所**。`.ut-tdd/` (ローカル、追跡しない) とする案を推奨する。複数 PC・複数人の運用では別の設計が要る (FR-090)。
