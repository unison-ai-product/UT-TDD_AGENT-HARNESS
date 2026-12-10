---
layer: L6
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: docs/design/harness/L6-function-design/change-unit-impact.md
issue: 2483
---

> 状態: confirmed (2026-12-10、Issue #2483)。PR の review PASS を凍結とし、PASS 無しでは merge しない。

# 要件変更の単位と閉じる前の検査 テスト設計 (Issue #2483)

対の L6 は `docs/design/harness/L6-function-design/change-unit-impact.md`。oracle ID は未実装の規約どおり `CANDIDATE-` 接頭辞で宣言する。

## 1. oracle

| Test ID | 対象 | 期待 |
|---|---|---|
| CANDIDATE-U-CHGUNIT-001 | 添付の描画 | root・上流・下流・test が重複なく 1 項目 1 行で並び、全て `[ ]`。ブロックの外の本文は 1 byte も変わらない。反例: 項目の重複、ブロックの外の変更 |
| CANDIDATE-U-CHGUNIT-002 | 再添付の引き継ぎ | `[x]` と理由つき `[-]` の項目を持つ本文へ再添付しても、同じ specId の状態と理由が残り、新しい項目だけが `[ ]` で増える。ブロックは常に 1 つ。反例: 対応済みが `[ ]` に戻る、ブロックが 2 つになる |
| CANDIDATE-U-CHGUNIT-003 | 添付の失敗 | root の specId が無い、または projection が空のとき、`attach` は exit 1 で本文を書かない。反例: 空のブロックを書く |
| CANDIDATE-U-CHGUNIT-004 | 閉じる検査 (b) | ブロックが無い本文は `no-impact-block`、項目が 0 件は `empty-impact-list`、目印が不揃いまたは 2 つは `malformed-block` で、いずれも ok=false (exit 1)。反例: ブロック無しで通る |
| CANDIDATE-U-CHGUNIT-005 | 閉じる検査 (c) | `[ ]` が 1 件でもあれば `pending-impact` (該当項目を列挙)。`[-]` で理由が空なら `waiver-without-reason`。いずれも ok=false。反例: 1 件だけ残して通る、理由の無い対象外で通る |
| CANDIDATE-U-CHGUNIT-006 | 閉じる検査の陽性 | 全項目が `[x]` または理由つき `[-]` の本文は ok=true (exit 0)。受入として、実際の要件変更 1 件を `attach` → 全項目を対応 → `check` の順に流した記録を #2483 に残す |
| CANDIDATE-U-CHGUNIT-007 | 閉じる検査 (d): 期待集合との照合 | 全項目 `[x]` のブロックから未対応だった DES-1 の行を削除すると `missing-impact` (DES-1) で ok=false。期待集合が undefined (root を引けない) なら `impact-unverifiable`。trace の結果が ok でなければ期待集合は undefined。反例: 行を消して通る |
| CANDIDATE-U-CHGUNIT-008 | 閉じる検査 (e): 正本外に残る変更文書 | diff の全 file のうち、正本の doc root (`docs/design/` `docs/test-design/` `docs/governance/`) の下でも allowlist (`src/` `tests/` `scripts/` `.github/` の文書拡張子以外、root 設定 file の固定一覧) でもないものが 1 件でもあれば `residual-change-document` で ok=false。名前も tag も見ない。負例 (いずれも残存): `notes/2483-change.md`、root 直下の `2483-change.md`、`skills/change-unit-2483.md`、root 直下の `change-unit-2483.md`、`docs/notes/2483-change.md`、`docs/changes/2483.md`、`docs/sub/x/y.md`、`src/notes.md`、`.claude/x.json`、`README.md`。正例: `docs/design/` `docs/test-design/` `docs/governance/` の編集、`src/` `tests/` `scripts/` `.github/` の code、`package.json` `package-lock.json` `.gitignore`。diff を解決できない (`changedFiles` が undefined) と `impact-unverifiable`。反例: 全行 `[x]` でも文書が残れば通る、`outside-governed` や root 直下を安全とみなす |

## 2. 検査の置き場

- 純関数 (`renderImpactBlock` `attachImpactBlock` `parseImpactBlock` `evaluateChangeClosure`) は `tests/change-unit-impact.test.ts` で、本文の文字列を直接与えて検査する。DB を使う 003 は、空の in-memory DB と root の無い DB を与える。
- Red の順序: 本書と対の L6 の PR (docs のみ) → test を先に Red にした code PR → 実装で Green。実行の受入 (006) の記録は code PR の merge 後に #2483 へ残す。
