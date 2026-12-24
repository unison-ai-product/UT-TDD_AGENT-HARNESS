---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_unused_export_lint
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-unused-export-lint-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-11-30
issue: 2042
---

> **L6 contract marker**: `analyzeUnusedExports(input: UnusedExportInput) => UnusedExportResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/lint/unused-export.ts` (純粋関数) と `src/lint/unused-export-inputs.ts` (I/O) を想定する。oracle は `dev/docs/test-design/harness/L7-unit/L7-unused-export-lint-test-design.md` の候補 ID `CANDIDATE-U-UNEXP-001`〜 が固定する。

# 未使用 export を増やさない lint — 関数設計 (issue #2042、親 #2040)

## 1. 目的と範囲

#2040 の B (自分のファイルの中でしか使われない export、738 件) を片づけたあとで再発させないため、「どこからも import されない export」を数えて ratchet (件数の上限、増やさない) で止める。件数は #2040 の実測 (2026-11-30、`f9b3938d`、静的解析) であり、本書は件数を固定しない。初期値は Green PR の base commit で実測する。

範囲は `src/**/*.ts` の **名前付き export** (宣言の `export`、`export { a, b }`、`export { a } from`、`export default`)。`src/` 以外の export (`dev/scripts/`、`.claude/hooks/`) は走査せず、importer としてだけ扱う。

## 2. import グラフ

### 2.1 入口 (entry) と importer

| 種別 | 対象 | 扱い |
|---|---|---|
| 入口 | `src/cli.ts`、`.claude/hooks/*.ts`、`dev/scripts/**` の `.ts` / `.mjs` / `.js`、`package.json` の `bin` の値と `scripts` の値に現れる repo 内 path (`node dev/scripts/x.ts` の形) | 入口のファイル自身の export は対象外 (外から呼ばれる面) |
| 本番 importer | 入口から推移的に到達する `src/**/*.ts`、および入口そのもの | `prod` として数える |
| test importer | `dev/tests/**/*.ts` (`dev/tests/fixtures/**` を除く) | `test` として別に数える (§3) |
| 除外 | `node_modules/**`、`.claude/worktrees/**`、`dev/tests/fixtures/**`、`dist/**`、`*.d.ts`、docs/ と product/parts/skills/ (文字列参照は §4 の allowlist で扱う) | importer にも export の対象にもしない |

`package.json` の scripts の取り出しは字句検査 (`node <path>` の `<path>` が repo 内に存在する場合だけ入口とする)。存在しない path は無視する。

本番 importer は「入口から到達する file」に限る。入口から到達しない `src` の file (孤立 file) が import している export は `used` にしない (孤立 file 同士の相互 import で使用済みに見えるのを防ぐ。#2040 D の対象を覆い隠さない)。

### 2.2 import の取り出し (構文解析)

正規表現ではなく `typescript` の `ts.createSourceFile` (構文のみ。型検査をしない) で ImportDeclaration / ExportDeclaration / CallExpression を読む。`typescript` は `package.json` の dependencies にあり、`src/lint/code-size.ts` が同じ方法を使っている。

| 形 | 扱い |
|---|---|
| `import { a, b as c } from "./x.ts"` (複数行・末尾カンマ・`type` 修飾子つきを含む) | x の `a`、`b` の使用 |
| `import x from` / `import * as ns from` | default / **x の全 export** の使用 (`ns.a` の個別追跡はしない。保守側 = 未使用とは言わない) |
| `import type { T } from` / `import { type T } from` | 使用として数える (型だけの利用も使用) |
| `import "./x.ts"` (副作用のみ) | 名前の使用にはしないが、到達性のエッジとして数える |
| `export { a } from "./x.ts"` / `export * from "./x.ts"` / `export * as ns from` | **barrel**。§4.2 |
| `import("./x.ts")` (文字列リテラルの動的 import) | x の全 export の使用 |
| `import(expr)` (式) | 解決しない。使用として数えない (§7 の限界) |
| `require("./x.ts")` (文字列リテラル) | x の全 export の使用 |

specifier の解決は `src/lint/lint-wiring.ts` の `resolveSpec` と同じ規則 (相対 path、`.js` → `.ts`、`index.ts`) に揃える。`node:` と bare specifier は repo 内に解決しないので無視する。path は `/` 区切りに正規化して比較する (Windows の `\` を `/` に直す)。

**複数行の import を取りこぼさない**: 過去の誤検出の教訓として、`src/cli.ts:82,88` は `import { admitFinalBunRetirement, type BunRetirementAdmissionReceipt, ... } from "./lint/bun-final-retirement.ts"` のように複数行で `type` 修飾子を混ぜた形を使っており、静的走査は `src/lint/bun-permanent-ban.ts` / `bun-final-retirement.ts` を「どこからも import されない」と誤って報告した。ImportDeclaration 全体を構文解析で読むことで防ぐ。oracle は `CANDIDATE-U-UNEXP-014`。

## 3. 区分

export 1 件を、使用の出所で次のいずれかに分類する。上から順に判定する。

| 区分 (`category`) | 定義 | 扱い |
|---|---|---|
| `used` | 本番 importer (入口から到達する `src/**` の別 file、`dev/scripts/**`、`.claude/hooks/**`) のどれかが import している | 数えない |
| `test-only` | 本番 importer からは import されず、`dev/tests/**` からだけ import される | **advisory**。件数と上位 20 件を報告し、ratchet しない |
| `file-local` | どこからも import されず、自分の file の中で参照されている (宣言以外の同名 Identifier の出現がある) | **ratchet 対象** (#2040 B) |
| `unreferenced` | どこからも import されず、自分の file の中でも参照されない | **ratchet 対象** (#2040 A) |

`file-local` と `unreferenced` の判別は、同じ file の SourceFile 内の同名 Identifier の出現で決める (字句。shadowing は区別しない。外れても `file-local` 側に倒れ、どちらも ratchet 対象なので合計は変わらない)。

`test-only` を advisory にする理由は、#2040 C (388 件) の「残す / 消す」判定が control により別に行われ、その前に fail させると削除 PR と衝突するため。C の「残す」が確定した export は、判定後に allowlist (§4) へ issue 番号つきで移せる。→ §9 Q1。

## 4. 例外

### 4.1 allowlist

`docs/governance/unused-export-allowlist.json` に明示する。**ワイルドカードを許さない** (path も export 名も完全一致)。

```json
{ "schema_version": "unused-export-allowlist.v1",
  "entries": [ { "path": "src/x/registry.ts", "export": "handlerX", "reason": "src/cli/handlers.ts が文字列キー x で参照する (#NNN)" } ] }
```

- `reason` は空・空白だけ・10 文字未満を許さない。理由の無い entry は `unused-export-allowlist-no-reason` で fail-close。
- entry が実在しない export を指す、または実は `used` である場合は `unused-export-allowlist-stale` で fail-close (棚卸しを強制する。`lint-wiring.ts` の `staleDeferred` と同じ考え方)。
- entry は `(path, export)` の昇順で一意。重複は `unused-export-allowlist-duplicate`。
- allowlist の export は区分の判定の前に除外し、ratchet の件数に数えない。
- 解析不能・schema 違いは `unused-export-allowlist-unreadable` (fail-close。空とみなさない)。

### 4.2 barrel の re-export

barrel (`export { a } from "./x.ts"`、`export * from "./x.ts"`) は、**barrel 経由の import を定義元の使用に伝播させる**。

- `import { a } from "./barrel.ts"` は、barrel が `export { a } from "./x.ts"` なら x の `a` の使用になる。`export *` は名前を引き継ぐので同様に伝播させる (`default` は `export *` で引き継がない。ECMAScript の規則どおり)。
- 別名の re-export: barrel が `export { a as renamed } from "./y.ts"` のとき、barrel の `renamed` の使用は y の `a` の使用に変換する (公開名 → 定義元の名前)。y の `renamed` という名前を探さない。
- namespace の re-export: barrel が `export * as ns from "./x.ts"` のとき、barrel の `ns` の使用は x の全 export の使用とする (§9 Q3 の namespace import と同じ規則)。
- barrel の名前に対する namespace import (`import * as b from "./barrel.ts"`) は、barrel が再公開する全名前の使用とし、上の規則で定義元まで伝播させる。
- 伝播は推移的に行う (barrel → barrel → 定義元)。
- barrel 自身の re-export 宣言は export の件数に数えない (再公開であり定義ではない)。barrel を経由しても誰も使わない `a` は、定義元の `a` が数えられる。
- 循環 re-export は訪問済み集合で打ち切る。

### 4.3 文字列キー・registry

文字列リテラルで参照される export (registry の key など) は静的には解決しない。registry の値が名前つき export を import している形は §2.2 で `used` になる。解決できないものは **allowlist に理由つきで列挙する** (自動推測しない)。

## 5. ratchet

- baseline: `docs/governance/unused-export-baseline.json` (置き場と縮小のみの規則は `code-size-gate.md` §5 と揃える)。

```json
{ "schema_version": "unused-export-baseline.v1", "counts": { "unreferenced": 0, "file-local": 0 } }
```

- **初期値**: 本文に固定しない。Green PR の base commit で測って記録する (#2040 の実測の目安は A 19、B 738。#2040 の A / B の PR が先に merge されていれば、ほぼ 0 になる)。
- 実測が baseline の `counts[category]` を**超える**: `unused-export-grown` (fail-close)。finding の `subject` に増えた export の `path#name` を最大 20 件出す。増えた export は、adapter が merge-base の source を同じ規則で測った区分の集合 (下の改ざん対策と同じ実測を 1 回だけ使う) と、現在の集合の差分で決める。counts だけからは決めない。merge-base の実測が得られないときは、その区分の export を `(path, name)` の昇順で最大 20 件出し、subject に `base-unavailable` を付ける。
- 実測が baseline を**下回る**: `unused-export-baseline-stale` (fail-close)。同じ PR で baseline を実測値まで下げる。専用の更新 CLI は作らず、`ut-tdd doctor` の messages に更新後の JSON を出し、手で書き換える (現行の `DoctorScope` は `full` / `toolchain` だけなので、`--scope unused-export` は使わない)。
- 実測 == baseline: pass。
- **baseline の改ざん対策**: `git merge-base HEAD origin/main` の commit の baseline を比較元とし、`counts` を増やす変更は `unused-export-baseline-grown` (fail-close)。比較元が無い初回は、比較を省かず merge-base の source を同じ規則で測った値と照合する (`zero-trust-download-lint.md` §6.1 と同じ)。
- 解析不能・schema 違い・走査対象が 0 件: `unused-export-input-unreadable` (fail-close。空 = 違反なし、とみなさない)。`subject` で原因を区別する: `baseline-missing` (file が無い)、`baseline-corrupt` (parse が `null`)、`merge-base-unavailable` (`git merge-base` の失敗、または merge-base の baseline と source の両方が読めない)、`no-sources`。
- **severity の適用範囲**: `UNUSED_EXPORT_SEVERITY` (`advisory` / `fail-close`) が効くのは **`unused-export-grown` だけ**である。`advisory` のとき grown は messages に出して `ok` を落とさない。それ以外の rule (`unused-export-baseline-stale`、`unused-export-baseline-grown`、`unused-export-input-unreadable`、`unused-export-allowlist-*`) は入力と台帳の整合性の違反であり、severity にかかわらず常に fail-close とする。advisory の段階でも、壊れた allowlist や引き上げた baseline を通さない。

## 6. 関数のシグネチャ

| Function | Signature | pre | post | oracle |
|---|---|---|---|---|
| `extractModuleEdges` | `extractModuleEdges(source: ScanSource) => ModuleEdges` | `source.path` は repo 相対 `/` 区切り | §2.2 の import / re-export / 動的 import | `001`〜`008`、`024` (b) |
| `classifyExports` | `classifyExports(graph: ModuleGraph, allowlist: AllowlistEntry[]) => ExportRecord[]` | graph は §2.1 の入口から構築済み | §3 の区分。barrel を §4.2 の規則 (別名・namespace の re-export を含む) で伝播 | `009`〜`016`、`028` |
| `analyzeUnusedExports` | `analyzeUnusedExports(input: UnusedExportInput) => UnusedExportResult` | §7 の Pre | `{ ok, findings, counts, advisory }`。severity は §5 の適用範囲で grown だけに効かせる | `017`〜`022`、`027` |
| `parseUnusedExportBaseline` / `parseUnusedExportAllowlist` | `(sourceText: string) => T \| null` | 文字列 | 解釈できなければ `null` | `023` |
| `loadUnusedExportSources` | `loadUnusedExportSources(repoRoot: string) => { sources: ScanSource[]; entries: string[]; unreadable: string[] }` | repo root (`\` 区切り・`\\?\` 前置の Windows 形も可) | §2.1 の対象。各 `ScanSource.path` を repoRoot からの repo 相対 `/` 区切りに正規化して返す (`extractModuleEdges` の pre を満たすのはこの関数の責務)。書き込まない | `024`、`025` |
| `checkUnusedExport` | `checkUnusedExport(repoRoot: string) => { messages: string[]; ok: boolean }` | repo root | adapter を合成し `analyzeUnusedExports` を呼ぶ。`UNUSED_EXPORT_SEVERITY` を §5 の適用範囲で適用 | `026` |

型: `ScanSource = { path: string; text: string }`、`ExportRecord = { path: string; name: string; category: "used" | "test-only" | "file-local" | "unreferenced"; allowlisted: boolean }`、`Finding = { rule: string; subject: string }`。

## 7. 不変条件と限界

- Pre: 入力は ScanSource の列、入口の集合、allowlist、baseline、比較元 baseline (無ければ `null`)、severity。
- Post: `ok` は fail-close の finding が 0 件のときだけ true。finding は `(rule, subject)` の昇順で一意。同じ入力から同じ出力 (入力順に依存しない)。
- Invariant: ネットワークを使わず、書き込まない。複数行・`type` 修飾子つきの import を取りこぼさない (§2.2)。
- 限界: `import(expr)`、`ns.a` の個別追跡、`docs/` / `product/parts/skills/` からの文字列参照は解決しない。これらは「使用と数えない」側 = 件数が増える方向の誤差で、allowlist で吸収する。逆方向 (使われているのに未使用と数えない) の誤差だけが危険であり、構文解析と barrel の伝播はそのためにある。

## 8. 配線と段階

- doctor の check 名は `unused-export`。`src/doctor/check-definition-groups.ts` の `full(...)` に、`code-size` と同じ形で `full("unused-export", () => checkUnusedExport(deps.repoRoot))` を登録し、`src/doctor/profiles.ts` の check 名の一覧にも `unused-export` を足す (`source-full` で動かす。`source-doc-lane` と toolchain プロファイルでは動かさない)。CI は既存の `harness-check` の doctor に含まれるので、専用 job は作らない。
- 段階 (`zero-trust-download-lint.md` §7 に倣う): (1) 契約 PR (本書と L7)、(2) 登録 + Red PR (実 repo を読む oracle は `src/doctor/test-repository-isolation.ts` の `repositoryReadContracts` へ登録)、(3) Green PR: 純関数 + adapter + 初期 baseline + doctor 配線を `advisory` で、(4) 昇格 PR: 誤検出が無いことを確かめ `UNUSED_EXPORT_SEVERITY` を `fail-close` へ (1 行の変更)。昇格の条件は、(i) 昇格 PR の base で `ut-tdd doctor` の `unused-export` が grown を出していないこと、(ii) advisory の期間に出た grown の subject を 1 件ずつ見て、誤検出 (実は使われている) が 0 件であること。PR 本文に (i) の doctor 出力と (ii) の確認した subject の一覧を証跡として残す。baseline があるので、昇格しても main は落ちない。#2040 は「B の PR と同じか直後」に ratchet を入れる前提なので、B の PR が先に merge されるなら (3) と (4) を同じ PR にまとめてよい。
- `src/lint/lint-wiring.ts` (module 単位の到達性) は変えない。`unused-export` は export 単位で、役割が違う。Green 前の `unused-export` / `unused-export-inputs` は `DEFERRED_LINTS` に理由つきで登録する (`zero-trust-download` と同じ)。
- 専用 CLI は作らない。

## 9. 論点の決定 (control、2026-11-30)

- Q1: `test-only` は advisory のまま残す。#2040 C の判定 (#2041、#2040 のコメント) で「消す」とした分を削除したあとに、件数を見て ratchet へ入れるかを決め直す。それまでは fail させない。
- Q2: `dev/scripts/` と `.claude/hooks/` の export は対象にしない。どちらも入口であり、export は外から呼ばれる面ではないため。importer としてだけ扱う。
- Q3: namespace import は、そのモジュールの全 export を使用とみなす。個別に追跡すると、文字列での参照の取りこぼしと同じ種類の誤検出を生む。誤検出 (消してよくないものを未使用と出すこと) を避ける側に倒す。
- Q4: 孤立 file からの import は `used` にしない規則を保つ。緩い設定は作らない。件数が押し上がるのは、Green の base で測る baseline に吸収される。#2040 D の削除が進めば、baseline は下がる。oracle 016 の期待はこの規則で固定する。

## 10. 根拠

- issue #2042、#2040 (実測と誤検出の記録)、`src/lint/lint-wiring.ts` (import グラフの規則)、`code-size-gate.md` §5 (baseline の縮小のみ)、`zero-trust-download-lint.md` §6〜§7 (比較元と段階)。
