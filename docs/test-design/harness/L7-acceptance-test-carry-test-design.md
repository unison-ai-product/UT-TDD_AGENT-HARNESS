---
title: "L7 リリース受入の選択と事前検査 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/acceptance-test-carry.md
status: draft
issue: 2470
owner: PM
---

# リリース受入の選択と事前検査 — テスト設計 (W12)

## 1. 位置付けと範囲

対のL6契約は `docs/design/harness/L6-function-design/acceptance-test-carry.md`。候補oracleは UTV4-AC-078(a,c,d) だけを扱う。AC-078(b)は意図的に保留し、このテスト設計でcatalog生成、生成catalog編集、catalog不変性の主張をしない。

fixtureは現行 `docs/test-design/harness/L12-*.md` 全3ファイルのAT表の形に従う。テストは隔離した表の行、impact graph、前回結果、注入したCI記録/環境観測値と実行器spyを使う。releaseを実行せず、provider CLIやGitHubへ接続せず、ツールを導入せず、主リポジトリの `.ut-tdd/harness.db` を使わない。

## 2. 候補oracle

| 候補ID | AC | 入力と操作 | 期待結果 |
|---|---|---|---|
| `CANDIDATE-U-ATCARRY-001` | (a) | 必須項目 (`requirements`、`dependency_paths`、`execution_kind`、`environment`、`input_contract`、`mandatory_when`、`acceptance_conditions`) を1つずつ欠く新規AT行を渡す。未知の実行種別や未解決の要件IDも渡す。同じ入力を反復する。 | 各行を不足/不正項目つきで無効とし、全findingを返す。他ATから項目を補わず、例外を投げない。同じ入力のfinding順・内容が一致する。 |
| `CANDIDATE-U-ATCARRY-002` | (a,c) | legacy行を含む3つの既存L12正本と、新しい有効宣言をrelease readerへ渡す。 | 新宣言は1回だけ現れる。legacy AT IDはすべて欠落理由つき `legacy_unclassified` として個別denyされ、受入ATとして実行されず、PASSやcarryに数えない。レポートは分母だけでなくIDと件数を示す。 |
| `CANDIDATE-U-ATCARRY-003` | (a) | 基準tree `67aa70cb9904b452accc7f3d6f52cbd309844b73` の行digestと一致する歴史行、および同じAT IDだがdigestが変わった未完成行を渡す。 | 変更前行はlegacyとして可視、変更後行は無効。どちらも受入やcarryにできず、無関係な歴史行の一括書換えを要求しない。 |
| `CANDIDATE-U-ATCARRY-004` | (c) | 3つのL12正本全てから宣言済みATをrelease-readする。1行を削除、重複、または不正化したfixtureも渡す。AT正本が空でないのに `expected_ats` / `executed_ats` が空のCI記録も渡す。 | 正常fixtureは全宣言を安定順で1回ずつ返す。基準IDの削除/重複/不正、graph対象文書の取りこぼし、または空のCI照合は明示findingとなりrelease結果を `complete` にしない。生成catalogを読まない。 |
| `CANDIDATE-U-ATCARRY-005` | (c) | 宣言pathまたは既存 `buildImpactGraph` のread edgeがbase-to-head変更pathと交わる完全有効ATを渡す。同一plan入力を反復する。 | ATを交差pathの理由つき `required` とする。既存graphを使い、別path scannerを作らず、例外を投げず、同じ入力に同じplanを返す。 |
| `CANDIDATE-U-ATCARRY-006` | (c) | `current_base` → `candidate_head` の変更集合に交差せず、完全で有効なAT宣言を渡す。別に、前回releaseのexact `prior_accepted_head` に束縛された `PASS` を渡し、前回依存fingerprintを `candidate_head` の全依存pathから再計算したfingerprintと一致させる。`prior_accepted_head` と `current_base` は異なるcommitにする。 | ATを `carry_eligible` とし実行器を呼ばない。出力は3つのcommit identity、prior/candidateの依存fingerprint、input fingerprint、environment fingerprintをそれぞれ保持する。共有L12文書など既存graphに交差edgeがある変更ではcarryしない。 |
| `CANDIDATE-U-ATCARRY-007` | (c) | 006の入力について `PASS-WEAK`、古い/未確認の `prior_accepted_head`、証跡欠落、別宣言digest、別依存fingerprint、別input fingerprint、別environment fingerprint、`current_base` / `candidate_head` 欠落、変更範囲不明、`candidate_head` と異なるgraph treeをそれぞれ渡す。さらに `mandatory_when` 不成立の有効ATを渡す。 | 不一致・欠落はcarry不可。再実行可能なら `required`、identity/graph不明は型付き理由を出しreleaseを `complete` にできない。`mandatory_when` 不成立は `not_applicable` とし実行/流用しない。`current_base` を旧PASSの実行headに取り違えない。 |
| `CANDIDATE-U-ATCARRY-008` | (c) | `dependency_completeness: unknown`、動的/非有界依存、読めないgraph入力を持つ有効宣言と、非正規pathを含む不正宣言を別々に渡す。 | 有効宣言の不明範囲は宣言欠落と別理由で報告し、carry不可、release対象なら `required` または `blocked` とする。不正pathは `invalid` として報告し、carry不可。既存の広いgraph edgeを狭めない。 |
| `CANDIDATE-U-ATCARRY-009` | (d) | 実行器spyを注入し、宣言前提を欠落・不適合・未知のいずれかにする。同一observed値を反復する。 | 前提と理由つき `blocked` を返し、実行器呼出しは0回。例外を投げず、同じ観測に同じ結果を返す。blocked ATをPASSやcarryにしない。 |
| `CANDIDATE-U-ATCARRY-010` | (d) | 必須ATに登録済み実行種別を設定し、宣言済み前提をすべて満たす。 | 事前検査が成功し、その必須ATだけを実行器へ渡す。無関係またはcarry対象ATは実行しない。 |
| `CANDIDATE-U-ATCARRY-011` | (d) | 新しいcredential、権限昇格、tool download、または宣言・観測に無いruntime代替を要する前提を渡す。 | 理由つきでblocked。導入、認証prompt、権限変更、fallback実行器、host変更を行わない。 |
| `CANDIDATE-U-ATCARRY-012` | (a,c,d) | 未完成のlegacy AT、有効なcarry対象AT、環境前提を欠く必須ATを同時に渡す。 | 3件をそれぞれ個別denyの `legacy_unclassified`、`carry_eligible`、preflight `blocked` と報告。legacy ATの実行器を呼ばず、carryで残件を隠さず、blocked実行器も呼ばない。全体は `incomplete` とし、有効な独立ATの実行を妨げない。 |
| `CANDIDATE-U-ATCARRY-013` | (c,d) | 有効な宣言だが `mandatory_when` が今回のreleaseで不成立のATを、必須AT・carry対象ATとともに渡す。 | 不成立ATは `not_applicable`。実行器を呼ばず、carryにも数えない。他のrelease適用ATの判定を妨げない。 |

## 3. 担当範囲外

- AC-078(b)のcatalog生成/手編集条件はこのsliceで検証しない。
- AC-101の人手順句、Claude session継続、hook timeout/lockを再検査しない。これらは `CANDIDATE-U-HFACC-*` と対のL6契約が所有する。
- catalog生成やproduction releaseを立証するoracleではない。候補行は後続実装sliceのRed範囲を定める。
