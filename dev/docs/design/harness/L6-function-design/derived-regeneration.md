---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_derived_regeneration
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-derived-regeneration-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-01
issue: 2087
---

> **L6 contract marker**: `planRegenerate(input: RegenerateInput) => RegeneratePlan` と `applyRegeneratePlan(plan, io) => RegenerateResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/derive/regenerate.ts` (純粋関数)、`src/derive/regenerate-io.ts` (file の I/O adapter)、`src/derive/generators.ts` (generator の表。非公開で、入口は `regenerate` だけ)、CLI は `src/cli/regenerate.ts`。oracle は `dev/docs/test-design/harness/L7-unit/L7-derived-regeneration-test-design.md` の候補 ID `CANDIDATE-U-DERIVE-001`〜 が固定する。

# 派生する一覧の再生成 — 関数設計 (issue #2087、親 #530、UTV4-FR-080 / UTV4-AC-096)

## 1. 目的と範囲

UTV4-FR-080: 派生する一覧 (要件の trace 表・受入 catalog・進捗の一覧・Office / Google 文書の書き出しなど、正本から作れる一覧や表) は手で編集しない。再生成のコマンドを派生物全体で 1 本にし、CI は「再生成しても差分が出ない」ことを確かめる。派生物は生成元 identity と「編集禁止」を持つ。出口 (UTV4-AC-096): (a) 派生物を手で編集して commit すると、再生成で差分が出て CI が fail する。(b) 再生成のコマンドが 1 本に定まらなければ受け付けない。(c) 生成元 identity または「編集禁止」を持たない派生物は、派生物として受け付けない。

実測 (origin/main `2e9a7a96c`、2026-12-01):

- 再生成のコマンドは無い。`package.json` の scripts、`dev/scripts/`、`.github/workflows/` に、FR-080 の派生一覧を再生成する入口は 1 本も無く (`build` と `dev/scripts/build-node.mjs`、`node-generation-ci.mjs` は別の目的の build / CI であり対象外)、`src/cli.ts` に `regenerate` の command も無い。
- `dev/docs/governance/candidates/v4-roadmap/trace/AC_COVERAGE.md` は「生成元は無い。再生成の仕組みは UTV4-FR-080 の範囲」と自分で書いている (111 行の AC 表)。`REQUIREMENT_COVERAGE.md` も同じ形の表で、`補足`・`旧版の割当` など**正本から導けない列**を含む。
- Office 書き出しの純関数は `src/export/document-export.ts` (`dev/docs/design/harness/L6-function-design/canonical-document-export.md`) にあるが、再生成の入口には繋がっていない。
- FR-084 (#2074、`autofix-before-fail.md`) は、本コマンドをクラス D として予約している。D は「未実装。実装されたとき改訂して『再生成して差分が出ない』ことを検証に足す」と書き、生成物 (先頭に「編集禁止」の生成元 marker を持つ file) を A / B / C の対象外にしている。本書はその接続点 (§8) を定める。

範囲外: FR-081 (ロードマップの正本)、FR-082 (次の作業の選定)、FR-084 本体 (自動修正)、FR-064 (CI の job 構造)。xlsx / pptx の書き出し (§9 Q2)。

## 2. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| コマンド | **`ut-tdd regenerate` の 1 本**。別名 (alias) を持たない。引数: 既定は書く (write)、`--check` は読み取り専用、`--only <id>` は登録簿の entry を 1 つに絞る、`--json` は `regenerate-result.v1` を出す。`--only` は別のコマンドではなく同じコマンドの絞り込み | FR-080 本文「再生成のコマンドを派生物全体で 1 本」 |
| 登録簿 | tracked の `dev/docs/governance/derived-registry.json` が**唯一の登録簿**。entry は `id`、`output` (repo 相対 path)、`sources[]` (repo 相対の file path。glob と directory は v1 では不可)、`generator` (generator の id と整数の版 `<id>@<n>`)、`format` (v1 は `markdown` だけ)。entry ごとの `command` 欄は禁止 | 登録簿が複数あると「1 本」が崩れる |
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

- 印の読み取り (`parseDerivedMarker`) は、**印候補の検出**と**完全な identity の検証**を分ける。
  1. 印候補 = 先頭 5 行のうち、文字列 `ut-tdd:derived` を含む行 (版 `v1` / `v2` によらない)。先頭 5 行の外にある同じ文字列 (他の文書の本文や code fence の中) は印候補ではない。
  2. 印候補が無い → `derived-marker-missing`。印候補はあるがリテラルの `編集禁止` を含まない → `derived-marker-missing`。
  3. 印候補に `編集禁止` があるが、`ut-tdd:derived v1`・`id`・`generator`・`source_digest` (`sha256:` + 64 桁の小文字 hex) のどれかが欠ける、または形が不正 (`v2`、hex が 63 桁など) → `derived-source-identity-missing`。
  4. 完全な印は §5 の期待値と比較され、違えば `derived-source-identity-mismatch`、一致すれば本文を byte 比較する。
- `sources` は印に書かない (登録簿だけが持つ。二重の正本を作らない)。
- output の組立式 (`renderDerived`): `output = marker + "\n\n" + body`。`marker` は上の 1 行 (行末の改行を含まない)、`body` は generator の返す text の CRLF を LF に直し、末尾の改行をすべて取り除いたうえで LF を 1 つだけ足したもの (§4)。したがって印は 1 行目、2 行目は空行、本文は 3 行目から始まり、末尾の改行はちょうど 1 つ。
- `source_digest` は `sha256(generator id@n + "\n" + 各 source を path の code point 昇順に並べた "<path>\t<sha256>\n" の連結)`。各 source の sha256 は、改行を LF に正規化したバイト列の hash。generator の版を入れるので、generator を変えると digest が変わる。
- FR-084 の「生成物 (先頭に「編集禁止」の生成元 marker を持つ file)」は、この印 (`ut-tdd:derived` と `編集禁止` を同じ行に持つ) を指す。

## 4. 決定性

出力は、source のバイトと generator の版だけで決まる。次を契約にする。

- 時刻・乱数・絶対 path・環境変数・locale・cwd・OS の改行を出力に入れない。
- 並べ替えは code point 順 (`localeCompare` を使わない)。path は POSIX 区切り (`/`)。ファイル system の列挙順に依存しない。
- 出力は LF、末尾の改行はちょうど 1 つ (FR-084 のクラス A が何も直さない形)。
- `src/derive/regenerate.ts` は、`process.env`、`process.cwd()`、`node:os`、`Date`、`Math.random`、`crypto.randomUUID` を参照しない (環境・時刻・乱数に触れられない境界を作る)。
- `planRegenerate` の「純粋」は、**書き込みをしない。読み取りは注入した reader 経由だけ**。
- 同じ入力で generator を 2 回呼び、結果が違えば `derived-nondeterministic` (同一プロセスでの安い健全性検査であり、環境差の保証は上の規則で行う)。

## 5. 検出する違反 (`finding.rule`)

1 つの output につき、次の順で最初に当たる 1 つを主たる違反とする (印の欠落と stale を二重に出さない)。entry・登録簿全体の違反は別に出す。

| rule | 条件 | write の扱い |
| --- | --- | --- |
| `derived-marker-missing` | output が存在し、先頭 5 行に印候補が無い、または印候補に `編集禁止` が無い (§3 の 2) | その output を書かない (手書きの内容を守る) |
| `derived-source-identity-missing` | 印候補に `編集禁止` はあるが、`v1`・`id`・`generator`・`source_digest` のどれかが欠ける、または形が不正 (§3 の 3) | 書く (印を完全な形に直す) |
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

## 6. 「1 本に定まらない」の検出 (AC-096 (b)) と CI の配線の検査

`commandSurface` は次の名前つきの入力を持つ (§7)。

- `cli`: ut-tdd の command の一覧。各要素は `{ name, derivedWriter }`。`derivedWriter` は、その command が派生物を書くかを command の定義が宣言する値で、`regenerate` だけが true にできる。通常の command (`status` など) は false。
- `scripts`: `dev/scripts/` 配下の file の `{ path, text }`。
- `packageScripts`: `package.json` の scripts。
- `workflows`: `.github/workflows/*.yml` の `{ name, text }`。

次のどれかがあれば `derived-multiple-commands` で受け付けない (`subject` は該当する entry id・command 名・script の path・workflow 名)。

1. 登録簿の entry が `command` 欄 (または `script` / `run` など、生成の実行方法を持つ欄) を持つ。
2. `cli` に、`name` が `regenerate` でなく `derivedWriter = true` の command がある (別名、または派生物を書く追加の command)。`derivedWriter = false` の command は無関係。
3. `scripts`・`packageScripts`・`workflows` の text が、`src/derive/generators` の generator を `regenerate` を通さず直接 import / 実行する (構造で入口を 1 つにしたうえでの補助の文字列検査)。`ut-tdd regenerate [--check] [--only <id>] [--json]` の呼び出しは許す。

### 6.1 CI の失敗の伝播 (AC-096 (a) の「CI が fail する」)

`analyzeRegenerateCiWiring(workflows, runScript) => Finding[]` は、workflow の YAML から次を判定する。実 repo を読まない (実 repo への適用は Green 後)。YAML の解析は純粋で、集約 job の script を実行する部分だけが注入した `runScript(script: string, env: Record<string, string>) => number` (終了値を返す) を呼ぶ。本番の `runScript` は `bash -e` (GitHub Actions の Linux runner で `shell:` を省いた `run:` の既定と同じ) を起動する adapter で、unit test は 027 で実際の `bash -e` を使う (CI の Linux と Windows の Git Bash の両方にあり、027 はこの oracle だけが process を起動する)。

静的な rule (YAML だけから判定する):

| rule | 条件 |
| --- | --- |
| `derived-ci-missing` | `ut-tdd regenerate --check` を実行する step がどの job にも無い |
| `derived-ci-partial` | `--check` の step が `--only` を伴う (全 entry を検査しない。CI は全 entry を 1 回の `ut-tdd regenerate --check` で検査する) |
| `derived-ci-multiple-check` | `ut-tdd regenerate --check` を実行する step が 2 つ以上ある (CI の検査を 1 本の step に限る。複数の job が独立に失敗しうる配線を持ち込まない) |
| `derived-ci-write-mode` | `--check` を伴わない `ut-tdd regenerate` を実行する step がある (CI で書かない) |
| `derived-ci-continue-on-error` | `--check` の step または job に `continue-on-error: true` がある |
| `derived-ci-skippable` | `--check` の step に `if:` がある、またはその job の `if:` が `pull_request` を除外しうる (`always()` は可) |
| `derived-ci-not-required` | `--check` の job が、集約 job `harness-check` の `needs` に含まれない |
| `derived-ci-swallowed` | `--check` の step の command が終了値を握り潰す (`ut-tdd regenerate --check \|\| true`、`\|\| :`、`; true`、同じ step 内の `set +e`) |
| `derived-ci-aggregate-ignores` | 集約 job の `run:` を持つ step のうち、`env:` (step・job・workflow の合成。step が job に、job が workflow に優先) に、値がちょうど `${{ needs.<id>.result }}` (`<id>` は `--check` の job の id) である変数を持つ step (以下「参照 step」) が 1 つも無い (集約が `if: always()` で動くため、`needs` に加えるだけでは失敗が伝わらない) |
| `derived-ci-unsupported-expression` | 参照 step はあるが「評価可能な step」(下記) が 1 つも無く、参照 step のどれかが、合成した `env:` に上の形以外の `${{ ... }}` 式を値に持つ変数、または `run:` の本文に `${{` を持つ (fail-closed。解釈できない式は実行検査の入力にしない) |

**検査の対象は参照 step だけ** (2026-12-04 改訂、#2159)。集約 job の参照 step 以外の step (他の job の結果だけを見る step、`toJSON(needs)` を渡して script を実行する step など) は、式の検査にも実行にも使わない。実 repo の集約 job は FR-064 の入力として `${{ needs.classify.outputs.lane }}`・`${{ github.event_name }}`・`${{ toJSON(needs) }}` を持つため、集約 job の全 step を対象にすると、配線が正しくても `unsupported-expression` になる。

**評価可能な step**: 参照 step のうち、次をすべて満たすもの。(1) 合成した `env:` に `${{ needs.<id>.result }}` 以外の式が無く、`run:` の本文に `${{` が無い。(2) step の `if:` が無いか `always()`。(3) step と集約 job の `continue-on-error` が無いか `false`。(4) step の `shell:`、集約 job と workflow の `defaults.run.shell` が無い (`runScript` の `bash -e` と同じ shell で動く)。

評価できない参照 step を無視してよい理由: GitHub Actions の job は、`continue-on-error` の無い step が 1 つでも 0 以外で終われば失敗し、後続の step はその失敗を打ち消せない。したがって、評価可能な step の 1 つが `--check` の job の `failure` で 0 以外に終われば、他の参照 step の内容にかかわらず集約 job は失敗する。(2) で `if:` を `always()` に限るのは、評価可能な step が実行されないまま合格する (0 本の実行で通る) 配線を排除するためである (`if:` が無い step は暗黙の `success()` で、先行 step が失敗していれば job はその時点で失敗している)。

挙動の rule (評価可能な step の script を実行して判定する。`aggregate-ignores` と `unsupported-expression` が出ていないときだけ評価する):

| rule | 条件 |
| --- | --- |
| `derived-ci-aggregate-passes-on-failure` | 評価可能な step が 1 つも無い、または評価可能な step のどの `run:` script を次の失敗側の env で `runScript` に渡しても終了値が 0 になる |
| `derived-ci-aggregate-fails-on-success` | 失敗側の env で 0 以外に終わる評価可能な step はあるが、そのどれもが成功側の env (`--check` の job も `success`) でも 0 以外に終わる (失敗が結果ではなく環境の欠落などで起きており、伝播の証拠にならない) |

評価可能な step が失敗を伝えるとは、失敗側の env で 0 以外、かつ成功側の env で 0 に終わることをいう (成功側の対照)。そのような step が 1 つでもあれば挙動の rule は出さない。`runScript` には合成した env だけを渡し (adapter が足してよいのは `PATH` だけ)、GitHub Actions の既定の環境変数 (`GITHUB_*` など) は与えない。script が必要とする値は `env:` に明示する。

実行する env は評価可能な step ごとに**一意**に次で作る。(1) その step・集約 job・workflow の `env:` を合成する。(2) 値がちょうど `${{ needs.<id>.result }}` の変数は、`<id>` が `--check` の job なら失敗側で `failure`・成功側で `success`、それ以外の job なら両側とも `success` にする。(3) 値が式を含まない literal の変数は literal のまま残す (結果を参照しない変数も保持する。取り除かない)。(4) `${{ ... }}` を含むそれ以外の変数を持つ step は評価可能でないので、実行しない (評価可能な step が 1 つも無ければ `unsupported-expression` で fail-closed)。literal の変数が他の値の未設定で早期に失敗する、といった偽の合格を避けるため、(3) で literal を必ず保持する。

`--check` の step が無いとき (`derived-ci-missing`)、または複数あるとき (`derived-ci-multiple-check`)、その step または job に依存する rule (`continue-on-error`、`skippable`、`not-required`、`swallowed`、`aggregate-ignores`、`unsupported-expression`、挙動の rule) は評価しない。

複数の rule が同時に成立しうる。**抑制はこの表の 1 か所だけ**(挙動の rule を静的な 2 つの rule が抑制する)で、それ以外は成立した rule をすべて出す。例えば `--check` の step を `--check` なしに替えると、`derived-ci-write-mode` と `derived-ci-missing` の両方が出る。

job の置き場は問わない (FR-064 の job 構造に従う)。どの job でも、失敗が `harness-check` まで伝わることだけを求める。「伝わる」とは、step の失敗が握り潰されず (`swallowed`)、job が集約の `needs` にあり (`not-required`)、集約の env が job の結果を受け取り (`aggregate-ignores`)、その結果が `failure` のとき集約の script が 0 以外で終わり (`aggregate-passes-on-failure`)、`success` のとき 0 で終わる (`aggregate-fails-on-success`) ことをいう。実 workflow の他の step や job の構造は FR-064 の範囲で、本書は集約の評価可能な step の script が失敗を終了値に反映することだけを求める。実 repo では `--check` の step を `harness-check-static` に置き、集約 job に `harness-check-static` の結果だけを参照する専用 step (`require derived regenerate check (FR-080)`) を置く (FR-064 の `require harness and Node generation success` step は `CLASSIFY_LANE` の式を持つため評価可能でない)。

## 7. 公開関数・入力・結果

| 関数 | signature | 役割 |
| --- | --- | --- |
| `planRegenerate` | `(input: RegenerateInput) => RegeneratePlan` | 純粋。書き込みなし、読み取りは `input.read` 経由だけ。期待値と違反を作る |
| `applyRegeneratePlan` | `(plan: RegeneratePlan, io: RegenerateIo) => RegenerateResult` | write。`plan.writable` が false なら何も書かない |
| `checkRegeneratePlan` | `(plan: RegeneratePlan) => RegenerateResult` | `--check`。何も書かない |
| `parseDerivedMarker` | `(head: string) => MarkerParse` | §3 の分類 (`none` / `candidate-no-forbid` / `identity-invalid` / `complete`) |
| `isDerivedFile` | `(path, registry, head) => boolean` | §8 |
| `analyzeRegenerateCiWiring` | `(workflows, runScript: (script: string, env: Record<string, string>) => number) => Finding[]` | §6.1。`runScript` は注入する (本番は `bash -e` を起動する adapter) |
| `exitCodeOf` | `(result) => 0 \| 1` | 使い方の error (2) は CLI 層が決める |
| `runRegenerateCli` | `(argv: string[], deps: { input: RegenerateInput; io: RegenerateIo }) => { exitCode: 0 \| 1 \| 2; stdout: string }` | CLI 層 (`src/cli/regenerate.ts`)。argv の解釈 (`--check` / `--only` / `--json`、未知の flag は exit 2)、`--json` のときの標準出力の文字列を返す。unit test は process を起動せずこの関数を呼ぶ |

```ts
interface RegisteredEntry { id: string; output: string; sources: string[]; generator: string; format: "markdown"; }
interface RegenerateInput {
  registry: RegisteredEntry[];               // 登録簿の parse 済みの値
  read: (path: string) => string | null;     // 注入する reader。無ければ null
  generators: Record<string, (sources: { path: string; text: string }[]) => string>;
  commandSurface: {
    cli: { name: string; derivedWriter: boolean }[];
    scripts: { path: string; text: string }[];
    packageScripts: Record<string, string>;
    workflows: { name: string; text: string }[];
  };
  scan: { path: string; head: string }[];    // repo の markdown の path と先頭 5 行 (`derived-unregistered` の検出用)
  only?: string;
}
interface Finding { rule: string; subject: string; reason?: string }   // reason は例えば "output-absent"
interface RegeneratePlan {
  entries: { id: string; output: string; expected: string; actual: string | null; status: "unchanged" | "differs" | "absent" | "protected" }[];
  findings: Finding[];          // 登録簿・entry の違反と、output ごとの主たる違反
  writable: boolean;            // 登録簿・entry の違反が 0 件のとき true
}
interface RegenerateIo { writeFile: (path: string, text: string) => void }
interface RegenerateResult {
  schema_version: "regenerate-result.v1";
  mode: "write" | "check";
  changed: { id: string; output: string; overwrittenManualEdit: boolean }[];
  unchanged: string[];
  findings: Finding[];
  ok: boolean;                  // findings が 0 件のときだけ true
}
```

結果の意味 (write と check で `findings` の意味を分ける):

- **`--check`**: `findings` は `plan.findings` そのもの。`derived-stale`・`derived-source-identity-*`・`derived-marker-missing` を含み、1 件でもあれば `ok = false`。`changed` は「write すれば変わる output」の一覧。
- **write**: 書けた output (`derived-stale`、`derived-source-identity-missing`、`derived-source-identity-mismatch` の修復) は `changed` に載り、**`findings` には残さない** (修復後の状態で評価する)。`findings` に残るのは、書かなかった理由の違反 (`derived-marker-missing`) と、登録簿・entry の違反だけ。それらが 0 件なら `ok = true`。

- 終了コード: 0 = `ok = true`、1 = `ok = false`、2 = 使い方・内部の error (unknown flag、存在しない `--only` の id など。doctor の singleton の 2 とは別の意味で、本 command は singleton を使わない)。
- 並び順は `changed` と `unchanged` が output の code point 昇順、`findings` が (`rule`、`subject`) の昇順。
- write の順序: `plan.writable = false` なら何も書かない。そうでなければ、`protected` (= `derived-marker-missing`) の output を除き、期待値と違う output だけを書く。書くのは output だけで、source、他の file、git (`add` / `commit` / `stash` / `checkout` / `reset`) には触れない。
- `--check` は何も書かない。CI の clean な checkout に対して実行する。
- `--only <id>` は絞った entry の output だけを評価・書き込みの対象にするが、登録簿・entry の違反の検査は全 entry に対して行う。

## 8. FR-084 (#2074) のクラス D との接続

現在の FR-084 (`autofix-before-fail.md`、#2076 の head `d839f88c3`) は、クラス D を「v1 では対象にしない。実装されたとき本書を改訂して『再生成して差分が出ない』を検証に足す」と予約し、`Fixed.classes` を A / B / C だけとし、生成物 (先頭に「編集禁止」の生成元 marker を持つ file) を A / B / C の対象外にしている。本書の接続は、**FR-084 を改訂しなくても成り立つ部分**と、**FR-084 の改訂が入ったあとに有効になる部分**に分ける。

**現在の FR-084 だけで成り立つ部分** (本 slice の合格条件):

- 本書の印は、`ut-tdd:derived` と `編集禁止` を同じ先頭 5 行以内の行に持つので、FR-084 の「先頭に『編集禁止』の生成元 marker を持つ file」に該当する。autofix の A / B / C はこの file を対象外にする (本書は FR-084 を変えずに衝突しない)。
- 派生物の出力は末尾の改行がちょうど 1 つで、クラス A は何も足さない。

**FR-084 の改訂後に有効になる部分** (接続の提案。FR-084 側の PR が取り込んだときに有効化する。本書は FR-084 を改訂しない):

- クラス D は `planRegenerate` と `applyRegeneratePlan` を呼ぶ。autofix は独自の再生成を持たず、D が直した file は `changed` の output を `classes: ["D"]` で `fixed` に載せる。
- D の検証 (直してよい証明) は、「適用後に `planRegenerate` を再実行して、全 entry の `status` が `unchanged` で `findings` が空」。
- 対象外の判定は共通関数 `isDerivedFile(path, registry, head)` とし、**登録簿の output に一致する、または先頭 5 行に印候補がある**の和集合で true を返す (印が消えた派生物が A / B / C に巻き込まれないため)。FR-084 の「先頭の marker を持つ file」を、この和集合へ広げる改訂になる。
- 有効化の条件は、FR-084 の L6 が上の 3 点を取り込む PR が merge されること。それまで L7 の対応する oracle (023 の (c)) は無効のままにする。

並行 PR の衝突: 同じ source を触る PR は `source_digest` の行で衝突する。衝突したら `ut-tdd regenerate` を実行して解消する (手で digest を直さない)。

## 9. 段階と未決

- 段階: (1) 契約 PR (本書と L7)、(2) Red PR (AC-096 (a)(b)(c) を判定する test)、(3) Green PR (純関数 + adapter + CLI + 登録簿 + CI の `ut-tdd regenerate --check` の 1 step)。CI の job の置き場は FR-064 の job 構造に従い、本書は決めない。決めるのは、どこに置いても `--check` の意味が §7 のとおりであることだけ。
- 改訂 (2026-12-04、#2159。advisor claude-fable-5-2 に design で相談し、案 A を条件付きで採用): §6.1 の集約 job の検査を参照 step に絞り、評価可能な step の定義 (式なし・`if:` なしか `always()`・`continue-on-error` なし・shell の上書きなし) と `run:` 本文の `${{` の検査を足した。新 job を足す案 (B) は FR-064 の 7 脚固定の policy と fixture を広く変えるため、集約から `CLASSIFY_LANE` を除く案 (C) は FR-064 の lane 検証を消すため採らない。
- 決定 (advisor claude-fable-5-2 に design で相談、2026-12-01。非著者 review r1 の指摘も反映): 骨格 (CLI 1 本・登録簿 1 つ・`--check`・非公開の generator 表) は維持。反映した指摘は、判定基準を byte 比較に一本化、`sources` を印から除く、`isDerivedFile` を和集合に、write が印の無い既存 file を上書きしない、部分導出の禁止、code point 順と POSIX path、連鎖の禁止、`--only` は別名ではないこと、`planRegenerate` の純粋の定義。

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | 初期に登録する file の選定。`AC_COVERAGE.md` / `REQUIREMENT_COVERAGE.md` は導けない列 (旧版の割当、補足、状態) を含むため、そのままは登録できない | Green の前に列ごとの導出可否を実測する。導けない列は手書きの source file に切り出す (§2 の部分導出の禁止) |
| Q2 | xlsx / pptx は zip の byte が決定的か未実測 | 決定性が示されるまで登録不可。示されたら `format` を足す別 slice |
| Q3 | `json` / `csv` の印の置き場 (`_derived`、`#` 行) と、消費側 (parser、schema) の許容 | v1 は `markdown` だけ。消費側を実測してから `format` を足す |
