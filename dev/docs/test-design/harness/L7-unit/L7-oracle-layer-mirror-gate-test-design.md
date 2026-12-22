---
title: "L7 oracle layer mirror gate test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/oracle-layer-mirror-gate.md
status: confirmed
updated: 2026-12-11
issue: 1038
---

# 設計文書の二重定義の検査 (oracle layer mirror) テスト設計 (issue #1038)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/oracle-layer-mirror-gate.md` の §3 規則、§4 不変条件、§5 単体契約である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-ODUP-001`〜`008` を記録する。正式 ID への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 一時ディレクトリに `dev/docs/design/harness/L6-function-design/x.md` と `docs/test-design/harness/L7-x-test-design.md` を作り、表の行だけを変える。実 repo は読まない。
- 純粋関数 `analyzeOracleLayerMirror` は site の配列を直接渡して検査する。collector は fixture の repoRoot で検査する。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-ODUP-001` | 説明が L7 の対象と一致する mirror 行 | 入力: L7 に `\| ID \| 対象 A \| 入力・期待 ... \|`、L6 に `\| ID \| 対象 A \|`。期待: 違反なし。反例: 空白の差で落ちる実装 (正規化が要る)。レベル: unit。 |
| `CANDIDATE-U-ODUP-002` | 参照形の mirror 行 | 入力: L6 の行が `\| ID \| 正本: L7 \|`。期待: 違反なし。反例: `正本: l7` (小文字) を通す実装。レベル: unit。 |
| `CANDIDATE-U-ODUP-003` | 二重定義の拒否 | 入力: L6 の行が L7 の対象と異なる説明 (期待結果を含む文) を持ち、ID が baseline に無い。期待: `mirror_text_diverges` で拒否し、finding に L6 と L7 の path と行を含む。反例: 説明が似ていれば通す実装、L7 側の説明の変更だけを見る実装。レベル: unit。 |
| `CANDIDATE-U-ODUP-004` | baseline の縮小 | 入力: (a) baseline の ID が違反のまま、(b) baseline の ID の違反が解消、(c) baseline の ID の mirror 行が消えた。期待: (a) は通る、(b) と (c) は stale として拒否する。反例: 件数だけを比べて ID の入れ替わりを見逃す実装。レベル: unit。 |
| `CANDIDATE-U-ODUP-005` | L7 に宣言が無い mirror 行 | 入力: L6 に ID の行があり、`docs/test-design` に同じ ID が無い。期待: 本検査では拒否しない (既存の宣言・引用の検査の結果は変わらない)。反例: 宣言が無いことを理由に二重定義として拒否する実装。レベル: unit。 |
| `CANDIDATE-U-ODUP-006` | 数えない行 | 入力: code block 内の表の行、本文中の `CANDIDATE-U-...` の再引用、先頭セルが ID でない行。期待: mirror 行に数えない。反例: code block を表として読む実装。レベル: unit。 |
| `CANDIDATE-U-ODUP-007` | 対象が同じで追加セルに期待結果を持つ行の拒否 | 入力: L7 に `\| ID \| 対象 A \| 期待: 拒否 \|`、L6 に `\| ID \| 対象 A \| 期待: 許可 \|` (screen-spec と同じ 3 列構成)。ID は baseline に無い。期待: `mirror_text_diverges` で拒否する。同じ行の 3 つ目のセルが空文字・空白だけなら違反なし。反例: 第 2 セルだけを比べて通す実装。レベル: unit。 |
| `CANDIDATE-U-ODUP-008` | 参照形で追加セルに期待結果を持つ行の拒否 | 入力: L6 の行が `\| ID \| 正本: L7 \| 期待: 許可 \|`。ID は baseline に無い。期待: `mirror_text_diverges` で拒否する。`\| ID \| 正本: L7 \|` 単独は違反なし (ODUP-002)。反例: 第 2 セルが `正本: L7` なら残りのセルを見ずに通す実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `dev/tests/oracle-test-trace.test.ts` | 宣言の一意性の既存 case。本検査の追加で結果が変わらないことを回帰として固定する (不変条件 4) |
