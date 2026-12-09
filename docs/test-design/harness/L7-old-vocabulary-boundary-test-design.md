---
title: "L7 旧語の語彙と一致の境界のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/old-vocabulary-boundary.md
status: confirmed
updated: 2026-12-09
issue: 2419
---

# 旧語の語彙と一致の境界のテスト設計 (UTV4-AC-082 (a)、Issue #2419)

> pair-freeze 済み (PR #2438 の review r2 PASS、2026-12-09、Issue #2419)。対の L6 と組で凍結した。

対になる設計文書は `docs/design/harness/L6-function-design/old-vocabulary-boundary.md` (§2 語彙と一致の境界、§4 関数契約)。`docs/test-design/harness/L7-target-placement-registry-test-design.md` の §6 にあった oracle (CANDIDATE-U-TPREG-015〜018) を、行数の上限 (400 行) のために本書へ移し、019・020 を足した。oracle の刺激と期待結果は凍結の対象だが、実装済み・Green・confirmed oracle とは扱わない。`CANDIDATE-U-TPREG-*` の番号は、Red の PR の最初の commit で `U-TPREG-*` に昇格し、番号は昇格の前後で変えない。

## 1. AC-082 (a) の旧語の検査

`findOldLayerVocabulary` (L6 `old-vocabulary-boundary.md` §2・§4)。fixture の registry は、base `c3bcc82b9` の `docs/process/vmodel-layer-registry.yaml` と同じ値を test 側で組み立てる (実 file を読まない)。`files` の path は切り替えの後の形 (`dev/...`・`product/...`) で与える。期待値の語彙は L6 §2 の表 A と表 B から test 側で書き写し、実装の定数から作らない。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-TPREG-015 (語彙の値と整合) | (i) 実装の定数 `V31_LAYER_TERMS` と `V4_LAYER_ALIASES`。(ii) fixture の registry から導いた OLD(n) と STANDALONE。(iii) 表 B の英語の slug と、実 repo の `TARGET_PLACEMENT_ROWS` の TPR-030〜038 の `target` の dir 名 `L<m>-<slug>/`。(iv) registry に辺 L13 → L14 (`L14` の `v31_layers` に `L13` を足す) を足す。(v) 表 A の L12 の組の語に `受入` を足した定数で呼ぶ。(vi) 表 A の L8 の組の語を空にした定数で呼ぶ。(vii) 単独の語に `UX` を足した定数で呼ぶ。(viii) registry の L9 の `name` を `結合試験` に変える | (i) L6 §2 の表 A・表 B と deep equal。(ii) OLD(L8) は `結合テスト`・`結合`・`integration` を含み `as-built` を含まない。OLD(L11) は `受入`・`UAT` を含む。OLD(L12) は `デプロイ`・`deploy` だけで `受入` を含まない。OLD(L7) は `実装`・`implementation` だけ。(iii) slug が一致する。(iv)〜(viii) はいずれも `ok: false`、`code = vocabulary_invalid`、`violations` を返さない |
| CANDIDATE-U-TPREG-016 (当たる例) | `dev/docs/x.md` の別々の行に、L6 §2.3 の「当たる例」をすべて 1 行ずつ置く。加えて `L8 の結合`、`L8（結合）`、`integration L8`、`L10: UX`、`l10 UX 磨き` (小文字の token で、単独の語 `UX 磨き` に当たる) | 各行で違反がちょうど 1 件。番号のある行は種別 `paired` で、報告の番号と語 (最も長い語) が期待どおり (例: `L10 UX 磨き` は `L10`・`UX 磨き`、`L8-integration-test-design.md` は `L8`・`integration`、`L9 総合テスト` は `paired` の 1 件で `standalone` に数えない)。番号の無い行と `l10 UX 磨き` は種別 `standalone`。行と列が刺激の位置と一致する |
| CANDIDATE-U-TPREG-017 (当たってはならない例) | `dev/docs/y.md` の別々の行に、L6 §2.3 の「当たってはならない例」をすべて 1 行ずつ置く。加えて `L1-integration`、`L120 結合`、`L8/L9 結合テスト`、`L12 デプロイ後検証`、`L8 integrations`、`L10 uxbridge`、`L8    結合テスト` (区切りが半角空白 4 文字) を置く。対照として別の `dev/docs/y2.md` に `L8   結合テスト` (区切りが半角空白 3 文字) を置く | 違反は `L12 デプロイ後検証` の 1 件 (`L12`・`デプロイ`、v4 の L12 に「デプロイ」の語は無い) だけ。他の行は 0 件 (`L8/L9 結合テスト` の `L8` は `L9` が間に入るので組にならず、`L9 結合テスト` は NEW(L9))。`L8 integrations`・`L10 uxbridge` は英語の語境界で 0 件 (英語を単なる前方一致にする変異を殺す)、`L8    結合テスト` は区切りが 3 文字を超えて 0 件 (区切りを無制限にする変異を殺す)。対照の `y2.md` は `paired` の違反がちょうど 1 件 (`L8`・`結合テスト`。3 文字の境界を含む) |
| CANDIDATE-U-TPREG-018 (範囲・許容・単位・報告) | (i) `dev/docs/a.md` に `v3.1 の L8 結合テスト` と `V3.1: L10 UX 磨き`。(ii) `dev/docs/a.md` に `旧 L8 結合テスト`。(iii) `allowedFiles` に入れた `dev/docs/b.md` に `L9 総合テスト` が 2 行。(iv) `dev/docs/c.md` に表の行 `| L8 結合テスト | L9 結合テスト |` と `| L8 | 結合テスト |`。(v) `src/x.ts` (経過措置の行 `src/`) に `L8 結合` が 2 行、`dev/docs/archive/plans/p.md` と `docs/governance/candidates/v4-roadmap/migration/t.json` と経過措置の行 `docs/design/harness/L10-ux/` の下の file に `L8 結合`。(vi) 同じ `files` を逆の順で 2 回 | (i) 違反 0、許容の `v3.1` の件数 2。(ii) 違反 1 (`旧` は許容の印にならない)。(iii) 違反 0、許容の `allowedFiles` の件数 2。(iv) 違反は 1 件目の行の最初のセルの 1 件だけで、2 件目の行は 0 件。(v) 違反 0、`srcCount = 2`。archive・移動表の置き場・`src/` 以外の経過措置の行の下は報告のどこにも数えない。(vi) 結果が deep equal で、`violations` が path のバイト列・行・列の昇順 |
| CANDIDATE-U-TPREG-019 (記録の dir は範囲の外) | (i) `dev/docs/d.md` に `L8 結合` が 1 行。`.ut-tdd/audit/a.md` に `L8 結合` が 2 行。`.ut-tdd/evidence/e.md` に `L9 総合テスト` が 1 行。(ii) `.ut-tdd/audit/` と `.ut-tdd/evidence/` の下の file だけを与える。(iii) `.ut-tdd/state/s.md` (audit・evidence の外) に `L8 結合` が 1 行 | (i) `violations` は `dev/docs/d.md` の 1 件だけ。`recordCount = 3`。`srcCount` は 0 (`recordCount` は `srcCount` に混ざらない)。(ii) `violations` は 0 件で `recordCount` は件数どおり。(iii) `.ut-tdd/state/` は記録の dir ではないので、範囲の中にあれば違反 1 件に数える (`.ut-tdd/` の全体を除外する変異を殺す)。`.ut-tdd/audit/` と `.ut-tdd/evidence/` の下の違反は `violations` に 1 件も入らない |
| CANDIDATE-U-TPREG-020 (許容 file と経過措置の行の重なり) | (i) `allowedFiles` に `dev/docs/x/allowed.md` を入れ、経過措置の行の `path` が `dev/docs/x/` で、その file に `L9 総合テスト` が 2 行。(ii) 経過措置の行と重ならない許容 file `dev/docs/z.md` に `L9 総合テスト` が 2 行 (対照)。(iii) (i) を 2 回、`files` の並びを逆にして | (i) `ok: true`。違反 0 件。許容 file の件数に入らない (許容の `allowedFiles` の件数は (i) のぶんが 0)。`overlaps` に `dev/docs/x/allowed.md` が 1 件だけ入る (1 行の報告)。失敗にしない。(ii) 許容の `allowedFiles` の件数 2、`overlaps` は空。(iii) 結果が deep equal で `overlaps` の並びが path のバイト列の昇順 |
