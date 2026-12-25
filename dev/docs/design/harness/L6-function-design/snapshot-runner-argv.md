---
layer: L6
artifact_type: design_doc
status: confirmed
updated: 2026-12-22
sub_doc: function-spec
artifact_role: topic_snapshot_runner_argv
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-snapshot-runner-argv-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1469
---

> **L6 contract marker**: `parseSnapshotRunnerArgs(args: readonly string[]) => SnapshotRunnerArgs` と `buildSnapshotVitestArgs(snapshotRoot: string, args: readonly string[]) => string[]` は snapshot runner (`dev/scripts/run-vitest-snapshot.ts`) の argv 境界に関する unit-test-granularity contract である。正式 oracle は `U-SNAPARG-001` / `U-SNAPARG-002`。未実装の config 契約は L7 の `CANDIDATE-U-SNAPARG-006`〜`CANDIDATE-U-SNAPARG-008` で管理する。oracle の詳細と既存互換軸は `dev/docs/test-design/harness/L7-unit/L7-snapshot-runner-argv-test-design.md` が固定する。

> **状態**: 本書は issue #1469 の**未実装の目標契約**である。既存 runner が一部の境界を既に実装していることは、契約全体が実装済みであることを意味しない。実装はこの契約と L7 の Red を固定した後に行う。方式変更が必要なら実装を止め、本書と対になる L7 を同時に改訂する。

# snapshot runner の argv 境界 — 関数設計 (issue #1469)

## 1. 目的と範囲

`dev/scripts/run-vitest-snapshot.ts` は、commit 済み snapshot に対する batch 実行の入口である。Vitest の任意の option 定義を動的に参照すると、Vitest の更新で runner の受理範囲まで変わる。本契約では repo 内の実利用に必要な option だけを明示し、help・許可 option・test path・separator・未知 option の境界を clone より前に判定する。

範囲は runner の argv 判定、実行 snapshot 内の Vitest config の探索・bytes 比較、および Vitest への argv 受け渡しに限る。snapshot の作成、Vitest 自身の他の option 意味論、install / DB rebuild の動作変更は含めない。

## 2. 正規契約

### 2.1 option 集合

runner は Vitest の option 定義を introspect せず、次の明示的な集合だけを wrapper 側で認識する。

| 分類 | 受理する token | 値の扱い |
|---|---|---|
| 値を取る | `-t`, `--testNamePattern` | `--option value` と `--option=value` の両方を受理する |
| 値を取る | `--reporter`, `--maxWorkers`, `--shard` | `--option value` と `--option=value` の両方を受理する |
| 値を取る | `--exclude`, `--pool`, `--outputFile` | `--option value` と `--option=value` の両方を受理する |
| 値を取らない | `--browser` | bare token のみ受理する |

`--minWorkers` は Vitest 4 で CLI option から削除された (固定版 4.1.12 は `Unknown option --minWorkers` で拒否する)。このため受理集合に含めず、runner は §2.5 の未知 option として自ら拒否する (`--minWorkers=1` と `--minWorkers 1` の両形式)。Vitest 4 に同じ意図の option は無く、worker 数の上限は `--maxWorkers` だけで指定する。拒否の理由は §2.5 の既存の `unknown-option` であり、別の拒否経路は設けない。

**受理集合の不変条件 (I5)**: 受理集合のすべての option は、固定した Vitest 版の実際の CLI 定義が受け付ける。wrapper が受理した token を Vitest が `CACError: Unknown option` で拒否する状態を作らない。この不変条件は Vitest を stub せず、固定版の CLI 定義 (`createCLI().parse` と `matchedCommand.checkUnknownOptions()`) に対する検査で確認する (oracle `U-SNAPARG-004`)。

受理した option、値、test path、その他の passthrough token は、Vitest に渡す際に token の内容と相対順序を変えない。同じ値取り option の複数出現も元の順序のまま渡す。

### 2.2 help

runner の help として `--help` または `-h` を指定したときは、usage を表示して終了コード `0` で終了する。clone、npm install、DB rebuild、Vitest は開始しない。separator の後ろは §2.3 の透過対象であり、runner の help として解釈しない。help と未知 option を混在させた場合の優先順位は本契約では追加しない。

### 2.3 test path と separator

- `-` で始まらない argv token は test path として扱い、token をそのまま Vitest に渡す。
- runner は Vitest config を runner 管理値として 1 組だけ注入する。`run` の直後、利用者の argv より前に `--config`, `<absolute-config-path>` を置く。
- config は実行 snapshot 内の `<snapshotRoot>` 直下の `vitest.config.ts` と、`<snapshotRoot>` の下の `dev/vitest.config.ts` から解決する。片側だけ存在すればその絶対 path を使う。両方あれば bytes が一致するときだけ root 側を使い、不一致は拒否する。両方無いときも拒否する。欠落・不一致は clone 完了後、Vitest 起動前に拒否し、既存 cleanup を通す。
- 最初の `--` より前の利用者 argv にある `--config <value>`、`--config=<value>`、`-c <value>`、`-c=<value>` は、値取り option の値位置 (`-t` の直後を含む) にあっても clone 前に拒否する。`--config=value` などの重複も後勝ちで選ばず拒否する。runner が注入する config はこの検査対象外で、利用者 argv は separator 後も含めてそのまま維持する。
- 固定 Vitest 4.1.12 では separator より後ろの `--config`、`-c`、`--no-config` は config を変えず positionals として扱われるため passthrough を維持する。
- 値取り option の次 token を wrapper が値として読み飛ばす場合も、Vitest 4.1.12 が config を変更する値を確認する。`-t --no-config` と `-t -no-config` は生 parser の `options.config` を文字列 `"false"` にするため、`/^-+no-config$/` に一致する値 token を clone 前に拒否する。対照的に `-t --no-c` は config を変えず、過剰拒否しない。
- `-t=-c` は単一 token の test-name 値として保持する。`-t -c` は後続値が無い、または次 token が `-` で始まるときは上書きではなく、生 parser は config を維持して `-t` を `true` にするため拒否しない。`-t -c <value>` は値位置でも明示的な上書き構文なので clone 前に拒否する。生 parser は `-c <value>` と `-c=<value>` だけでは config を変えないが、runner は利用者の明示上書き構文を一貫して拒否する。
- 固定 parser に `-t -c <value>` を直接与えると config は維持されるが、testNamePattern は `true` となり `<value>` は testNamePattern にも positionals にも残らない。`-t=-c` のような値保持とは異なる。runner は生 parser と解釈が異なっても、値位置を含む明示 `-c <value>` を clone 前に拒否する。
- 出力先を指定する `--outputFile` は最初の `--` より前に置く。後ろに置いた token はそのまま渡り、固定 Vitest では位置引数として扱われ、出力先は設定されない。
- 最初の `--` と、それより後ろの全 token は wrapper の allowlist 判定対象外とし、`--` 自体を含めて順序・内容を変えず Vitest に渡す。これは allowlist に無い Vitest option を指定する明示的な escape hatch である。

### 2.4 batch-only の watch 拒否

snapshot runner は batch-only であり、`-w`、`--watch`、`--watch=<value>` は通常の許可 option ではない。既存の拒否を維持し、watch 要求を受けた場合は batch-only を示して非 `0` で終了し、clone と Vitest を開始しない。

この拒否は最初の `--` より後ろにも適用する。§2.3 の透過は未知 option の allowlist 判定だけを省くものであり、既存の batch-only 安全条件 (`assertBatchVitestArgs`) がそれに優先する。`-- --watch`、`-- -w`、`-- --watch=<value>` も clone 前に非 `0` で拒否する。

Vitest config の選択・上書き規則はこの watch 拒否を置き換えない。separator 後を透過する場合も、watch の batch-only 拒否は従来どおり適用する。

### 2.5 未知 option

最初の `--` より前で `-` から始まり、help・watch・許可集合のいずれにも該当しない token は未知 option として拒否する。エラーは clone 開始前に発生し、終了コードは `0` 以外とする。メッセージには問題の token、wrapper が受け付ける option の一覧、`--` の使い方を含める。拒否時には clone・npm install・DB rebuild・Vitest を開始しない。

## 3. 許可集合の根拠と更新条件

現行 caller の確認対象は package scripts (`--exclude`)、Windows shard (`--shard` / `--outputFile`、Issue #1063)、test-design の直接実行 (`-t` / `--reporter` / `--pool`)、verification profile (`--browser`) である。利用中の option が漏れている場合、または Vitest を更新して option が削除・改名された場合は、その caller と値の有無を確認してから本書と L7 の明示集合へ追加する。Vitest の内部 option 定義を自動的に許可集合へ取り込まない。

## 4. 不変条件

| ID | 不変条件 |
|---|---|
| I1 | help と未知 option の分岐は、clone と Vitest より前に完了する |
| I2 | runner は Vitest の option 全体を暗黙に許可せず、本書の allowlist と separator escape hatch のみを使う |
| I3 | 許可 option の値・位置、positional test path、separator passthrough は入力 argv の token を損なわない |
| I4 | watch は snapshot と整合しないため、batch-only 拒否を維持する |
| I5 | 受理集合の option はすべて、固定した Vitest 版の実際の CLI 定義が受け付ける (§2.1)。削除済みの `--minWorkers` は受理せず §2.5 で拒否する |
| I6 | Vitest の実行 config は runner が選んだ絶対 path で固定し、利用者 argv の先行 option で上書きできない |
| I7 | config の利用者 override と値位置から生じる `no-config` は clone 前に拒否する。snapshot config の欠落・不一致は clone 後、Vitest 前に拒否する。separator tail は固定版 parser で config を変えない場合に限り透過する |

config の選択、注入位置、上書き拒否と parser 相互作用の未実装候補は L7 `CANDIDATE-U-SNAPARG-006`〜`CANDIDATE-U-SNAPARG-008` で固定する。実行時 config 解決を扱う `dev/tests/snapshot-vitest-config-execution.test.ts` と対にする。
