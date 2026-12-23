---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_status_optional_adapters
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-status-optional-adapters-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2276
---

> **L6 contract marker**: `detectAntigravity(deps?: OptionalAdapterDeps) => OptionalAdapterDetection` と `detectOptionalAdapters(deps?: OptionalAdapterDeps) => { antigravity: OptionalAdapterDetection }` (新しい module `src/runtime/optional-adapters.ts`) は unit-test-granularity contract である。`ut-tdd status --json` は `optional_adapters` を additive に付加する。DbC は §5、oracle は `dev/docs/test-design/harness/L7-unit/L7-status-optional-adapters-test-design.md` の `CANDIDATE-U-OPTAD-001`〜`008` が受け持つ。

> **契約状態**: 本書は pair-freeze 済みである (非著者 family の review r2 PASS、#2413)。実装 (Red → Green) は別の PR (#2418) が行う。

# `ut-tdd status` の optional adapter 表示 (Antigravity、Issue #2276、親 #2274)

## 1. 位置付け

上位の要件は `ut-tdd-agent-harness-requirements_v1.2.md` の「任意 AI IDE adapters」(Issue #2275) である。要件は、Antigravity の実バイナリが `agy` であること、検出は PATH 上の `agy` と `~/.gemini/bin/agy[.exe]` の両方を探すこと、不在でも `doctor` / `status` / `gate` を fail にしないこと、hybrid の計数と review family (`claude` / `codex` の 2 値) を変えないことを定めている。本書はそのうち `status` の表示の契約だけを定める。

本書の範囲は表示だけである。`agy` の起動 (`--version` / `-p` を含む)、ログイン・認証への接触、委譲、family の追加は扱わない (別 Issue)。`integration_level` の `detected` / `configured` の 2 段階だけを `status` が出す。`callable` 以上は `adapter probe` の範囲である。

## 2. 出力の契約

`ut-tdd status --json` の object に、次の field を additive に足す。既存の field (`mode` / `claude` / `codex` / `currentRuntime` / `availableRuntimes` / `missingRuntimes` / `nextAction` / `outstanding` / `update`) の名前・値・意味は変えない。既存は camelCase だが、本 field は Issue #2276 が指定した名前に従い snake_case とする。

```json
"optional_adapters": { "antigravity": { "detected": false, "configured": false } }
```

| field | 型 | 意味 |
|---|---|---|
| `optional_adapters.antigravity.detected` | boolean | `agy` の実行ファイルが見つかった (§3) |
| `optional_adapters.antigravity.configured` | boolean | Antigravity の user config dir が存在する (§3) |

`detected` と `configured` は独立である (config dir だけがある、実行ファイルだけがある、のどちらもありうる)。text 出力には 1 行 `optional_adapters: antigravity detected=<true|false> configured=<true|false>` を、`update` の行の後に足す。値は ASCII の `true` / `false` だけである。

## 3. 検出の規則

検出は file の存在確認だけで行う。外部 process を起動せず、network を使わず、file の内容を読まない。

1. **detected**: 次のどちらかが成り立つとき `true`。
   - `findOnPath({ command: "agy", env, platform })` (`src/runtime/path-lookup.ts`) が絶対 path を返す。PATH の走査の規則 (空・相対の要素を飛ばす、cwd を見ない) は `claude-version-probe.md` §3 の正本に従い、本書で再定義しない。
   - 既知の置き場の file が通常の file として存在する。置き場は `<home>/.gemini/bin/agy.exe` (Windows) / `<home>/.gemini/bin/agy` (POSIX) である。
2. **configured**: `<home>/.gemini/antigravity` が dir として存在するとき `true`。`<home>/.gemini` だけの存在は Gemini CLI の置き場でもあるので `configured` にしない。dir の中の file (認証 token・設定の中身) は開かず、存在確認もしない。
3. `<home>` は `env.USERPROFILE` (Windows) / `env.HOME` (POSIX) が絶対 path ならそれ、そうでなければ `os.homedir()` が絶対 path ならそれ、どちらも絶対 path でなければ置き場の確認を行わず `false` とする。

## 4. 検出に失敗したときの扱い

- `agy`・`~/.gemini` が無い、権限が無い、file system が例外を投げる、のどの場合も、その項目を `false` にして処理を続ける。例外を投げず、`status` の終了コードを変えない。
- `detectMode` の結果 (`mode`・`claude`・`codex`・`availableRuntimes`・`nextAction`) は `agy` の有無で変わらない。Antigravity は hybrid の計数に入れない。
- `status` が optional adapter の検出を呼ぶのは、`--json` と text のどちらでも 1 回だけである。

## 5. DbC

| 関数 | pre | post | invariant |
|---|---|---|---|
| `detectAntigravity` | `deps` (`env` / `platform` / `homeDir` / `fs`) は全て省略可。省略時は実環境 | 戻り値は `{ detected: boolean, configured: boolean }` の 2 field だけ | 例外を投げない。外部 process を起動しない。file の内容を読まない。network を使わない。cwd を見ない |
| `detectOptionalAdapters` | 同上 | `{ antigravity }` を返す (将来の adapter は key を足す) | `detectAntigravity` を 1 回だけ呼ぶ |

## 6. 実装の範囲

実装の PR が変えるもの: 新しい `src/runtime/optional-adapters.ts`、`src/cli.ts` の `status` の action (`optional_adapters` の付加と text の 1 行)。変えないもの: `detectMode` の形と結果、`adapter` の起動の経路、review family の型、`doctor` / `gate`。

## 7. V-pair

対のテスト設計は `dev/docs/test-design/harness/L7-unit/L7-status-optional-adapters-test-design.md` で、oracle は `CANDIDATE-U-OPTAD-001`〜`008` である。
