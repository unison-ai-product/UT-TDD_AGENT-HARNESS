---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_merge_timeout_reconciliation
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-merge-timeout-reconciliation-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2089
---

# マージ応答の失敗後に結果を照合する

> **L6 contract marker**: runPrMerge(input) => PrMergeResult は、承認済み HEAD のマージ応答が失敗した場合の結果照合、receipt と終了コードを定める。対応する候補 oracle は L7 の CANDIDATE-U-MRGRECON-001〜007。

## 対象

#2068 と #2076 では、GitHub がマージを完了した後にローカルの gh が時間切れになり、merge_failed が記録された。既存の exact HEAD の非著者判定、CI、baseline、intent receipt を経て送ったマージ要求について、応答失敗後の結果を照合する。

この照合は、[プロバイダー呼び出しのL6](provider-invocation-input-validation.md#84-timeoutになったときの挙動)の実行子がマージ要求の失敗を返した後に適用する。

## 確認手順

1. gh pr merge を一度だけ送る。正常応答なら従来の merge_ready で結果を書き、照合は行わない。送信前の観測・承認・intent receipt の失敗には適用しない。
2. マージの子プロセスが時間切れまたは例外で終わったら、同じ PR に gh pr view --json state,mergeCommit を一度実行する。失敗した子プロセスの出力は結果判定に使わない。
3. state が MERGED で、有効な完全 OID の mergeCommit が得られたら、同じ GitHub リポジトリからそのコミットと直接の親を取得する。応答のコミット OID と取得対象が一致し、親に承認済みの exact HEAD が含まれる場合に限り成功とする。祖先に含まれるだけでは足りない。squash か rebase で合流した場合 (`merge-gate-consumer.md` §5.1) は承認済み HEAD が親にならないので、親の代わりに、同じ gh pr view で読む PR の `headRefOid` が承認済みの exact HEAD と一致する場合に限り成功とする。読み取りは既存の gh の timeout と対話抑止を使い、再度のマージ要求は送らない。
4. 成功時は既存の merge_result receipt に decision=merge と承認情報を記録し、CLI は終了コード 0 を返す。時間切れの照合成功は reason=merge_reconciled_after_gh_timeout、その他の応答失敗からの成功は reason=merge_reconciled_after_gh_failure とする。利用可能な baseline preview の合流後照合、receipt 書き込み失敗の扱いは既存と同じにする。
5. OPEN・CLOSED、確認コマンドの失敗、応答不正、親の不一致は merge_failed のままにする。reason は `gh_merge_failed:` で始め、元のマージ失敗と照合で判明した状態または失敗理由を続けて記録する。

## 監査との対応

merge_ready と上記の照合成功理由を、既存の成功 receipt の理由として扱う。post-merge backstop は PR、承認済み HEAD、時刻、判定、レビュアーの照合を従来どおり行う。失敗 receipt、未知の理由、任意の接頭辞付きの理由は成功として扱わない。旧 receipt の読み取りと JSON の項目は維持する。

検証条件は [L7](../../../test-design/harness/L7-unit/L7-merge-timeout-reconciliation-test-design.md) に記録する。
