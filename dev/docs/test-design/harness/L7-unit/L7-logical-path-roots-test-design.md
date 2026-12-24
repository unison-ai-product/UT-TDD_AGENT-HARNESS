---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: QA
sub_doc: unit-test-design
artifact_role: topic_logical_path_roots_test_design
pair_artifact: dev/docs/design/harness/L6-function-design/logical-path-roots.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
created: 2026-12-22
issue: 2868
---

# 本体と導入先で同じ code が path を引く規則 テスト設計 (Issue #2868)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/logical-path-roots.md` である。候補 ID (`CANDIDATE-U-LOGPATH-*`) だけを宣言する。正式 ID への昇格は、引用する test が `main` に入った後の docs PR で行う。

## 2. fixture

一時 directory に小さな repo を作る。本体は `package.json` の `utTdd.artifactProfile` を `source` にし、導入先はこの項目を置かない。

| 記号 | 種類 | 配置 |
|---|---|---|
| H旧 | 本体 | すべて旧配置 |
| H新 | 本体 | H旧 と同じ内容を、配置表の移動先に置く |
| H両 | 本体 | H旧 に、対象の file の copy を移動先にも置く |
| H空 | 本体 | 対象の root が、どちらの配置にも無いか空 |
| C | 導入先 | すべて論理名 |
| C偶 | 導入先 | C に、別の内容の `dev/tests/`・`dev/scripts/` を足す |

test は fixture の path を文字列で直接書く。期待値を本番の対応関数から作らない。再編の変換が test の文字列を書き換えても旧・新の両方を表せるように、fixture の root は `dev/` の有無を test の中で組み立てる。

## 3. Candidate oracle matrix

「落とす mutation」は、その行の規則を 1 本だけ壊した変異である。

### 3.1 群 0: 共通の helper

test は `dev/tests/logical-roots.test.ts` に置く。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-LOGPATH-001` | 各 root で、H旧、H新、C に `logicalRootDirs` | H旧 と C は論理名、H新 は移動先 (`dev/tests`、`dev/scripts`、`product/parts/skills`) | 旧名だけを返す |
| `CANDIDATE-U-LOGPATH-002` | 負例: C偶 に `logicalRootDirs` と `listLogicalRootFiles` | 論理名の root だけ。`dev/tests/` の file は含まない | 本体の判定を外し、常に和集合にする |
| `CANDIDATE-U-LOGPATH-003` | 本体で、旧・新に別の file を分けて置く | 和集合を実際の path の昇順で返す | 片方の root だけを読む |
| `CANDIDATE-U-LOGPATH-004` | 負例: H両。同じ論理名の file が (a) 同じ内容、(b) 違う内容 | どちらも `logical_root_duplicate` | 先勝ちにする。同じ内容なら許す |
| `CANDIDATE-U-LOGPATH-005` | 負例: H空 を、(a) root が無い、(b) root はあるが対象の拡張子が 0 件、に分ける。C の 0 件は正例として置く | (a) は `logical_root_missing`、(b) は `logical_root_empty`。C は空の配列 | 0 件を合格にする |
| `CANDIDATE-U-LOGPATH-006` | `singleLogicalRoot` を H旧、H新、H両、H空、C偶 に | 順に旧、新、`logical_root_ambiguous`、`logical_root_missing`、論理名 | 両方あるときに一方を選ぶ |
| `CANDIDATE-U-LOGPATH-007` | `toLogicalPath` に、移動先の path、論理名、移動表に無い `dev/other/x.ts`、`dev/testsuite/x.ts` を、`harness` の真偽それぞれで渡す | 真のときだけ移動先の path が論理名になる。ほかは入力のまま。2 回適用しても同じ | `dev/` を無条件に外す。区切りを見ずに前方一致で判定する |
| `CANDIDATE-U-LOGPATH-008` | `dualRootDirs` に `docs/process` と `dev/docs/process` | どちらも `["docs/process", "dev/docs/process"]` | 新の形に `dev/` を重ねる |
| `CANDIDATE-U-LOGPATH-009` | H新 で、`gate-id-format`、`coding-rules`、relation graph の工程文書の読み手 | H旧 と同じ件数で、0 件ではない | `dualRootDirs` の修正を外す |

### 3.2 群 1: 検査

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-LOGPATH-010` | H旧、H新、C に `loadCodeSizeSources` | 論理名の集合が 3 つとも同じ。C偶 の `dev/tests/` は含まない | `tests` を固定で走査する |
| `CANDIDATE-U-LOGPATH-011` | 負例: H空 (tests が無い) に code-size の検査 | 失敗する。`src` に file があっても合格にしない | root ごとの 0 件を見ない |
| `CANDIDATE-U-LOGPATH-012` | merge-base が H旧、作業木が H新。baseline の key は (a) 旧のまま、(b) 移動先に書き換え | どちらも違反 0 件。`code-size-class-changed` も `missing-file` も出ない | 実際の path で照合する |
| `CANDIDATE-U-LOGPATH-013` | 負例: 012 の移動と同時に、(a) baseline の行を引き上げる、(b) 同じ論理名の行を旧・新の両方に置く | (a) は `code-size-baseline-grown`、(b) は baseline を解釈できない違反 | 移動した行を新規とみなす。後の行で上書きする |
| `CANDIDATE-U-LOGPATH-014` | H旧、H新、C に `collectOracleIds` と `collectOracleCitationSites` | ID の集合が 3 つとも同じ。path は実際の path | `tests` を固定で走査する |
| `CANDIDATE-U-LOGPATH-015` | 負例: H空 に oracle の収集。H新 で引用を 1 件消した tree | 前者は例外。後者は、その ID が未引用になる | 走査の失敗を空の集合にする |
| `CANDIDATE-U-LOGPATH-016` | biome の設定が無い H新、C、C偶 に autofix の既定の対象 | H新 は `dev/tests/`、C と C偶 は `tests/` だけ | 既定の対象を固定する |
| `CANDIDATE-U-LOGPATH-017` | code-size、doc-split、privacy-scan の baseline を H旧、H新、C に置く | 作業木の baseline を 3 つとも読む | 論理名だけを読み、無いときに空の baseline とする |
| `CANDIDATE-U-LOGPATH-018` | 負例: 017 の各 baseline を H両 に置く | どれも失敗する。空の baseline として続けない | 一方を選ぶ。例外を「無し」に変える |
| `CANDIDATE-U-LOGPATH-019` | `scripts/x.mjs` と `dev/scripts/x.mjs` の変更に、それぞれ保護対象の変更を足した差分。`package.json` の印を外す変更も同時に入れる | どちらも実装 PR と判定し、保護対象の変更を拒否する | 本体の印で判定 path を狭める |
| `CANDIDATE-U-LOGPATH-020` | 実装 file を (a) `scripts/` から `dev/scripts/` へ、(b) `dev/scripts/` から判定 path の外へ rename | (a) は `implementation-moved-out` にならない。(b) はなる | 新配置を判定 path に入れない |
| `CANDIDATE-U-LOGPATH-021` | 退役記録を H旧、H新、C に追加する差分 | 3 つとも宣言として読む | 旧の置き場だけを読む |
| `CANDIDATE-U-LOGPATH-022` | `audit quality` を、tests を除く指定で H新、C、C偶 に | H新 は `dev/tests/`、C は `tests/` を除く。C偶 の `dev/tests/` は除かない | 判定を固定する |
| `CANDIDATE-U-LOGPATH-023` | task classify の全文書 path を H旧、H新 で確かめる。負例として、H新 から 1 件消す | H旧、H新 は違反 0 件。負例は `missing-required-doc` が 1 件 | 移動先へ写さない。写した path を確かめずに合格にする |
| `CANDIDATE-U-LOGPATH-024` | code-size と oracle の違反の案内を、本体と導入先で出す | 示す path は、その repo で実在する配置になる | 案内の path を固定する |
| `CANDIDATE-U-LOGPATH-025` | 負例: commit の旧・新の両方に同じ文書を置き、(a) 同じ内容、(b) 違う内容にする。`pathAtCommit` に旧の path と新の path をそれぞれ渡す | 4 通りとも `path_at_commit_ambiguous`。正例として、片方だけの commit はその path、どちらにも無い commit は null | 渡した path があれば、すぐ返す。同じ内容なら許す |
| `CANDIDATE-U-LOGPATH-026` | 負例: merge-base の同じ file の baseline が (a) 旧 600・新 800、(b) 旧 800・新 600。作業木は移動後で、baseline も実測も 700 行 | どちらも `code-size-baseline-base-unreadable` で失敗する。正例として、merge-base が旧の 700 だけなら違反 0 件、旧の 600 だけなら `code-size-baseline-grown` | 新を優先する ((a) を通す)。旧を優先する ((b) を通す) |
| `CANDIDATE-U-LOGPATH-027` | 負例: merge-base の旧・新の両方に、(a) doc-split、privacy-scan、design-doc-owner の baseline、(b) 同じ論理名の `dev/tests/` の file を置く | (a) はそれぞれ比較元を読めない違反、(b) は merge-base の実測が `unreadable`。「無し」とは扱わない。(c) 決定台帳を両方に置き、台帳が採用を認めた新しい依存を足した差分は違反になる | 例外を「無し」に変える。`dev/tests/` では片方だけを測る |
| `CANDIDATE-U-LOGPATH-028` | 負例: (a) 第一親、(b) merge commit の旧・新の両方に oracle の baseline を置く。(c) base の旧・新の両方に redteam の baseline を置く | (a) と (b) は `git_object_read_failed`。(c) は検査が失敗し、作業木の baseline を使わない | 渡した path を優先する。初回の導入とみなす |
| `CANDIDATE-U-LOGPATH-029` | 対の退役記録を (a) 旧から新へ移すだけの差分、(b) 移動と同時に別の記録を足す差分、(c) merge-base の旧・新の両方に置いた tree、(d) head の両方に置いた tree | (a) は新しい宣言が 0 件、(b) は足した 1 件だけ、(c) と (d) は例外 | 実際の path で新規かどうかを決める |

#### 対の退役 (設計 §5.7)

旧の形と新の形の path を持つ tree を、一時の git repo の 2 commit として作る。テスト設計には、移動で層番号が変わる v3.1 の名前 (`L8-integration-test-design.md`) を含める。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-LOGPATH-047` | 対を持つ設計とテスト設計を、内容を保ったまま H旧 から H新 へ移す差分。層番号が変わるテスト設計の対を含む | `ok: true`。喪失も余分な宣言も出ない | 実際の path で照合する。`dev/` の付け外しだけを吸収し、改番を吸収しない |
| `CANDIDATE-U-LOGPATH-048` | 負例: 047 の移動と同時に、(a) 対を持つ設計を 1 つ消す、(b) 別の 1 つから `pair_artifact` を外し、同じ数の新しい対を足す | (a)(b) とも、失われた対だけが宣言の無い喪失になる | 移動を含む差分では比較を省く。対の数だけを比べる |
| `CANDIDATE-U-LOGPATH-049` | 負例: 同じ文書の旧・新の copy を、(a) merge-base、(b) head に置き、内容が同じ場合と違う場合を試す。正例として、移動した対に、経過措置で旧 root にだけ残る文書 (v3.1 の番号の dir `L10-ux/`) を足す | (a)(b) は `pair_document_ambiguous`。正例は失敗しない | 選んだ root だけを読み、他方の copy を無視する。同じ内容なら許す |
| `CANDIDATE-U-LOGPATH-050` | 負例: 別の内容の 2 文書を、v3.1 の名前 (`L8-integration-test-design.md`) と改番後の名前の path に置き、文書 ID が同じになる tree | `pair_document_ambiguous` | 後から読んだ文書で上書きする |
| `CANDIDATE-U-LOGPATH-051` | 移動と同時に対を退役させ、記録の path を (a) 旧、(b) 新で書く。(c) 同じ対を旧と新の表記で 2 回宣言する | (a)(b) は `ok: true`。(c) は重複の宣言で失敗する | 記録の path を文字列のまま照合する |
| `CANDIDATE-U-LOGPATH-052` | 本体で、(a) 旧側が互換の入口 2 本だけで、`dev/scripts/git-hooks/` に同名の 2 本がある。負例: (b) (a) に旧側の 3 本目を足す、(c) 旧側が 1 本だけ、(d) 旧側は 2 本だが、転送先が 1 本欠ける、または `dev/scripts/other` だけ。(a) から (d) を runtime-portability の読み手にも渡し、doctor の `git-hooks-path` を旧い設定で見る。(a) で `core.hooksPath` が未設定、`scripts/git-hooks`、`dev/scripts/git-hooks`、別の値のときに setup を行う。未設定で、旧側または転送先の hook が未追跡のときにも行う | (a) `logicalRootDirs` は `dev/scripts` だけで、`singleLogicalRoot` は例外にならない。読み手は成功し、移動先の hook 2 本が走査対象に残り、旧側の 2 本は残らない。doctor は動くことと、この設定のまま使えることを示し、`core.hooksPath` を変える手順を出さない。setup は、未設定なら `scripts/git-hooks` を書き、2 つの既定値は `already`、別の値は `skipped` で、どれも書き換えない。未追跡の hook があれば `skipped` で、未設定のままにする。(b)(c)(d) は両 root を返し、`singleLogicalRoot` は `logical_root_ambiguous`。同名の hook が旧・新にある (b)(c) と、(d) の 1 本欠ける場合は、読み手が `logical_root_duplicate` で止まる。(d) の `dev/scripts/other` だけの場合は、旧側の 2 本が走査対象に残る。(d) の doctor は、動くと案内しない | `scripts/` があれば常に旧 root に数える。旧側の 2 path を無条件に外す。転送先の有無を見ない。doctor が設定の変更を勧める。未設定の setup が、移動前の worktree に無い path を書く。追跡の確認を転送先だけにする |
| `CANDIDATE-U-LOGPATH-053` | 置き場の検査に、互換の入口 2 path と `scripts/git-hooks/other` をかける | 2 path は `misplaced` に出ず、`other` は `misplaced` | 入口を `misplaced` に数える。`scripts/git-hooks/` の下を prefix で許す |
| `CANDIDATE-U-LOGPATH-054` | 配布の plan と materialize の入力に、(a) 互換の入口の組。負例: (b) 入口 1 本だけと実体 2 本、(c) 入口 2 本と実体 1 本、(d) (a) に、入口と無関係な配布名の衝突を足す、(e) (a) の旧側 `commit-msg` の entry を、同じ source path で 2 回入れる。(f) 移動前の配置 (旧側に正規の 2 本だけで、転送先が無い) | (a) 成功し、配布の hook の内容とコピー元は `dev/` 側の実体。(b) から (e) は `invalid_distribution_plan`。(f) は成功し、旧側の実体を配る | 旧 path の hook も配布の候補に残す。同じ配布名の衝突を一律に無視する。重複を検査する前に、旧側の entry を path で除く。転送先の有無を見ずに、移動前の正規の hook を配布から落とす |
| `CANDIDATE-U-LOGPATH-055` | 移動後の tree の temp git repo に `core.hooksPath=scripts/git-hooks` を設定したまま、不正な message の commit と push をする。同じ `.git/config` を共有する移動前の配置の worktree を足し、そこでも不正な message の commit をする。doctor の `git-hooks-path` も見る | commit は、移動後と移動前のどちらの worktree でも `commit-msg` が拒否する。push は `pre-push` が `dev/scripts/git-hooks/pre-push` を stdin と引数つきで呼び、その終了コードで終わる。doctor は動くことを示し、`core.hooksPath` を変える手順を出さない。試験は互換の入口を足す PR (#2975) に置く | 入口を置かない。入口が引数・stdin・終了コードを落とす。doctor が「動きません」と示す |

### 3.3 群 2: DB と relation graph

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-LOGPATH-030` | H旧、H新、C で test の一覧を投影する | 件数と test 名が 3 つとも同じで、0 件ではない。C偶 の `dev/tests/` は含まない | `tests` を固定で走査する |
| `CANDIDATE-U-LOGPATH-031` | H旧、H新、C で relation graph を作る | tests、skills、scripts の設定 file の node と、src との対応の数が同じ | root を固定する |
| `CANDIDATE-U-LOGPATH-032` | 負例: H空 で 030 と 031 | どちらも例外。fail-open の処理で空にならない | 例外を握りつぶす |
| `CANDIDATE-U-LOGPATH-033` | descent-obligation で、H新 の `dev/tests/` と C の `tests/` の file | どちらも役割は `test`、層は `L7` | 旧の接頭辞だけで判定する |
| `CANDIDATE-U-LOGPATH-034` | V-model の正本 7 文書を H旧、H新 に置く。負例として、1 文書を H両 にする | H旧、H新 は同じ行を投影する。負例は例外 | 論理名だけを読み、正本が無いとみなす |
| `CANDIDATE-U-LOGPATH-035` | 右肺のテスト設計 5 文書の旧・新の path を証跡として渡す | 10 件とも右肺の証跡と判定する。似た名前の別文書は判定しない | 旧の path とだけ照合する |

### 3.4 群 3: CLI と書き込み先

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-LOGPATH-040` | roadmap の正本、受入の台帳、GitHub の方針、context の対象文書、regenerate の登録簿を、H旧、H新、C に置く | 5 つとも、3 つの配置で同じ内容を読む | 論理名だけを読む |
| `CANDIDATE-U-LOGPATH-041` | 負例: 040 の各文書を H両 に置く | どれも `dual_root_file_ambiguous` で失敗する | 一方を選ぶ |
| `CANDIDATE-U-LOGPATH-042` | regenerate の script の走査を H新、C、C偶 と、負例の H空 に | H新 は `dev/scripts/`、C と C偶 は `scripts/` だけ。H空 は例外 | root を固定する |
| `CANDIDATE-U-LOGPATH-043` | 本体と導入先で、同じ登録簿から一覧を作る | 出力の bytes が再編の前と同じ | 生成物の本文に移動先の path を書く |
| `CANDIDATE-U-LOGPATH-044` | `skill new` を H旧、H新、C、H両 に | 順に `skills/`、`product/parts/skills/`、`skills/`、失敗。失敗では file を書かない | 出力先を固定する |
| `CANDIDATE-U-LOGPATH-045` | hook の設定を、信頼済みの H旧、H新 と、明示して有効にした C に | 順に `scripts/git-hooks`、`dev/scripts/git-hooks`、`scripts/git-hooks` を設定する | 値を固定する |
| `CANDIDATE-U-LOGPATH-046` | 負例: H両 の hook | 設定せず `skipped` と理由を返す。既存の設定は変わらない | 一方を選んで設定する |

## 4. 既存 oracle との関係

code-size、oracle-test-trace、design-protection、autofix、roadmap、regenerate の既存 test の期待は変えない。旧配置と導入先での結果が同じであることを、これらの test が確かめる。
