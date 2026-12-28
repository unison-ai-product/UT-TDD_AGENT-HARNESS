---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_design_protection_restructure_move
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2344
---

> **L6 contract marker**: `buildTrustedRestructureExpectedTree(input) => TrustedExpectedTreeBuild` は unit-test-granularity contract である。DbC pre/post/invariant は §9 にまとめる。oracle は `dev/docs/test-design/harness/L7-unit/L7-design-protection-diff-gate-test-design.md` §6 が固定する。

# 一括移動の期待 tree の生成と pin — 関数設計 (Issue #2344)

状態: 草案 (pair-freeze 前)。非著者 family の review を経て、対の L7 と組で `main` に merge された時点で凍結する。

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-12-07〜2026-12-10 | 再編移動 PR の分類 (`restructure-move`) と、期待 tree の生成を定めた | 工程 ④-1 の一括移動 (#2344、#2868) |
| 2026-12-25 | 設計書保護 gate の分類を廃止し、本書は期待 tree の生成と pin の契約だけを残した。§2・§5〜§7 は欠番とする | 一括移動 (#2975) が合流した。#2344 の条件 6 は、この分類を一回限りとし、切り替えの後に削除する |

## 1. 範囲

設計書保護 gate は、実装 PR の保護対象の変更を再編移動として通すことをしない (`design-protection-diff-gate.md` §3・§4)。第 3 の分類 `restructure-move`、その理由 code のうち内容の検査のもの、手編集の適用、main の先行の検査は廃止した。廃止前の本文は git の履歴で読む。

本書に残すのは、tree hash の照合 (`restructure-tree-hash-verification.md`) が使う **期待 tree の生成** である。信頼済みの commit `B` に固定した移動表・pin・変換器から、期待 tree `TE` を 1 つ作る。次の一括移動 (#2420 の `src/` の移動など) で、同じ生成を使える状態を保つ。他の文書が「gate の期待 tree」「gate の port」「gate が公開する入口」と呼ぶものは、本書の生成の入口と system の codemod port を指す。

次の一括移動で、移動と同じ PR に保護対象の変更が必要な場合は、設計書保護 gate が BLOCK にする。通し方は本書に無く、そのときの Issue で決める。

| 事項 | 正本 |
|---|---|
| 設計書保護 gate の分類と拒否 | `design-protection-diff-gate.md` |
| 移動表の形式・検証の規則 1〜7・凍結・digest の定義 | `dev/docs/design/harness/L4-basic-design/repository-placement.md` §4.1 (以下 RP §4.1) |
| codemod の入力・書き換え・有効 tree を渡せる主体 | `restructure-codemod.md` (以下 codemod 契約) |
| 期待 tree と実際の tree の比較 | `restructure-tree-hash-verification.md` |
| 期待 tree の生成、pin、記帳の path、手編集の一覧の形式 | 本書 |

## 3. 入力と base への固定

生成の入口は `B` (40 桁の commit SHA) と pin を受け取り、次の tree だけを読む。

| 記号 | tree | 読み方 |
|---|---|---|
| `T0` | 移動表の `base_commit` の tree | `git ls-tree -r -z --full-tree <base_commit>` |
| `TB` | `B` の tree | 同上 |
| `T0'` (有効 tree) | 凍結された論理 base `T0` の tree に、§4 の記帳の path だけ `TB` の blob を重ねた tree。重ねてよいのは §4 の条件を満たす置き換えだけ。論理 base は `T0` のままで、`T0'` は commit ではない | `T0` の entry を、記帳の path について `TB` の entry (同じ mode の blob) に差し替えて作る。一時の object dir に書く (§9) |
| `TE` | 期待 tree。codemod を、移動表の `base_commit` (= `T0`) を論理 base として、`T0'` の blob を内部入力として渡して実行した結果。codemod の commit は `B` (codemod 契約 §2 の 3 つの入力は変わらない) | codemod の報告の tree の oid を、同上の形で読む |

- **検証器と入力は `B` に固定する**: codemod の実装、移動表、codemod 契約 §6 の解決表、§4 の手編集の一覧は、すべて `B` の tree から読む。
- 移動表の `base_commit` は `B` と一致しえない (表を含む commit の SHA を表の中に書けない)。そのため `TE` は `T0` から作る。§4 の記帳の path は `T0` の後に必ず変わるので、`T0'` で `TB` の blob に重ねる。
- **論理 base は `T0` のまま**: codemod は移動表の `base_commit` の一致、実際の commit であること、`origin/main` の祖先であること、解決表の `move_table_sha256` の一致を、`base_commit` (= `T0`) について従来どおり検査する (codemod 契約 §2・§6)。`T0'` の tree の oid をこれらの検査に渡さない。`restructure-input-missing` の検査も実際の `T0` について行う。
- **有効 tree は内部入力** (codemod 契約 `restructure-codemod.md` §2.1 と対): 生成の入口は、信頼済みの `B` から作った `T0'` を、codemod の 3 つの入力とは別の内部入力として渡す。codemod は、母集合の列挙・参照の走査・書き換え・解決表の entry の `blob` の照合を、記帳の path については `T0'` の blob に結び付けて行い、それ以外の path は `base_commit` の blob を読む。したがって参照の位置 (`offset`) と解決表の照合は有効 tree の blob の bytes に対して決まり、`T0` のままでは見えない重ね合わせの差を取りこぼさない。この内部入力を渡せる主体は codemod 契約 §2.1 が定め、人が使う codemod の入口は受け付けない (同 §13)。**検査の分担**: 生成の入口は、有効 tree が `T0` と違ってよい path を §4 の記帳の path に限ることを、codemod を起動する前に検査する (違えば `restructure-bookkeeping-invalid`)。codemod は、有効 tree が tree の object で、path の集合と mode が `T0` と一致することだけを検査する (違えば `input_missing`)。生成の入口は、codemod の報告の `effective_tree` が自分の作った tree の oid と一致し、`base_commit` が `T0` であることを事後条件にする (違えば `restructure-codemod-failed`)。
- **循環の拒否**: 解決表の digest は pin の `resolutionsSha256` と RP の行に記帳され、その記帳の path は有効 tree の blob に含まれる。選んだ解決表に、記帳の path を `file` とする entry がある、または codemod が止めた出現 (手解決の候補) が記帳の path にあるときは、解決表の digest と blob の oid が互いに依存して循環しうるので、`restructure-bookkeeping-invalid` とする (§8)。記帳の path は手解決の対象にしない。
- 移動表は `B` の tree の pin の path から blob として読み、その bytes の sha256 (RP §4.1 の digest と同じ定義) が pin と一致することを、codemod を起動する前に確かめる。

## 4. 固定値 (pin) と手編集の一覧

**pin**。`src/github/design-protection.ts` に、export 定数 `RESTRUCTURE_MOVE_PIN: RestructureMovePin | null` を 1 つ置く。型は `design-protection-restructure-inputs.ts` が持つ。設計書保護 gate の判定は、この定数を読まない。読むのは tree hash の照合の adapter (`restructure-tree-hash-adapter.ts`) だけで、値が `null` のときは入力の欠落として失敗する。

```ts
interface RestructureMovePin {
  moveTablePath: string; // B の tree での移動表の path (RP §4.1 の置き場)
  moveTableSha256: string; // RP §4.1「凍結した表の一覧」の digest (小文字 16 進 64 桁)
  handEditsPath: string; // B の tree での手編集の一覧の path
  handEditsSha256: string; // 手編集の一覧の git blob の sha256
  codemodEntryPath: string; // B の tree での codemod の入口 (codemod 契約 §13 の dev/scripts/ の script)
  resolutionsSha256: string | null; // codemod 契約 §6 の解決表の sha256。解決表が空なら null
}
```

- 解決表は codemod の commit (= `B`) の tree から codemod 自身が選ぶ (codemod 契約 §6)。生成の入口は、codemod の報告が記録する解決表の sha256 が `resolutionsSha256` と一致することを確かめる。違えば `restructure-digest-mismatch` とする。
- 定数は `null` とする。次の一括移動で期待 tree を作るときだけ、下の一覧の 1 行と全 field が一致する値にする。テスト (CANDIDATE-U-DPROT-041) が本書の一覧を読み、定数と照合する。一覧が読めない、または 2 行以上あれば失敗する。
- 下の 1 行は、合流済みの移動 PR #2975 で使った値の記録である。定数を `null` にする実装 PR が merge された後、別の文書 PR で行を消して 0 行にする (定数に値がある間に行を消すと 041 が失敗する)。

許可した pin の一覧 (1 行):

| moveTablePath | moveTableSha256 | handEditsPath | handEditsSha256 | codemodEntryPath | resolutionsSha256 | 用途 |
|---|---|---|---|---|---|---|
| docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r5.json | da47a5bf04338880ffa4613ddbfc9d3954277e6be954b835368aa9bd2770d19c | docs/governance/candidates/v4-roadmap/migration/issue2868-move-hand-edits-production-r5.json | 99d7a7c02741bb9d071805568c04fe604eba3654ccc7ed612f4b962862cb3829 | dev/scripts/codemod-restructure-internal.mjs | eed10d06c7a0ffaab71cb6094a5a55c9bd660c3015457a3ad62d94565eff5672 | 移動 PR #2975 (Issue #2868) |

**記帳の path** (閉じた一覧)。次の 3 path だけを記帳の path と呼ぶ。足すときは本書を改訂する。一覧の実装は論理 root の名前 (`BOOKKEEPING_PATHS`) で持ち、移動前の配置の `T0` を対象にする。移動後の配置の `T0` で使うときは、この一覧の改訂が要る。

- `dev/docs/design/harness/L4-basic-design/repository-placement.md` (RP §4.1 の凍結した表の一覧に digest の行を足す)
- `dev/docs/design/harness/L6-function-design/design-protection-restructure-move.md` (本書。許可した pin の一覧に行を足す)
- `src/github/design-protection.ts` (`RESTRUCTURE_MOVE_PIN` の定数を設定する)

記帳の path は次のとおり扱う。

- **重ね合わせ (overlay)**: 期待 tree の対象 `T0'` (§3) は、`T0` の記帳の path の blob を `TB` の blob に差し替えて作る。差し替えてよいのは、その path が `T0` と `TB` の両方にあり、mode が同じで、通常の blob である場合だけである。どちらかに無い (追加・削除)、mode が違う、blob でない (rename を含む) ときは `restructure-bookkeeping-invalid` とし、codemod を起動しない。
- **移動元の記帳の path**: 記帳の path が移動表の移動元 (`move(p) ≠ p`) のときは、移動前の path `p` に重ねてから codemod を適用する。移動後の path には重ねない。
- **三者の一致**: 次の 3 つのどの組も一致しなければならない。(1) `B` の tree の `src/github/design-protection.ts` の blob にある `RESTRUCTURE_MOVE_PIN` の `moveTableSha256`。blob は実行も import もせず、宣言を一意のリテラルとして読む (`RESTRUCTURE_MOVE_PIN` の宣言が 1 つで、値が `null` でなく、`moveTableSha256` の 64 桁 16 進の文字列リテラルが 1 つ)。(2) `B` の tree の移動表の blob の sha256 (RP §4.1 の digest の定義)。(3) `B` の tree の RP §4.1「凍結した表の一覧」の現行の行の digest。現行の行は、「版 (表の file)」が pin の `moveTablePath` と等しく、`base_commit` が移動表の `base_commit` と等しく、superseded と書かれていない行で、ちょうど 1 行に定まらなければならない。残置された旧い行 (別の file、別の `base_commit`、superseded) は選ばれず、あっても止めない。1 組でも違えば `restructure-digest-mismatch` (detail に違う組を含める)。定数の宣言が読めない・複数ある・値が `null`、対応する現行の行が無い (欠落)・2 行以上ある (重複) ときも同じ code とする。実 repo の定数は凍結の前は `null`、行は凍結の後に現れうるので、契約は「実文書は常に 0 行で定数は `null`」を前提にしない (CANDIDATE-U-DPROT-066)。
- **差分の中身は縛らない**: 3 path の `T0` から `TB` への差分の中身は別に縛らない。`main` の設計保護と review を通った内容で、信頼の根は `B` にある。

**手編集の一覧**。codemod の出力と違う内容を手で入れる file の、file 単位の閉じた一覧である。置き場は移動表と同じ (RP §4.1)、名前は `issue<番号>-move-hand-edits-<用途>.json`、凍結の規則は移動表と同じとする。pin がその digest を固定し、生成の入口は形式を検査する。一覧を tree に適用はしない。

```json
{
  "schema_version": 1,
  "move_table_sha256": "<移動表の sha256>",
  "files": [{ "path": "<H の tree での path>", "reason": "<手で直す理由>" }]
}
```

- 形式の不正 (`restructure-hand-edits-invalid`): JSON として読めない、`schema_version` が 1 でない、`move_table_sha256` が pin と違う、`files` の要素に `path` か `reason` が無いか空、`path` が本体 §2 の path の検査に外れる、`path` の bytes の昇順でない、重複する、`path` が head 側の保護の範囲 `R_head` (§5) に入る、`path` が gate の module である。

- 形式の不正 (`restructure-hand-edits-invalid`): JSON として読めない、`schema_version` が 1 でない、`move_table_sha256` が pin と違う、`files` の要素に `path` か `reason` が無いか空、`path` が本体 §2 の path の検査に外れる、`path` の bytes の昇順でない、重複する。

## 8. 理由 code (閉じた一覧)

理由が 1 つでもあれば失敗とし、期待 tree を返さない。足すときは本書を改訂する。

| 理由 code | 条件 |
|---|---|
| `restructure-input-missing` | `B` が 40 桁の commit でない、pin の path か digest の形が不正、移動表の `base_commit` が object database に無い、commit でない、`B` の祖先でない |
| `restructure-table-missing` | `B` の tree の `moveTablePath` に blob が無い |
| `restructure-digest-mismatch` | 移動表か手編集の一覧の sha256 が pin と違う、codemod の報告の解決表の sha256 が pin の `resolutionsSha256` と違う、または §4 の三者のどれかの組が一致しない (どれかを detail に含める) |
| `restructure-hand-edits-missing` | `B` の tree の `handEditsPath` に blob が無い |
| `restructure-hand-edits-invalid` | §4 の形式の不正 |
| `restructure-bookkeeping-invalid` | §4 の重ね合わせの条件に外れる、または解決表の entry か手解決の候補が記帳の path にある (§3 の循環の拒否) |
| `restructure-codemod-failed` | codemod の port が失敗を返す、または報告が §3 の事後条件に外れる、報告が読めない、報告の tree の oid が無い。codemod の止める理由を detail に含める |

## 9. 関数契約 (DbC)

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| 期待 tree の生成の入口 | `buildTrustedRestructureExpectedTree(input: { git, trustedBase, pin, codemod? }) => TrustedExpectedTreeBuild` | `trustedBase` は呼出元が信頼済みと確定した main の commit の 40 桁 SHA (信頼根の確定は tree hash 照合の契約 §4.1) | 成功なら `{ ok: true, trustedBase, t0Commit, effectiveTreeOid, overlaidPaths, treeOid, report, treeEntries, effectiveTreeEntries }`、失敗なら `{ ok: false, reasons }` (§8) | 読むのは `T0`・`TB` の tree と `B` の tree の blob だけ。label・環境変数・marker・CLI option を読まない | U-DPROT-038、040、CANDIDATE-U-DPROT-054、056〜059、086〜088 |
| codemod の port | `RestructureCodemodPort.buildExpectedTree(request: { codemodCommit, codemodEntryPath, moveTablePath, moveTableSha256, effectiveTree }) => ExpectedTreeResult` | `codemodCommit` は `B`。移動表の digest は §3 で確認済み。`effectiveTree` は記帳の path の `TB` の entry | 成功なら `{ ok: true, treeOid, report }`、失敗なら `{ ok: false, exitCode, stopReasons }`。commit の oid は使わない | codemod の実装は `B` の tree を repository の外の一時 dir に展開したものから実行する。repository の ref・index・working tree・object database を変えない。一時 dir は終了時に消す | CANDIDATE-U-DPROT-054、CANDIDATE-U-RCODEMOD-091 |
| pin の照合 | `allowedRestructurePins(l6Text: string) => RestructureMovePin[] \| null` | 本書の「許可した pin の一覧」の表 | 表が読めれば行の一覧 (0 行を含む) を、読めなければ `null` を返す | 純粋関数 | CANDIDATE-U-DPROT-041 |

## 10. 既知の制約

- 生成の入口は `TE` を作るだけで、実際の head との一致は tree hash の照合が確かめる。照合は gate ではなく、一括移動の受入で実行する。
- 移動表が、自分の置き場 (`moveTablePath`) や手編集の一覧の置き場を移動する場合、codemod が pin の path の文字列を書き換え、`B` の tree で見つからず `restructure-table-missing` で止まる。そのような表は対象にしない。

## 11. 根拠

- Issue #2344 (条件 1〜10 と受入条件)、#2868 (一括移動)、#913 (完了条件 2)。
- RP §4.1 の凍結の規則と digest の定義、codemod 契約 §2・§8・§13、tree hash の比較の手順。
