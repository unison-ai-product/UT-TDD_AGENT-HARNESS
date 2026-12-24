---
layer: L6
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/change-unit-impact.md
issue: 2483
owner: PM
---

> 改訂履歴: Issue #2483 で 2026-12-10 に confirmed。Issue #2808 で U-CHGUNIT-008 の root 拡張を提案中。状態は frontmatter を正とし、review PASS 後に L6/L7 を対で再確認する。

# 要件変更の単位と閉じる前の検査 テスト設計 (Issue #2483)

対の L6 は `dev/docs/design/harness/L6-function-design/change-unit-impact.md`。oracle ID は正式 ID (`U-CHGUNIT-*`) で宣言する。対応するテストは `dev/tests/change-unit-impact.test.ts` が引用する。

## 1. oracle

| Test ID | 対象 | 期待 |
|---|---|---|
| U-CHGUNIT-001 | 添付の描画 | root・上流・下流・test が重複なく 1 項目 1 行で並び、全て `[ ]`。ブロックの外の本文は 1 byte も変わらない。反例: 項目の重複、ブロックの外の変更 |
| U-CHGUNIT-002 | 再添付の引き継ぎ | `[x]` と理由つき `[-]` の項目を持つ本文へ再添付しても、同じ specId の状態と理由が残り、新しい項目だけが `[ ]` で増える。ブロックは常に 1 つ。反例: 対応済みが `[ ]` に戻る、ブロックが 2 つになる |
| U-CHGUNIT-003 | 添付の失敗 | root の specId が無い、または projection が空のとき、`attach` は exit 1 で本文を書かない。反例: 空のブロックを書く |
| U-CHGUNIT-004 | 閉じる検査 (b) | ブロックが無い本文は `no-impact-block`、項目が 0 件は `empty-impact-list`、目印が不揃いまたは 2 つは `malformed-block` で、いずれも ok=false (exit 1)。反例: ブロック無しで通る |
| U-CHGUNIT-005 | 閉じる検査 (c) | `[ ]` が 1 件でもあれば `pending-impact` (該当項目を列挙)。`[-]` で理由が空なら `waiver-without-reason`。いずれも ok=false。反例: 1 件だけ残して通る、理由の無い対象外で通る |
| U-CHGUNIT-006 | 閉じる検査の陽性 | 全項目が `[x]` または理由つき `[-]` の本文は ok=true (exit 0)。受入として、実際の要件変更 1 件を `attach` → 全項目を対応 → `check` の順に流した記録を #2483 に残す |
| U-CHGUNIT-007 | 閉じる検査 (d): 期待集合との照合 | 全項目 `[x]` のブロックから未対応だった DES-1 の行を削除すると `missing-impact` (DES-1) で ok=false。期待集合が undefined (root を引けない) なら `impact-unverifiable`。trace の結果が ok でなければ期待集合は undefined。反例: 行を消して通る |
| U-CHGUNIT-008 | 閉じる検査 (e): 正本外に残る変更文書 | diff の全 file のうち、L6 §3.2 (e) の表の許可 (置き場ごとの小文字拡張子 allowlist、完全一致の拡張子なし 6 本 (`dev/scripts/git-hooks/commit-msg` `dev/scripts/git-hooks/pre-push` `dev/scripts/ut-tdd` `dev/scripts/git-hooks/commit-msg` `dev/scripts/git-hooks/pre-push` `dev/scripts/ut-tdd`)、設定 file の固定一覧 (旧 `vitest.config.ts` と移動後 `dev/vitest.config.ts` を含む)) に当たらないもの、または常に残存の path (正規化崩れ・置き場の大文字小文字違い・変更文書らしい名前) が 1 件でもあれば `residual-change-document` で ok=false。許可外は名前に関係なく残存で、設定 file はリポジトリ root 相対 path 全体の完全一致だけを許可し、basename だけでは許可しない。名前パターンは補助。正例に旧3 doc root と新3 doc root (`dev/docs/design/` `dev/docs/test-design/` `dev/docs/governance/`) に加え、旧 code root (`src/` `dev/tests/` `dev/scripts/` `.github/`) と移動後 code root (`dev/tests/` `dev/scripts/`) の追跡 file を置き、既存と同じ小文字拡張子 allowlist で判定する。`dev/tests/example.test.ts` と `dev/tests/example.mjs` と `dev/scripts/example.mjs` は移動後も残存扱いされない。正例には拡張子なし6 pathすべてと `vitest.config.ts` `dev/vitest.config.ts` を含め、許可されることを個別に確認する。負例には `dev/scripts/git-hooks/other` と `dev/scripts/git-hooks/other` (拡張子なし一覧外)、`packages/vitest.config.ts` と `dev/packages/vitest.config.ts` (設定名の basename 一致のみ) を含め、残存とする。移動後 root の負例は `dev/tests/notes.md`、`dev/scripts/change-unit-2483.ts`、`dev/tests/../notes.ts` とし、それぞれ未知の拡張子・名前パターン・正規化崩れとして残存する。path・拡張子・file 名の既存制限は新 root にも同じく適用し、未知形式・名前パターン・正規化崩れは新 root でも残存する。root 境界の負例は許可拡張子で `dev/release/x.ts` `dev/docs/notes/x.ts` `dev/src/x.ts` `Dev/tests/x.ts` `dev/Tests/x.ts` `dev/test/x.ts` `dev/scripts2/x.mjs` とし、誤った `dev/` 前方一致・大文字小文字無視・隣接名許可を検出する。許可集合が空、または移動表から写す code root のいずれかが欠ける場合は fixture 検証を失敗させ、許可を増やさない。移動表で投影した全追跡 file の比較で、移動前に許可され移動後に新しく拒否される件数は 0 件。正例には `dev/docs/design/harness/example.md`、`dev/docs/test-design/harness/example.json`、`dev/docs/governance/example.yml` を含める。負例には `dev/docs/notes/example.md`、`dev/docs/archive/example.md`、`dev/docs/designs/example.md`、`dev/docs/design/../example.md`、`dev/docs/design/change-unit-2483.md`、`dev/docs/test-design/example.MD`、`Dev/docs/design/x.md`、`dev/Docs/design/x.md`、`dev/docs/design/x.md.bak`、`dev/docs/design/NOTES` を加える。既存の迂回類型も全て負例とし、1 類型につき複数件・許可 file との混在・順序保持で検査する: (1) 未知の形式 (`src/change-unit-2483.adoc` `.html` `.org` `.docx` `.pdf`)、(2) 大文字小文字 (`src/notes.MD` `src/index.TS` `docs/design/x.MD` `Docs/design/x.md`)、(3) 二重拡張子 (`src/notes.md.bak` `src/notes.md.ts` `docs/design/x.md.bak`)、(4) 拡張子なし (`src/NOTES` `docs/design/NOTES` `dev/scripts/git-hooks/notes`)、(5) 置き場の差異 (root 直下、`docs/` 直下、`docs/designs/`、固定設定 basename のみが一致する階層違い。設定 file は `packages/a/.gitignore` を残存とする)、(6) 正規化崩れ (`src/../notes.adoc` `docs//design/x.md` `src/x.md.` `src/x.ts:notes.md`)、(7) 名前パターン (`docs/design/harness/change-unit-2483.md` `src/change/change-unit-2483.ts`)。負例 (いずれも残存): `notes/2483-change.md`、root 直下の `2483-change.md`、`product/parts/skills/change-unit-2483.md`、root 直下の `change-unit-2483.md`、`docs/notes/2483-change.md`、`docs/changes/2483.md`、`docs/sub/x/y.md`、`src/notes.md`、`.claude/x.json`、`README.md`。既存正例は維持する: `docs/design/` `docs/test-design/` `docs/governance/` の編集、`src/` `dev/tests/` `dev/scripts/` `.github/` の code、`package.json` `package-lock.json` `.gitignore`。diff を解決できない (`changedFiles` が undefined) と `impact-unverifiable`。反例: 全行 `[x]` でも文書が残れば通る、`outside-governed` や root 直下や未知の形式を安全とみなす、最初の 1 件で止まる |
| CANDIDATE-U-CHGUNIT-009 | 検査の gh 取得失敗 (#2608) | `change check --issue` で `gh issue view` が失敗 (timeout・非 0 終了) したとき、判定失敗 (exit 1) と区別して stderr に理由 `gh-unavailable` だけを出し exit 2 で終わる。本文を読めた場合の判定結果 (exit 0 / 1 と理由コード) は変えない。`--body-file` の読込失敗は gh 失敗ではないので従来どおり例外で終わる。反例: gh 失敗が exit 1 になる、判定失敗が exit 2 になる、理由コードが判定と混ざる |

## 2. 検査の置き場

- 純関数 (`renderImpactBlock` `attachImpactBlock` `parseImpactBlock` `evaluateChangeClosure`) は `dev/tests/change-unit-impact.test.ts` で、本文の文字列を直接与えて検査する。DB を使う 003 は、空の in-memory DB と root の無い DB を与える。
- Red の順序: 本書と対の L6 の PR (docs のみ) → test を先に Red にした code PR → 実装で Green。実行の受入 (006) の記録は code PR の merge 後に #2483 へ残す。
