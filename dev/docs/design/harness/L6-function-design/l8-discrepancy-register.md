---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_l8_discrepancy_register
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2481
owner: PM
---

> **L6 contract marker**: `checkDiscrepancyRegister(register) => DiscrepancyRegisterResult` (L8 の as-built 照合で見つけた食い違いの振り分け register を検査し、リリース前 gate の判定を返す純関数。`src/vmodel-contract/application/discrepancy-register.ts` に置く) と、doctor check `l8-discrepancy-gate` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `register` は YAML を parse した未検証の値で、入力を書き換えない。post: 違反は finding の配列で返し、例外を投げない。invariant: 検査は file を読まず、振り分けの判断も family の判定もしない (記録された値を突き合わせるだけ)。oracle は `dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md` の `CANDIDATE-U-DSR-001`〜`015` が固定する。

# L8 食い違いの振り分け register とリリース前 gate — 関数設計 (Issue #2481、親 #2470)

## 1. 目的と位置付け

UTV4-FR-067 は、コードを正とした as-built 仕様書を L4〜L6 の設計と突き合わせて食い違いを一覧にし、1 件ずつ「実装を直す」「設計へ backfill する」「設計判断へ上げる」のどれか 1 つへ振り分け、振り分けは作者と別の family が行い、食い違いが 0 件か全件振り分け済みであることをリリースの条件とする。UTV4-AC-080 の合格条件 (a)(b)(c) は、その gate と lint を検べる。
本書は register の schema、lint、リリース前 gate、doctor での報告を定める。as-built 仕様書の生成と、設計との突き合わせ (食い違いの発見) は範囲外である (#823 / #211 は解析側で、1.0.0 の AC の前提ではない)。AC-080 (d)「成熟度の段が下がる」は FR-067 本文に無く、W0 で撤回済みなので扱わない。

## 2. 既存との関係

| 既存 | 関係 |
| --- | --- |
| `src/lint/module-drift.ts` | architecture §3.1 の module 一覧と `src/` の集合の包含を見る別物。重ならない |
| `provider-family-authority` port | family を強証明する外部権限設計 (PO 承認待ち)。本書は register に**記録された** family の値を突き合わせるだけで、family を証明しない。強証明は同 port が実装された後に、記録値を置き換える |
| `checkLayerRegistry` | 層の並びと対を見る別の registry。本書は食い違いの register で、層表を複製しない |

## 3. register の正本

置き場は `dev/docs/process/l8-discrepancy-register.yaml` の 1 file である。

```yaml
schema_version: ut-tdd.l8-discrepancy-register/v1
discrepancies:               # 0 件でもよい (その場合 gate は通る)
  - id: DSR-001              # 一意
    summary: 設計は X だが実装は Y
    design_ref: dev/docs/design/harness/L6-function-design/foo.md   # 設計側の根拠
    as_built_ref: src/foo.ts                                     # 実装側の根拠
    author_family: claude    # 食い違いを起票した (as-built を作った) 側の family
    disposition: fix_implementation   # 1 件 1 行き先の enum。未振り分けは pending
    triager_family: codex    # 振り分けを判定した family。pending のときは省略可
```

- `disposition` の正規の値は `pending` / `fix_implementation` / `backfill_design` / `escalate_design_decision` の 4 値の閉じた enum の**単一の文字列**で、`pending` は「未振り分け」を表す。ただし「複数の行き先を示す値」(enum の値を 2 つ以上、配列で並べたもの、または区切り (カンマ・空白・縦棒 `|`、実装は `[\s,|]+`) で並べた文字列。各要素は enum の値で、`pending` は要素に使えない) は schema の不正ではなく、`dr.multiple_destinations` で検出する検査の対象である。要素に enum 外の値が混ざる (`ignore,backfill_design` など)、空要素がある、配列・文字列以外の型である値は `dr.schema_invalid` とする。
- `author_family` / `triager_family` は `claude` / `codex` の閉じた enum。
- 未知の key は `dr.schema_invalid` で拒否する (他の正本の複製を防ぐ)。

## 4. lint と finding

`checkDiscrepancyRegister` は次の検査の finding を全て集める (最初の 1 件で止めない)。schema が不正 (上の「複数の行き先を示す値」は不正に数えない) なら他の検査を飛ばし `dr.schema_invalid` だけを返す。複数の行き先を示す値の行は schema を通り、`dr.multiple_destinations` を含む他の検査を全て受ける。判定の順は (1) schema 検査 (複数の行き先を示す値を許容した上で)、(2) 他の検査の全集めで、この順を L7 の oracle も使う。

| finding | AC-080 | 条件 |
| --- | --- | --- |
| `dr.schema_invalid:<path>` | ― | 必須 key の欠落、型違い、未知の key、`schema_version` 不一致、enum 外の値 |
| `dr.duplicate_id:<id>` | ― | 同じ `id` が 2 件以上 |
| `dr.unresolved:<id>` | (a) | `disposition` が `pending` (振り分け未済) |
| `dr.multiple_destinations:<id>` | (b) | `disposition` が 2 つ以上の行き先を示す (enum の値を 2 つ以上並べた配列、または `a,b` のような複合文字列。§3 の複数の行き先を示す値) |
| `dr.same_family_triage:<id>` | (c) | `triager_family` が `author_family` と同じ (振り分け済みの行のみ) |
| `dr.triager_missing:<id>` | (c) | 振り分け済みなのに `triager_family` が無い |

finding は `code:id` の文字列で辞書順に返す。メッセージは「どの食い違いが、どの値で、何を期待したか」を 1 行で書く。

## 5. リリース前 gate と doctor での報告

- gate は register の `ok` をそのままリリース条件とする: finding が 0 件 (食い違い 0 件、または全件が単一の行き先へ非著者 family で振り分け済み) のときだけ通り、未振り分け・二重振り分け・同一 family の判定が 1 件でもあれば fail-close する。
- doctor check `l8-discrepancy-gate` を `src/doctor/check-definition-groups.ts` の full group の `layer-registry` の隣に登録する (`src/doctor/process-quality.ts` に `checkL8DiscrepancyGateDoctor(repoRoot)` を置く)。profile は増やさない。
- 通れば `l8-discrepancy-gate - ok: <N> discrepancies, all dispositioned` を 1 行出す。finding があれば finding ごとに `l8-discrepancy-gate - violation: <finding>` を出し `ok: false` とする。
- register の file が無い・読めない・YAML として不正なときは `l8-discrepancy-gate - violation: register could not be read` で fail-close とし、silent に pass しない。loader は `dev/docs/process/l8-discrepancy-register.yaml` だけを読む。

## 6. 範囲外

- as-built 仕様書の生成、設計との自動突き合わせ (食い違いの発見)。
- family の強証明 (`provider-family-authority` が PO 承認後に担う。それまで記録値は自己申告で、非著者の確認は register の review で行う)。
- 振り分け先の作業 (実装修正・backfill・設計判断) の完了確認。

## 7. 関数契約 (DbC)

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `checkDiscrepancyRegister` | `checkDiscrepancyRegister(register: unknown) => DiscrepancyRegisterResult` | YAML の parse 結果 (未検証) | `{ ok: boolean, findings: string[], count: number }`。`ok` は finding が 0 件のときだけ true。finding は §4 の閉じた一覧で辞書順 | 例外を投げず、入力を書き換えず、file を読まない。同じ入力は同じ出力 | CANDIDATE-U-DSR-001〜013 |
| `loadDiscrepancyRegister` | `loadDiscrepancyRegister(repoRoot: string) => unknown` | `repoRoot` が repo のルート | §5 の file を読んで parse した値を返す。読めなければ `DiscrepancyRegisterUnreadable` を投げる | この 1 file 以外を読まない | CANDIDATE-U-DSR-014 |
| `checkL8DiscrepancyGateDoctor` | `checkL8DiscrepancyGateDoctor(repoRoot: string) => { messages: string[], ok: boolean }` | なし | §5 の形式で報告する。loader の失敗は `ok: false` | pass を既定にしない (fail-close) | CANDIDATE-U-DSR-014、015 |

## 8. 不変条件

- 1 件の食い違いの行き先は 1 つだけである。
- 未振り分けの食い違いが残る限り、リリース前 gate は通らない。
- 振り分けの判定は、作者と同じ family では受理しない。

## 9. oracle

oracle は `dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md` の `CANDIDATE-U-DSR-001`〜`015` が正本である。
