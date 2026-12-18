---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
pair_artifact: docs/design/harness/L6-function-design/provider-review-mcp-suppression.md
related_function: src/runtime/adapter.ts
issue: 2583
owner: PM
---

# L7 test design: provider review MCP suppression (Issue #2583)

> Draft test oracles split from `L7-provider-invocation-input-validation-test-design.md`. Candidate IDs and semantics are retained; they do not claim implementation or Green results.
## 1. Candidate boundary oracles: Codex blind-reviewer MCP suppression (#2583)

設定は `UT_TDD_CODEX_REVIEW_DISABLE_MCP`。先頭が ASCII 英数字で残りが ASCII 英数字・ハイフン・アンダースコアのみの単一名を正例とし、末尾改行も不正値とする。不正値・未指定では照会0回。Windows の cmd/bat shim でも既存の引数検査と引用を経て1回だけ照会し、禁止 token の場合は従来の起動拒否を維持する。2秒は照会の直接の子への終了要求時点とし、復帰までの上限にはしない。

以下はL6 provider-review-mcp-suppressionの追加候補であり、正式oracleではない。実装・Green結果を示さない。すべて一時fixtureとstubbed child processで検査し、実Codex設定やMCP serverには接続しない。secret sentinelをstdout/stderr、戻り値、throwされたError、logger/audit spyの全出力へ配置し、いずれにも残らないことを確認する。

| Candidate ID | Surface | 反証可能な主張 |
|---|---|---|
| CANDIDATE-U-CMDINPUT-MCP-001 | Codex `blind-reviewer` 実 invocation | ローカル設定で明示され、JSON nameと一致し`enabled: true`の既存名を1件与えると、解決済み executableへの `mcp get <name> --json` は1回のみ。argvにはその同名に限り `-c` と `mcp_servers.<name>.enabled=false` を追加し、shellは使わない。生 stdout/stderr/JSON/secret sentinelは戻り値・例外・ログに出ない。 |
| CANDIDATE-U-CMDINPUT-MCP-002 | 名称入力検証 | 空/未指定、曖昧な複数名、JSON name不一致、未登録、disabled、JSON不正、CLI非ゼロ終了の各ケースでoverrideを付けず従来argvを維持する。nameに先頭ハイフン、`.`、空白、`=`, 引用符、改行、制御文字等が含まれるケースはCLI引数や `-c` 設定keyへ流さず従来argvにする。`NUL` 等spawn不能値もthrow時に元値を露出しない。 |
| CANDIDATE-U-CMDINPUT-MCP-003 | プロセス境界 / 情報非開示 | probeのstdout/stderrに設定secretとMCP応答secret、失敗stderr/Errorにも同secretを置く。すべてを捨て、固定分類と終了状態だけを診断に許す。secret substringはreturned result、Error message/cause、logger、audit captureに0件。probeは実起動直前に1回で、追加の`mcp list`や重複probeは0回。 |
| CANDIDATE-U-CMDINPUT-MCP-004 | dry-run / plan-only / spawnable probe | Codex blind-reviewerのdry-run、plan-only、`isProviderCommandSpawnable`を実行し、MCP 照会が0回で、argv/stdin/結果が従来どおり。有効な実行パスでの起動可能性検査では既存の `--version` が1回だけ呼ばれる。 |
| CANDIDATE-U-CMDINPUT-MCP-005 | 適用範囲 | Claude `blind-reviewer` と通常Codex role（worker含む）はprobe 0回、追加overrideなし。設定値によらずClaude/Codexのstdin、既存sandbox、通常argvを変更しない。通常Codexの実起動は従来どおりCodex executableを1回起動することも確認する。 |
| CANDIDATE-U-CMDINPUT-MCP-006 | 照会の時間切れ | stub で照会の timeout 指定が 2000 ms、起動が1回であることを検査する。時間切れの復帰を遅らせ、有効に見える途中出力を含めても、復帰前はレビュー起動0回、復帰後は再照会0回、追加 override なしの通常レビュー1回とする。実時間2秒以内の復帰を条件にしない。 |
| CANDIDATE-U-CMDINPUT-MCP-007 | Windows shim の起動境界 | 空白入りの cmd と bat の両方で照会とレビューを捕捉し、両方の引用・最終 token 検査・shell=false を確認する。禁止 token のある解決先では両起動0回、レビュー専用引数に禁止 token があれば照会失敗後もレビュー起動0回。時間切れ時は直接の子 cmd.exe だけが終了要求先で、孫が残る模擬ケースでも孫の kill・個別待機を追加しない。 |