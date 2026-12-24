---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
pair_artifact: dev/docs/design/harness/L6-function-design/function-spec.md
related_function: src/lint/runtime-portability.ts
---

# L7 test design: Bun debt allowlist の JSON registry (Issue #2284)

> **状態**: 候補 ID (`CANDIDATE-U-`) のみ。正式 ID への昇格は実装、Green、非著者 review PASS の後に行う。
> `L7-unit-test-design.md` は doc-split baseline の上限にあるため、本節は独立した本書に置く。

## 1. 対象

pair L6: `function-spec.md` の runtime-portability 節 (bun 系 3 rule)。許容 debt は
`dev/docs/governance/bun-debt-allowlist.json` (`schema_version: bun-debt-allowlist.v1`、`rules.spawn` / `rules.import` / `rules.global`、
path 完全一致 → 許容行数 pin) が正本で、`src/lint/runtime-portability.ts` が module 読み込み時に読む。
既存の `U-RPORT-016`〜`018` は検出範囲と pin の挙動を見るもので、registry の読み込みと fail-close は見ない。

## 2. Case

| ID | 入力 | 期待 (落とす誤実装) |
|---|---|---|
| `CANDIDATE-U-RPORT-019` | 実 repo の `bun-debt-allowlist.json` | 3 rule の entry と pin が移行前の TS 定数と同一 (spawn 6 件、import 1 件、global 3 件)。registry を無視して空 allowlist や固定値で動く実装を落とす。 |
| `CANDIDATE-U-RPORT-020` | registry の loader に、spawn の path を 1 件足した registry と pin を増やした registry を渡す | 足した path は許容され、足していない path は pin=0 で全行違反になる。pin を超えた行だけが違反になり、registry の内容が判定に効いていることを示す (ハードコード実装を落とす)。 |
| `CANDIDATE-U-RPORT-021` | file が存在しない registry | 読み込みで throw (fail-close)。空 allowlist として黙って続行する実装を落とす。 |
| `CANDIDATE-U-RPORT-022` | JSON として不正な file、`schema_version` が `bun-debt-allowlist.v1` でない file | 読み込みで throw。未知 schema を受理する実装を落とす。 |
| `CANDIDATE-U-RPORT-023` | `rules.spawn` / `rules.import` / `rules.global` のいずれかが欠落または非 object | 欠落した rule 名を含むメッセージで throw。欠落 rule を空表として扱う実装を落とす。 |
| `CANDIDATE-U-RPORT-024` | pin が非整数 (`1.5`)、負数 (`-1`)、非数値 (`"2"`) | path と rule 名を含むメッセージで throw。不正 pin を許容や 0 へ丸める実装を落とす。 |
| `CANDIDATE-U-RPORT-025` | `dev/scripts/build-node.mjs` で docs の無い場所へ出力した単一 bundle を起動する | 起動が成功し、registry が bundle に埋め込まれている。`import.meta.url` 相対で docs を読む実装 (bundle 起動で ENOENT) を落とす。 |
