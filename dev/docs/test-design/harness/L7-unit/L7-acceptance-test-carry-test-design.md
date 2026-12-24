---
title: "L7 リリース受入の選択と事前検査 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/acceptance-test-carry.md
status: confirmed
issue: 2470
owner: PM
---

# リリース受入の選択と事前検査 — テスト設計 (W12)

## 1. 位置付けと範囲

対のL6契約は `dev/docs/design/harness/L6-function-design/acceptance-test-carry.md`。候補oracleは UTV4-AC-078(a,c,d) だけを扱う。AC-078(b)は意図的に保留し、このテスト設計でcatalog生成、生成catalog編集、catalog不変性の主張をしない。

fixtureは90d9e935時点の3つのL12文書本文とgraph出力を凍結コピーとしてL7 test fixtureに持つ。後のL12改訂で固定oracleを変動させない。抽出規則は節と文書pathで制限した行全体matchである。

```regex
主L12: ^\| \*\*(AT-[A-Za-z0-9-]+)\*\* \|
consumer/pack L12: ^\| `(AT-[A-Za-z0-9-]+)` \|
consumer L12 の「## 未検証の確認」節: ^- `(AT-CANARY-UPGRADE-[A-Za-z0-9-]+)` \(対象:
```

fixtureで宣言は主表118行、consumer表2行、pack表2行、個別手順5行の計127行・127 unique ID、宣言行重複0件である。graph parserの本文ID言及は宣言母集団にせず、例/参照と宣言位置の未解決IDを別findingで検査する。テストは隔離fixture、impact graph、前回結果、注入したCI記録/環境観測値と実行器spyを使う。releaseを実行せず、provider CLIやGitHubへ接続せず、ツールを導入せず、主リポジトリの `.ut-tdd/harness.db` を使わない。

## 2. 候補oracle

| 候補ID | AC | 入力と操作 | 期待結果 |
|---|---|---|---|
| `CANDIDATE-U-ATCARRY-001` | (a) | 必須項目 (`requirements`、`dependency_paths`、`execution_kind`、`environment`、`input_contract`、`mandatory_when`、`acceptance_conditions`) を1つずつ欠く新規AT行を渡す。未知の実行種別や未解決の要件IDも渡す。同じ入力を反復する。 | 各行を不足/不正項目つきで無効とし、全findingを返す。他ATから項目を補わず、例外を投げない。同じ入力のfinding順・内容が一致する。 |
| `CANDIDATE-U-ATCARRY-002` | (a,c) | legacy行を含む3つの既存L12正本と、新しい有効宣言をrelease readerへ渡す。 | 新宣言は1回だけ現れる。legacy AT IDはすべて欠落理由つき `legacy_unclassified` として個別denyされ、受入ATとして実行されず、PASSやcarryに数えない。レポートは分母だけでなくIDと件数を示す。 |
| `CANDIDATE-U-ATCARRY-003` | (a) | 基準tree `67aa70cb9904b452accc7f3d6f52cbd309844b73` の行digestと一致する歴史行、および同じAT IDだがdigestが変わった未完成行を渡す。 | 変更前行はlegacyとして可視、変更後行は無効。どちらも受入やcarryにできず、無関係な歴史行の一括書換えを要求しない。 |
| `CANDIDATE-U-ATCARRY-004` | (c) | 3つのL12正本のうち1文書をreader inputから除く。 | 当該文書の宣言IDを個別列挙した `source_document_missing` findingとし、releaseを `complete` にしない。文書pathが存在するだけでAT行抽出0件を成功と扱わない。生成catalogを読まない。 |
| `CANDIDATE-U-ATCARRY-005` | (c) | 宣言pathまたは既存 `buildImpactGraph` のread edgeがbase-to-head変更pathと交わる完全有効ATを渡す。同一plan入力を反復する。 | ATを交差pathの理由つき `required` とする。既存graphを使い、別path scannerを作らず、例外を投げず、同じ入力に同じplanを返す。 |
| `CANDIDATE-U-ATCARRY-006` | (c) | `current_base` → `candidate_head` の変更集合に交差せず、完全で有効なAT宣言を渡す。別に、前回releaseのexact `prior_accepted_head` に束縛された `PASS` を渡し、前回依存fingerprintを `candidate_head` の全依存pathから再計算したfingerprintと一致させる。`prior_accepted_head` と `current_base` は異なるcommitにする。 | ATを `carry_eligible` とし実行器を呼ばない。出力は3つのcommit identity、prior/candidateの依存fingerprint、input fingerprint、environment fingerprintをそれぞれ保持する。共有L12文書など既存graphに交差edgeがある変更ではcarryしない。 |
| `CANDIDATE-U-ATCARRY-007` | (c) | 006の入力について `PASS-WEAK`、古い/未確認の `prior_accepted_head`、証跡欠落、別宣言digest、別依存fingerprint、別input fingerprint、別environment fingerprint、`current_base` / `candidate_head` 欠落、変更範囲不明、`candidate_head` と異なるgraph treeをそれぞれ渡す。さらに `mandatory_when` 不成立の有効ATを渡す。 | 不一致・欠落はcarry不可。再実行可能なら dispositionは `required`、identity/graph不明は `AcceptanceRunPlan.findings` に型付き理由を残して全体 `complete=false` とする。`readAcceptanceSource` のfindingも計画へ伝播する。`mandatory_when` 不成立は `not_applicable` とし実行/流用しない。`current_base` を旧PASSの実行headに取り違えない。 |
| `CANDIDATE-U-ATCARRY-008` | (c) | `dependency_completeness: unknown`、動的/非有界依存、読めないgraph入力を持つ有効宣言と、非正規pathを含む不正宣言を別々に渡す。 | 有効宣言の不明範囲は宣言欠落と別findingで報告し、carry不可、release対象なら dispositionは `required` として全体をincompleteにする。不正pathは `invalid` として報告し、carry不可。`blocked` はpreflight結果に限定する。既存の広いgraph edgeを狭めない。 |
| `CANDIDATE-U-ATCARRY-009` | (d) | 実行器spyを注入し、宣言前提を欠落・不適合・未知のいずれかにする。同一observed値を反復する。 | 前提と理由つき `blocked` を返し、実行器呼出しは0回。例外を投げず、同じ観測に同じ結果を返す。blocked ATをPASSやcarryにしない。 |
| `CANDIDATE-U-ATCARRY-010` | (d) | 必須ATに登録済み実行種別を設定し、宣言済み前提をすべて満たす。 | 事前検査が成功し、その必須ATだけを実行器へ渡す。無関係またはcarry対象ATは実行しない。 |
| `CANDIDATE-U-ATCARRY-011` | (d) | 新しいcredential、権限昇格、tool download、または宣言・観測に無いruntime代替を要する前提を渡す。 | 理由つきでblocked。導入、認証prompt、権限変更、fallback実行器、host変更を行わない。 |
| `CANDIDATE-U-ATCARRY-012` | (a,c,d) | 未完成のlegacy AT、有効なcarry対象AT、環境前提を欠く必須ATを同時に渡す。 | 3件をそれぞれ個別denyの `legacy_unclassified`、`carry_eligible`、preflight `blocked` と報告。legacy ATの実行器を呼ばず、carry IDを `carriedAtIds` に記録し、carryを未評価IDやPASS結果として扱わない。blocked IDは `incompleteAtIds` に記録し実行器を呼ばない。全体は `incomplete` とし、有効な独立ATの実行を妨げない。 |
| `CANDIDATE-U-ATCARRY-013` | (c,d) | 有効な宣言だが `mandatory_when` が今回のreleaseで不成立のATを、必須AT・carry対象ATとともに渡す。 | 不成立ATは `not_applicable`。実行器を呼ばず、carryにも数えない。他のrelease適用ATの判定を妨げない。 |
| `CANDIDATE-U-ATCARRY-014` | (c) | 基準treeの宣言行1件を削除したfixtureを渡す。 | 基準IDを `baseline_declaration_missing` としてID・文書pathつきで報告し、legacy/invalidに吸収せずreleaseをincompleteにする。 |
| `CANDIDATE-U-ATCARRY-015` | (c) | 有効宣言IDを同一文書内で重複させたfixtureと、必須セルを壊した宣言行fixtureを別々に渡す。 | 重複は `duplicate_declaration_id`、不正セルは `invalid_declaration_row` の別findingを返す。どちらもIDを残してreleaseをincompleteにする。 |
| `CANDIDATE-U-ATCARRY-016` | (c) | 正本に宣言があるのに期待IDの欠落/余剰、または `expected_ats` / `executed_ats` が空のCI記録を個別に渡す。 | 宣言集合とのID差分を `acceptance_ci_mismatch` として示し、空記録も別ケースでfindingにする。CIが空でもreaderが宣言0件と誤認せずreleaseをincompleteにする。 |
| `CANDIDATE-U-ATCARRY-017` | (c) | 90d9e935 exact content の3 L12本文と同HEADのgraph出力を固定fixtureにし、`classifyAcceptanceSource` に渡す。本文にある `AT-ID` / `AT-NFR-XX` / `AT-ENGINE-*` / `AT-CANARY-UPGRADE-007` 等の参照・例を含める。consumer表の `AT-CANARY-UPGRADE-005` に続く ``- `AT-CANARY-UPGRADE-005` の (3) 計測`` 行もfixtureに保持する。 | graphの生ID数129 / 14 / 4 (union143) と宣言の主表118・consumer表2・pack表2・個別手順5 ID (計127行・127 unique ID)を別集計で観測し、宣言行重複は0。``- `AT-CANARY-UPGRADE-005` の (3) 計測`` 箇条書きは `(対象:` 条件に一致しないので宣言を増やさず、既存表宣言への参照に分類する。本文参照・例は宣言分母へ入らず、宣言行の抽出漏れを成功扱いしない。 |
| `CANDIDATE-U-ATCARRY-018` | (c) | 宣言位置らしい表行/consumer個別手順に不正IDまたは壊れたIDセルを置き、同じIDが本文参照にも現れるfixtureを渡す。さらに正しいconsumer checklist形式の新規ID (`AT-CANARY-UPGRADE-008`) と、識別子はあるが `(対象:` を欠く未知の箇条書きを別々に渡す。 | 不正な宣言位置IDを `unresolvedAtIds` と finding に残し、同じ文字列の本文参照を宣言として補完しない。正しい形式の新規IDは固定allowlistで落とさず `declaredAtIds` に入り、baseline未登録findingになる。不正形式の未知IDは `unresolvedAtIds` に残す。`referenceOrExampleAtIds` / `unresolvedAtIds` / `declaredAtIds` を別集合で返し、未解決があればreleaseをincompleteにする。 |

## 3. 担当範囲外

- AC-078(b)のcatalog生成/手編集条件はこのsliceで検証しない。
- AC-101の人手順句、Claude session継続、hook timeout/lockを再検査しない。これらは `CANDIDATE-U-HFACC-*` と対のL6契約が所有する。
- catalog生成やproduction releaseを立証するoracleではない。候補行は後続実装sliceのRed範囲を定める。
