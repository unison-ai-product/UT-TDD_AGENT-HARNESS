---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_oracle_layer_mirror_gate
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-oracle-layer-mirror-gate-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 1038
---

> **L6 contract marker**: `analyzeOracleLayerMirror(input: OracleLayerMirrorInput) => OracleLayerMirrorResult` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。本書は、同じ oracle ID の期待結果を設計文書 (L6) と test-design (L7) の 2 か所に書く二重定義を、既存の `oracle-test-trace` の中で fail-close にする規則を凍結する。oracle は `dev/docs/test-design/harness/L7-unit/L7-oracle-layer-mirror-gate-test-design.md` の `CANDIDATE-U-ODUP-001`〜`008` が固定する。

# 設計文書の二重定義の検査 (oracle layer mirror) - 機能設計 (Issue #1038)

## 1. 目的と範囲

Issue #1038 は、同じ契約を 2 か所に書くと、片方だけが更新されてずれる (#1034 の §3 と §11、#1036 の旧ロードマップ、#648 の写し) ことを問題にした。2026-11-04 の棚卸しは、機械で拾える型を 3 つ挙げた (ID 定義の重複、件数宣言の照合、code block と src の定数の照合)。本書は、そのうち ID 定義の重複を、**既存の `oracle-test-trace` (`src/lint/oracle-test-trace.ts`) の検査として追加する**。新しい doctor check は作らない。

範囲外:

- 件数宣言の照合と code block の写しの照合。§6 に後続の slice として契約の骨子だけを置く。
- 言い換えた重複の検出。LLM の判定は gate にしない (Issue #1038 の範囲外記載)。棚卸しの手段に留める。
- 候補文書 (`docs/governance/candidates/`) の SL-R 表の写し。v4 の別系統であり、本書の対象に含めない。

## 2. 現状 (origin/main `c4efa2c46` で実測)

- `oracle-test-trace` の `analyzeDeclarationUniqueness` は `docs/test-design` の宣言 site だけを集め、同じ ID の説明が 2 種以上あれば拒否する。`docs/design` は走査しない。そのため L6 の oracle 表と L7 の oracle 表に同じ ID が書かれていても検査されない。
- 表の先頭セルが `U-...` / `CANDIDATE-U-...` の行を数えると、`docs/design` に 36 ID、`docs/test-design` に 2865 ID があり、両方に現れる ID は 27 である。内訳は U-RVREJ 10、U-SCREEN 6、U-BACKFILL 5、U-GCONF 6。
- U-BACKFILL と U-GCONF の 11 件は PLAN 機構の退役 (A6、#1078) で消えるので、本書は直さず baseline に入れる。U-SLOT と U-TEAM の 11 件は #2133 で参照化済みで、現在は 0 件である。
- `docs/test-design` の中で複数の文書に現れる ID は 18 (U-PACKBUN 2、U-WTLIFE 16) である。これらは既存の説明の一意性の検査と、L9 の対応表の規則で扱われており、本書の対象ではない。
- `docs/design` の中で複数の文書に現れる ID は 0 である。

## 3. 規則

### 3.1 正本

oracle ID の期待結果の正本は `docs/test-design` の宣言 site とする (テスト側が検証の定義である)。L6 の設計文書は、oracle の ID を並べて L7 との対を示してよいが、期待結果を書かない。

### 3.2 mirror 行

`docs/design` 配下の `.md` の表で、先頭セルが oracle ID (`CANDIDATE-` の接頭辞付きを含む) である行を **mirror 行**とする。`collectOracleDeclarationSites` と同じ列の読み方を使い、`docs/design` の表も同じ collector に通す (収集を二重に実装しない)。

mirror 行は、**セルが 2 つだけ** (先頭セル = ID と、その次のセル) で、かつ次のどちらかのときだけ許可する。3 つ目以降のセルは、空文字 (空白だけを含む) でない限り、期待結果などの追加内容として拒否する (末尾の空セルだけは無視する)。次のセルが `正本: L7` の行でも同じである。

1. 先頭セルの次のセル (L6 の「検査」欄) の正規化後の文字列 (空白を 1 つにして trim) が、同じ ID の L7 宣言 site の「先頭の説明セル」(対象の欄) と一致する。
2. 次のセルが `正本: L7` に一致する (文字列そのもの。大文字小文字を区別する)。

どちらでもない mirror 行、および 3 つ目以降に空でないセルを持つ mirror 行は、期待結果の二重定義として拒否する (`mirror_text_diverges`)。一致は文字列の等価と、セル数・空セルの判定だけで行い、類似度や意味の判定は使わない。

### 3.3 対応する L7 が無い mirror 行

mirror 行の ID が `docs/test-design` に宣言されていなければ、本書の検査は拒否しない。この場合は既存の `oracle-test-trace` の宣言・引用の検査が扱う (L6 だけにある ID の扱いを本書で変えない)。

### 3.4 baseline

既存の 27 件は一括では直さない。`ORACLE_LAYER_MIRROR_BASELINE` (ID の集合) に載せ、縮小だけを許す。

- baseline に無い ID が 3.2 に違反したら fail-close する (新規の二重定義)。
- baseline にある ID が 3.2 を満たすようになった、または mirror 行が消えたら、stale として fail-close し、baseline の縮小を要求する (`ORACLE_TEST_CITATION_BASELINE` と同じ ratchet)。
- baseline への ID の追加は、機構の退役 (A6) による削除が確定したものを除き、新規 PR で行わない。初期の 27 件は本書の実装 PR で入れる。

### 3.5 doctor への出し方

出力は `oracle-test-trace` の message の一部とし、finding は ID、L6 の site (path と行)、L7 の site (path と行)、違反の種別 (`mirror_text_diverges`) を持つ。check 名・scope・severity は変えない。

## 4. 不変条件

1. 検査は文字列の等価と集合の比較だけで決まる。LLM や類似度を使わない。
2. L7 の宣言 site の収集は 1 つの collector が持ち、L6 用に複製しない。
3. baseline は縮小だけで、集合比較を使う (件数一致の偽 Green を許さない)。
4. `docs/test-design` 内の一意性の検査 (`analyzeDeclarationUniqueness`) の結果は変わらない。

## 5. 単体契約 (unit contract)

### DbC

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `analyzeOracleLayerMirror` | L6 の mirror site と L7 の宣言 site と baseline | 3.2 に違反する baseline 外の ID を `mirror_text_diverges` で返す。stale baseline を返す | 純粋関数。I/O をしない |
| `collectOracleMirrorSites` | repoRoot | `docs/design` の表の先頭セルが oracle ID の行を、path・行番号・次のセルとともに返す | 本文の再引用と code block 内の行を返さない |
| `oracleTestTraceMessages` | 上記の結果 | 既存の message に mirror の finding を足す | check 名・severity を変えない |

### oracle (L7 pair で固定する。期待結果は L7 が正本。本書の 3.2 に従い対象の欄と同じ文字列だけを置く)

| ID | 検査 |
|---|---|
| CANDIDATE-U-ODUP-001 | 説明が L7 の対象と一致する mirror 行 |
| CANDIDATE-U-ODUP-002 | 参照形の mirror 行 |
| CANDIDATE-U-ODUP-003 | 二重定義の拒否 |
| CANDIDATE-U-ODUP-004 | baseline の縮小 |
| CANDIDATE-U-ODUP-005 | L7 に宣言が無い mirror 行 |
| CANDIDATE-U-ODUP-006 | 数えない行 |
| CANDIDATE-U-ODUP-007 | 対象が同じで追加セルに期待結果を持つ行の拒否 |
| CANDIDATE-U-ODUP-008 | 参照形で追加セルに期待結果を持つ行の拒否 |

## 6. 後続の slice (契約の骨子)

1. **件数宣言の照合**: 件数の宣言を `<!-- count:<name>=<N> -->` の marker にし、実在する ID 集合 (NFR-xx、sub-doc の一覧など) の個数と照合する。marker の無い数の言い換えは検査しない。2026-11-04 の食い違い 1〜3 の型である。
2. **code block と src の定数の照合**: 既存の `sub-doc-catalog-drift` (`src/lint/sub-doc-catalog-drift.ts`) の対象に、`VALID_SUB_DOCS` 以外の定数の写しを足す。新しい check は作らない。
3. **一致している重複の参照化**: U-RVREJ 10 と U-SCREEN 6 を §3.2 の形に直し、baseline から外す。fr-unit-coverage と function-spec の FR-L1 行 (約 37) は function-spec を正本にする。

## 7. 実装順序 (別 PR)

1. L7 oracle の Red (`CANDIDATE-U-ODUP-*` を引用する test)。
2. `src/lint/oracle-layer-mirror.ts` (新規。`oracle-test-trace.ts` は既に大きく、本検査は別 module に置く)、`oracle-test-trace.ts` からの呼び出し。
3. baseline の初期化 (27 件) と、本書の status を confirmed にする docs PR。
