---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_provider_review_mcp_suppression
pair_artifact: docs/test-design/harness/L7-provider-review-mcp-suppression-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2583
owner: PM
---

# Codex blind-reviewer MCP suppression (Issue #2583)

> Draft split from the MCP-specific addition in `provider-invocation-input-validation.md`. The implementation boundary remains `buildProviderInvocation`; see that L6 for shared provider-token rules. Issue #2583 is retained as instructed.
## 1. Codex blind-reviewer invocation の MCP 抑制 (#2583)

起動元が任意で指定する環境変数 `UT_TDD_CODEX_REVIEW_DISABLE_MCP` に、単一の server 名を指定する。既定は未指定。値全体が ASCII 英数字で始まり、以降が ASCII 英数字、ハイフン、アンダースコアのいずれかである場合にだけ照会する。前後の空白や末尾改行も許可しない。複数名への分割、補正、候補の自動選択はしない。未指定・不正値の場合は照会せず従来の起動を維持する。

Codex provider の `blind-reviewer` role を実起動する場合に限り、review task の実行直前、レビューと同じ Codex の解決条件で `mcp get <name> --json` を1回実行し、ローカル設定で明示された MCP server 名が既存で有効かを確認する。server 名はローカル設定から取得した値だけを使い、任意のCLI入力や task 文字列から組み立てない。照会とレビューはともに既存の `buildProviderInvocation` に引数配列を渡し、`shell: false` を保つ。

JSON の name が指定名と完全一致する単一のオブジェクトで、その `enabled` が boolean `true` の場合に限り、reviewer provider の argv に `-c` と `mcp_servers.<name>.enabled=false` を追加する。名前は設定由来の値であることを確認し、CLI設定 override の一つの引数として渡す。既存設定を変更せず、その invocation にだけ作用させる。既存 binary 解決結果を再利用し、別の `codex` 探索や恒常的な MCP list 呼び出しを追加しない。

`mcp get` が非ゼロ終了、JSON不正、name不一致、enabled欠落/non-boolean/false、設定の未指定・未登録・複数候補など、対象が一意に確認できない場合は追加 override をせず従来 argv を維持する。stdout/stderr、設定内容、JSON全文、起動エラー本文はログ・証跡・例外へ転記しない。失敗時に保持してよい診断は固定分類と終了状態のみとする。probe は review の実起動直前に限り、dry-run / plan-only / spawnable probe では MCP 照会用の子プロセスを起動しない。既存の起動可能性検査による `--version` は維持する。

この規則は Codex の `blind-reviewer` provider invocation だけに適用する。通常の Codex delegation、他 role、Claude、既存 sandbox、stdin/prompt、provider の通常 argv、グローバル設定の読み書きには適用しない。設定未指定・曖昧時は安全側の既定 argv を維持し、PC固有の MCP 名を製品設定へ固定しない。照会は1回限りとし、起動から2秒で照会の直接の子プロセスに終了を要求する。§8.1〜8.2 と同様に、2秒以内の復帰は保証しない。Windows の shim 経由では終了要求が cmd.exe にしか届かず、孫プロセスが残る場合がある。孫の強制終了や個別の終了待ちは行わない。照会呼び出しが時間切れで戻った後は出力を破棄し、再試行せず従来の引数でレビューを1回起動する。既存のレビューやテストの制限時間は変更しない。Windows の cmd/bat shim も §3.1 の引用と最終 token 検査を両方の呼び出しに適用する。既存の起動拒否を照会の失敗処理で解除しない。