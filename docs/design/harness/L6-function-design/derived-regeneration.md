---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_derived_regeneration
pair_artifact: docs/test-design/harness/L7-derived-regeneration-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
issue: 2087
---

> **L6 contract marker**: `planRegenerate(input: RegenerateInput) => RegeneratePlan` と `applyRegeneratePlan(plan, io) => RegenerateResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/derive/regenerate.ts` (純粋関数)、`src/derive/regenerate-io.ts` (file の I/O adapter)、`src/derive/generators.ts` (generator の表。非公開で、入口は `regenerate` だけ)、CLI は `src/cli/regenerate.ts`。oracle は `docs/test-design/harness/L7-derived-regeneration-test-design.md` の候補 ID `CANDIDATE-U-DERIVE-001`〜 が固定する。

# 派生する一覧の再生成 — 関数設計 (issue #2087、親 #530、UTV4-FR-080 / UTV4-AC-096)

## 1. 目的と範囲

UTV4-FR-080: 派生する一覧 (要件の trace 表・受入 catalog・進捗の一覧・Office / Google 文書の書き出しなど、正本から作れる一覧や表) は手で編集しない。再生成のコマンドを派生物全体で 1 本にし、CI は「再生成しても差分が出ない」ことを確かめる。派生物は生成元 identity と「編集禁止」を持つ。出口 (UTV4-AC-096): (a) 派生物を手で編集して commit すると、再生成で差分が出て CI が fail する。(b) 再生成のコマンドが 1 本に定まらなければ受け付けない。(c) 生成元 identity または「編集禁止」を持たない派生物は、派生物として受け付けない。

実測 (origin/main `2e9a7a96c`、2026-12-01):

- 再生成のコマンドは無い。`package.json` の scripts、`scripts/`、`.github/workflows/` に再生成・生成の入口は 1 本も無く、`src/cli.ts` に `regenerate` の command も無い。
- `docs/governance/candidates/v4-roadmap/trace/AC_COVERAGE.md` は「生成元は無い。再生成の仕組みは UTV4-FR-080 の範囲」と自分で書いている (111 行の AC 表)。`REQUIREMENT_COVERAGE.md` も同じ形の表で、`補足`・`旧版の割当` など**正本から導けない列**を含む。
- Office 書き出しの純関数は `src/export/document-export.ts` (`docs/design/harness/L6-function-design/canonical-document-export.md`) にあるが、再生成の入口には繋がっていない。
- FR-084 (#2074、`autofix-before-fail.md`) は、本コマンドをクラス D として予約している。D は「未実装。実装されたとき改訂して『再生成して差分が出ない』ことを検証に足す」と書き、生成物 (先頭に「編集禁止」の生成元 marker を持つ file) を A / B / C の対象外にしている。本書はその接続点 (§8) を定める。

範囲外: FR-081 (ロードマップの正本)、FR-082 (次の作業の選定)、FR-084 本体 (自動修正)、FR-064 (CI の job 構造)。xlsx / pptx の書き出し (§9 Q2)。

## 2. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| コマンド | **`ut-tdd regenerate` の 1 本**。別名 (alias) を持たない。引数: 既定は書く (write)、`--check` は読み取り専用、`--only <id>` は登録簿の entry を 1 つに絞る、`--json` は `regenerate-result.v1` を出す。`--only` は別のコマンドではなく同じコマンドの絞り込み | FR-080 本文「再生成のコマンドを派生物全体で 1 本」 |
| 登録簿 | tracked の `docs/governance/derived-registry.json` が**唯一の登録簿**。entry は `id`、`output` (repo 相対 path)、`sources[]` (repo 相対の file path。glob と directory は v1 では不可)、`generator` (generator の id と整数の版 `<id>@<n>`)、`format` (v1 は `markdown` だけ)。entry ごとの `command` 欄は禁止 | 登録簿が複数あると「1 本」が崩れる |
| generator | `src/derive/generators.ts` の表に登録された純粋関数だけ。表は非公開 module で、`regenerate` 以外から import しない (構造で 1 本を保証し、文字列検出は補助にする。§6) | AC-096 (b) |
| stale の正 | `derived-stale` の判定は **`planRegenerate` が作る期待値と現物の byte 比較だけ**を正にする。印の `source_digest` は file 単体で出自を示すためのもので、判定の別の基準にはしない (印も出力の一部なので、digest がずれれば期待値と必ず違う) | 判定基準の二重化を避ける |
| 既存の手書きの file | write は、output が存在し**印が無い**とき書かず `derived-marker-missing` で止まる (手書きの内容を黙って消さない)。手書きの表を派生物にするときは、手書きの file を削除して同じ commit で `ut-tdd regenerate` を実行する | 部分導出 (手書き列の混在) の禁止と整合 |
| 派生物の連鎖 | ある entry の source が別の entry の output であることを禁止する (`derived-source-is-derived`)。順序の定義を持たない | v1 の単純さ |
| 部分導出 | 禁止。1 つの file の中に導出する部分と手書きの部分を混ぜない。正本から導けない列は、別の手書きの source file に切り出し、派生物は file 全体を導出にする | 手書き領域は drift 源 |
| 範囲 (v1) | text の `markdown` 出力だけ。`json` / `csv` は、消費側が印を許容することを確かめたうえで `format` を足す (§9 Q3)。xlsx / pptx は byte の決定性が示されるまで登録不可 (§9 Q2) | 消費側を壊さない |

## 3. 印 (生成元 identity と「編集禁止」)

`markdown` の派生物は、先頭 5 行以内に、次の 1 行の HTML コメントを持つ。

```
<!-- ut-tdd:derived v1 | id=<entry id> | generator=<generator id>@<n> | source_digest=sha256:<64 桁の hex> | 編集禁止: `ut-tdd regenerate` で再生成する -->
```

- 印の読み取り (`parseDerivedMarker`) は、先頭 5 行のうち行全体がこの形で始まる行だけを印とする。他の文書の本文や code fence の中に同じ文字列があっても、先頭 5 行の外なら印ではない。
- 必須の要素は `ut-tdd:derived v1`、`id`、`generator`、`source_digest`、リテラルの `編集禁止`。どれかが欠ければ `derived-source-identity-missing` (出自の欠落) か `derived-marker-missing` (印そのものが無い、または `編集禁止` が無い) になる (§5)。
- `sources` は印に書かない (登録簿だけが持つ。二重の正本を作らない)。
- `source_digest` は `sha256(generator id@n + "\n" + 各 source を path の code point 昇順に並べた "<path>\t<sha256>\n" の連結)`。各 source の sha256 は、改行を LF に正規化したバイト列の hash。generator の版を入れるので、generator を変えると digest が変わる。
- FR-084 の「生成物 (先頭に「編集禁止」の生成元 marker を持つ file)」は、この印 (`ut-tdd:derived` と `編集禁止` を同じ行に持つ) を指す。

## 4. 決定性

出力は、source のバイトと generator の版だけで決まる。次を契約にする。

- 時刻・乱数・絶対 path・環境変数・locale・cwd・OS の改行を出力に入れない。
- 並べ替えは code point 順 (`localeCompare` を使わない)。path は POSIX 区切り (`/`)。ファイル system の列挙順に依存しない。
- 出力は LF、末尾の改行はちょうど 1 つ (FR-084 のクラス A が何も直さない形)。
- `planRegenerate` の「純粋」は、**書き込みをしない。読み取りは注入した reader 経由だけ**。
- 同じ入力で generator を 2 回呼び、結果が違えば `derived-nondeterministic` (同一プロセスでの安い健全性検査であり、環境差の保証は上の規則で行う)。

## 5. 検出する違反 (`finding.rule`)

1 つの output につき、次の順で最初に当たる 1 つを主たる違反とする (印の欠落と stale を二重に出さない)。entry・登録簿全体の違反は別に出す。

| rule | 条件 | write の扱い |
| --- | --- | --- |
| `derived-marker-missing` | output が存在し、先頭 5 行に印が無い、または `編集禁止` が無い | その output を書かない (手書きの内容を守る) |
| `derived-source-identity-missing` | 印はあるが `id` / `generator` / `source_digest` のどれかが欠ける、または形が不正 | 書く (印を完全な形に直す) |
| `derived-source-identity-mismatch` | 印の `id` / `generator` / `source_digest` が登録簿と source から導いた期待値と違う | 書く |
| `derived-stale` | 印は期待値と一致するが、byte 比較で本文が違う。または output が存在しない (`reason: "output-absent"`) | 書く (手編集は上書きされる。`overwrittenManualEdit` を結果に載せる) |

entry・登録簿の違反 (これらがあると、write は**何も書かない**):

| rule | 条件 |
| --- | --- |
| `derived-path-invalid` | output / source が repo の外 (`..`、絶対 path)、または `.ut-tdd/`・`node_modules/` の下 |
| `derived-duplicate-output` | 2 つの entry が同じ output を持つ |
| `derived-generator-unknown` | `generator` が表に無い、または版が表に無い |
| `derived-source-missing` | source が存在しない |
| `derived-source-is-derived` | source が別の entry の output である |
| `derived-nondeterministic` | §4 の 2 回呼びが一致しない |
| `derived-multiple-commands` | §6 のいずれか |
| `derived-unregistered` | 登録簿に無い file が、先頭 5 行に印を持つ |

## 6. 「1 本に定まらない」の検出 (AC-096 (b))

次のどれかがあれば `derived-multiple-commands` で受け付けない。

1. 登録簿の entry が `command` 欄 (または `script` / `run` など、生成の実行方法を持つ欄) を持つ。
2. CLI に `regenerate` 以外の、派生物を書く command がある、または `regenerate` に別名がある (`ut-tdd` の command 一覧の検査)。
3. `package.json` の scripts、`scripts/`、`.github/workflows/` が、`src/derive/generators.ts` の generator を `regenerate` を通さず直接呼ぶ (構造で入口を 1 つにしたうえでの補助の文字列検査)。`ut-tdd regenerate [--check] [--only <id>] [--json]` の呼び出しは許す。

## 7. 入力と結果

```ts
interface RegisteredEntry { id: string; output: string; sources: string[]; generator: string; format: "markdown"; }
interface RegenerateInput {
  registry: RegisteredEntry[];               // 登録簿の parse 済みの値
  read: (path: string) => string | null;     // 注入する reader。無ければ null
  generators: Record<string, (sources: { path: string; text: string }[]) => string>;
  commandSurface: { cliCommands: string[]; packageScripts: Record<string,string>; workflowTexts: string[] };
  scan: { path: string; head: string }[];   // repo の markdown の path と先頭 5 行 (`derived-unregistered` の検出用)
  only?: string;
}
interface RegenerateResult {
  schema_version: "regenerate-result.v1";
  mode: "write" | "check";
  changed: { id: string; output: string; overwrittenManualEdit: boolean }[];   // write: 書いた / check: 期待値と違う
  unchanged: string[];
  findings: { rule: string; subject: string }[];   // subject は output か entry id か command 名
  ok: boolean;                                     // findings が 0 件のときだけ true
}
```

- 終了コード: 0 = 違反なし (`--check` では差分 0。write では違反なしで書き終えた)、1 = 違反あり (`--check` で差分があるのも 1)、2 = 使い方・内部の error (doctor の singleton の 2 とは別の意味で、本 command は singleton を使わない)。
- 並び順は `changed` と `unchanged` が output の code point 昇順、`findings` が (`rule`、`subject`) の昇順。
- write の順序: 登録簿・entry の違反が 1 件でもあれば何も書かない。無ければ、`derived-marker-missing` の output を除き、期待値と違う output だけを書く。書くのは output だけで、source、他の file、git (`add` / `commit` / `stash` / `checkout` / `reset`) には触れない。
- `--check` は何も書かない。CI の clean な checkout に対して実行する。

## 8. FR-084 (#2074) のクラス D との接続

- クラス D は、`planRegenerate` と `applyRegeneratePlan` を呼ぶ。autofix は独自の再生成を持たない。D が直した file は `changed` の output であり、autofix の `fixed` に `classes: ["D"]` で載る。
- D の検証 (直してよい証明) は、「適用後に `planRegenerate` を再実行して `changed` が空、`findings` が空」。これで FR-084 本書の改訂点 (D の検証に「再生成して差分が出ない」を足す) が決まる。FR-084 の改訂は FR-084 側の PR で行い、本書は改訂しない。
- `isDerivedFile(path, registry, headText)` は、**登録簿の output に一致する、または先頭 5 行に印がある**の和集合で true を返す共通関数とする (印が消えた派生物が A / B / C に巻き込まれないため)。autofix の A / B / C は、この関数が true の file を対象外にする。
- 出力が「末尾の改行がちょうど 1 つ」なので、クラス A は派生物に何も足さない。
- 並行 PR の衝突: 同じ source を触る PR は `source_digest` の行で衝突する。衝突したら `ut-tdd regenerate` を実行して解消する (手で digest を直さない)。

## 9. 段階と未決

- 段階: (1) 契約 PR (本書と L7)、(2) Red PR (AC-096 (a)(b)(c) を判定する test)、(3) Green PR (純関数 + adapter + CLI + 登録簿 + CI の `ut-tdd regenerate --check` の 1 step)。CI の job の置き場は FR-064 の job 構造に従い、本書は決めない。決めるのは、どこに置いても `--check` の意味が §7 のとおりであることだけ。
- 決定 (advisor claude-fable-5-2 に design で相談、2026-12-01): 骨格 (CLI 1 本・登録簿 1 つ・`--check`・非公開の generator 表) は維持。反映した指摘は、判定基準を byte 比較に一本化、`sources` を印から除く、`isDerivedFile` を和集合に、write が印の無い既存 file を上書きしない、部分導出の禁止、code point 順と POSIX path、連鎖の禁止、`--only` は別名ではないこと、`planRegenerate` の純粋の定義。

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | 初期に登録する file の選定。`AC_COVERAGE.md` / `REQUIREMENT_COVERAGE.md` は導けない列 (旧版の割当、補足、状態) を含むため、そのままは登録できない | Green の前に列ごとの導出可否を実測する。導けない列は手書きの source file に切り出す (§2 の部分導出の禁止) |
| Q2 | xlsx / pptx は zip の byte が決定的か未実測 | 決定性が示されるまで登録不可。示されたら `format` を足す別 slice |
| Q3 | `json` / `csv` の印の置き場 (`_derived`、`#` 行) と、消費側 (parser、schema) の許容 | v1 は `markdown` だけ。消費側を実測してから `format` を足す |
