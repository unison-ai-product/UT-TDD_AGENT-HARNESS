---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/merge-timeout-reconciliation.md
issue: 2089
---

# マージ応答失敗後の結果照合のテスト設計

対になる [L6](../../../design/harness/L6-function-design/merge-timeout-reconciliation.md) の条件を、隔離した fixture と注入した gh の呼び出しで確認する。承認済み HEAD、別 HEAD、マージコミットをそれぞれ異なる OID とし、マージの試行回数、結果、receipt を比較する。

実行するテストは `dev/tests/gh-command-timeout-merge.test.ts` と `dev/tests/post-merge-backstop.test.ts` に置く。

| Oracle ID | 入力 | 期待結果 |
| --- | --- | --- |
| `U-MRGRECON-001` | マージで ETIMEDOUT。照合は MERGED と有効なマージコミットを返し、コミットの直接の親に承認済み HEAD がある | マージと失敗後の PR 照合は各1回。合格し、merge_result receipt は decision=merge、reason=merge_reconciled_after_gh_timeout。CLI 成功の条件となる ok=true を返す |
| `U-MRGRECON-002` | マージで ETIMEDOUT。照合は OPEN または CLOSED を返す。失敗したマージの標準出力には成功の文言がある | 親確認を呼ばず merge_failed。元のエラーと照合した状態を記録し、再度のマージは送らない |
| `U-MRGRECON-003` | マージで ETIMEDOUT。PR 照合またはコミットの読み取りも失敗する | merge_failed。マージと照合の両方の失敗理由が結果と receipt に残る |
| `U-MRGRECON-004` | MERGED だがマージコミット OID が欠落、不正、または読み取ったコミットと一致しない。別例では承認済み HEAD を直接の親に持たない | merge_failed。候補コミットや別 HEAD の成功を承認済み HEAD の成功に数えない |
| `U-MRGRECON-005` | 時間切れ以外のマージ子プロセス失敗と、正常応答の対照 | 前者は確かめ直し、成立時に merge_reconciled_after_gh_failure。正常応答は照合を呼ばず merge_ready |
| `U-MRGRECON-006` | 同じ承認情報を持つ旧来の成功、照合成功2種類、未知の理由、失敗 receipt、別 HEAD の対照 | post-merge backstop は照合成功と旧来の成功を受理する。未知の理由や失敗、別 HEAD を成功扱いしない |
| `U-MRGRECON-007` | マージ試行が失敗し、対象 PR は OPEN。同じリポジトリの別 PR と別リポジトリの同番号 PR は、承認 HEAD を直接の親に含む MERGED を返す | 失敗後の gh pr view を1回だけ呼び、リポジトリと番号がマージ先と一致する。対象 PR が OPEN なので merge_failed。別 PR 番号や別リポジトリを照合する変異を拒む |

[U-CMDINPUT-023](L7-provider-invocation-input-validation-test-design.md) は、失敗後の照合が OPEN の場合にマージの試行と照合が各1回であること、および部分出力を成功の根拠にしないことを検証する。事前読み取り失敗は U-CMDINPUT-022 が検証する。
