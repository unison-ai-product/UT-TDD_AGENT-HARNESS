---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_consumer_overrides
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-overrides-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
issue: 2484
owner: PM
---

> **L6 contract marker**: `loadConsumerOverrides(root: string, deps: OverrideDeps, baseline?: ControlBaseline) => OverrideLoadResult` (導入先の `.ut-tdd/overrides/` の file を読み、強める方向だけを許して有効値を導く。1 件でも弱める差し替えがあれば全体を拒否する)、`applyDistributedFiles(root, files, deps) => ApplyResult` (版上げで配布 file を書く。`.ut-tdd/overrides/` へは書かない)、`verifyDistributedFiles(root, expected, deps) => VerifyResult` (配った file の digest を照合する)、`ut-tdd overrides check [--root <dir>] [--json]` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが契約の意味は変えない)。pre / post / invariant は §5 の DbC に置く。oracle は `dev/docs/test-design/harness/L7-unit/L7-consumer-overrides-test-design.md` の `CANDIDATE-U-CONOVR-001`〜`018` が固定する (正式 ID への昇格は、src を含まない昇格 PR で行う)。

# 導入先の差し替え口 (強める方向のみ許可) (Issue #2484)

導入先 (consumer) がハーネスの振る舞いを変える口を 1 つに定める (UTV4-FR-087 / UTV4-AC-103)。
差し替えは `.ut-tdd/overrides/` の file だけで行い、版上げはその file を書き換えない。
差し替えが変えられるのは、統制を強める方向と、統制に関わらない項目に限る。弱める差し替えは読み込みの時点で拒否する。
配った file を導入先が直接書き換えたときは、digest の照合で検出する。

## 1. 実測した事実

| 事実 | 根拠 |
| --- | --- |
| 差し替え用の場所・許可リスト・拒否は src に無い。`src/profile/*` は文書規模の profile で別物 | `src/profile/` の ls、`grep -rn overrides src` (`src/cli/review-live.ts` の無関係な 1 件のみ) |
| managed block は `<!-- UT-TDD:managed:start/end -->` で囲む範囲だけをハーネスが管理する仕組みで、AGENTS.md / CLAUDE.md 等の規約 file に限る。設定値や手順の差し替えには使えない | `src/setup/templates.ts:60-152` |
| 配布 file の内容 digest は `digestConsumerRuntimeBytes` (`sha256:` + 16 進) で作り、release manifest の `artifacts[].contentDigest` に記録される | `src/setup/consumer-node-runtime.ts:85`、`dev/docs/design/harness/L6-function-design/pack-c2-manifest.md` §3 |
| 要件の定め: 差し替えは定められた場所の file、版上げは書き換えない、強める方向と統制に関わらない項目に限る、gate・review・merge を弱める差し替えは読み込みで拒否、配った file の直接書き換えは検査で検出 | `dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md` UTV4-FR-087 |

## 2. 採択

1. **場所は `.ut-tdd/overrides/` 直下の `*.json` だけ**とする。列挙できない directory (ENOENT 以外の失敗) は `override_file_invalid` で拒否する。subdirectory、`.json` 以外の file は `override_file_invalid` で拒否する (黙って無視すると、置いたつもりの差し替えが効かないまま気付けない)。ディレクトリが無いときは差し替え無しとして baseline をそのまま返す。
2. **top-level の key は許可リスト方式**とする。許すのは `schemaVersion` (値は 1)、`thresholds`、`additionalChecks`、`templates`、`glossary` の 5 つ。それ以外の key は拒否する。
3. **強める方向の判定は baseline の各 threshold が持つ方向 (`max` = 小さいほど厳しい / `min` = 大きいほど厳しい) で決める**。差し替え値が baseline と同じ、または厳しい側なら許す。緩い側は `override_threshold_weakened`。許可リストにない threshold 名は `override_threshold_unknown`。
4. **統制を無効にする・飛ばす key を名指しで拒否**する。`/^(disable|skip|bypass|waive|exempt|ignore)/i` に当たる key と、`gates` / `review` / `merge` / `checks` は `override_weakens_control` とする。未知の key (`override_key_not_allowed`) と区別するのは、利用者が「許可外」と「弱めようとした」を取り違えないため。
5. **失敗は全体を拒否する (fail-closed)**。1 件でも拒否があれば、有効値は 1 つも返さない。呼び出し側は baseline を使い続ける。部分的に適用すると、強める差し替えだけが半端に効いた状態を作る。全ての拒否を一度に列挙して返す。
6. **版上げは差し替えを書き換えない**。配布 file の書き込み先が `.ut-tdd/overrides/` 配下 (`..`・絶対 path・`\` 区切り・大文字小文字違いを正規化した後に判定) なら、書く前に batch 全体を拒否する。
7. **digest の照合は配布 file だけ**に対して行う。期待値は release manifest の `artifacts[]` から呼び出し側が渡す。managed block を持つ file (規約 file。consumer が block の外を書く) は、expected に `block: true` を付けて、`<!-- UT-TDD:managed:start -->` から `<!-- UT-TDD:managed:end -->` まで (marker を含む) の bytes の digest を照合する。block の外は consumer 所有であり、変更しても検出しない。block の中の改変、marker の欠落・重複は検出する。file 全体を照合から外さない (外すと block 内の直接改変が漏れる)。
8. 棄却: (a) 弱める差し替えを警告にとどめる (読み込みで拒否する要件に反する)。(b) 拒否した file だけを飛ばして残りを適用する (§2-5)。(c) 差し替えを managed block に書く (版上げで block が書き換わり、保存の要件に反する)。(d) 差し替え側で baseline 自体を再定義する (強弱の基準が差し替えで動く)。

## 3. 型と有効値

- `ControlBaseline = { thresholds: Record<string, { value: number; direction: "max" | "min" }> }`。既定は `DEFAULT_CONTROL_BASELINE`: `code-size.maxFileLines` (500, max)、`doc-split.maxLines` (400, max)、`review.minApprovals` (1, min)。値は現行の gate が使う値と一致させ、実装 PR は参照元の行を oracle で固定する。
- override file の形: `{ "schemaVersion": 1, "thresholds": { "<name>": <integer> }, "additionalChecks": ["<check-id>"], "templates": { "<name>": "<text>" }, "glossary": { "<term>": "<text>" } }`。各 key は省略できる。
- `thresholds` の値は有限の整数。`additionalChecks` の各要素は `^[a-z0-9][a-z0-9._-]*$`。`templates` / `glossary` の値は文字列。型の違反は `override_value_invalid`。
- `OverrideLoadResult = { ok: true; effective: { thresholds; additionalChecks; templates; glossary } } | { ok: false; rejections: { file: string; key: string; reason: string }[] }`。
- 有効値の導出: `thresholds` は baseline に、file を名前順に読んで、各 threshold の最も厳しい値を採る。`additionalChecks` は全 file の和集合を重複なしの辞書順にする。`templates` / `glossary` は file を跨いだ同名 key を `override_duplicate_key` で拒否する (どちらが勝つかを順序に依らせない)。

## 4. 版上げと digest 照合

- `applyDistributedFiles(root, files: { path: string; content: Uint8Array }[], deps)`: 全 path を検査してから書く。拒否 reason は `distributed_path_in_overrides` (正規化後に `.ut-tdd/overrides` 配下) と `distributed_path_invalid` (絶対 path、`..` で root の外へ出る、空)。拒否時は 1 byte も書かない。成功時は `{ ok: true, written: string[] }`。
- `verifyDistributedFiles(root, expected: { path: string; digest: string }[], deps)`: 全 expected の各 path を最後まで走査し (最初の mismatch で止めない)、各 path の現在の bytes の `digestConsumerRuntimeBytes` を expected と比べる。結果は `{ ok: boolean; findings: { path; reason: "digest_mismatch" | "missing" | "managed_block_missing"; expected: string; actual?: string }[] }`。`expected` の要素は `{ path; digest; block?: true }`。`block: true` のとき、file 内の managed block が無い・marker が対にならない・複数あるなら `managed_block_missing`、block の digest が違えば `digest_mismatch`。`ok` は findings が空のときだけ true。expected の path が `.ut-tdd/overrides` 配下なら `distributed_path_in_overrides` の finding にする (差し替え file は配布物ではない)。
- CLI `ut-tdd overrides check [--root <dir>] [--json]`: `loadConsumerOverrides` を cwd (または `--root`) へ実行する。成功は exit 0、拒否は exit 1。`--json` の stdout は `{ ok: true, effective }` か `{ ok: false, rejections }`。digest 照合の CLI 配線は、release manifest を導入先から引く経路が別 Issue の責務のため、本契約では関数までとする。

## 5. DbC

- **Pre**: `root` は導入先の root。`.ut-tdd/overrides/` の列挙は、ENOENT (未作成) のときだけ「差し替え無し」とし、それ以外の失敗 (EACCES / EPERM / ENOTDIR など) は読み込みの拒否 (`override_file_invalid`、key は空) にする。列挙できない directory を「差し替え無し」にすると、強める差し替えが黙って外れる。`deps` は読み取り (と書き込み) の関数で、test では in-memory に差し替える。baseline の threshold は有限の数。
- **Post (load 成功)**: 返る `effective.thresholds` の各値は baseline と同じか厳しい側。`effective` に baseline に無い threshold 名は無い。**Post (load 失敗)**: `ok: false`、`rejections` が空でない、`effective` を持たない。
- **Post (apply 成功)**: `.ut-tdd/overrides/` 配下の全 file の bytes が呼び出し前と同一。**Post (apply 失敗)**: 何も書かない。
- **Post (verify)**: `ok: true` と findings 空は同値。mismatch は path ごとに 1 件で、全 path を走査する。block の外の変更は finding にならず、block 内の変更は finding になる。
- **Invariant**: 決定性 (同じ入力から、file の列挙順・時刻・環境に依らず同一の結果)。load は読み取り専用で、差し替え file を書き換えない。差し替えで baseline の強弱の判定方向・許可リスト自体を変えられない。

## 6. oracle と実装の範囲

oracle は `CANDIDATE-U-CONOVR-001`〜`018` (`dev/docs/test-design/harness/L7-unit/L7-consumer-overrides-test-design.md`)。実装は `src/setup/consumer-overrides.ts` (load と検証)、`src/setup/consumer-distributed-files.ts` (apply と verify)、`src/cli/overrides.ts` (CLI) の 3 module で、既存の `digestConsumerRuntimeBytes` を再利用し、新しい digest 式を持たない。各 module は 500 行以下にする。
