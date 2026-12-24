---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_machine_record_placement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-machine-record-placement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2476
owner: PM
---

> **L6 contract marker**: `checkRecordPlacement(files: readonly PlacementFile[]) => PlacementFinding[]` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。oracle の詳細は `dev/docs/test-design/harness/L7-unit/L7-machine-record-placement-test-design.md` の候補 ID `CANDIDATE-U-RECPL-001`〜 が固定する。置き場は `src/lint/record-placement.ts` (純粋関数) と `src/lint/record-placement-inputs.ts` (I/O) を想定し、実装の前に本書を凍結する。

# 機械記録の置き場 lint と worktree・projection の失敗の契約 — 関数設計 (issue #2476)

## 1. 目的と範囲

受入条件 UTV4-AC-011 (記録の置き場) と UTV4-AC-037 (worktree と projection の失敗) を、実装の前に契約として固定する。実測 (`origin/main`) では次のとおりである。

- 記録を `.ut-tdd/` の 1 件 1 file に置く規則は、`src/feedback/review-attestation.ts` が receipt を content-addressed な 1 file へ投影することで守られている (`dev/tests/review-attestation.test.ts` の U-RVATT-003 / 004)。しかし「markdown だけに書いた記録」「1 file に複数件」「設計書へ証跡本体を書く」を機械で止める lint は無い (`git grep "one_record\|records_per_file"` は 0 件)。
- `analyzeWorktreeTopology` の `retirable` は dirty と未 merge の worktree を含めない (U-WTTOPO-006 は dirty と merged の同時成立だけを固定している)。未 merge の active と、dirty かつ merged の単独の拒否は test が無い。
- review の merge gate は Git の worktree 一覧にある全 worktree の `.ut-tdd/review/` を読む (U-RVHEAD-005 / 006)。一覧に無い場所にだけ有る receipt を黙って採る・黙って落とす挙動は test が無い。
- `rebuildHarnessDb` は `repoRoot` が存在しなくても `ok=true`、`findings=[]` を返す。入力が無いことを空の成功にしてはならない (本書 §5 で是正する。これが本 issue の唯一の production 変更である)。

| 項目 | AC | 本書 |
|---|---|---|
| 記録の置き場 lint | AC-011 (a)(b)(c) | §2 から §4 |
| receipt の見え方・retire の拒否 | AC-037 (a)(b) | §6 |
| projection の入力欠落 | AC-037 (c) | §5 |

## 2. 走査する対象 (`classifyPlacementTarget`)

path は `/` 区切りに正規化する。判定は path だけで決める。

| 種別 (`PlacementKind`) | path | 取り出す内容 |
|---|---|---|
| `record` | `.ut-tdd/review/requests/*` と `.ut-tdd/review/receipts/*` | ファイル全体 |
| `design_doc` | `docs/design/**/*.md` と `docs/test-design/**/*.md` | ファイル全体 |
| 対象外 | 上記以外 | 走査しない |

`.ut-tdd/audit/*.md` のように追跡済みの監査文書は対象外である (記録の置き場ではなく、人が読む監査文書のため)。

## 3. 規則

### 3.1 `record-not-json` (AC-011 a)

`record` 種別のファイルの拡張子が `.json` 以外のとき finding を出す。記録は機械が読める 1 つの JSON であり、markdown だけに書いた記録は機械に見えない。

### 3.2 `record-multiple-per-file` (AC-011 b)

`record` 種別の JSON を構文解析し、(a) 最上位が配列、(b) 最上位の object が `records` 配列を持つ、のいずれかのとき finding を出す。記録は 1 件 1 file とし、同一内容の replay は同じ digest の 1 file に収束する (U-RVATT-003 / 004)。構文解析できない JSON は `record-unreadable` を出す。

### 3.3 `design-doc-evidence-body` (AC-011 c)

`design_doc` 種別の markdown の次のいずれかのとき finding を出す。設計書が持つのは記録の ID と digest だけである。

- 行頭の `receipt_id:` / `record_id:` のキー (markdown だけに書かれた記録)。
- フェンスコード (` ```json `) の内側に `"verdict"` と、`"digest"` または `"headSha"` の両方が有る (証跡本体の貼り付け)。

json フェンスが閉じないまま EOF に達した場合も、開いたままのブロックを同じ基準で検査する (閉じフェンスの有無で結果を変えない)。

ID と digest の参照 (例: `receipt: rv-123 sha256:abc...`) は許容する。

## 4. 関数

| 関数 | contract |
|---|---|
| `classifyPlacementTarget(path)` | §2 の種別または `null`。 |
| `checkRecordPlacement(files)` | §3 の 3 規則を全 file に適用し、`{ path, rule, line }` の列を `path`、`rule` の昇順で返す。同じ入力は同じ出力。 |

`PlacementFile` は `{ path, text }`。I/O は `record-placement-inputs.ts` が担う。`loadPlacementFiles(repoRoot, readText?)` は読めた file と、読めなかった path の列 (`unreadable`) を返す。`checkPlacementAt(repoRoot, readText?)` は `loadPlacementFiles` の結果へ `checkRecordPlacement` を適用し、`unreadable` の各 path を規則 `placement-unreadable` の finding (`line` は 1) として加えて、同じ順序規則で返す。`readText` は読み込みの注入点で、既定は UTF-8 の `readFileSync`。置き場の欠落 (`ENOENT`) だけは正常として 0 件にし、それ以外の列挙・読み込み失敗は必ず finding になる。例外を握りつぶして空の成功にしてはならない。doctor への配線は本 slice の範囲外であり、後続 issue で advisory から入れる。

## 5. projection writer の入力欠落 (AC-037 c)

`rebuildHarnessDb` は、`repoRoot` が存在しないとき、または存在してもどの入力の置き場 (`docs` / `skills` / `src` / `tests` / `.ut-tdd`、および #2237 の新配置の `dev` / `product`) も 1 つも無いとき、投影せずに `ok=false` と、`projection_repo_root_missing` または `projection_inputs_absent` を含む `findings` を返す。注入した `relationGraph` / `documentExports` があっても置き場の判定は変えない。置き場が 1 つでも有れば従来どおり投影する (skills だけの pack repo は成功する)。新配置の置き場は、移動の前に旧配置と並べて受け付ける。新配置だけを持つ入力 (`dev/` だけ、`product/` だけ) を「入力なし」と誤判定してはならない。

## 6. worktree の可視性と retire の拒否 (AC-037 a b)

実装の変更は無い。(a) は既存の契約を test で固定する。(b) は証跡を既存の gc 設計へ付け替える。

- (a) 候補 worktree (Git の worktree 一覧に登録済み) にだけ有る receipt は、main 側から実行した merge gate に見える。Git の一覧に無い場所にだけ有る receipt は見えず、request だけが残るので `pending_request_for_head` で deny する (黙って PASS しない)。
- (b) gc が dirty または未 merge の worktree を回収することは拒否する。この拒否の正本は新設せず、confirmed 済みの gc 設計 `dev/docs/design/harness/L6-function-design/worktree-lifecycle.md` (#1069 / #384) の `evaluateReap` / `evaluateAutoPurge` と、その oracle である `dev/docs/test-design/harness/L7-unit/L7-worktree-lifecycle-test-design.md` の `CANDIDATE-U-WTLIFE-052` (g)、`054` (b)、`060`、`061`、`062` に置く。本書は (b) の証跡を、この gc 設計の oracle へ付け替える。
  - 「回収」とは、戻せない喪失を指す。具体的には、自動 purge (trash の実体の削除) と branch の削除である。byte をそのまま残す trash への移動 (rename) は回収に含めない。dirty / 未 merge の worktree も、設計どおり trash へ移してよい。
  - 拒否の対象は自動の経路だけである。人が明示する `ut-tdd worktree prune --purge-confirmed <id...>` は既存の明示的な経路であり、拒否の対象に含めない。
  - 受入 AC-037 (b) が閉じる条件は、上記 oracle 5 件 (052 (g)、054 (b)、060、061、062) がすべて Green になることである。`062` は reap 後に trash の中身を変えて mtime を `moved_at` 以前へ戻す変異を、実 byte の再検査で拒否することを固定する。mtime だけを見る `evaluateAutoPurge` でも 4 件は Green のままなので、`062` を欠くと dirty な実体が 14 日後に自動削除されても AC は閉じてしまう。実装の順は、`evaluateReap` (#2614)、reap / branch の adapter、`evaluateAutoPurge` の順とする。
  - doctor 側は、既存の `analyzeWorktreeTopology` の advisory のままとする。新しい check は足さない。`analyzeWorktreeTopology` の `retirable` が、未 merge の active、dirty かつ merged、branch の無い detached (保持指定なし) を含めないことは、`CANDIDATE-U-RECPL-010` が補助として固定するが、これは gc の回収の拒否そのものの証跡ではない。

## 7. 不変条件

- `checkRecordPlacement` は file も git も読まない純粋関数である。I/O は `checkPlacementAt` に限り、その失敗は `placement-unreadable` の finding として返す。
- 既存の gate・baseline は弱めない。lint は追加だけである。
