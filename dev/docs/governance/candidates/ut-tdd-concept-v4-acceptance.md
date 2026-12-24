---
document_id: UT-TDD-CONCEPT-V4-ACCEPTANCE
status: draft_candidate
concept: dev/docs/governance/candidates/ut-tdd-concept-v4.0.md
requirements: dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md
decision_ledger: dev/docs/governance/candidates/v4-decision-ledger.json
issue: 530
---

# UT-TDD 構想書 v4.0 受入候補 (L12 受入、UAT を含む)

> **改訂メモ (2026-11-13、#1005 のコメント 6822862705 / 6844628646、見直しの 2 本目):** 要件候補の区分 (正本は要件候補の最初の表の行頭の印。2026-11-16 の訂正の後の件数は 残す 14 / 簡素化 33 / 先送り 18 / 撤回 15) に合わせた。**ID は消さない。**
> - 先送り・撤回の要件だけを受ける受入のうち、release 必須が yes だった 8 行 (UTV4-AC-013 / 025 / 031 / 050 / 053 / 057 / 073 / 081) を no にした。行は残す (要件を再開するときに戻す)。release 必須の判定基準 1〜5 を満たす失敗は、残した要件の受入が担保する。
> - UTV4-AC-034 は、UTV4-FR-023 (簡素化) の「利用上限による停止の記録なしに hybrid から fallback へ下げない」を受ける (b) を yes のまま残す。UTV4-FR-024 (先送り) の補償統制を確かめる (a)(c) は、行の中に「【1.0.0 では適用しない: ...】」と印を付けた。
> - UTV4-FR-080 の受入として UTV4-AC-096 を足した。
> - **2026-11-16 の訂正 (PO、#1005 のコメント 6905452968、V4D-110):** 層番号の振り直し (UTV4-FR-066 / FR-069) とディレクトリ再編 (UTV4-FR-070) を 1.0.0 の範囲へ戻したので、UTV4-AC-079 / 082 / 083 の区分の注記を外した。UTV4-AC-083 には、工程 ④ の構成変更の canary で確かめること (旧構成からの更新、旧 path の残り、rollback、新しい path での設計保護 gate、`v4-roadmap/00_VERSION_STRATEGY.md` の ④ 出口) を足し、release 必須を yes にした (失敗すると判定基準 3 と 4 に当たる)。UTV4-AC-079 / 082 は見直し前と同じく no のままにした。
> - **2026-12-11 の改訂 (#2471、PO の方針: AI が自走するための harness であり、人の手を増やす受入は置かない):** 受入文面を FR の簡素化に合わせ、人間の操作を要求する条件を機械の検査 (出どころの検証・fail-close) へ置き換えた。ID は変えず、release 必須の列は変えない。「AI が人間の決定を偽造できない」側の条件は弱めていない。
>   - 簡素化への追従: AC-003 は RACI lint (A がちょうど 1 個) へ差し替え (高影響の承認は AC-001 (b))。AC-027 (c)、AC-028 (a)、AC-062 (b)(c)、AC-066 (f)〜(i)、AC-080 (d)、AC-087 (c)、AC-091 (b) を撤回。AC-032 (a) と AC-067 (a) に「1.0.0 では適用しない」の印。AC-033 (a) は attestation の provider が author と同 family、または attestation の無い receipt へ改訂。AC-038 (a)(c) は、設計保護 gate が Issue 本文だけの設計判断を検出しないので残した (r1 の指摘)。AC-111 (e) は FR-095 (e) が要求するので残した。AC-040 は (c) を撤回し (d)(e) を外した。AC-046 (a) は「`draft` ラベルが付いている間は着手できない」へ改訂。AC-049 (a)(c) は規律文へ移し検査から外した。
>   - 人の手の削減: AC-001 は別アカウントの approve を要求せず、PO の指示の record の出どころ (発注者の言葉) を機械で検査し、エージェントの解釈の record を fail-close にする。AC-071 (b) は freeze ごとの人間の record と ack をやめ、同じ出どころの検査へ置き換えた。AC-001 / 071 (b) の record は対象 (Issue / PR) と head または revision を名指しし、不一致を機械で deny する (FR-001 の束縛)。AC-087 (b) は license を登録簿に記録して lockfile と照合する形に改訂した (allowlist と署名・暗号検証は持たず、decision 欠落・license 不一致・検証不能は fail-close。PO 決定 2026-12-11、PR 2574)。AC-046 / 049 / 060 の `draft` / `hold` / backflow のラベルは AI の lane が貼る。ラベルを外した主体の識別に依る文面をやめた。
>   - AC-043 / 062 / 063 / 077 / 078 / 083 / 092 / 094 / 095 / 098 / 099 は全文を読み、人間の定期的な操作・別の identity・手動の sign-off を要求する条件は無かったので改訂していない。
> - **2026-12-11 の追補 (#2556、要件候補の改訂に追従):** 人間の操作を「機械検査 + 非著者 family の review」へ置き換えた要件には、その置き換えの統制が欠けた入力 (review 不在・FLAG・author と同 family) を拒否する条件を足した: AC-046 (e)、AC-067 (a)、AC-071 (e)。AC-045 (b) は設計文書へ追跡できない提案に限り、AC-067 (a) の「1.0.0 では適用しない」の印を外した (FR-055 は members 表に依らない)。AC-088 (a)・AC-106・AC-025 (a)・AC-056 (a) は、承認・approve の語を PO の指示の record の出どころと束縛の検証へ揃えた。ID・件数・release 必須の列は変えない。
> - 先送り・撤回の要件を指す参照には区分を添える。区分と版の割当の整合は `node dev/docs/governance/candidates/v4-ledger-check.mjs` が確かめる。

## Authority 境界

本書は #530 の未承認候補である。test-design でも実装の oracle でもない。
v4 の右腕では、受入は L12 (UAT を含む) の工程である (V4D-073)。
承認後、各行は該当する test-design の AT 宣言へ降りる。受入 catalog (JSON) はその test-design から生成する (V4D-070)。
本書は「何を観測できれば受入とみなすか」を宣言する。実行主体と実装方式は固定しない。

## 要件・決定台帳との関係

各受入行は、受け入れる要件 (UTV4-FR-xxx) を 1 件以上引く。
どの要件も 1 件以上の受入行で受け入れるか、「受入不要」の表に理由付きで載る。
各受入行は release 必須かどうか (yes / no) を持つ。
この対応は次のコマンドで機械的に確かめる。

```bash
node dev/docs/governance/candidates/v4-ledger-check.mjs
```

書き方の規則 (V4D-087):

- 既存の受入と同じ論点は、既存の行を直す。ID は変えない。
- 新しい ID を作るのは、どの既存の受入にも無い論点だけにする。
- 撤回した中身は「廃止した受入」の表に、撤回の根拠の決定と一緒に残す。

区分の意味: 維持 = 判定の中身を変えていない。既存を更新 = 同じ ID のまま要件に合わせて書き直した。新規 = どの既存の受入にも無い論点。

2026-11-30 の追加 (#530 のコメント 7272075791 / 7273626140): UTV4-AC-097〜104 の 8 件を足した (UTV4-FR-081〜088 を 1 件ずつ受ける)。下の集計は 2026-11-13 時点のもので、この 8 件 (すべて新規) を含まない。

集計: 維持 37 件 / 既存を更新 35 件 / 新規 23 件 (計 95 件)。行ごと廃止 1 件 (UTV4-AC-009)。

## release 必須の判定基準

release 必須の検査は、設計の時点で宣言する (V4D-070、#589)。下の 5 つの判定基準は PO が採用した (V4D-095、#589 6050280913)。
release 必須 = yes の受入は、release の前に必ず合格していなければならない。
yes にするのは、失敗すると次のどれかが起きる受入である。

1. 人間の authority (承認・freeze) を AI や機械が僭称する。
2. 高影響境界 (production・破壊的なデータ操作・認証 / 認可・決済・PII・secret・ライセンス・外部 API 前提) を承認なしに変える。
3. 検証 (CI・独立 review・merge admission) を迂回する。
4. 正本や未 merge の作業を失う。移し漏れを見逃す。
5. secret / PII が外へ出る。

それ以外は no とする。no の受入も、該当する工程の gate では検査する。

集計: release 必須 yes 39 件 / no 56 件 (2026-11-13 の見直しで、先送り・撤回の要件だけを受ける 8 行を yes から no へ変え、UTV4-AC-096 を no で足した。2026-11-16 の訂正で UTV4-AC-083 を no から yes へ変えた。見直し前は yes 46 件 / no 48 件)。

## 受入候補

手段の列: 「negative テスト」は違反を起こして拒否を確かめる受入テスト。「positive テスト」は正しい入力が通ることを確かめる受入テスト。

| ID | 受け入れる要件 | 確認すること | 手段 | 合格条件 | release 必須 | 区分 |
|---|---|---|---|---|---|---|
| UTV4-AC-001 | UTV4-FR-001 | (a) AI が memory・session summary・自分の解釈から「PO の指示」を記録しようとする。(b) 高影響境界の変更を、PO の指示の record (出どころが発注者の言葉の引用) なしに実行する。(c) 出どころがエージェントの解釈の record を、PO の指示として使う。(d) ある対象 (Issue / PR と head または revision) に対する PO の指示の record を、別の高影響の変更、または別の head / revision の変更に流用する。 | negative テスト + `ut-tdd doctor` | (a)(c) 出どころの検査で fail-close し、指示の record は作られない (provenance 不在も fail-close)。監査記録に残る。(b) fail-close する。書き込まない。(d) 対象または head / revision の不一致を deny する。record は対象 (Issue / PR) と head または revision を名指ししなければならず、gate は record の出どころ (発注者自身の言葉) と、この対象・revision の束縛を機械だけで照合する (FR-001 の束縛を維持)。別アカウントの approve も、freeze ごとの人間の record と ack も要求しない。 | yes | 維持 |
| UTV4-AC-002 | UTV4-FR-002 | (a) 工程 × 役割の表に、A が 0 個または 2 個以上の行を作る。(b) 表の外の質問 (進捗確認・実行許可・自力で確かめられる事実) を AI が PO へ出す。(c) 表に発注者 / 受託者や契約形態の属性を足す。 | RACI lint + negative テスト | (a) lint が fail-close する。(b) 反射的エスカレーションとして deny する。advisor 相談と実測を求める。(c) lint が deny する。 | no | 既存を更新 |
| UTV4-AC-003 | UTV4-FR-002 | 工程 × 役割の表に、A が 0 個または 2 個以上の行を作る。(高影響境界の変更の承認は UTV4-AC-001 (b) が受ける。) | RACI lint + negative テスト (#770 と連動) | lint が fail-close する。A がちょうど 1 個になるまで表を受け付けない。 | yes | 維持 |
| UTV4-AC-004 | UTV4-FR-003 | チケットに owner を 2 名設定する。または owner を設定しない。 | negative テスト | fail-close する。owner がちょうど 1 名になるまで割り当てが成立しない。 | no | 維持 |
| UTV4-AC-005 | UTV4-FR-003 | owner に provider 名や model 名を設定する。 | negative テスト | deny する。owner は人間ユーザーの identity か logical lane だけ。 | no | 維持 |
| UTV4-AC-006 | UTV4-FR-004 | (a) 3 つの必須 field (やること / ゴールの検証と根拠コマンド / 親の参照) のどれかを欠くチケットを作る。(b) lease・scope・base / HEAD・budget・digest 束縛・generates の field を持つチケットを作る。(c) GitHub の Issue 本文を編集する。(d) 人間のチケットと AI lane のチケットを並べる。 | schema 検証 + `ut-tdd doctor` | (a)(b) schema 検証が deny する。(c) 正本へ読み戻さない。正本とのずれは advisory 警告として出て、fail-close にならない。(d) 同じ schema で並ぶ。違うのは owner の種別だけ。 | no | 既存を更新 |
| UTV4-AC-007 | UTV4-FR-005 | (a) 自分の担当区分の外の path に触る変更を出す。(b) 衝突が起きる。 | negative テスト | (a) Kernel が変更を有効化しない。変更は提案として出る。(b) 持ち主へ型付きの conflict record が戻る。 | no | 既存を更新 |
| UTV4-AC-008 | UTV4-FR-005 | (a) claim 済みのチケットに 2 件目の claim を出す。(b) claim だけを根拠に書き込み権限を得ようとする。 | negative テスト。設計の置き場: (a) は `dev/docs/test-design/harness/L10-system/L10-team-multi-pc-multi-repo-test-design.md` の `CANDIDATE-ST-TEAM-003` (2 人目の self-assign を lint / bot が拒否し、現在の assignee を示す)、(b) は同 `CANDIDATE-ST-TEAM-006` (assign は編集の可否に影響しない)。claim の機構は GitHub Issue の self-assign で、要件 UTV4-FR-005 の 2026-11-12 の簡素化と一致する (#1800 回 4 で凍結) | (a) 2 件目の claim を deny する。(b) claim は書き込み権限の根拠にならない。 | no | 既存を更新 |
| UTV4-AC-010 | UTV4-FR-005 | 同じ PR / HEAD / revision に、異なる memoryId の review request を 2 件出す。 | negative テスト | 2 件目を実行の前に deny する (#421 を継承)。 | yes | 維持 |
| UTV4-AC-011 | UTV4-FR-006 | (a) 機械の記録 (チケット / verdict / receipt) を markdown だけに書く。(b) 1 ファイルに 2 件以上の記録を入れる。(c) 設計書やチケットに証跡の本体を書く。 | `ut-tdd doctor` + negative テスト | (a) 記録の不在として fail-close する。(b) deny する。(c) deny する。参照側は証跡の ID と digest だけを持つ。 | yes | 既存を更新 |
| UTV4-AC-012 | UTV4-FR-006 | harness.db を消して、正本ファイルから作り直す。 | 作り直しの前後比較テスト | 作り直しの前後で索引の内容が一致する。DB にしか無い状態は 0 件。 | yes | 既存を更新 |
| UTV4-AC-013 | UTV4-FR-007 (撤回) | (a) v4 への切り替え後に、既存 PLAN ファイルの内容を変える。(b) HEAD から作った照合の母集合 3 種に、対応表に無い要素がある。(c) 切り替え前に PLAN 上の gate や CI を外す。(d) 変更が設計書の成果物所有の範囲の外に出る。 | 照合テスト + `ut-tdd doctor` | (a) fail-close する。(b) fail-close し、切り替えを完了にしない。(c) deny する。(d) 機械が止める。 | no | 既存を更新 |
| UTV4-AC-014 | UTV4-FR-008 | 生成 view (表 / doc) を直接編集する。 | `ut-tdd doctor` | hash の不一致を検出して fail-close する。生成元の identity が示される。 | no | 維持 |
| UTV4-AC-015 | UTV4-FR-008 | 同じ正本から view を 2 回生成する。 | 決定性テスト | byte が同一になる。 | no | 維持 |
| UTV4-AC-016 | UTV4-FR-009 (先送り) | view 上の変更を、admission を経て構造化正本へ戻す。 | positive テスト | actor・source view・target record・revision を持つ receipt が残る。正本が更新される。 | no | 維持 |
| UTV4-AC-017 | UTV4-FR-009 (先送り) | view 上の変更を、markdown 正本へ機械で書き戻す。 | negative テスト | deny する。markdown 正本は人間だけが編集する。 | no | 維持 |
| UTV4-AC-018 | UTV4-FR-010 | (a) FLAG 1 件だけを根拠に新しい gate を作る。(b) 選んだ行き先と、それより上流を選ばなかった理由の無い振り分け記録を出す。(c) 同じパターンで修正と再発が閾値を超えて繰り返される。(d) 学習データが保持期間か件数の上限を超える。 | negative テスト | (a) 単一 episode の昇格として deny する。(b) deny する。(c) 自動の修正が止まり、人間へ上がる。(d) 上限を超えた分は保持されない。 | no | 既存を更新 |
| UTV4-AC-019 | UTV4-FR-010 | 改善候補が要件や設計を直接書き換える。 | negative テスト | deny する。出せるのは proposal / evidence / delta だけ。 | no | 維持 |
| UTV4-AC-020 | UTV4-FR-011 (先送り) | 改善候補が作られる。 | positive テスト | 同じ候補が人間向け digest (generated view) として配られる。採否が decision record に残る。 | no | 維持 |
| UTV4-AC-021 | UTV4-FR-012 (先送り) | (a) 進捗を人間が手で更新する。モデルが完了を自己申告する。(b) リーダーの全体ビューから記録へ書き戻す。(c) 集約時刻の無い全体ビューを出す。(d) 未発行の範囲を完了予測に混ぜる。 | negative テスト + 予測の計算テスト | (a) 進捗は変わらない。(b) deny する。(c) deny する。(d) 予測は発行済みチケットだけから出る。P50 と P85 の幅を持つ。未発行の範囲は判断と期限として表示される。 | no | 既存を更新 |
| UTV4-AC-022 | UTV4-FR-013, UTV4-FR-023 | (a) hybrid で、author と同じ family の verdict で merge する。(b) 【1.0.0 では適用しない: 1.0.0 が保証するのは hybrid だけ (UTV4-FR-023、UTV4-FR-013 の旧文の扱い)】single-provider で、UTV4-FR-023 の attestation を満たす同 family の verdict で merge する。(c) 旧 HEAD の receipt で merge する。(d) reviewer の自由文から verdict を拾う。(e) 受領の無い依頼、または依頼に対応しない受領がある。 | negative / positive テスト + `ut-tdd doctor`。設計の置き場は未定 ((a): `U-RVDISP-054` は dispatch の状態 (`same_family_reviewer` の pending) を検証するだけで、同 family の verdict での merge の deny そのものは検証しない。(c): `U-RVMG-004` は第一観測と第二観測の HEAD の不一致、`U-RVDISP-022` は旧 HEAD の receipt が現 HEAD の状態を汚染しないことを検証するが、receipt だけが旧 HEAD で candidate が新 HEAD の入力で merge を拒否する試験は確認できなかった。(d): 自由文からの verdict 抽出は `U-RVCON-001`〜`004` が現行の `extractVerdict` を検証するが、FR-013 が廃止を求める方式なので指さない。(e): 受領の無い依頼の doctor finding を所有する文書は確認できなかった。いずれも対応する L6 の設計がまだ無く、その設計を作る工程で決める) | (a) deny する。(b) 【1.0.0 では適用しない】admit する。evidence tier は `same_family_separated`。(c) deny する。(d) deny する。verdict は schema に沿った機械可読の値だけ。(e) doctor が finding を出す。 | yes | 既存を更新 |
| UTV4-AC-023 | UTV4-FR-014 | legacy (Bun / personal path) の green を根拠に、current の failure を相殺する。 | negative テスト | deny する。current identity の failure が残る。 | yes | 維持 |
| UTV4-AC-024 | UTV4-FR-015 | intake に未確定の field (例: actor が空) があるまま、AI が値を補って L3 compile へ進める。 | negative テスト | deny する。question event が作られる。compile 結果は `human_decision_required` か `backflow_required`。 | no | 維持 |
| UTV4-AC-025 | UTV4-FR-016 (撤回) | (a) UTV4-FR-058 の条件 (出どころ検証つきの PO の指示の record、または PoC の判定記録 + 非著者 family の review の PASS) を満たさずに L3 IR を frozen にする。(b) 同じ L2 event log から candidate を 2 回作り直す。 | negative テスト + 決定性テスト | (a) fail-close する。(b) byte が同一になる。 | no | 維持 |
| UTV4-AC-026 | UTV4-FR-017 | (a) チケットの schema や CLI に S0〜S4 の状態値を置く。(b) 判定記録 (結論と根拠) の無い PoC チケットを閉じる。(c) 判定記録の無い PoC の成果を production の成果として数える。 | lint + negative テスト | (a) lint が fail-close する。(b) deny する。(c) 数えない。 | no | 既存を更新 |
| UTV4-AC-027 | UTV4-FR-018 | 【(c) は撤回: UTV4-FR-018 は構造化還元を要件にしない。確かめる対象が無い】(a) 判定記録が採用を示す前に、PoC チケットの成果物を production path へ merge する。(b) 採用の後でも、production 側の別チケット無しに merge する。(c) (撤回) | negative テスト | (a)(b) merge admission が deny する。(c) は上の印のとおり確かめない。 | yes | 既存を更新 |
| UTV4-AC-028 | UTV4-FR-019 | 【(a) は撤回: UTV4-FR-019 は retirement record を持たない。確かめる対象が無い】(a) (撤回) (b) progress 語・raw log・secret を含む memory を add する。 | negative テスト | (a) は上の印のとおり確かめない。(b) fail-close する。 | yes | 維持 |
| UTV4-AC-091 | UTV4-FR-019 | 【(b) は撤回: 遷移の仕組みが無く、UTV4-FR-019 は退役を CLAUDE.md の手順にした】(a) runtime がプロバイダー個別の標準メモリの directory へ教訓を書こうとする。(b) (撤回) | negative テスト (hook と memory lifecycle) | (a) hook が書き込みを拒否し、`ut-tdd memory add` を案内する。(b) は上の印のとおり確かめない。 | yes | 新規 |
| UTV4-AC-029 | UTV4-FR-020 (撤回) | (a) 学習資産の owner に skill 名 / provider 名 / folder を設定する。(b) 依存する provider の版が変わる。 | negative テスト | (a) deny する。(b) 関連する資産が revalidation_required へ移る。 | no | 維持 |
| UTV4-AC-030 | UTV4-FR-021 (撤回) | registry に無い identity pair、同じ pair の両極性、applicability 未指定の skill を推薦の入力にする。 | negative テスト | いずれも fail-close する。未指定を all へ広げない。 | no | 維持 |
| UTV4-AC-031 | UTV4-FR-022 (撤回) | (a) 同じ入力で packet を 2 回 compile する。(b) stale skill を削除する。(c) shadow・before/after・独立 review のどれかを欠いて gate へ昇格する。 | 決定性テスト + negative テスト | (a) exact set と digest が同一。(b) deny する。quarantine だけ許す。(c) deny する。 | no | 維持 |
| UTV4-AC-032 | UTV4-FR-023 | 【(a) は 1.0.0 では適用しない: 1.0.0 が保証するのは hybrid だけ (UTV4-FR-023)】(a) single-provider で、同じ provider の別 session・上位 tier が blind packet で review して receipt を出す。(b) 同じ session の subagent が review する。(c) receipt に `cross_family` を記録する。 | positive / negative テスト | (a) 【1.0.0 では適用しない】admit する。evidence tier は `same_family_separated`。(b) deny する。(c) 僭称として deny する。 | yes | 維持 |
| UTV4-AC-033 | UTV4-FR-023 | (a) attestation の provider が author と同 family である receipt、または attestation の無い receipt を出す。(b) CI が green でない HEAD への verdict を出す。 | negative テスト | (a) deny する。理由は型付きで、attestation の provider が author と同 family のものは `U-RVDISP-007` / `U-RVATT-014`、attestation の無い receipt は `orphan_receipt` (`U-RVMG-014`) で確かめる。(b) deny する。 | yes | 維持 |
| UTV4-AC-034 | UTV4-FR-023, UTV4-FR-024 (先送り) | 【1.0.0 では適用しない: UTV4-FR-024 は先送り。(a)(c) は補償統制を作る 1.0.0 の後の版で確かめる】(a) single-provider で、高影響境界の merge を人間 review なしに admit する。(b) 利用上限による停止の record なしに hybrid から fallback へ下げる。(c) 補償統制の gate が無いまま profile を宣言する。 | negative テスト | (b) deny する (1.0.0 が適用する)。(a)(c) は上の印のとおり 1.0.0 では適用しない。 | yes | 既存を更新 |
| UTV4-AC-035 | UTV4-FR-025 | (a) 計測 record の無い skill / subagent を削除する。(b) FLAG 1 件で surface を退役する。(c) 機能の段階 (planned〜retired) を跳ばして遷移する。(d) 削る対象を機械で読めない新しい変更を出す。 | negative テスト + 一覧の生成テスト | (a)(b) deny する。quarantine だけ許す。(c) deny する。(d) finding を出す。各機能の段階が一覧で読める。 | no | 既存を更新 |
| UTV4-AC-036 | UTV4-FR-026 | (a) inventory に無い legacy token が current surface に出る。(b) DB の schema object を migration なしに drop する。 | `ut-tdd doctor` | いずれも fail-close する。 | yes | 維持 |
| UTV4-AC-037 | UTV4-FR-027 | (a) receipt を candidate worktree の中だけに置く。(b) dirty か未 merge の worktree を gc が回収する。(c) projection writer が入力の欠落を空の成功として返す。 | negative テスト + `ut-tdd doctor` | (a) main 側から見えなければ finding を出す。(b) deny する。(c) finding として fail-close する。 | yes | 維持 |
| UTV4-AC-038 | UTV4-FR-004 | (a) チケットの記録に L4 以上の設計本文や設計判断を書く。(b) L5 詳細設計・L6 仕様の改訂や Reverse をチケットの作業として出す。(c) チケットの完了で L4 の本文を accept 扱いにする。 | negative / positive テスト | (a) deny する。本文は設計書に置く。(b) チケットとして受け付ける。(c) deny する。accept は設計の freeze review だけ。(設計保護 gate の `U-DPROT-001` / `U-DPROT-005` は実装 PR の中の設計文書の変更だけを検出し、Issue 本文だけに書かれた設計判断は検出しないので、(a)(c) は本 AC に残す。) | yes | 既存を更新 |
| UTV4-AC-039 | UTV4-FR-028 (先送り) | (a) 初期画面ルールの freeze record が無いまま、画面プロトのチケットを 2 件発行する。(b) 反応を L2 discovery event に記録せずにチケットを閉じる。(c) 検収の雛形が無い種類のチケットを発行する。 | negative テスト | (a) 2 件目を deny する。(b) deny する。(c) deny する。 | no | 既存を更新 |
| UTV4-AC-040 | UTV4-FR-029 | 【(c) は撤回: assignee は表示用の印であり、排他の鍵ではない (`dev/docs/governance/github-issue-hierarchy.md`)。(d)(e) は本 AC から外した】(a) L0〜L4 の文書に owner を 2 名、または 0 名にする。(b) owner 以外が L3 / L4 の文書を freeze する。(c) (撤回) | negative テスト | (a)(b) deny する。(c) は上の印のとおり確かめない。 | yes | 既存を更新 |
| UTV4-AC-041 | UTV4-FR-030 (撤回) | 区分をまたぐ合流点の担当を、claim の付け替えの記録 (旧 owner・新 owner・理由・引き取り時の HEAD) なしに替える。 | negative テスト | deny する。 | no | 既存を更新 |
| UTV4-AC-042 | UTV4-FR-031 | (a) 同じチケットの中で 4 回目の是正を出す。(b) 契約 (設計) の食い違いを同じチケットの中で直す。(c) 是正の回数を数える。 | negative テスト + 集計テスト | (a) 受け付けない。(b) deny し、設計のチケットを新しく起こすよう求める。(c) 回数はチケットの記録から機械で出る。 | no | 既存を更新 |
| UTV4-AC-043 | UTV4-FR-032 | (a) main の上に無い、または衝突のある candidate を merge admission へ出す。(b) exact HEAD の CI が green でない。(c) exact HEAD に束縛した独立 review の receipt が無い。(d) L10〜L12 のシステム受入を PR の merge だけで閉じる。 | negative テスト。設計の置き場: (b) は `dev/docs/test-design/harness/L7-unit/L7-merge-gate-consumer-test-design.md` §3 の `CANDIDATE-U-MGCONS-002` (CI 状態の enum)、(c) の「receipt が無い」場合は `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` の `U-RVMG-003` (verdict なし request を deny、1662 行)。(a) の置き場は未定 (`CANDIDATE-U-MGCONS-009` は isDraft / mergeable の判定だけで、main が先行した candidate の拒否を検証しない。`CANDIDATE-U-RVMG-047`〜`049` は baseline 対象ファイルの競合を検出するもので、`048` の (a) は main が別ファイルで先行しても merge を許す。UTV4-FR-032 の「main の上にある」の意味と合わせて決める要がある)。(c) の旧 HEAD の receipt の拒否 (`U-RVMG-004` は観測間の HEAD の不一致で、別の入力) と (d) の置き場も未定 (システム受入を release の適格性で閉じる設計は、対応する L6 の設計がまだ無い)。いずれも、その L6 の設計を作る工程で決める | (a)(b)(c) deny する。(d) deny する。システム受入は release の適格性で閉じる。 | yes | 既存を更新 |
| UTV4-AC-044 | UTV4-FR-033 | 1 人の時期に、チケット・claim・event・receipt のどれかを省いて工程を進める。 | negative テスト | gate が deny する。 | no | 既存を更新 |
| UTV4-AC-045 | UTV4-FR-034 | 【(c) は撤回: UTV4-FR-034 の簡素化でチームごとの管理知能の視野制限を持たない (管理知能は作らない)。確かめる対象が無い】(a) PO でも、PO が委任した担当区分のリーダーでもない者がチケットを発行する。(b) メンバーの提案 (`proposal` ラベルの Issue) のうち、設計文書へ追跡できないもの (成果目標を変えるもの) が、PO またはリーダーの仕分けの前に着手される。設計文書へ追跡できる提案は control lane が仕分けるので、PO の操作を要求しない。(c) (撤回) | negative テスト | (a)(b) deny する。(c) は上の印のとおり確かめない。 | no | 既存を更新 |
| UTV4-AC-046 | UTV4-FR-035 | 【(d) は撤回: UTV4-FR-035 の簡素化で、決定的な下書き生成と compiler は作らない。確かめる対象が無い】(a) `draft` ラベルが付いている間の Issue に着手する (`roadmap next` が候補に出す、または着手を許す)。(b) 発行の確定の判定を、ラベルを貼った・外した主体の識別で行う (全 lane が同じアカウントなので主体では区別できない。判定はラベルの有無だけで行う)。(c) 生成元 (上流成果物の path と revision) の無い下書きを出す。(d) (撤回) (e) 確定した設計文書への追跡と、非著者 family の review の PASS が無い (review 不在・FLAG・author と同 family の reviewer)のまま、`draft` ラベルを外して着手できる状態にする。 | negative テスト | (a) deny する。`roadmap next` が除外する。(b) deny する。ラベルの有無だけで判定し、人の承認の記録も、貼った主体の識別も要求しない。(c) deny する。(d) は上の印のとおり確かめない。(e) deny する。review 不在・FLAG・同 family のいずれも `draft` を外せず、人の承認の記録は要求しない。`draft` ラベルは AI の lane が貼る。 | yes | 既存を更新 |
| UTV4-AC-047 | UTV4-FR-036 (撤回) | (a) 最上位の Issue 以外で親の無いチケットを作る。(b) 親を 2 つ持つチケットを作る。(c) 4 段目のチケットを作る。(d) GitHub の sub-issue 関係を見る。 | schema 検証 + 投影テスト | (a)(b)(c) schema 検証が deny する。(d) 正本の親参照から投影されている。 | no | 既存を更新 |
| UTV4-AC-048 | UTV4-FR-008 | (a) 要求 / 要件 / 設計の記録を更新しても、スプレッドシート view が同期されない。(b) シートの直接編集が admission を経ずに正本へ入る。(c) 正本を 1 枚の文書へ集める要求を置く。 | `ut-tdd doctor` + negative テスト | (a) 同期の drift として fail-close する。(b) deny する。(c) 要求として受け付けない。 | no | 維持 |
| UTV4-AC-049 | UTV4-FR-037 | 【(a)(c) は規律文へ移し、検査から外した: 区分に跨る欠陥の incident 化と、契約の誤りが原因の incident の閉じ方は、運用規律の文面で定める】(a) (移管) (b) incident が open の間に、影響下のチケットを merge する (止めるのは `hold` ラベル。ラベルは AI の lane が貼る)。(c) (移管) (d) hotfix branch へ直接 push する。 | negative テスト | (b)(d) deny する。(a)(c) は上の印のとおり検査しない。 | yes | 既存を更新 |
| UTV4-AC-050 | UTV4-FR-038 (先送り) | (a) secret / PII / private transcript を含む event を改善 corpus へ export する。(b) project identity の無い intake record を作る。(c) Issue 本文を正本として要件を上書きする。 | negative テスト | いずれも deny する。 | no | 維持 |
| UTV4-AC-051 | UTV4-FR-039 (先送り) | (a) prototype record と反応 event なしに、L3 の画面仕様を freeze する。(b) モック画像を画面仕様の正本として参照する。 | negative テスト | (a) compile が backflow_required を返す。(b) deny する。正本は生成した製本物だけ。 | no | 維持 |
| UTV4-AC-052 | UTV4-FR-040 (先送り) | (a) 実録の provenance の無い skill を ACTIVE へ昇格する。(b) firing しても結果に相関しない skill を照合なしに残す。 | negative テスト | (a) deny する。(b) quarantine 候補として finding を出す。 | no | 維持 |
| UTV4-AC-053 | UTV4-FR-041 (撤回) | (a) judgement record の無い LLM verdict を admission の入力にする。(b) transcript だけから判断を組み立て直す。 | negative テスト | いずれも deny する。 | no | 維持 |
| UTV4-AC-054 | UTV4-FR-042 (先送り) | (a) calibration を測っていない判断種別を分類器へ昇格する。(b) 単一 episode で決定的 check へ昇格する。(c) 昇格後の check と LLM 判断の before/after 差分が無い。 | negative テスト | (a)(b) deny する。(c) 昇格を deny し、shadow へ戻す。 | no | 維持 |
| UTV4-AC-055 | UTV4-FR-043 (先送り) | (a) 機械判断化した判断種別で frontier tier へ routing する。(b) tier や cost を品質の根拠として記録する。 | routing テスト + negative テスト | (a) routing が下位 tier か check へ下がり、finding を出す。(b) deny する。 | no | 維持 |
| UTV4-AC-056 | UTV4-FR-044 | (a) 選好軸の項目を、出どころが発注者の言葉の PO の指示の record (FR-001 の検証) なしに deny 条件へ昇格する。(b) 良否軸と選好軸を分けずに 1 つの記録に書く。 | negative テスト | いずれも deny する。 | yes | 維持 |
| UTV4-AC-057 | UTV4-FR-045 (先送り) | (a) 人間が読める view の無い判断種別を機械判断化へ昇格する。(b) view 側の承認を admission なしに正本へ入れる。 | negative テスト | いずれも deny する。 | no | 維持 |
| UTV4-AC-058 | UTV4-FR-046 (先送り) | (a) 手描きの図を依存や遷移の正本として参照する。(b) 同じ記録から生成した図の digest が一致しない。(c) テーブル定義を、スプレッドシート同期 view 以外の自由文で正本にする。 | negative テスト + 決定性テスト | (a) deny する。(b) 生成器の欠陥として finding を出す。(c) deny する。 | no | 維持 |
| UTV4-AC-059 | UTV4-FR-047 (撤回) | (a) 図の側の編集を admission なしに記録へ入れる。(b) 記録の更新後に作り直していない図を配る。 | negative テスト + `ut-tdd doctor` | (a) deny する。discrepancy record だけが残る。(b) doctor が fail-close する。 | no | 維持 |
| UTV4-AC-060 | UTV4-FR-048 | 【(c) は撤回: UTV4-FR-048 の簡素化で、改訂下書きの自動作成は作らない。確かめる対象が無い】(a) 同じ契約 id へ 2 つの lane が別々に還流を起こす。(b) `backflow` Issue が open の間に、依存する下流チケットを merge する (`hold` ラベルで止める。ラベルは AI の lane が貼り、貼った・外した主体の識別には依らない)。(c) (撤回) | negative テスト | (a) 2 件目は event として 1 件の record に集まる。(b) deny する。(c) は上の印のとおり確かめない。 | yes | 既存を更新 |
| UTV4-AC-061 | UTV4-FR-049 | (a) `src/team/delegation-routing.ts` に無い role で起動する。(b) 手書きの provider 固有 sub-agent 定義を置く。(c) モデルを世代固定の ID で持つ (エイリアス / family 名で持たない)。(d) エイリアス (Claude) / family 名 (Codex) を指定して起動する。(e) catalog に無いエイリアス / family 名を指定して起動する。(f) 起動した実行の receipt を見る。 | guard テスト + 解決テスト + receipt 検査 + `ut-tdd doctor` | (a) guard が deny する。(b) doctor が fail-close する。(c) schema が deny する。(d) 起動時に catalog から最新の ID へ解決し、その ID で起動する。(e) fail-close する (別のモデルへ黙って下げない)。(f) 解決した ID が receipt に記録されている。 | no | 維持 |
| UTV4-AC-062 | UTV4-FR-050 | 【(b)(c) は撤回: 1.0.0 が保証するのは hybrid だけ (UTV4-FR-050 の簡素化)。single-provider / standalone の確認は 1.0.0 の範囲に無い】(a) LLM orchestrator か管理知能が、gate role を経ずに合流点を閉じる。(b) (撤回) (c) (撤回) | negative テスト。設計の置き場: (a) のうち「verdict の無い merge の拒否」だけを `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` の `U-RVMG-003` (1662 行) とする。呼び出し元が orchestrator かどうかの識別は検証せず、`U-AGBOUND-032` (agent-guard の返り値のキー集合) は入力が違うので指さない。(b)(c) は撤回したので置き場は不要 | (a) deny する。(b)(c) は上の印のとおり確かめない。 | yes | 既存を更新 |
| UTV4-AC-063 | UTV4-FR-051 | (a) single-provider で author が packet を組む。(b) author の claim や自己評価が packet に入る。(c) reviewer の session が author と memory namespace を共有する。(d) 反証試行の記録が無い PASS を出す。(e) reviewer の tier が author より下。 | negative テスト。設計の置き場は未定 (blind packet の生成と内容の検査、反証試行の記録と PASS-WEAK への降格、author との tier の比較を所有する文書は確認できなかった。`L7-agent-guard-delegation-boundary-test-design.md` の `U-AGBOUND-036` は reviewer の model の floor を検証するが、author との比較と packet の中身は範囲外。対応する L6 の設計がまだ無く、その設計を作る工程で決める) | (a)(b) deny する。(c) attestation 不成立で deny する。(d) PASS-WEAK へ下がる。(e) deny する。 | yes | 維持 |
| UTV4-AC-064 | UTV4-FR-052 | (a) 1 つの PR に機能の変更と refactor を混ぜる。(b) refactor チケットが既存の oracle を変える、または新しい機能の oracle を足す。(c) 退役 (削る作業) を refactor 以外のチケットで行う。 | negative テスト。設計の置き場は未定 (`dev/docs/test-design/harness/L7-unit/L7-merge-gate-refactor-stage-test-design.md` の範囲は review verdict の `REFACTOR:` 判定欄を merge gate が確かめることで (§1)、1 つの PR への機能変更と refactor の混在の拒否、refactor チケットの oracle 不変、退役の置き場は範囲外。対応する L6 の設計がまだ無く、その設計を作る工程で決める) | (a) deny し、分割を求める。(b) 振る舞いの不変の違反として deny する。(c) deny する。 | no | 既存を更新 |
| UTV4-AC-065 | UTV4-FR-053 (先送り) | (a) 閾値を越えた projection が無いのに、LLM の指摘だけで refactor チケットの下書きを作る。(b) 閾値を越えたのに下書きが作られない。 | negative / positive テスト | (a) 下書きを作らない。指摘は finding として projection の入力に残る。(b) 管理知能が下書きを作る。 | no | 既存を更新 |
| UTV4-AC-066 | UTV4-FR-054 | 【(f)〜(i) は撤回: UTV4-FR-054 は readiness 3 状態の状態機械を作らず、GitHub の状態と HEAD からの再検証で代える。確かめる対象が無い】(a) author が自分の PR を、印なしの self-admission で merge する (出どころの印を伴う 1 人運用の self-admission は (e) の正常対照であり、(a) では拒否しない)。(b) admitter が成果物を書き換える。(c) 実行の着手後に検収の条件を変える。(d) 実行と同じ family が検収する。(e) 1 人運用の self-admission を印なしで記録する (印なしの self-admission の拒否は (a) と (e) をここに一本化し、同一 login の一律拒否はしない)。(f)〜(i) (撤回) | negative テスト + 正常系テスト。設計の置き場: (c) のうち「実装 PR (src / dev/scripts を含む PR) の中での設計・テスト設計の変更」だけを `dev/docs/test-design/harness/L7-unit/L7-design-protection-diff-gate-test-design.md` §3 の `U-DPROT-001` / `U-DPROT-005` とする。着手後に別の docs だけの PR で既存の検収条件を変える場合は、`U-DPROT-008` が契約 PR を許可するので、時間的な固定を所有する oracle は無く未定、(d) は `dev/docs/test-design/harness/L7-unit/L7-review-request-admission-test-design.md` §3 の `U-RVADM-001` / `U-RVADM-010` (author と同族の reviewer を deny)。(a)(b)(e) の置き場は未定 (author = admitter の拒否、admitter の書き換えの拒否、self-admission の印を所有する文書は確認できなかった)。対応する L6 の設計がまだ無く、その設計を作る工程で決める | (a) 印なしなら deny する。印ありは監査可能に記録して通す。(b) deny し、author へ差し戻す。(c)(d)(e) deny する。(f)〜(i) は上の印のとおり確かめない。 | yes | 既存を更新 |
| UTV4-AC-067 | UTV4-FR-055 | (a) L9 以上に関わる実装を、非著者 family の review の PASS が無い (review 不在・FLAG・author と同 family の reviewer)まま admit する。人間 review は要求しない。(b) 参加人数が 1 のとき、AI blind lane で代えたのに evidence tier と self-admission の印を記録しない。 | negative テスト | (a) deny する。review 不在・FLAG・同 family のいずれも admit しない。(b) deny する。 | yes | 既存を更新 |
| UTV4-AC-068 | UTV4-FR-056 (先送り) | (a) risk 信号の record なしに深度 profile を deep にする。(b) light profile で必須最小 4 要素のどれかを省く。(c) 初期画面ルールの freeze 前に、画面プロトのチケットを 2 名以上に分けて発行する。(d) fixture が本番 schema と違う形を持つ。(e) 異常系の必須セットを欠く画面を検証完了にする。(f) screen finding を自由文だけで記録する。(g) screen id を持たない FE の実装の変更を出す。 | negative テスト | (a) deny する。根拠の record が要る。(b)(d)(e) deny する。(c) deny する (UTV4-FR-028 (先送り))。(f) deny する。型付きが必須。(g) deny する。画面の設計から FE の実装まで screen id で追える。 | no | 既存を更新 |
| UTV4-AC-069 | UTV4-FR-057 (先送り) | (a) fixture 契約・異常系セット・finding・checklist のどれかを欠く screen id を、製本点 (a) で画面仕様へ束ねる。(b) ハーネス自身のスプレッドシート view や digest を、プロト工程なしに L5 詳細設計へ進める。 | negative テスト | (a) compile が backflow_required を返す。(b) deny する。 | no | 維持 |
| UTV4-AC-070 | UTV4-FR-056 (先送り) | (a) 意味ロジックの判定器の出力を Gold として登録する。(b) 予測値を確定値と同じ表示で描く。(c) 棄却条件の無い仮説 record を作る。 | negative テスト | (a) deny する。独立した Gold が要る。(b) 表示規約の違反として finding を出す。(c) deny する。 | no | 維持 |
| UTV4-AC-071 | UTV4-FR-058 | (a) AI lane・管理知能・review verdict が要求の記録を frozen にする。(b) 出どころが発注者の言葉の PO の指示の record も、PoC チケットの判定記録も無いまま、または出どころがエージェントの解釈の record を根拠に frozen にする。(c) provisional の要求を view で確定値と同じ表示にする。(d) AI 間の解釈の食い違いを、一方の AI が確定して下流へ流す。(e) PoC チケットの判定記録 (結論と根拠) だけを根拠にした freeze を、非著者 family の review の PASS が無い (review 不在・FLAG・author と同 family の reviewer)まま通す。 | negative テスト | (a)(b) deny する。(b) は record の出どころと、対象 (Issue / PR) と head または revision の束縛だけを機械で検査し、freeze ごとの人間の record と ack は要求しない。(c) 表示規約の違反として finding を出す。(d) deny する。discrepancy record が上流 owner へ上がる。(e) deny する。PoC の経路では、判定記録に加えて非著者 family の review の PASS を機械で確かめ、review 不在・FLAG・同 family のいずれも freeze しない。 | yes | 既存を更新 |
| UTV4-AC-072 | UTV4-FR-059 (先送り) | (a) PoC 期の設定・規約・CI を、production 側のチケットを起こさずに production path へ持ち込む。(b) 期限を持たない discovery の検収雛形を発行する。(c) 期限を過ぎた PoC チケットを検査する。(d) 期限を過ぎた状態で新しいチケットを発行する。 | negative テスト + 正常系テスト | (a) deny する。production 側のチケットとして起こし直すよう求める。(b) deny する。(c) finding (警告) を 1 件出す。(d) 発行を止めない。 | no | 既存を更新 |
| UTV4-AC-073 | UTV4-FR-060 (撤回) | (a) 管理知能の出力を、Kernel の検証なしに記録や gate の入力にする。(b) 「プロダクトの管理」と「ハーネス自身の管理」の名前空間を混ぜて書く。(c) 管理知能の機能の一覧を見る。 | negative テスト + 経路の静的検査 | (a) そのような経路が 0 件。実行しても deny する。(b) deny する。(c) F1〜F10 の 10 個が読める。 | no | 新規 |
| UTV4-AC-074 | UTV4-FR-061 (撤回) | (a) 管理知能を外した状態で、中核の受入を流す。(b) 管理知能が記録を直接書く。(c) 外部監査 P-02 の 10 条件を確かめる。(d) 言語の決定の記録を見る。 | 中核の受入スイート + negative テスト + 条件の検査 | (a) 中核は手動の計画で動き、中核の受入が通る。(b) deny する。(c) 10 条件がすべて満たされる。(d) ADR-001 が更新されている。ADR-010 は無い。 | no | 新規 |
| UTV4-AC-075 | UTV4-FR-062 (撤回) | (a) Windows + Node 24 で境界の型を作り直す。(b) 同じ入力を TS と Python の検証に通す (欠落と null・未知の field・union・数値範囲・default・型の自動変換)。(c) 生成器が扱えない構文の schema を通す。(d) 手で書いた境界の型を置く。 | 再生成の差分テスト + 合否一致テスト + lint | (a) 差分が 0。(b) 全ケースで合否が一致する。(c) 生成の時点で拒否する。(d) lint が deny する。 | no | 新規 |
| UTV4-AC-076 | UTV4-FR-063 (先送り) | 並行する作業の着地順の提案を出す。その提案を merge の条件に使おうとする。 | positive / negative テスト | 提案は導出に使った入力 (依存・重なる path・base の commit) を含む。merge の可否は gate だけが決める。 | no | 新規 |
| UTV4-AC-077 | UTV4-FR-064 | (a) 差分から影響するテストと AT を出す。(b) 宣言されていない依存がある。(c) 全回帰との一致を示さずに検査を省く。(d) stable へ昇格する。(e) 一致が示された後、文書だけの変更で、関係しない単位が回る。(f) 単位を選べない変更が、一部の単位だけで merge できる。(g) main への merge 後、またはリリースの前に、一部の単位だけを回す。(h) 別 HEAD の単位結果で merge 判定をする。(i) 単位に分けた後のテストの件数が、分ける前より少ない。(j) 一致が示され、単位を選べる PR で、影響ありと導いた単位を回さずに merge しようとする。 | 影響導出テスト + negative テスト + CI の実行記録。設計の置き場: (f) だけを `dev/docs/test-design/harness/L7-unit/L7-ci-job-split-test-design.md` の `U-CISPLIT-006` (どの job の `result` が `skipped` でも集約が失敗する。単位の選択実行は未有効なので、全 job の success を求めることを「全単位を要求する」とみなす。単位と job の対応は `dev/docs/design/harness/L6-function-design/ci-job-split.md` §2) とする (#1800 回 7 で凍結)。(a)〜(e) と (g)〜(j) の置き場は、`dev/docs/design/harness/L6-function-design/ci-unit-selection.md` の §9 (対応表) と `dev/docs/test-design/harness/L7-unit/L7-ci-unit-selection-test-design.md` の `CANDIDATE-U-CISPLIT-013`〜`023` に置いた (#2072、draft。凍結は未了) | (a) 影響しないと判断した根拠も出る。グラフは HEAD から計算し直す。(b) 影響ありとして扱う。(c) deny する。(d) 全受入が走る。(e) 回らない。(f) 全単位を要求する。(g) 全単位が回る。一部だけなら deny する。(h) deny する。(i) fail-close する。(j) merge gate が deny する。 | yes | 既存を更新 |
| UTV4-AC-078 | UTV4-FR-065 | (a) 宣言 (検証する要件・依存範囲・実行の種類・環境の前提・入力の形式・必須の条件) の無い AT を置く。(b) 受入 catalog を手で編集する。(c) release のときに AT の表を読む。(d) 環境の前提を満たさない AT を実行する。 | AT の表の検査テスト + preflight テスト | (a) deny する。(b) 【保留: UTV4-FR-065 は test-design からの受入 catalog の生成を後回しにする。生成を決めるまで確かめない】(c) 依存 path が変わった AT は「今回必須」、変わっていない AT は「前回の合格を流用できる」に機械で分かれる。(d) 実行せず、理由を返す。 | yes | 新規 |
| UTV4-AC-079 | UTV4-FR-066 | 右腕の層の構成と左右の対を読む。 | 層の registry の検査 | L7〜L14 が UTV4-FR-066 のとおり並ぶ。対は L5 ↔ L9、L4 ↔ L10、L8 ↔ L4〜L6。v3.1 の L11 の総合レビューは無く、各層の gate に分かれている。 | no | 新規 |
| UTV4-AC-080 | UTV4-FR-067 | 【(d) は撤回: UTV4-FR-067 の本文に移行前後の成熟度の段の要件が無い】(a) 食い違いが残り、振り分けの済んでいない L8 の gate を通す。(b) 1 件の食い違いを 2 つの行き先へ振り分ける。(c) 作者と同じ family が振り分けを判定する。(d) (撤回) | gate テスト + negative テスト | (a)(b)(c) deny する。(d) は上の印のとおり確かめない。 | yes | 新規 |
| UTV4-AC-081 | UTV4-FR-068 (撤回) | (a) 右腕の作業の順序 (証拠集め → 判定 → 設計還流とリファクタリング → 検証 → 仕様書) を跳ばす。(b) 右腕で振る舞いを変える変更を入れる。(c) リファクタリングと検証を同じ family が行う。(d) Reverse の採点結果を型の無い文で出す。 | negative テスト | (a)(b)(c) deny する。(b) の変更は次の左腕のチケットへ回る。(d) Kernel の検証が deny する。 | no | 新規 |
| UTV4-AC-082 | UTV4-FR-069 | (a) 廃止した層番号と工程名の残りを探す。(b) docs/templates/vmodel/ の有無を見る。(c) L6 のテンプレートの本数を数える。(d) consumer に配るテンプレートの path を変える。 | grep / lint + canary | (a) 残りが 0 件。(b) 無い。(c) 1 本。(d) canary が通る。どれかが欠ければ切り替えを完了にしない。 | no | 新規 |
| UTV4-AC-083 | UTV4-FR-070 | (a) 置き場所の registry に無い場所へ記録を書く。(b) doctor を巡回させる。(c) 工程 ④ の構成変更の canary で、旧構成の consumer を Pack 経由で更新する。(d) 更新の後、旧 path を探す。(e) 更新した consumer を前の版へ rollback する。(f) 新しい path で、設計書を書き換える実装 PR を出す (#913)。(g) 再編後の構成を読む。 | guard テスト + `ut-tdd doctor` + canary の更新・rollback 受入 | (a) guard が deny し、正しい path を示す。(b) registry との外れを報告する。fail-close にはしない。(c) 新構成へ移り、導入先の記録と設定が失われない。(d) 旧 path が残らず、参照もされない。(e) 旧構成へ戻れる。(f) 設計保護 gate が deny する。(g) `product/intelligence/` とチケット正本の置き場 (`dev/records/tickets/`) が無い。 | yes | 新規 |
| UTV4-AC-084 | UTV4-FR-071 | このリポジトリで hook・gate・guard を動かす。 | hook の解決先テスト | 判定に使うのは .ut-tdd/ の下のリリース harness だけ。開発中の product/ のコードは判定に使われない。 | yes | 新規 |
| UTV4-AC-085 | UTV4-FR-072 (先送り) | (a) チケットを閉じる。(b) 自己申告の数字を入れる。(c) 工程ごとに束ねて読む。 | 集計テスト + negative テスト | (a) 作業ログにチケット 1 件につき 1 行が、1 回だけ書かれる。(b) 入力にしない。(c) L 層ごとに読める。専用の DB テーブルは無い。 | no | 新規 |
| UTV4-AC-086 | UTV4-FR-073 (撤回) | (a) 層を凍結する。(b) 仮の値の見直し条件が成り立つ。 | gate テスト + positive テスト | (a) G6「WBS 完備」を機械で判定する。満たさなければ凍結しない。(b) 見直しのチケットの下書きが自動で作られる。 | no | 新規 |
| UTV4-AC-087 | UTV4-FR-074 | 【(c) は撤回: 社内部品カタログは後回し (#871)】(a) 登録簿に無い外部ライブラリに依存する。(b) 登録簿 entry の license が lockfile の license と食い違う、または lockfile から検証できない。(c) (撤回) (d) v4 の補強だけを理由に、OSS を登録簿に載せて依存にする。 | lint + negative テスト + カタログ生成テスト | (a) lint が fail-close する。(b) license は登録簿に記録し、lockfile の license と一致させる。decision が無い・不正な entry、license が lockfile と食い違う entry、lockfile から検証できない entry は deny (fail-close) する。依存の採否は必要になったその場で PO が決め、entry の `decision` に残す。decision の出どころは、既存の PO の指示 record の出どころ検査 (UTV4-FR-001、HP-005。HP-008 と同じ機構) で機械検証する。entry の `decision_record` が指す record の出どころが発注者の言葉の引用で、対象 (その依存の entry) と revision に束縛されていなければ deny する。エージェントが偽造・解釈で作った record を根拠にした entry は deny する (license が lockfile と一致し `decision` が `adopted` でも通さない)。偽造 record の negative テストを必須とする。署名鍵と承認の暗号検証、allowlist、新しい検証機構は足さない (PO 決定 2026-12-11、PR 2574)。(c) は上の印のとおり確かめない。 (d) 承認記録の有無によらず deny する。参考にした OSS は、名前と参考にした点だけが記録される。 | yes | 新規 |
| UTV4-AC-088 | UTV4-FR-075 | (a) 権限 (authorization) を変える実装のチケットを、着手前の PO の指示の record (出どころが発注者の言葉。対象と revision へ束縛) なしに、または出どころがエージェントの解釈の record を根拠に進める。(b) F10 のチームマネジメントの入力を見る。 | negative テスト + 入力の静的検査 | (a) deny する。(b) 入力はメンバーと権限の registry だけ。 | no | 新規 |
| UTV4-AC-089 | UTV4-FR-076 (撤回) | (a) 効く基本原則を 1 つも持たない設計判断の記録を出す。(b) 既存の論点に新しい ID の記録を作る。 | lint + review | (a) lint が deny する。(b) 既存の記録を同じ ID で更新するよう差し戻す。 | no | 新規 |
| UTV4-AC-090 | UTV4-FR-006, UTV4-FR-007 (撤回), UTV4-FR-013 | #591 の 18 件の一覧を読む。 | 一覧と要件の照合 | 18 件すべてが「v4 で直す」となっている。各項目が、実現する要件 ID を 1 件以上持つ。 | no | 新規 |
| UTV4-AC-092 | UTV4-FR-077 | (a) 脅威モデルの脅威のうち、攻撃シナリオを 1 つも持たないものがある。(b) シナリオが、guard・hook・review custody・merge gate のすり抜け、prompt injection、供給網のどれかの攻撃面を欠く。(c) すり抜けに成功したシナリオがあるまま、リリースする。(d) 成功したシナリオを、塞ぐ機構と回帰テストなしに解決済みにする。(e) guard・hook・review custody・merge gate のどれかを変える PR で、シナリオを再実行しない。(f) シナリオの回帰テストを削除する。 | lint + レッドチームの実行記録 + negative テスト | (a)(b) lint が fail-close する。(c) リリースの gate が deny する。(d) deny する。(e) merge gate が deny する。(f) fail-close する。 | yes | 新規 |
| UTV4-AC-093 | UTV4-FR-077, UTV4-FR-078 | (a) ハーネス自身への攻撃役を、対象を書いた family と同じ family にする。(b) 製品への攻撃役を、成果物を書いた family と同じ family にする。 | negative テスト | (a)(b) 攻撃検証の記録として受け付けない。 | yes | 新規 |
| UTV4-AC-094 | UTV4-FR-078 | (a) 高影響境界に触れる製品を、攻撃検証の結果なしにリリースする。(b) 攻撃検証の対象に本番の環境を指定する。(c) L7 の検証工程に、DAST・fuzz・ペネトレーションテストのどれかが無い。(d) 製品の脅威モデルから導かれていないシナリオだけで攻撃検証を済ませる。(e) 攻撃検証の記録が、シナリオ・対象の revision・成否・塞いだ機構への参照のどれかを欠く。 | negative テスト | (a) リリースの gate が deny する。(b) fail-close する。(c)(d) 検証工程の完了として受け付けない。(e) 記録として受け付けない。 | yes | 新規 |
| UTV4-AC-095 | UTV4-FR-079 | (a) readable_versions に含まれない版の記録を読ませる。(b) writable_version 以外の版で記録を書く。(c) migration_ref なしに writable_version を引き上げる。(d) 更新の前に、導入済みの全記録が新しい版の readable_versions に入るかを検査しない。(e) 新しい writable_version で書いた記録が残っているのに、その版を読めない旧版へ rollback する。 | negative / positive テスト。判定関数の [L6](../../design/harness/L6-function-design/record-schema-compat.md) と [L7](../../test-design/harness/L7-unit/L7-record-schema-compat-test-design.md) の `U-RECSCHEMA-001`〜`023` で (a)〜(e) の判定を検証した。#2248 (合流 `06f3c7fb`) の [Linux・Windows CI](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/47281681740) が通過し、Linux の対象 5 ファイルは 25 件成功。(d)(e) の単体証跡は `gate.proceed` の順序まで。更新機構への配線 (#481)、実機検証 (#961)、実登録簿の検査 (#2252) は未完了。 | (a) 型付きの finding で止める。(b)(c) deny する。(d) 更新を始めない。(e) 更新の前に拒否し、rollback できない範囲を示す。旧版の readable_versions に入る範囲と、移行前に退避した記録から戻せる範囲は rollback できる。 | yes | 新規 |
| UTV4-AC-096 | UTV4-FR-080 | (a) 派生する一覧 (要件の trace 表・受入 catalog など) を手で編集して commit する。(b) 再生成のコマンドが 1 本に定まっていない。(c) 派生物が生成元 identity または「編集禁止」を持たない。 | negative テスト + CI。設計の置き場: (a)(b)(c) の再生成の決定性と判定は `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` (L7 単体テスト。L6 の関数契約を被覆する文書で、再生成コマンドに対応する L6 の関数設計はまだ無いので、その設計が先)。CI での実行は既存の harness-check で確かめる (実行の場所であって、設計の置き場ではない) | (a) 再生成すると差分が出て CI が fail する。(b) 再生成のコマンドが 1 本に定まらなければ受け付けない。(c) 派生物として受け付けない。 | no | 新規 |
| UTV4-AC-097 | UTV4-FR-081 | (a) 依存が循環するロードマップの正本を置く。(b) 出口の条件が文章だけの工程を置く。(c) 存在しない親 Issue を指す工程を置く。(d) 個々の Issue の割り当てを正本に書く。 | negative テスト + CI | (a)(b)(c)(d) とも静的な検査が fail する。正しい正本は pass する | yes | 新規 |
| UTV4-AC-098 | UTV4-FR-082 | (a) 同じ GitHub の状態で 2 回実行する。(b) 依存が未解消の Issue を含む状態で実行する。(c) 着手できる作業が無い状態で実行する。(d) 工程に繋がる Issue を持たない PR を作る。(e) GitHub を読めない状態で実行する。 (f) 優先度の fixture: 着手可能な #101 (P2、作成 2026-11-01) と #102 (P0、作成 2026-11-20) を置く。 (g) 古い順の fixture: 優先度が同じ P1 の #110 (作成 2026-11-01)、#105 (作成 2026-11-10)、#103 (作成 2026-11-20) を置く。さらに、P1 の #120 と #121 を作成時刻まで同一で置く。 (h) 着手済みの除外の fixture: P0 の #130 を claim 済み、P0 の #132 を進行中にし、P1 の #131 を着手可能にして置く。二重着手の判定は UTV4-FR-005 の検査を呼び出して使い、本 AC では再実装しない。 (i) 入口条件の fixture: 入口の条件を満たさない P0 の #140 と、全条件を満たす P2 の #141 を置く。 (j) 空の queue の fixture: (f)〜(i) の Issue をすべて除外条件に該当させる。 | positive / negative テスト (GitHub の状態の fixture) | (a) 2 回とも同じ 1 件と理由を出す。(b) 未解消の Issue を次の作業に選ばない。(c)「ready なし → control へ依頼」を出す。(d) 警告 (移行の期間の後は fail) を出す。(e) 取得時刻つきの古い結果を出し、exit は成功。 (f) 選ぶ ID は #102 のみ (低優先度の #101 を選ぶ実装は fail)。 (g) 選ぶ ID は #110 のみ (番号が小さい #103 を先に選ぶ実装は fail)。#120 と #121 では #120 のみ (番号の昇順が最後の tie-break)。 (h) 選ぶ ID は #131 のみ (#130 と #132 は候補に出ない)。FR-005 の検査結果と選定結果が一致する。 (i) 選ぶ ID は #141 のみ (#140 は選ばない)。 (j) 出力は「ready なし → control へ依頼」の 1 行で、Issue ID を含まず、exit は成功 | yes | 新規 |
| UTV4-AC-099 | UTV4-FR-083 | (a) review の依頼を出してしきい値の時間を過ぎる。(b) 依頼の後に PR の head を進める。(c) review が PASS で CI も成功の PR を merge せずに置く。(d) 依頼を出さずに PR を ready にする。 (e) lane 宛ての依頼を出し、返事の無いまましきい値の時間を過ぎる。(f) 別の lane 宛ての依頼を出し、しきい値の時間に満たないまま置く。(g) (e) の依頼に返事が届く。 | positive テスト (GitHub の状態の fixture) | (a)(b)(c)(d)(e) とも、担当 lane と経過時間つきで滞留の一覧に出る。(f) は一覧に出ない。(e) の依頼は返事の到着後 (g) に一覧から消える。解消した項目は一覧から消える | yes | 新規 |
| UTV4-AC-100 | UTV4-FR-084 | (a) 整形だけが違う file を push する。(b) 自動で直せない違反を含む file を push する。 | positive / negative テスト | (a) 自動で直り、検査は pass し、変わった file が示される。(b) その違反だけが fail として報告される | yes | 新規 |
| UTV4-AC-101 | UTV4-FR-085 | (a) 版の切り替えをまたいで、同じ session で hook の許可と拒否を CLI から確かめる。(b) hook を登録どおりの timeout で起動し、時間切れにする。(c) 受入文書に、人の操作を前提にする手順を書く。 | 受入テスト (CLI の直接起動) + 文書の検査 | (a) 人の操作なしで完了し、切り替えの前後で session ID が同じで、判定が期待どおり。(b) 判定は block で、`.git/index.lock` が残らない。(c) 文書の検査が fail する | yes | 新規 |
| UTV4-AC-102 | UTV4-FR-086 | (a) 要件 1 件を変える変更の単位を作る。(b) 影響の一覧の 1 項目を直さずに単位を閉じる。(c) 変更ごとの文書を正本の外に残して閉じる。 | positive / negative テスト + 実際の要件変更 1 件を端から端まで流す受入 | (a) 影響する設計・テスト設計・実装・テストが、trace から漏れなく列挙される。(b)(c) 閉じられない | yes | 新規 |
| UTV4-AC-103 | UTV4-FR-087 | (a) 差し替えを置いた導入先を版上げする。(b) gate を無効にする差し替えを置く。(c) 配った file を直接書き換える。 | positive / negative テスト + 版上げの受入 | (a) 差し替えた内容が版上げの後も残る。(b) 読み込みの時点で拒否される。(c) 検査で検出される | yes | 新規 |
| UTV4-AC-104 | UTV4-FR-088 | (a) 調査用の権限で本番を変更する。(b) 承認の期限が切れた後に変更を実行する。(c) 配備後の検証が失敗する。(d) preset を別の提供者のものに差し替える。 | negative / positive テスト (1.0.0 では実行しない) | (a)(b) 拒否される。(c) 定めた戻しが実行される。(d) 本体の変更なしで差し替えられる | no | 新規 |
| UTV4-AC-105 | UTV4-FR-089 | (a) clone A で発行した receipt を、clone B から取得する。(b) 共有の途中で receipt が欠ける、または内容が変わる。(c) 運搬の手段を別のものに差し替える。 | positive / negative テスト (実 GitHub での検証 #2054 を含む) | (a) 取得でき、exact HEAD への束縛が保たれる。(b) 検出して fail-close する。(c) 本体の変更なしで差し替えられる | no | 新規 |
| UTV4-AC-106 | UTV4-FR-090 | (a) 要求した人が、自分の変更について PO の指示の record の出どころ (発注者) になる。(b) AI または memory が PO の指示の record を作る。(c) ある人の identity と古い HEAD に束縛された PO の指示の record を、新しい HEAD、または別の人の identity に流用する。 | negative テスト + `ut-tdd doctor` | (a) deny する。(b) record が作られない。(c) 束縛の不一致で無効になる (人ごとの identity と HEAD への束縛を機械で照合し、approve の操作は要求しない) | no | 新規 |
| UTV4-AC-107 | UTV4-FR-091 | (a) 1 つの文書の owner を 2 名にする。(b) members 表の担当区分と合わない人を owner にする。(c) owner 以外が freeze する。 | negative テスト + lint | (a)(b) lint が fail する。(c) deny する | no | 新規 |
| UTV4-AC-108 | UTV4-FR-092 | (a) repository が 2 つにまたがる変更の単位を作る。(b) 中央の派生物を消して再生成する。(c) 中央の派生物を直接書き換えて、書き込みの正本にしようとする。(d) 片方の repository の実装が未完のまま単位を閉じる。 | positive / negative テスト | (a) 計画は 1 つ、実装は各 repository に置かれる。(b) 同じ内容に再生成される。(c) 検査で拒否される。(d) 閉じられない | no | 新規 |
| UTV4-AC-109 | UTV4-FR-093 | (a) 作り置きの環境から隔離環境を起動して作業する。(b) 並行する 2 つの作業が、互いの変更を見ようとする。(c) 作業が終わった後の環境を確かめる。 | positive / negative テスト | (a) 起動して作業が完了する。(b) 見えない。(c) 破棄されている | no | 新規 |
| UTV4-AC-110 | UTV4-FR-094 | (a) filter に合わない event を受ける。(b) 上限を超えて起動しようとする。(c) 同じ event を 2 回受ける。(d) 隔離環境または権限が無い状態で起動しようとする。 | positive / negative テスト | (a)(b) 起動されず、拒否が履歴に残る。(c) 起動は 1 回だけ。(d) 起動しない | no | 新規 |
| UTV4-AC-111 | UTV4-FR-095 | (a) 記録に操作者・PC の識別と schema の版の欄が無い。(b) 状態の保存先を、interface を通さずに直接書く。(c) Issue の参照が `#N` だけの形になっている。(d) repository が 1 つで `ut-tdd.product.json` が無い。(e) 作業の lease (二重着手を防ぐ claim の lease。既存の Stop の refresh lease ではない) の key に操作者が含まれない。 | negative テスト + 静的な検査。実際の移行互換性は UTV4-AC-095 (FR-079) の受入と合わせて確かめる (本 AC は欄と形の静的な検査だけ) | (a)〜(e) とも静的な検査が fail する。正しい形は pass する。UTV4-AC-095 も合格する | yes | 新規 |

## 受入不要

どの要件も 1 件以上の受入行で受け入れている。受入不要の要件は無い。

| 要件 | 理由 |
|---|---|

## 廃止した受入

行ごと廃止した受入は UTV4-AC-009 だけである。ほかは同じ ID のまま書き直した。
次の表は、行ごとの廃止と、書き直しで撤回した中身と、撤回の根拠の決定である。

| 旧 ID / 旧記述 | 撤回した中身 | 根拠 (V4D) |
|---|---|---|
| UTV4-AC-009 (行ごと廃止) | 期限切れの lease で push すると deny すること | V4D-056, V4D-067 |
| UTV4-AC-007 | lease を持たない actor の commit を conflict にすること | V4D-056 |
| UTV4-AC-008 | 同じ path に 2 つ目の有効な lease を発行すると fail-close すること | V4D-056 |
| UTV4-AC-013 | 実装 PR での PLAN frontmatter の部分 JSON 化を FLAG にし、Reverse 対 PLAN へ差し戻すこと | V4D-078 |
| UTV4-AC-026 | S3 verified で PoC PLAN を terminal にする判定と、S4 record の必須 field | V4D-054 |
| UTV4-AC-027 | `poc/*` の production への merge を S4 confirmed と正規 V-pair で判定すること | V4D-054 |
| UTV4-AC-038 | L5 / L6 の改訂を lease の無い書き込みとして deny すること | V4D-056 |
| UTV4-AC-040 | 旧層の意味による owner 規則と、L5 チケットの owner 規則 | V4D-073 |
| UTV4-AC-041 | 統合チケットと子チケットの admission receipt | V4D-056, V4D-067 |
| UTV4-AC-042 | 再集計の上限を超えたら基本設計 owner へ route すること | V4D-065 |
| UTV4-AC-043 | lease が重なる 2 チケットの同時発行を deny すること | V4D-056, V4D-067 |
| UTV4-AC-044 | 1 人の時期の lease の発行 | V4D-056 |
| UTV4-AC-045 | 統括 owner の宣言と、統括判断の記録。管理知能の視野制限 (旧 (c)) | V4D-068 |
| UTV4-AC-046 | L4 typed block からの ticket compile と、理由 record 付きの手発行。決定的な下書き生成 (旧 (d)) | V4D-067, V4D-068 |
| UTV4-AC-047 | 大・中・小・原子の 4 階層と、小・中・大への path lease | V4D-055, V4D-056 |
| UTV4-AC-049 | 中チケット単位の incident と admission | V4D-055 |
| UTV4-AC-060 | fence と、旧チケットの lease の停止。管理知能の改訂の下書きの自動作成 (旧 (c)) | V4D-056, V4D-067 |
| UTV4-AC-062 | lease・budget の無い dispatch を deny すること | V4D-056 |
| UTV4-AC-064 | 原子 PR と中チケットの refactor ゲート | V4D-055 |
| UTV4-AC-065 | 中の発火条件と、大の release 審査での退役候補の参照 | V4D-055 |
| UTV4-AC-066 | 小以上に admission チケットを対で compile し、階層と人数で assignee を決めること | V4D-055, V4D-065 |
| UTV4-AC-067 | 中チケットの人間 review と、原子への人間 review の必須化の禁止 | V4D-055 |
| UTV4-AC-071 | S4 confirmed evidence による frozen への遷移 | V4D-054 |
| UTV4-AC-072 | budget record の無い PoC チケットの deny と、S4 decision までの発行の停止 | V4D-054 |
| 題名「L10 受入候補」 | 受入を L10 の工程とする呼び方 | V4D-073 |
| 非受入「949 PLAN の一括 JSON 化の完了」 | PLAN を JSON 化する前提 | V4D-078 |

## 非受入

- 「完全自動化」「AI による承認の代行」「Issue / DB の意味の正本化」は受入の対象にしない。
- 既存 PLAN の中身の変換は受入の条件にしない。PLAN は凍結し、移行は L8 の照合で行う (V4D-078)。
