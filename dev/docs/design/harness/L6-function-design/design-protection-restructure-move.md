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

> **L6 contract marker**: `evaluateRestructureMove(input: RestructureMoveInput) => RestructureMoveVerdict` は unit-test-granularity contract である。DbC pre/post/invariant は §9 にまとめる。oracle の索引は共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` (§設計書保護 diff gate) に置き、詳細 (U-DPROT-033〜040・CANDIDATE-U-DPROT-041・U-DPROT-042〜050、CANDIDATE-U-DPROT-054・CANDIDATE-U-DPROT-055〜060、CANDIDATE-U-DPROT-062〜066、CANDIDATE-U-DPROT-077〜085) は本体と同じ専用の `dev/docs/test-design/harness/L7-unit/L7-design-protection-diff-gate-test-design.md` §6 が固定する。U-DPROT-061 は #2494 の gate-module scope 追加後に昇格する。

# 設計書保護 gate の再編移動 PR の分類 — 関数設計 (Issue #2344)

状態: 草案 (pair-freeze 前)。本書は `design-protection-diff-gate.md` (以下「本体」) の §4「例外経路は作らない」と、その根拠である issue #898 の PO 決定 (案 D、2026-10-08。PO 決定 comment 6052938069) を改訂する。gate を緩める変更で、#898 の改訂は PO が了承済みである (#2344 に記録)。非著者 family の review を経て凍結する。凍結は、本書と本体の改訂と対の L7 が組で `main` に merge された時点で成立する。本書の関数名・型名・定数名・理由 code は契約候補で、実装済みの API ではない。実装は Red → Green で別の PR が行う (#2344 の受入条件 2)。

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-12-07 | 初版 (草案) | #2323 のリハーサルで、移動 PR 相当の差分 (層番号の振り直しによる rename、confirmed の設計文書の本文変更、`src/` の変更) が本体の gate で必ず BLOCK になると観測した (`protected-modified`、`protected-renamed`)。移動 PR は src の import が path を参照するので設計と code を同時に動かす必要があり、本体 §4 のままでは工程 ④-1 に進めない。advisor (`claude-fable-5-2`) の判断「B を条件付きで採る」(#2344 の条件 1〜10) を関数契約に落とす。本体の文書は doc-split の baseline (268 行・責務 17) を超えて伸ばせないので、本書に分けた |
| 2026-12-09 | 記帳の path の閉じた一覧を足し、期待 tree の対象を「`T0` に記帳の path だけ `TB` の blob を重ねた tree」に改訂 (§3・§4・§7・§8・§9)。confirmed の本書への in-place の改訂で、本書の `status` は confirmed のまま | 契約が循環していた (Codex lane の指摘、#1078 の stage4-2344-table-freeze-order)。移動表は `base_commit` (`T0`) の SHA を持つので、凍結の PR (RP §4.1 の digest の行)、pin の行の契約 PR (本書 §4)、定数の実装 PR (`src/github/design-protection.ts`) は必ず `T0` より後になる。前の 2 つは保護の範囲、3 つ目は gate の module なので §7 の `T0` = `TB` を満たせず、切り替えの PR は必ず `restructure-base-advanced` になり、誰も通れなかった。advisor (`claude-fable-5-2`、decision=design、2026-12-09) の判断で案 X を採る (#2344 の comment 7545307092)。案 Y (記帳を保護の外へ移す) は pin が人の書き換えられる入口になるので、案 Z (codemod の対象を `TB` にする) は §7 の凍結の意味が変わるので採らない。人が開けられる入口は増えない (path 固定の閉じた一覧、入力は `B` だけ)。gate の module の一覧に `design-protection-restructure-move.ts` と `design-protection-restructure-codemod.ts` を足す (Codex lane の依頼、#1078) |
| 2026-12-09 | 「有効にする順序」の (5) を改訂し、凍結の PR (移動表と RP の digest の行) と pin の行の契約 PR を 1 本の文書 PR にまとめてよいとした。(b) 凍結の後・pin の行の前を、必須の工程から省略してよい中間の状態に改めた。定数の実装 PR は後の別 PR のまま (§3・§4・§7・§8 と照合の規則は変えない) | 3 本の PR を直列に進めると review と CI の周回が 1 つ余る (#2196 の工程 ④、#2344)。実装の lane (Codex) が、表が先行する `T0` の SHA に束縛され、RP の行と pin の行が同じ表の path と digest を参照し、定数の PR が後なら、文書を同時に入れても §3・§7 の重ね合わせや循環の条件に抵触しないと判断した。fail-close の性質は変わらない: 一覧 0 行からの定数の変更は照合に失敗し、定数が有効になる入口は (c) から (d) だけである。対の L7 (CANDIDATE-U-DPROT-066) を同時に改訂する |
| 2026-12-10 | gate の module の閉じた一覧に `src/github/design-protection-restructure-expected-tree.ts` を加える | この module は `B` に固定した入力から期待 tree `TE` を作る。head 側の変更で gate 自身の期待値を変えられないよう、他の gate module と同じく手編集を禁じ、§6 で `TH` と `TE` の完全一致を求める (#1078 comment 7573111811)。対の L7 CANDIDATE-U-DPROT-061 にも追加する |
| 2026-12-23 | 移動後の配置で、許可した pin の一覧の行と定数を照合する方法を追加 (§4・§9) | Issue #2868。codemod は定数の `codemodEntryPath` を保持し (codemod 契約 §5)、本書の行は通常の参照として移動先の名前へ書き換える。そのため移動 PR の head と merge の後の `main` では 2 つが必ず食い違い、照合のテストが落ちる。codemod の出力と gate の評価は変えず、照合の側だけを定める |

## 1. 範囲と所有境界

本書は、本体の 2 分類 (実装 PR / 非実装 PR) に、第 3 の分類「再編移動 PR」(`restructure-move`) を足す。再編移動 PR は例外ではなく、(base tree, head tree) と、base 側に固定した入力だけで決まる分類である。人が開けられる入口 (PR label、環境変数、marker、CLI option) は足さない (本体 §8 の「override の入口を持たない」を保つ)。§4 の記帳の path は、この分類が `T0` の後に必ず動く 3 つの file を扱うための path 固定の閉じた一覧で、人が開ける入口ではない。

所有の分担は次のとおりとする。本書は他の文書の規則を変えず、繰り返さない。

| 事項 | 正本 |
|---|---|
| 本体の分類・拒否・出力・CI 接続 | `design-protection-diff-gate.md` |
| 移動表の形式・検証の規則 1〜7・凍結・digest の定義・「切り替えの commit の列」 | `dev/docs/design/harness/L4-basic-design/repository-placement.md` §4.1 (以下 RP §4.1) |
| codemod の入力・走査・書き換え・止める理由・終了コード・exact head の作り方 | `restructure-codemod.md` (以下 codemod 契約) |
| 期待 tree の再生成と tree hash の比較 (リハーサルの記録) | `restructure-tree-hash-verification.md` (PR #2322、Issue #2238) |
| 再編移動 PR の判定条件、固定値 (pin)、手編集の一覧、理由 code | 本書 |

対象外: 分類対象 (判定 path) の拡張 (issue #973)。本書は判定 path も保護 path も足さない。`.claude/hooks/`、`.claude/settings.json`、`.codex/`、`.github/workflows/` だけの変更は、本体 §3 のとおり非実装 PR のままで、再編移動 PR の評価にも進まない。

## 2. 評価に進む条件 (発火)

`checkDesignProtection` は、次の 3 つがすべて成り立つときだけ再編移動 PR の評価 (`evaluateRestructureMove`) に進む。どれか 1 つでも成り立たなければ、本体の結果をそのまま返し、codemod を起動しない。

1. 本体 §3 の分類が `implementation` である。非実装 PR は評価しない (本体どおり PASS)。
2. 本体 §4 の拒否規則で違反が 1 件以上ある。違反 0 件の実装 PR は本体どおり PASS であり、評価しない。
3. 固定値 `RESTRUCTURE_MOVE_PIN` (§4) が `null` でない。

評価の結果は次のどちらかである。中間の結果は無い。

- **すべての条件 (§5〜§7) を満たす**: 分類 `restructure-move`、`ok=true`、`violations=[]`。本体の違反は、再編移動 PR として説明し切れたので返さない。結果の `restructure` に、使った入力の識別子 (§9 の post) を記録する。
- **1 つでも満たさない、または評価が失敗する**: 分類 `implementation`、`ok=false`。本体の違反を全件そのまま返し、加えて `restructure.reasons` に §8 の理由 code を返す。評価の失敗 (codemod の失敗、表の欠落、digest の不一致を含む) を PASS に倒さない (fail-close)。

`classifyPullRequestChanges` の戻り値は本体どおり 2 値のままとする。`restructure-move` は `checkDesignProtection` の結果の分類にだけ現れる。`merge-gate-refactor-stage.md` など `classifyPullRequestChanges` を直接使う消費者の挙動は変わらない。

## 3. 入力と base への固定

比較の相手は本体 §7 と同じく、CI の merge commit `H` (`github.sha`) とその第 1 親である。本書では、評価の base `B` を入力の `baseRef` (CLI の `--base`) を解決した commit と定義し、gate が `headRef` から第 1 親を自分で求めることはしない。CI は本体 §7 のとおり `--base "${{ github.sha }}^1"` を渡すので、CI では `B = H^1` になる。手元で `--head` に merge commit でない commit を渡しても、PR の作者の commit が base として読まれることはない。再編移動 PR の評価は、次の 4 つの tree だけを読む。

| 記号 | tree | 読み方 |
|---|---|---|
| `T0` | 移動表の `base_commit` の tree | `git ls-tree -r -z --full-tree <base_commit>` |
| `TB` | `B` の tree | 同上 |
| `TH` | `H` の tree | 同上 |
| `T0'` (有効 tree) | 凍結された論理 base `T0` の tree に、§4 の記帳の path だけ `TB` の blob を重ねた tree。重ねてよいのは §4 の条件を満たす置き換えだけ。論理 base は `T0` のままで、`T0'` は commit ではない | `T0` の entry を、記帳の path について `TB` の entry (同じ mode の blob) に差し替えて作る。一時の object dir に書く (§9) |
| `TE` | 期待 tree。codemod を、移動表の `base_commit` (= `T0`) を論理 base として、`T0'` の blob を内部入力として渡して実行した結果。codemod の commit は `B` (codemod 契約 §2 の 3 つの入力は変わらない) | codemod の報告の tree の oid を、同上の形で読む |

- 各 tree は path → (mode, object の oid) の写像として扱う。比較は path の bytes の完全一致で、大文字と小文字を区別する。`git diff` の rename 検出 (`--find-renames`) も変更種別 (R / M / D) も使わない。大量の移動では類似度 50% の検出が打ち切られうるためである (#2344 の条件 3)。
- **検証器と入力は `B` に固定する**: codemod の実装、移動表、codemod 契約 §6 の解決表、§4 の手編集の一覧は、すべて `B` の tree から読む。`H` 側の同じ file は読まない。`H` 側でそれらを変えた差分は、§6 の検査で BLOCK になる (codemod の入口は gate の module なので `restructure-gate-modified`、それ以外は `restructure-outside-mismatch`)。
- 移動表の `base_commit` は `B` と一致しえない (表を含む commit の SHA を表の中に書けない)。そのため `TE` は `T0` から作り、`T0` と `TB` の差 (main の先行) は §7 で扱う。ただし §4 の記帳の path は、移動表の凍結・pin の行・定数の設定のために `T0` の後に必ず変わるので、`T0'` で `TB` の blob に重ねる。重ねる元は `B` の tree だけで、`H` 側は読まない。入力 (codemod・移動表・解決表・手編集の一覧) を `B` から読む規則は変わらない。
- **論理 base は `T0` のまま**: codemod は移動表の `base_commit` の一致、実際の commit であること、`origin/main` の祖先であること、解決表の `move_table_sha256` の一致を、`base_commit` (= `T0`) について従来どおり検査する (codemod 契約 §2・§6)。`T0'` の tree の oid をこれらの検査に渡さない。`restructure-input-missing` の検査も実際の `T0` について行う。
- **有効 tree は内部入力** (codemod 契約 `restructure-codemod.md` §2.1 と対): gate は、信頼済みの `B` から作った `T0'` を、codemod の 3 つの入力とは別の内部入力として渡す。codemod は、母集合の列挙・参照の走査・書き換え・解決表の entry の `blob` の照合を、記帳の path については `T0'` の blob に結び付けて行い、それ以外の path は `base_commit` の blob を読む。したがって参照の位置 (`offset`) と解決表の照合は有効 tree の blob の bytes に対して決まり、`T0` のままでは見えない重ね合わせの差を取りこぼさない。この内部入力は gate の port だけが渡せるもので、人が使う codemod の入口は受け付けない (codemod 契約 §2.1・§13)。**検査の分担**: gate は、有効 tree が `T0` と違ってよい path を §4 の記帳の path に限ることを、codemod を起動する前に検査する (違えば `restructure-bookkeeping-invalid`)。codemod は、有効 tree が tree の object で、path の集合と mode が `T0` と一致することだけを検査する (違えば `input_missing`)。gate は、codemod の報告の `effective_tree` が自分の作った tree の oid と一致し、`base_commit` が `T0` であることを事後条件にする (違えば `restructure-codemod-failed`)。
- **循環の拒否**: 解決表の digest は pin の `resolutionsSha256` と RP の行に記帳され、その記帳の path は有効 tree の blob に含まれる。選んだ解決表に、記帳の path を `file` とする entry がある、または codemod が止めた出現 (手解決の候補) が記帳の path にあるときは、解決表の digest と blob の oid が互いに依存して循環しうるので、`restructure-bookkeeping-invalid` とする (§8)。記帳の path は手解決の対象にしない。
- 移動表は `B` の tree の pin の path から blob として読み (`git cat-file blob B:<path>`)、その bytes の sha256 (RP §4.1 の digest と同じ定義) が pin と一致することを、codemod を起動する前に確かめる。

## 4. 固定値 (pin) と手編集の一覧

**pin**。`src/github/design-protection.ts` に、export 定数 `RESTRUCTURE_MOVE_PIN: RestructureMovePin | null` を 1 つ置く。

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

- 解決表は codemod の commit (= `B`) の tree から codemod 自身が選ぶ (codemod 契約 §6)。解決表の `replace` は保護対象の文書に任意の bytes を入れられるので、gate は codemod の報告が記録する解決表の sha256 (codemod 契約 §8) が `resolutionsSha256` と一致することを確かめる。違えば `restructure-digest-mismatch` とする。
- 本書の下の「許可した pin の一覧」が pin の正本である。定数は `null` か、一覧のどれか 1 行と全 field が一致する値だけをとる。テスト (CANDIDATE-U-DPROT-041) が本書の一覧を読み、定数と照合する。一覧が読めない、または行が 2 行以上あれば、一致とみなさずに失敗する (一回限り、#2344 の条件 6)。実 repo の定数・一覧・RP 現行行の lifecycle は CANDIDATE-U-DPROT-066 に従う。
- **移動後の配置での照合**: codemod は、定数の `codemodEntryPath` を移動前の名前のまま保持し (codemod 契約 §5)、一覧の行の同じ値を移動先の名前へ書き換える。そこで、本書が移動後の配置にある tree では、定数の `codemodEntryPath` を移動表で正方向に写した値を期待値とし、一覧の行と全 field の完全一致で比べる。写すのはこの 1 field だけで、ほかの 5 field の期待値は定数の値そのものとする。
  - **配置の判別**: 本書が、移動表の移動前の path だけにあれば移動前、移動先の path だけにあれば移動後とする。一覧の行の値は判別に使わない。両方にある、またはどちらにも無い tree は失敗とする。定数が `null` のときは比べる行が無いので、判別も移動表の読み取りもしない。
  - **移動前の配置** (`T0`・`B`): 写さずに、定数と行の全 field の完全一致を求める。
  - **信頼する移動表**: 同じ tree で定数の `moveTablePath` にある blob とし、その sha256 が定数の `moveTableSha256` と一致しなければならない。移動先の名前を固定の文字列で組み立てる方法は使わない。
  - **失敗とするもの**: 移動後の配置で行に移動前の名前が残っている、移動表が読めない、digest が違う、定数の `codemodEntryPath` に対応する move が無い、2 つ以上の対応があり移動先が 1 つに決まらない。どれも一致とみなさない。
  - これは一覧と定数を照合するテストの規則である。gate の評価は `B` の一覧だけを読む (§3) ので変わらない。期待 tree、三者の一致、理由 code も変えない。
- 現時点の一覧は 1 行である。定数は、下の (2) の実装 PR が merge されるまで `null` で、merge の後はこの行と全 field が一致する値をとる。`null` の間は、`main` で本書の分類は発火しない。④-1 の本番の表が RP §4.1 の「凍結した表の一覧」に載った後に、(1) 本書の一覧に 1 行を足す契約 PR (src を含まない。凍結の PR と同じ文書 PR にまとめてよい)、(2) 定数をその値にする実装 PR、の順で有効にする (上の「有効にする順序」。3 つの PR が触るのは記帳の path だけである)。#2323 のリハーサルでは、使い捨ての branch の `B` にだけ、例示の表 (digest `5326d96660f1bd51c36f330e5ea7e2d68ee38525c2932c4033fa17b6261be0ca`) の行と定数を置く。`main` には置かない。
- 切り替えの PR の merge 後は、(1) 定数を `null` に戻し、本書の評価の実装を削除する実装 PR、(2) 本書の一覧の行を消し、本書と本体の再編移動 PR の節を廃止する契約 PR、で分類そのものを削除する (#2344 の条件 6)。削除までの間も、§7 の main の先行の検査で、同じ pin は 2 度目の PR に当たらない。

許可した pin の一覧 (1 行):

| moveTablePath | moveTableSha256 | handEditsPath | handEditsSha256 | codemodEntryPath | resolutionsSha256 | 用途 |
|---|---|---|---|---|---|---|
| docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r5.json | 05413445744de8f60689489d5f779db8cad5e917bd7fad3a7f65404dd3e5efc4 | docs/governance/candidates/v4-roadmap/migration/issue2868-move-hand-edits-production-r5.json | 2163b6cec314db429ba9d15b0cb45d94c784babeda4fb8f2338cc689b377aa44 | dev/scripts/codemod-restructure-internal.mjs | 18d8aafe5c7f6803501c8db60b5ce346f168e02a89b0f248b10ae217cb1c6dac | 移動 PR #2975 (Issue #2868、r5) |

**記帳の path** (閉じた一覧)。次の 3 path だけを記帳の path と呼ぶ。契約に固定した一覧で、label・環境変数・marker・CLI option では足せず、足すときは本書を改訂する。

- `dev/docs/design/harness/L4-basic-design/repository-placement.md` (RP §4.1 の凍結した表の一覧に digest の行を足す)
- `dev/docs/design/harness/L6-function-design/design-protection-restructure-move.md` (本書。許可した pin の一覧に行を足す)
- `src/github/design-protection.ts` (`RESTRUCTURE_MOVE_PIN` の定数を設定する)

記帳の path は次のとおり扱う。

- **重ね合わせ (overlay)**: 期待 tree の対象 `T0'` (§3) は、`T0` の記帳の path の blob を `TB` の blob に差し替えて作る。差し替えてよいのは、その path が `T0` と `TB` の両方にあり、mode が同じで、通常の blob である場合だけである。どちらかに無い (追加・削除)、mode が違う、blob でない (rename を含む) ときは `restructure-bookkeeping-invalid` とし、codemod を起動しない。
- **移動元の記帳の path**: 記帳の path が移動表の移動元 (`move(p) ≠ p`) のときは、移動前の path `p` に重ねてから codemod を適用する。移動後の path には重ねない。
- **三者の一致**: 次の 3 つのどの組も一致しなければならない。(1) `B` の tree の `src/github/design-protection.ts` の blob にある `RESTRUCTURE_MOVE_PIN` の `moveTableSha256`。blob は実行も import もせず、宣言を一意のリテラルとして読む (`RESTRUCTURE_MOVE_PIN` の宣言が 1 つで、値が `null` でなく、`moveTableSha256` の 64 桁 16 進の文字列リテラルが 1 つ)。(2) `B` の tree の移動表の blob の sha256 (RP §4.1 の digest の定義)。(3) `B` の tree の RP §4.1「凍結した表の一覧」の現行の行の digest。現行の行は、「版 (表の file)」が pin の `moveTablePath` と等しく、`base_commit` が移動表の `base_commit` と等しく、superseded と書かれていない行で、ちょうど 1 行に定まらなければならない。残置された旧い行 (別の file、別の `base_commit`、superseded) は選ばれず、あっても止めない。1 組でも違えば `restructure-digest-mismatch` (detail に違う組を含める)。定数の宣言が読めない・複数ある・値が `null`、対応する現行の行が無い (欠落)・2 行以上ある (重複) ときも同じ code とする。実 repo の定数は凍結の前は `null`、行は凍結の後に現れうるので、契約は「実文書は常に 0 行で定数は `null`」を前提にしない (CANDIDATE-U-DPROT-066)。
- **差分の中身は縛らない**: 3 path の `T0` から `TB` への差分の中身 (digest の行、pin の行、定数の値) は gate で別に縛らない。`main` の設計保護と review を通った内容で、gate の信頼の根は元から `B` にあるためである。縛るのは上の 3 条件と、§5・§6 の `TH` と `TE` の一致である。
- **§7 の凍結から外す**: 記帳の path だけを `T0` = `TB` の検査から外す。ほかの保護 path と codemod が触る path の先行は、従来どおり `restructure-base-advanced` である。

**有効にする順序**。(1) 保護配下の未 merge の設計 PR をすべて `main` へ入れる。(2) 重ね合わせと三者の一致の実装を `main` へ入れる。`T0` の後に `design-protection.ts` を変える差分が pin の定数だけになるよう、実装は `T0` より前に入れる。(3) 保護 path を `main` で凍結する。(4) 移動表を最新の `main` で作り直す (RP §4.1 の版上げ。旧い表は revert せず、RP の旧い行に superseded と書き、旧い digest は pin の一覧に載せない)。(5) 凍結の PR (移動表と RP §4.1 の digest の行)、pin の行の契約 PR (本書の一覧)、定数の実装 PR、切り替えの PR の順に進める。凍結の PR と pin の行の契約 PR は、1 本の文書 PR にまとめてよい (まとめない場合も、凍結の後・pin の行の前の中間の状態 (b) は許す)。まとめる条件は、表が先行する `T0` の SHA に束縛されていること、同じ PR の RP の行と pin の行が同じ表の path と digest を参照すること、定数の実装 PR をその後の別 PR にすることである。定数を変える PR を文書の PR と同じにしてはならず、定数を `null` でない値にする変更は、pin の行が入った後 ((c) から (d)) にだけ許す。表を作り直すときは、定数だけを `null` に戻す (d) から (c) への変更と、定数が `null` のまま一覧の 1 行を差し替える (c) から (c) への変更も許す。状態は、(a) 凍結の前 (一覧 0 行・定数 `null`・RP に対応行なし)、(b) 凍結の後 (RP に対応行 1 行・定数 `null`・一覧 0 行。省略してよい中間)、(c) pin の行の後 (一覧 1 行・RP に対応行 1 行・定数 `null`)、(d) 定数の後 (一覧 1 行・定数が一覧の行と全 field 一致) とする。(a) から (c) へ 1 本の文書 PR で進んでよい。有効になるのは (c) から (d) への定数だけの変更の後だけで、(a) または (b) (一覧 0 行) からの定数の変更は照合に失敗する (CANDIDATE-U-DPROT-066)。定数の PR が test など 4 つ目の path を触ると循環が戻るので、定数だけの変更でテストが通る形にする (CANDIDATE-U-DPROT-041 は本書の一覧を読んで照合する)。凍結の間に記帳の path 以外の保護 path の PR が 1 本でも入ると、表は作り直しになる。

**gate の module**。次の path (`T0` での path と、移動表による移動先の path) を gate の module と呼ぶ: `src/github/design-protection.ts`、`src/github/design-protection-restructure-move.ts`、`src/github/design-protection-restructure-codemod.ts`、`src/github/design-protection-restructure-inputs.ts`、`src/github/design-protection-restructure-expected-tree.ts`、`src/github/git-diff.ts`、`src/cli.ts`、`.github/workflows/harness-check.yml`、`package.json`、`package-lock.json`、pin の `codemodEntryPath`。期待 tree は `B` の codemod から作るので head 側の codemod の変更は `TE` を動かさないが、移動後の `main` に残る codemod も手編集させないために入れる。gate の module は手編集の一覧に載せられず、`TH` で `TE` と一致しなければならない (§6)。`src/github/design-protection-restructure-move.ts` は評価の本体、`src/github/design-protection-restructure-codemod.ts` は codemod の port の実装、`src/github/design-protection-restructure-inputs.ts` は入力 (移動表・手編集の一覧・pin) の解析、`src/github/design-protection-restructure-expected-tree.ts` は `B` に固定した入力から `TE` を作る module で、いずれも head 側で書き換えれば gate 自身の判定を変えられるので、`design-protection.ts` と同じく gate の module に数える。pin の定数だけは `design-protection.ts` に置いたままとし、新規 module `src/github/design-protection-restructure-move.ts` と `src/github/design-protection-restructure-codemod.ts` へ移さない (定数の PR が触る path を 1 つに保つため)。gate の判定の code は CI で head 側の checkout から実行されるが、この規則により、再編移動 PR の中では、gate の code・pin・依存は「base の内容に codemod の path の書き換えだけを適用したもの」に限られる。

**手編集の一覧**。保護の範囲 (§5) の外で、codemod の出力と違う内容を手で入れてよい file を、file 単位の閉じた一覧にする。置き場は移動表と同じ (RP §4.1)、名前は `issue<番号>-move-hand-edits-<用途>.json`、凍結の規則は移動表と同じとする。移動表は `schema_version: 1` で余分な key を拒否する (RP §4.1 規則 7) ので、表に field を足さず、別の file にする。

```json
{
  "schema_version": 1,
  "move_table_sha256": "<移動表の sha256>",
  "files": [{ "path": "<H の tree での path>", "reason": "<手で直す理由>" }]
}
```

- 形式の不正 (`restructure-hand-edits-invalid`): JSON として読めない、`schema_version` が 1 でない、`move_table_sha256` が pin と違う、`files` の要素に `path` か `reason` が無いか空、`path` が本体 §2 の path の検査に外れる、`path` の bytes の昇順でない、重複する、`path` が head 側の保護の範囲 `R_head` (§5) に入る、`path` が gate の module である。
- 一覧の `path` は head 側 (`TH`) の名前空間の path とする。移動で消える path (移動元) は一覧に書けない。手編集の比較は (mode, oid) で行い、mode だけの変更も手編集である。
  - 例外 (hook の互換の入口、Issue #2868): `logical-path-roots.md` §4 が定める互換の入口の 2 path は、移動元だが一覧に書ける。この例外を使う切り替えは、次の順で進める。(0) 旧い定数が `null` でなければ、先に定数だけを `null` に戻す実装 PR を `main` に入れる (状態 (d) から (c) へ戻す。一覧の旧い行は、この時点では残す)。戻さずに一覧の行を差し替えると、旧い定数と一致せず CANDIDATE-U-DPROT-041 が失敗する。2 行の併記と、行と定数の同時の変更は許さない。(1) この設計、(0)、先行実装を `main` に入れる内容で固め、その commit を新しい `T0` にする。`T0` の定数は `null` である。(2) その `T0` で、移動表、codemod の解決表、2 path を載せた手編集の一覧を作り直す。解決表は旧い移動表の digest と `T0` の blob・offset に結び付いているので、流用せず、新しい移動表の digest と新しい `T0` の blob・offset で作り直し、未解決の出現が 0 件であることを確かめる。(3) 文書 PR で、3 つを凍結し、RP §4.1 の旧い行を superseded にして新しい行を足し、一覧の旧い 1 行を新しい 1 行に差し替える (定数は `null` のままで、状態 (c))。その後の別 PR で、定数だけを新しい行と全 field が一致する値にする (状態 (d))。3 つの digest (`moveTableSha256`・`handEditsSha256`・`resolutionsSha256`) は、どれも新しい値とする。(4) 切り替えの PR を、更新後の base から作り直す。旧い `T0` の表・一覧・pin のまま 2 path を足すと、`restructure-outside-mismatch` と `restructure-base-advanced` で止まる。解決表だけが旧いときは、codemod が未解決の出現で止まるか、`restructure-digest-mismatch` になる。撤去の条件は `repository-placement.md` §4.1 の例外と同じで、撤去するときはこの例外も消す。
- 一覧の file に書く内容 (差分そのもの) は固定しない。固定するのは「どの file を手で直すか」だけである。内容は PR の review で見る。

## 5. 保護の範囲と tree の一致

**保護の範囲**は、base 側と head 側の 2 つの名前空間に分けて定める (1 つの集合で両側を表すと、`kind: file` の移動や保護 path の外への移動で保護対象を逃がせる)。

- `P` = 評価に渡された `paths.protected` (CI では gate の module の定数 `PROTECTED_PATH_PREFIXES`) に、各 `kind: dir` の move について `to` の下にある prefix を `from` の下へ戻した prefix を足したもの。gate の module は codemod の出力と一致する (§4) ので、`P` は base の定数と、codemod が書き換えた head の定数の両方を含む。
- `move(p)` は移動表による移動先で、codemod 契約と同じく `kind: file` は path の一致、`kind: dir` は `from/` の下の子孫を `to/` の下へ移す。移動しない path は `move(p) = p` とする。
- `R_base` = `T0` と `TB` の path `p` のうち、`p` が `P` のどれかの prefix の下にあるもの、または `move(p)` が `P` の下にあるもの。
- `R_head` = `TH` と `TE` の path のうち `P` の下にあるもの ∪ `T0` で `P` の下にある path `p` の `move(p)`。保護対象を保護 path の外へ動かす移動でも、その移動先は `R_head` に入る。保護対象を移動で保護の外へ出し、手編集の一覧で書き換える経路を作らないためである。

**一致の条件** (#2344 の条件 3)。`R_head` の各 path について、`TH` の entry (mode, oid) が `TE` の entry と完全に一致する (両方に無いことを含む)。下の「実施層の振り直し」の対象の path だけは、`TE` の代わりに、そこで定める期待 entry と完全に一致する。1 件でも違えば `restructure-protected-mismatch` で、違う path を全件返す。

- 一致は内容だけでなく mode と存在を含む。mode だけの違いも、`TH` にだけある file (手で足した設計文書) も不一致である。

**実施層の振り直し**。RP §4.1「切り替えの commit の列」の 3 (中身の振り直し) のうち、test-design の frontmatter の `executed_at_layer` は、codemod の出力の commit (同じ列の 2、`H_move`) の後の commit として、同じ再編移動 PR に入れる。移動 PR の head は RP §4.1 の「3 の head」であり、doctor の例外を持たずに `harness-check` の全体が Green でなければならない。

- **対象の path**: 移動表の `kind: file` の move のうち、`from` と `to` の file 名がどちらも `L<層番号>-<kebab>-test-design.md` の形で、層番号が互いに違い、`to` が `R_head` に入り、`TE` に `to` があるもの。対象は移動表と `TE` だけで決め、`TH` の内容、手編集の一覧、PR の作者の入力では増減しない。`kind: dir` の move は配下の file 名を変えないので、対象を持たない。
- **期待 entry**: `TE` の entry と mode が同じで、内容は `TE` の blob の frontmatter にある `executed_at_layer` の値を、`from` の file 名の層から `to` の file 名の層へ置き換えた bytes とする。値の bytes 以外 (frontmatter の他の行、本文、改行コード) は 1 byte も変えない。YAML として読み直して書き出すことはしない。
- **値の行の形**: frontmatter は先頭の `---` の行から次の `---` の行までとする。その中に key `executed_at_layer` の行がちょうど 1 つあり、行全体が `executed_at_layer: L<層番号>` (行末の CR は許す) でなければならない。frontmatter が無い、key が無い・複数ある、引用符やコメントなど別の書き方である、`TE` の値が `from` の層でない、のどれかなら期待 entry は無く、`TH` の内容にかかわらず不一致とする。
- **振り直しは必須**: 対象の path で `TH` が `TE` のまま (振り直していない) なら不一致である。対象の一部だけを直した head も、残りの path が不一致になる。
- 不一致はどれも `restructure-protected-mismatch` で、新しい理由 code は足さない。
- **照合の方法**: `TE` の blob は codemod の一時の object dir にだけあり、repository から読めないことがある。gate は `TH` の blob を読み、値の行の形と値が `to` の層であることを確かめ、値を `from` の層へ戻した bytes の git blob の oid が `TE` の entry の oid と等しいことで照合する。戻した bytes が `TE` の blob と一致することは、`TH` が期待 entry と一致することと同じである。object は書かない。
- **`TE` は変えない**: 振り直しは §5 の比較にだけ効く。`restructure.expectedTree`、codemod の報告、`buildTrustedRestructureExpectedTree` の戻り値は `TE` のままとする。codemod 契約 §9 の検査 4 は `H_move` の commit で行い、doctor の新しい違反が集合 D と完全に一致することを求める。tree hash の照合 (#2238) も `H_move` の commit で行う。D は後の head に使わないので、振り直しを終えた移動 PR の head では違反が 0 件になる。これは RP §4.1 と codemod 契約 §9 の要求そのものである。
- **`forward-freeze-contracts` との分担**: 結合テスト設計の `executed_at_layer` を見る `forward-freeze-contracts` は、移動の後の file では旧い層 (L8) と新しい層 (L9) の両方を許す。`H_move` で D 以外の違反を出さず、振り直した head でも通すためである。旧い層が残った head は `test-design-naming` が拒む。
- **変えないもの**: 対象でない path の一致の条件、手編集の一覧が保護の範囲と gate の module を使えないこと (§4)、発火の条件 (§2)。pin が `null` のとき、非実装 PR、移動を伴わない実装 PR の保護は変わらない。
- **残りの振り直し**: 表題や本文の表示名の層番号は、移動 PR の merge の後に、src を含まない別の PR (非実装 PR) で入れる。移動 PR に含めれば `restructure-protected-mismatch` である。

## 6. 保護の範囲の外の差分

`R_head` の外の path `p` (head 側の名前空間) で、次のどちらかに当たるものを「検査する path」とする。移動元の path は `TH` と `TE` の両方に無いので、検査には現れない。

- PR が変えた: `TB` と `TH` で entry が違う。
- codemod が変えた: `T0` と `TE` で entry が違う。

検査する path は、次のどちらかでなければならない。どちらでもなければ `restructure-outside-mismatch` で、path を全件返す。

1. `TH` の entry が `TE` の entry と一致する (codemod の出力どおり)。§5 の「実施層の振り直し」は `R_head` の中だけの規則で、ここには適用しない。
2. 手編集の一覧に `p` が載っている。

- gate の module は 2 を使えない。gate の module が 1 に当たらなければ `restructure-gate-modified` とする (`restructure-outside-mismatch` とは別の code)。
- codemod が変えたのに `TH` で反映されていない path (適用漏れ) も、1 にも 2 にも当たらないので `restructure-outside-mismatch` になる。
- 手編集の一覧の path で、`TH` の entry が `TE` と一致するもの (手で直す必要が無かったもの) は `restructure-hand-edit-unused` とする。一覧は実際に手で直した file の集合と一致しなければならない。
- head 側で codemod・移動表・解決表・手編集の一覧を変えた差分は、§3 のとおり評価に使われず、ここで 1 にも 2 にも当たらない (一覧に載せない限り) ので BLOCK になる。codemod の入口 (`codemodEntryPath`) は gate の module なので `restructure-gate-modified`、入口以外の codemod の file・移動表・解決表・一覧は `restructure-outside-mismatch` になる。

## 7. main の先行 (切り替え中の凍結)

`TE` は移動表の `base_commit` から作るので、`B` が `base_commit` から進んでいると、`TE` と `TH` の差に main の先行が混ざる。次の 2 つで扱う (#2344 の条件 8)。

- **保護の範囲の凍結**: `R_base` の各 path (§4 の記帳の path を除く) について、`T0` と `TB` の entry が一致する (両方に無いことを含む)。1 件でも違えば `restructure-base-advanced`。切り替えの間、保護 path は main で凍結されていなければならない。
- **codemod が触る path の凍結**: codemod が変えた path、すなわち `T0` と `TE` で entry が違う path の、`T0` 側の path (移動元を含む。§4 の記帳の path を除く) について、`T0` と `TB` の entry が一致する。記帳の path の先行は §4 の重ね合わせで `TE` に取り込まれ、§5 で `TH` と照合される。違えば `restructure-base-advanced`。main の先行を、codemod の出力で黙って巻き戻さないためである。
- `base_commit` の後に main が移動元の dir の下へ足した file は、`T0` に無いので codemod が動かさず、merge の結果で旧 path に残る。本書の gate はこれを止めない (設計書保護の責務の外)。codemod 契約 §9 の検査 6 (旧 path の残存) と、移動後の Red → Green (§9) で扱う。
- codemod が触らない path の main の先行は、`TB` と `TH` で一致する限り検査に現れず、止めない。
- `restructure-base-advanced` のときは、最新の `main` を `base_commit` にした移動表を作り直し (RP §4.1 の版上げ。digest が変わる)、本書の一覧と pin を新しい表へ差し替えてから、移動 PR を作り直す。
- 本体 §7 のとおり、比較は CI の merge commit とその第 1 親である。`main` が進むたびに merge commit は変わるので、移動 PR は最新の merge commit での CI の PASS を merge の条件にする (`ut-tdd pr merge` の exact head の検査)。古い merge commit での PASS を持ち越さない。
- **一回限り**: 移動 PR の merge の後は、`main` の保護 path が `T0` と違うので、同じ pin の評価は必ず `restructure-base-advanced` になる。pin を消す前に別の PR が同じ表を使うことはできない。

## 8. 理由 code (閉じた一覧) と出力

評価は次の順に行う。入力の理由が 1 つでもあれば codemod を起動せず (または結果を使わず)、内容の検査に進まない。内容の理由はすべてを返す。並びは下の表の順、その中で path の bytes の昇順とする。足すときは本書を改訂する。

| 理由 code | 条件 | 種類 |
|---|---|---|
| `restructure-input-missing` | 移動表の `base_commit` が object database に無い、commit でない、`B` の祖先でない | 入力 |
| `restructure-table-missing` | `B` の tree の `moveTablePath` に blob が無い | 入力 |
| `restructure-digest-mismatch` | 移動表か手編集の一覧の sha256 が pin と違う、codemod の報告の解決表の sha256 が pin の `resolutionsSha256` と違う、または §4 の三者 (`B` の定数・移動表の digest・RP の行) のどれかの組が一致しない (どれかを detail に含める) | 入力 |
| `restructure-hand-edits-missing` | `B` の tree の `handEditsPath` に blob が無い | 入力 |
| `restructure-hand-edits-invalid` | §4 の形式の不正 | 入力 |
| `restructure-bookkeeping-invalid` | §4 の記帳の path の重ね合わせの条件に外れる (`T0` と `TB` のどちらかに無い、mode が違う、blob でない)、または解決表の entry か手解決の候補が記帳の path にある (§3 の循環の拒否)。path を全件返す | 入力 |
| `restructure-codemod-failed` | codemod の port が失敗を返す、または報告の `effective_tree` か `base_commit` が §3 の事後条件に外れる。終了コードが 0 でない (2 = 入力・前提、3 = 内容で止めた、1 = 予期しない内部エラー、codemod 契約 §8)、報告が読めない、報告の tree の oid が無い。codemod の止める理由を detail に含める | 入力 |
| `restructure-base-advanced` | §7 (記帳の path を除く) | 内容 |
| `restructure-protected-mismatch` | §5 の一致の条件に外れる (実施層の振り直しの対象では、期待 entry と違う、期待 entry が無い、振り直していない) | 内容 |
| `restructure-gate-modified` | gate の module が `TH` で `TE` と違う (§6) | 内容 |
| `restructure-outside-mismatch` | §6 の検査する path が codemod の出力とも一覧とも合わない | 内容 |
| `restructure-hand-edit-unused` | 一覧の path が `TH` で `TE` と一致する (§6) | 内容 |

- 予期しない例外 (port の実装の誤りなど) は本体 §2.1 と同じく捕まえず、CLI は非 0 で終わる (fail-close)。
- 結果の `restructure` は `{ evaluated: boolean, moveTableSha256?, handEditsSha256?, codemodCommit?, expectedTree?, headTree?, reasons: { code, path?, detail? }[] }` とする。評価しなかったときは `evaluated: false` で、他の field を持たない。
- 人が読む出力は、PASS のとき `design-protection: PASS (restructure-move)` の 1 行と、使った移動表の digest と期待 tree の oid の 1 行とする。BLOCK のときは本体の出力に、理由 1 件につき 1 行を足す。終了 code は本体 §2.2 のとおり `ok` だけで決まる。

## 9. 関数契約 (DbC)

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| 再編移動 PR の評価 | `evaluateRestructureMove(input: RestructureMoveInput) => RestructureMoveVerdict` | `input.baseRef` と `input.headRef` は本体 §8 の pre を満たし解決済みの 40 桁の SHA で、`B = H^1`。`input.pin` は `null` でない。`input.violations` (本体の違反) が 1 件以上 | 全条件を満たすときだけ `{ ok: true, reasons: [] }` と使った入力の識別子を返す。それ以外は `ok: false` と §8 の理由を 1 件以上返す。入力の理由があるときは内容の理由を返さない | 読むのは `T0`・`TB`・`TH`・`TE` の tree、`B` の tree の blob、§5 の「実施層の振り直し」の対象の `TH` の blob だけで、`H` 側の codemod・移動表・解決表・一覧を読まない。同じ (base tree, head tree, pin) からは同じ結果。label・環境変数・marker・CLI option を読まない | U-DPROT-034〜040、CANDIDATE-U-DPROT-041、U-DPROT-042〜048、050、CANDIDATE-U-DPROT-054・CANDIDATE-U-DPROT-055〜060、062〜066、077〜085 |
| 期待 tree の生成 | `RestructureCodemodPort.buildExpectedTree(request: { codemodCommit, codemodEntryPath, moveTablePath, moveTableSha256 }) => ExpectedTreeResult` | `codemodCommit` は `B`。移動表の digest は §3 で確認済み | 成功なら `{ ok: true, treeOid, report }`、失敗なら `{ ok: false, exitCode, stopReasons }`。commit の oid は使わない (codemod 契約 §2) | codemod の実装は `B` の tree を repository の外の一時 dir に展開したものから実行し、head 側の checkout の `dev/scripts/` を実行しない。git の object は一時の object dir (`GIT_OBJECT_DIRECTORY`、repository の object は `GIT_ALTERNATE_OBJECT_DIRECTORIES` で読むだけ) に書き、repository の ref・index・working tree・object database を変えない。一時 dir は終了時に消す | U-DPROT-035、042、048 |
| 保護の範囲 | `restructureProtectedRegion(input: { protectedPrefixes: readonly string[]; moves: readonly RestructureMove[]; t0: TreeMap; tb: TreeMap; th: TreeMap; te: TreeMap }) => { base: ReadonlySet<string>; head: ReadonlySet<string> }` | 移動表は RP §4.1 規則 1〜7 に合格済み | §5 の `R_base` と `R_head` を返す | 純粋関数。tree の列挙の順に依存しない | U-DPROT-036、050 |
| 実施層の振り直しの対象 | `executedLayerRenumbers(input: { moves: readonly RestructureMove[]; head: ReadonlySet<string>; te: TreeMap }) => ReadonlyMap<string, { from: string; to: string }>` | `head` は `restructureProtectedRegion` の `R_head` | §5 の対象の path から、旧い層と新しい層への写像を返す | 純粋関数。`TH` を受け取らない。移動表の順に依存しない | CANDIDATE-U-DPROT-077、081、082、085 |
| 実施層の振り直しの照合 | `matchesRenumberedEntry(input: { bytes: Uint8Array; head: TreeEntry; expected: TreeEntry; layers: { from: string; to: string } }) => boolean` | `bytes` は `head` の blob、`expected` は `TE` の entry | mode が同じ通常の blob で、`bytes` の値の行の形が §5 どおりで値が `layers.to` であり、値を `layers.from` へ戻した bytes の blob の oid が `expected.oid` と等しいときだけ `true` | 純粋関数。git の object を書かない | CANDIDATE-U-DPROT-077〜080、083、084 |
| pin の照合 | `allowedRestructurePins(l6Text: string) => RestructureMovePin[] \| null` | 本書の「許可した pin の一覧」の表 | 表が読めれば行の一覧 (0 行を含む) を、読めなければ `null` を返す。テストは `RESTRUCTURE_MOVE_PIN` が `null` か一覧の 1 行と一致し (移動後の配置では §4「移動後の配置での照合」による)、一覧が 1 行以下であることを確かめる | 純粋関数 | CANDIDATE-U-DPROT-041 |
| 本体の入口の拡張 | `checkDesignProtection(input: DesignProtectionInput) => DesignProtectionResult` | 本体 §8 の pre。`input.pin` を省略したときは `RESTRUCTURE_MOVE_PIN`、`input.codemod` を省略したときは system の port を使う | §2 の 3 条件が揃うときだけ評価し、それ以外は本体の結果に `restructure: { evaluated: false, reasons: [] }` を足しただけの結果を返す | 非実装 PR、違反 0 件の実装 PR、pin が `null` のときは codemod の port を 1 回も呼ばない | U-DPROT-033、046、047、049 |

- 期待 tree の生成の request (`RestructureCodemodPort.buildExpectedTree`) には、§3 の有効 tree を渡す内部入力 `effectiveTree: { path, mode, oid }[]` (gate の port が受け取る重ね合わせの一覧。port は、これを一時の object dir に書いた tree の oid を、codemod 契約 §2.1 の内部入力 `effectiveTree` として渡す。記帳の path について `TB` の entry を、path の bytes の昇順で) を足す。`codemodCommit`・`moveTablePath`・`moveTableSha256` と、移動表の `base_commit` (論理 base) は変えず、port は `base_commit` の検査を `T0` で行ったうえで、`effectiveTree` を一時の object dir に書いて codemod の内部入力にする。評価 (`evaluateRestructureMove`) の pre・post・invariant は変えない。追加 oracle CANDIDATE-U-DPROT-054〜060・CANDIDATE-U-DPROT-062〜066 は専用文書 §6.4 にあり、§9 の oracle 欄に対応する。U-DPROT-061 は #2494 の gate-module scope 追加後に昇格する。
- 本体 §8 の「invariant (例外なし)」は保つ。本書の分類は pin と tree だけで決まり、人の入力で開かない。
- 本体 §8 の「invariant (読み取り専用)」は、評価の間も repository について保つ。書くのは一時 dir と一時の object dir だけである。
- **移動後の Red → Green** (#2344 の条件 9、#913 の完了条件 2、UTV4-AC-083 (f)): 移動 PR は、移動後の判定 path・保護 path (codemod が書き換えた定数) のもとで、新しい保護 path の文書を変える通常の実装 PR が BLOCK になることを、自分の差分のテストで示す。gate はこれを検査しない (gate が自分の効果を証明することはできない) ので、移動 PR の受入の証跡とする。oracle は U-DPROT-044。

## 10. 範囲外と既知の制約

- 分類対象の拡張 (#973)。`.claude/hooks/` などだけの PR は本体どおり非実装 PR で、本書の評価に進まない。
- gate の判定の code は、CI で head 側の checkout から実行される (本体と同じ信頼の境界)。§4 の gate の module の規則は、head 側の gate が自分の file を検査するものなので、成り立つのは「判定の code は正直で、データ (pin など) だけを変えた」場合までである。本書は信頼のモデルを本体より強くしない。gate の code そのものを変える PR は、本体と同じく通常の実装 PR の review で扱う。
- gate は codemod を、`dev/scripts/` の入口を起動する subprocess として port 越しに呼ぶ。`src/github/` から `dev/scripts/` を import しない (層の向きを変えない)。CI の checkout は `fetch-depth: 0` なので、移動表の `base_commit` の object を読める。
- 手編集の一覧を直すたびに、一覧の版上げ・本書の pin の行の契約 PR (凍結の PR と同じ文書 PR にまとめてよい)・定数の実装 PR が要る。そのため一覧は、pin を有効にする前に、使い捨ての branch (#2323 のリハーサルと同じ形) で移動 PR を Green まで収束させて確定し、その後に 1 回だけ pin を置く。
- 移動 PR の merge の後で移動を戻すときは、通常の revert PR を使う。gate は、違反した path を `main` の first parent 上で最後に変えた commit を求め、PR の差分がその commit の完全な逆差分 (全 path の mode と blob が一致) なら通す (`src/github/design-protection-revert.ts`)。移動の後に同じ file が変わっていて完全な逆差分にならないときは、従来どおり BLOCK し、逆向きの移動表と新しい pin で戻す。
- 層番号が変わる移動を含む表の pin は、§5 の「実施層の振り直し」の実装が `main` に入ってから、許可した pin の一覧に載せる。gate の module は記帳の path ではないので (`src/github/design-protection.ts` を除く)、実装は `T0` より前に入れる。
- 移動表が、自分の置き場 (`moveTablePath`) や手編集の一覧の置き場を移動する場合、codemod が pin の path の文字列を書き換え、`B` の tree で見つからず `restructure-table-missing` で止まる (fail-close)。そのような表は本書の対象にしない。
- 移動 PR の merge の後の `main` は、`executed_at_layer` が振り直し済みなので、`test-design-naming` の違反を持ち越さない。表示名の振り直しの PR を待つ間も、doctor の例外は要らない。
- codemod の独立した参照検査 (codemod 契約 §9 の 1〜7) と tree hash の記録 (PR #2322) は gate の外の受入で、本書はそれらを gate に取り込まない。gate は `TE` との一致だけを見る。
- 移動の前に main で新しく足された file が旧 path を参照する問題は、§7 の凍結では捕まらない。codemod 契約 §9 の検査 6 (旧 path の残存) が扱う。

## 11. 根拠

- Issue #2344 (条件 1〜10 と受入条件)、#2323 のリハーサルの観測 (2026-12-07、項目 4)、#913 (完了条件 2)、#898 (案 D と PO 決定 comment 6052938069)。
- advisor: `claude-fable-5-2` (design、2026-12-07、Issue #2344 の方針 B の条件付き採用)。
- RP §4.1 の凍結の規則と digest の定義 (PR #2324)、codemod 契約 §2・§8・§13 (PR #2328 で凍結)、tree hash の比較の手順 (PR #2322)。
