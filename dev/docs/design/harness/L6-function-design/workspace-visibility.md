---
layer: L6
artifact_type: design_doc
status: confirmed
updated: 2026-12-11
owner: PM
sub_doc: function-spec
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-workspace-visibility-test-design.md
issue: 236
---

# 作業面の可視性 — 機能設計 (issue #236)

> **L6 contract marker (draft)**: 公開契約 `collectWorkspaceVisibility(input) => WorkspaceVisibilityResult` と `renderWorkspaceVisibility(result, format) => string` は unit-test 粒度とする。pre / post / invariant は §3、DbC 不変条件は §4、L7 oracle family は `CANDIDATE-U-WSVIS-001..018`。逆トレースは対文書 `dev/docs/test-design/harness/L7-unit/L7-workspace-visibility-test-design.md` に置く。実装・閾値の決定・新しい操作の追加は本書の対象外である。

## 1. 目的と境界

Git が共有できる作業面と、ignore 等によりその作業面から見えないローカル専用 state を、同じ件数に混ぜず advisory として可視化する。出力は検査時点の観測であり、共有完了・配送完了・canonical 資産であることの証明には使わない。

この契約は workspace のファイル/フォルダ衛生の read-only 観測を扱う。worktree の配置 topology は既存 worktree-topology の責務である。`.ut-tdd/memory` の authored source、provenance、同期状態は既存 `memory-sync` と Memory の storage contract が正本であり、本書はそれを変更・複製しない。`memory-sync` が `shared` とするのは origin tree の blob と一致するときだけである。visibility の `git_visible` は Git が無視していないことを示すだけで、`shared` を意味しない。

ignore 対象のファイル内容や Memory entry 本文は読み取らず出力しない。ローカル専用 state は、公開候補・未配送・未共有として数えず、必要な場合も分類別の集計 metadata に限る。未知の ignore 対象を canonical source と推定しない。ファイルの削除・移動・stage・commit・push、DB open/write、または人間の承認・ack・手動操作は発生させない。

## 2. 可視性モデル

観測は `repoRoot` 配下の filesystem metadata と Git の index / ignore / ref の結果から作る。各行は `observedAt` を持ち、件数は同じ走査範囲・同じ ignore 方針の分母を明記する。

| 区分 | 観測と表示 | 表示から導いてはいけないこと |
|---|---|---|
| `git_visible` | tracked entry のうち作業 tree の変更があるもの、および非 ignored の untracked entry を hygiene finding として示す。相対 path、Git 状態、filesystem mtime に基づく経過時間、該当件数を出す | `count` は finding 数であり、全 tracked path の inventory ではない。非 ignored / tracked だけから origin 到達や他 runtime への到達を推定しない |
| `memory_sync` | `.ut-tdd/memory/*.md` は既存 `memory-sync` の `untracked` / `uncommitted-change` / `not-on-origin` / `shared` をそのまま参照する。非 ignored の untracked 候補だけは path と age を visibility 側で示してよい | `memory-sync` の母集団外である ignored files を未配送件数に加えない。path 存在だけを共有証明に使わない |
| `local_only` | 標準 ignore により Git の候補列挙から除かれたものは別区分とする。必要な既知範囲は種類ごとの count のみを出し、file path と content は列挙しない | `local_only` の count を authored memory、配送 backlog、共有対象件数として扱わない |
| `root_stray` | repository root 直下で定義済み allowlist 外かつ非 ignored で、known scratch pattern に一致しない entry を列挙し、path / entry 数 / mtime age を示す | nested entry や ignored entry まで含むと主張しない。scratch pattern に一致する entry はこの区分に重複計上しない |
| `nonascii_path` | Git ignore 状態に依存せず実在 path name を検査する。非 ignored / tracked finding は bounded な相対 path sample、ignored / local-only finding は件数だけを示し、`hidden_count` と sample の `omitted_count` を別々に表示する | ignored path は sample に含めない。件数 0 は走査が完全に成功した場合に限る |
| `scratch_residue` | リポジトリが明示的に管理する既知の scratch pattern に一致した entry の path / count / age を示す | 未知 pattern の entry を scratch と断定しない |
| `generated_state` | 既知の生成 state は filesystem stat による byte size / mtime 等の metadata のみを示す | DB を open せず、内容・record 数・健全性・閾値超過の意味を推定しない |

`count` は各区分で定義した hygiene finding の件数で、走査できた全 path 数と混同しない。必要な分母 (たとえば traversal 成功数) は別 field の `observed_count` として出す。`age` は `observedAt - mtime` を非負に丸めた経過時間とする。これは作成日時・作者・放置意図ではない。閾値は本 draft で設定しないため、age や size だけで stale / oversized の判定を作らない。mtime が取得できない、走査対象を確定できない、または ignore / Git の観測に失敗した区分は `unknown` とし、0 件や clean と表示しない。結果全体は advisory であり、観測失敗も acceptance / CI / 開発作業を block しない。

個別 path の表示には上限を設け、`count` は上限後の省略を含む完全な件数とする。文字列・本文・secret-like pattern・DB record は出力へ含めない。local-only の個別 path は `nonascii_path` を含め出力しない。走査は対象 repository の lexical root 内で止め、symlink / junction は `lstat` 相当で metadata のみを観測し、辿らない。外部 root へ到達してはならない。

## 3. 関数契約

| 関数 | Signature | precondition | postcondition | invariant | oracle |
|---|---|---|---|---|---|
| `collectWorkspaceVisibility` | `(input: { repoRoot: string; now: Date; policy: WorkspaceVisibilityPolicy }) => WorkspaceVisibilityResult` | `repoRoot` が読み取り可能な repository root。`policy` は root allowlist、known scratch pattern、既知 generated-state path、表示上限を明示する | 作業面区分ごとの finding count、必要な denominator、観測可否、必要な bounded path / age / stat metadata と `observedAt` を返す | filesystem / Git / DB に write しない。`local_only` を publishable や memory backlog に加算しない。memory の同期意味は `memory-sync` に委譲する | CANDIDATE-U-WSVIS-001..018 |
| `renderWorkspaceVisibility` | `(result: WorkspaceVisibilityResult, format: "text" | "json") => string` | `WorkspaceVisibilityResult` | 区分別に finding count / denominator / unknown / hidden / omitted counts を区別して出力する | file content・local-only path・未計測の 0 件・共有成功の主張を出さない | CANDIDATE-U-WSVIS-010..014 |

`WorkspaceVisibilityResult` は判定結果を保持する projection であり、canonical file record、Memory entry、Git publish receipt、database state ではない。`policy` が欠落または不正なら該当区分を unknown とし、デフォルト allowlist や age / size threshold をその場で推測しない。

## 4. DbC 不変条件

- **観測の非干渉**: 実行前後で index、working tree bytes、refs、DB bytes が一致し、Git write command と DB open/write を呼ばない。
- **共有境界の維持**: `git_visible` は publishability の観測であり、`memory_sync.shared` は既存 memory-sync の origin blob 一致だけを引き継ぐ。
- **母集団の分離**: ignored/local-only entry は非 ignored untracked 集合、root-stray 集合、scratch-residue 集合、generated-state 集合、memory-sync backlog に混ぜない。ignored entry が scratch pattern または generated-state pattern に一致しても `local_only` aggregate にだけ一度計上し、個別 path と区分別 count は出力しない。local-only のファイル本文と path は出力しない。
- **不確かさの保存**: ignore 判定不能、stat / traversal error、ref 解決失敗、path encoding failure を成功・0 件・shared に変換しない。影響を受けた区分を unknown として理由コードを表示する。
- **限定表示**: path sample は相対 path に限定し上限を守る。集計 count と omitted count は標本切り詰め後も完全値を保持する。
- **ignore の秘匿**: ignore 対象 non-ASCII path は aggregate `hidden_count` だけを出し、個別 path は `omitted_count` にも混ぜない。local-only 区分に path sample が無いことを別 field で示す。
- **境界内 traversal**: symlink / junction を辿らない。lexical root の外にある内容を列挙しない。`root_stray` と `scratch_residue` は一致する非 ignored entry を二重計上せず、後者を優先する。ignored entry がいずれかの pattern に一致するときは `local_only` にのみ一度計上する。
- **人の操作を増やさない**: 出力は通知専用。ack、承認、手動選別を次状態遷移の条件にしない。

## 5. 明示的な非対象

この draft は allowlist / residue pattern の最終値、generated-state size threshold、SessionStart / doctor / CLI の配置、警告 severity、修復や purge、local-only directory の内容分類を決めない。既存 `memory-sync` の意味や Memory provenance / storage を改訂しない。#384 / #661 の worktree removal 契約も含めない。
