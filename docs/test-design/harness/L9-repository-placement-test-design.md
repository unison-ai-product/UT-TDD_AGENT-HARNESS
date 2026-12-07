---
layer: L4
executed_at_layer: L9
artifact_type: test_design
status: confirmed
pair_artifact: docs/design/harness/L4-basic-design/repository-placement.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
plan: pending (PLAN-L4-35 は issue 596 の ledger 取り込み後に plan draft で起票する)
---

# L9 テスト設計: リポジトリの置き場所 (Repository Placement)

`docs/design/harness/L4-basic-design/repository-placement.md` の対である。この文書の oracle はすべて候補 (CANDIDATE) で、まだ実装も実行もしていない。GREEN を意味しない。実装 PR で `U-` / `ST-` に昇格する。

## oracle 候補

| ID | 対象 (設計の節) | Red (失敗とする状態) | Green (合格とする状態) |
|---|---|---|---|
| CANDIDATE-PLACE-001 | registry (§4) | 同じ path に 2 つのルールが当たる。既存 catalog と同じ定義を registry が複製している | 全ルールが排他的。既存 catalog が定める領域は import 参照だけで、registry 側に複製がない |
| CANDIDATE-PLACE-002 | 未知の種類 (§4) | governed root の中で、どのルールにも当たらない新しいファイルが通る。scratchpad / `.ut-tdd/` / ignore 対象が止められる | governed root の中の未知の新規ファイルだけが deny され、それ以外は止められない |
| CANDIDATE-PLACE-003 | 例外 (§4) | 空の marker で通る。marker が消費されずに残る。監査ログが残らない | 理由つきの marker で 1 回だけ通り、消費され、`placement-overrides.jsonl` に記録される |
| CANDIDATE-PLACE-004 | 書き込み時の guard (§5) | 誤った置き場所への新規書き込みが通る。deny の理由に正しい path が含まれない。`updatedInput` で path を書き換える | deny され、理由に registry が判定した正しい path が含まれる。入力の書き換えはしない |
| CANDIDATE-PLACE-005 | 既存ファイルの編集 (§5) | 既存の誤配置ファイルの編集が、書き込み時の guard で止められる | 既存ファイルの編集は置き場所の判定の対象外 (patrol が扱う) |
| CANDIDATE-PLACE-006 | Codex との対称性 (§5) | Codex 側の挙動が実測されないまま、対称または非対称と主張される | Codex hook の deny とメッセージ返却の能力を実測した記録があり、対称、または明記した非対称 (pre-commit と patrol で担保) のどちらかが成立している |
| CANDIDATE-PLACE-007 | patrol (§6) | `misplaced` / `unreferenced` / `duplicate` のいずれかが、既知の実例を見落とす。実例は §2 の矛盾 3 (`src/document-disposition/`、`src/execution/`) と矛盾 8 (L6 テンプレートの 2 本) | 既知の実例をすべて検出し、件数を報告する。ファイルの移動や PR の作成はしない (報告だけ) |
| CANDIDATE-PLACE-008 | Pack の構造化 (§3.4、段階 3) | Pack に `dev/` 配下のファイルが入る。`product/` の中身と、registry が列挙した追加 path (`release/manifest.yaml`、再現確認の CI workflow 1 本) 以外の path が入る。再現確認の CI workflow が入っていない。Pack 単体の checkout に、製品の npm manifest・lock・Node の版のどれかが無く、固定した Node / npm と lock から compiled ESM を再現できない | Pack の inventory が「`product/` の中身 + registry が列挙した追加 path」に完全に一致する。Pack 単体の checkout で、固定した Node / npm と lock から作った compiled ESM の digest が、公開した asset と一致する |
| CANDIDATE-PLACE-009 | 内部デプロイ (§7) | この repo の hook が、開発中の `src/cli.ts` を直接起動している | hook が、インストールしたリリース済みの `ut-tdd.mjs` を経由して起動する |
| CANDIDATE-PLACE-010 | 配る物の判定 (§4 component ルール) | ファイル名のパターンで配る物と配らない物を分ける。consumer の入口から import で到達するファイルが `dev/` に置かれる | 配る物の判定が import graph の到達性で決まる。到達するファイルはすべて `product/` 側にあり、`dev/release/` には到達しないファイルだけがある |
| CANDIDATE-PLACE-011 | review receipt の置き場 (§3.1、Issue #530、V4D-102) | review receipt が `dev/records/` に置かれても registry が通す。`dev/records/` の説明に receipt が残り、`refs/ut-tdd/receipts/` が正本だという記述と食い違う | `dev/records/` には memory・決定の記録だけが置かれ、receipt の正本は origin の `refs/ut-tdd/receipts/` にあると registry と文書が一致する。`dev/records/` 配下の receipt は誤配置として検知される |
| CANDIDATE-PLACE-012 | 移動表の検証の規則 (§4.1、2026-12-07 凍結) | 規則 1〜7 のどれかに外れた表 (`base_commit` が main の祖先でない、`from` が `base_commit` に無いか `kind` と食い違う、`to` が既に在る、移動の path が重なるか大文字小文字だけ違う、`from` の昇順でない、`.ut-tdd/` などの禁止領域を指す、余分な key がある) で、codemod が file を動かす。大文字小文字だけが違う次の 3 つの反例 (規則 4・7 を正規形で比べないと通ってしまう) を必ず含める: (a) `docs/templates/state/vmodel.json` → `README.MD` (既存の `README.md` と正規形が同じ、規則 4)、(b) 同じ `from` → `README.MD/child.json` (祖先が既存の file `README.md` と正規形が同じ、規則 4)、(c) 同じ `from` → `.GITHUB/review.json` (保護領域 `.github` の下、規則 7)。さらに、新しく作る共有の祖先同士の反例 (d) を必ず含める: (d) 例示の表の 1 件目の `to` だけを `product/Parts/templates/prompts` に変え、2 件目の `product/parts/templates/state/vmodel.json` はそのままにする (どちらの祖先も `base_commit` に無いので、既存 tree との比較だけでは通ってしまう、規則 4) | 外れた表では何も動かさずに失敗し、外れた規則が分かる。反例 (a)〜(d) はそれぞれ規則 4・4・7・4 の違反として拒否される。規則に合う表だけが実行に進む |
| CANDIDATE-PLACE-013 | 期待 tree の一致 (§4.1、2026-12-07 凍結) | exact head を作った実行と同じ checkout の再実行で一致を確かめる。実行の記録に `base_commit`・表の sha256・codemod の commit のどれかが欠ける | 別の clean checkout で同じ 3 つの入力から作り直した tree の hash が exact head の tree の hash と一致し、3 つの入力が記録に残る |
| CANDIDATE-PLACE-014 | 直列化と digest (§4.1 の「直列化」「凍結の規則」「凍結した表の一覧」) | registry から 2 回生成した表のバイト列が違う。key の順・字下げ・改行・末尾の改行・BOM のどれかが規則と違う表が通る。digest を working tree の file から求め、Windows の checkout で値が変わる。一覧の digest が、一覧が指す commit の git blob の sha256 と一致しない | 同じ registry から生成した表のバイト列が毎回同じで、`JSON.stringify(table, null, 2) + "
"` と一致する。一覧の各行の digest が `git cat-file blob <commit>:<path>` の sha256 と一致する。例示のリハーサルの表の digest は `5326d96660f1bd51c36f330e5ea7e2d68ee38525c2932c4033fa17b6261be0ca` |
| CANDIDATE-PLACE-015 | 表に書かないもの、層番号の扱い (§4.1) | `kind` が `file` / `dir` 以外 (例: `delete`) の表が通る。`schema_version` が 1 以外の表で codemod が file を動かす。連鎖 (ある move の `to` が別の move の `from` と同じ。例: `docs/test-design/harness/L9-system-test-design.md` → `docs/test-design/harness/L10-system-test-design.md` と、`docs/test-design/harness/L8-integration-test-design.md` → `docs/test-design/harness/L9-system-test-design.md` の 2 件を持つ表)、入れ替え (2 つの move の `from` と `to` が互いに逆)、合流 (2 つの move の `to` が同じ。例: v3.1 の L11 と L12 の file が v4 の L12 の同じ名前へ移る) の表が通る | 上の表はすべて何も動かさずに失敗し、外れた規則 (`kind` の値、`schema_version`、規則 4、規則 5) が分かる。層番号が変わる file は 1 件ずつ move の行として書かれた表だけが通る |
| CANDIDATE-PLACE-016 | `to` と registry の区分 (§4.1 の「表に書かないもの」) | `to` が registry の path ルールのどれにも当たらない、または 2 つ以上に当たる表が通る。表に区分の列がある | すべての move の `to` が registry の path ルールにちょうど 1 つ当たり、区分は registry から導かれる。registry (`src/schema/file-placement.ts`) の実装までは実行できない (未実行と記録する) |
| CANDIDATE-PLACE-017 | 切り替えの commit の列と Green の要件 (§4.1) | 移動の commit (exact head) で、`test-design-naming` の新しい違反の対象が、層番号が変わる move の `to` (dir ならその下の file) と一致しない (余分な違反、または欠けた違反がある)。件数と一覧が実行の記録に無い。中身の振り直しの commit の head で、この違反が 1 件以上残るか、harness-check が Green でない。削除や統合が移動の commit に混ざる | exact head の新しい違反の集合が表から導いた集合と一致し、記録に残る。振り直しの commit の head で違反が 0 件で、harness-check が Green。削除と統合は `base_commit` より前の commit にある |

## 実行環境

CANDIDATE-PLACE-001〜007 と CANDIDATE-PLACE-010 は、repo 内の fixture と実 repo の両方で実行する (実 repo に対する回帰テストを含む)。CANDIDATE-PLACE-008 は、段階 3 の canary の受入で実行する。CANDIDATE-PLACE-009 は、内部デプロイの最初の 1 歩 (canary.5 の公開後) で確認する。CANDIDATE-PLACE-012 と CANDIDATE-PLACE-013 は、工程 ④ の凍結の入口条件である再編のリハーサル (Issue #2196、README の版2.14) で、使い捨ての branch に対して実行する。CANDIDATE-PLACE-014 と 015 は、表の検証 (Issue #2234 の受入条件 2 の zod schema と、codemod の実行の前の検証) の実装 PR で、fixture の表と凍結した表の両方に対して実行する。CANDIDATE-PLACE-016 は registry の実装の後に実行する。CANDIDATE-PLACE-017 は、④-1 の本番の表で層番号が変わる move を含む切り替えで確かめる。
