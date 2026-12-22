---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_codex_model_series_resolution
pair_artifact: docs/test-design/harness/L7-codex-model-series-resolution-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-22
issue: 2939
owner: PM
---

> **L6 contract marker**: `parseCodexModelId(id) => { series, version } | undefined`、`selectLatestCodexModel(entries, series, now) => string | undefined`、`resolveCodexModel(series, ports) => CodexModelResolution` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。oracle は `docs/test-design/harness/L7-codex-model-series-resolution-test-design.md` の `CANDIDATE-U-CXSER-001`〜`020` が固定する。

# Codex モデルの系列指定と最新世代への解決 - 機能設計 (Issue #2939)

## 1. 目的と範囲

PO 指示 (2026-12-22): すべてのモデル指定を、例外なく常に最新の世代へ解決する。effort の基準は、両 family の全モデルで middle とする。

本書は、Codex (GPT 系) のモデルをコード内では **系列** (`astra` / `sol` / `terra` / `luna`) で持ち、起動の直前に最新世代の model ID へ解決する契約と、両 family の effort の基準を定める。

範囲外:

- Claude 側の世代固定の解消 (#733)。Claude CLI は系列名をそのまま受けるので、解決の処理は要らない。
- 役割の割当の変更。Sol = 検証・判断、Luna = worker のままとする。

本書は、`function-spec.md` の「2026-07-01 model / effort routing 追補」のうち effort の既定値と、同書の advisor 節の effort `low` を置き換える。

## 2. 実測 (2026-12-22、codex-cli 0.166.0、ChatGPT アカウント)

| 確認したこと | 結果 |
|---|---|
| 系列名だけの指定 | `sol` は拒否される |
| 一覧にある各系列の最新 | `gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6.1-terra`、`gpt-6-luna` |
| 実際に起動できた ID | `gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6.1-terra` |
| 一覧に無い旧 ID (`gpt-5.5`、`gpt-5.4`) の起動 | どちらも `not supported` のエラーになる。別の ID への黙った置き換えは起きない |
| `codex debug models` | 一覧を JSON で返す公開のサブコマンド。約 3〜6 秒 |
| app-server の `model/list` | 同じ一覧を返す。約 3〜7 秒。experimental で、初期化のやりとりが要る |
| 更新できないときの `codex debug models` | exit 0 で stderr も空のまま、CLI に同梱の古い一覧を返す (Sol の最新が `gpt-6.1-sol` になる)。`--bundled` の出力と同一だった |
| `~/.codex/models_cache.json` | `fetched_at`、`client_version`、`models` を持つ。同じ PC の別版の Codex (0.179.0) も同じ file を書き換える |

終了コードだけでは、最新の一覧を取れたかどうかを判定できない。§4.2 の鮮度の判定はこのために置く。

## 3. 系列の表と役割の表

**3.1 系列の表**

依存を持たない純粋な module (`src/shared/codex-model-series.ts`) に、1 系列 1 行の表を置く。新しい系列が出たときは、この表に 1 行足す。

| series | rank |
|---|---|
| `astra` | 5 |
| `sol` | 4 |
| `terra` | 3 |
| `luna` | 2 |

- `MODEL_CAPABILITY_RANK` と `MODEL_EFFORT_LADDER` の Codex の行、`--model` が受ける系列名は、この表から導く。別の場所に系列を列挙しない。
- 引き上げ先も rank から導く。`frontier` の系列より下なら `frontier`、`frontier` の系列なら `escalation`、それより上なら無しとする (役割は 3.2)。
- Claude 側の rank (Fable 4、Opus 3、Sonnet 2、Haiku 1) は変えない。

**3.2 役割の表**

役割から系列への対応は `MODEL_IDS.codex` の 1 か所に置き、値を系列名にする。PO が割当を変えるときは、この表の 1 行を書き換える。

| 役割 | 系列 |
|---|---|
| `frontier` (検証・設計・判断・advisor) | `sol` |
| `worker` / `luna` / `spark` / `mini` / `codex` | `luna` |
| `escalation` (Sol でも浅いときの相談先) | `astra` |

- Terra には委譲の役割を割り当てない。現行の運用ルールどおり GUI lane の指揮で使い、委譲経路では `--model terra` の明示で選べる。
- 選択箇所 (worker、review の 3 面、plan agent、advisor、escalation、proposal lane、tier-router、配布用テンプレート) は、すべてこの表を参照する。

**3.3 ID の解析と版の比較**

- 受ける形は `gpt-<版>-<系列>` の完全一致だけとする。版は数字を `.` でつないだもの、系列は §3.1 の表にある名前とする。
- 版は数字の組として左から比べ、足りない桁は 0 とみなす (`6.3 > 6.2 > 6`、`6.10 > 6.9`)。
- 形に合わない ID は候補にしない。`gpt-reserve`、`codex-auto-review`、`gpt-6-sol-preview` はこれに当たる。

## 4. 解決

### 4.1 時点と受け渡し

- 解決するのは、`--execute` で Codex を起動する直前の 1 回だけとする。委譲 CLI、advisor、`task route` が同じ関数を使う。
- 委譲 CLI は、routing の直後、review の受理検査より前に解決する。以後の受理検査、attempt、verdict の metadata、委譲の予約と記録、audit、provider の引数は、すべて同じ解決後の ID を使う。
- `consumeLiveReview` は系列名を `--model` で渡し、自分では解決しない。解決は受け取った委譲 CLI が行う。
- advisor の fallback は、fallback を起動するときに解決する。
- dry-run は Codex を呼ばない。系列名と「未解決」の表示を返す。
- `buildAdapterPlan` は、`execute` が真で Codex の model が系列名のままなら `available: false` (`codex_model_unresolved`) を返す。解決を通らない起動経路をここで止める。

### 4.2 一覧の取得と鮮度

取得元は `codex debug models` とする。起動に使うものと同じ実行ファイル、環境変数、`CODEX_HOME` で呼び、30 秒で打ち切る。

次の 2 つをどちらも満たす出力だけを `refreshed` とする。

1. `models_cache.json` の `fetched_at` が、呼び出しの終了時刻から見て 10 分以内である。
2. その `models` の ID と `visibility` の組の集合が、出力のものと一致する。

それ以外はすべて `unverified` とする。cache は鮮度の証拠にだけ使い、モデルを選ぶ材料にはしない。cache の形式が変わっても、`unverified` になるだけで委譲は止まらない。

### 4.3 選び方

候補は、要求された系列の項目のうち、`visibility` が `list` で、`upgrade.retirement_at` が無いか現在より後のものとする。`visibility` が無い項目は候補にしない。候補のうち版が最大の ID を選ぶ。

| 状態 | 動作 |
|---|---|
| `refreshed` で候補がある | その最大を使い、最後の解決結果として保存する |
| `refreshed` で候補が無い | `codex_model_series_not_listed` で止める。提供側が系列を外したと分かっているので、古い記録へは戻らない |
| `unverified` | 今回の出力の最大と、最後の解決結果のうち、版が大きいほうを使って続ける。今回の出力で非表示または提供終了になっている ID は、最後の解決結果であっても使わない。保存済みの記録は書き換えない |
| `unverified` で、どちらにも候補が無い | `codex_model_list_unavailable` で止める |

- どの場合も、別の系列には替えない。
- `unverified` で続けるときは、stderr に、使う ID と、最後に `refreshed` で解決した時刻を出す。
- 同梱の一覧は CLI が持つものであり、このリポジトリのコードに世代は固定されない。

### 4.4 最後の解決結果

- 置き場は `<git common dir>/ut-tdd-runtime/codex-model-resolution.json` とし、全 worktree で共有する。中身は系列ごとの `{ model, resolvedAt }` である。
- 一時 file からの rename で置き換える。並行して書いても、どちらも `refreshed` の結果なので後勝ちでよい。
- 読めない、または形が不正なら、無いものとして扱う。書き込みに失敗しても委譲は止めない。

### 4.5 明示の `--model`

- 系列名なら §4.3 で解決する。
- 世代付き ID は、worker ではそのまま使う。§4.3 で止まったときの逃げ道にもなる。
- 判断ゲート role では、世代付き ID は既存の下限を満たし、かつ同じ系列の解決結果以上の版でなければならない。古ければ `reviewer_model_not_latest`、解決できなければ §4.3 の reason で拒否する。旧世代を系列として有効に扱う §5 の規則が、新しい review の下限を下げないようにするためである。

### 4.6 記録

- 委譲の記録、review の attempt と receipt、advisor の出力には、解決後の ID を残す。系列名は残さない。
- audit の行と、advisor の出力には、出どころ (`refreshed` / `unverified` / `explicit`) も出す。委譲の記録と receipt の schema は変えない。

## 5. 過去の世代付き ID

- rank、下限、author と reviewer の tier、author model の検査は、Codex の ID を系列に直してから判定する。`gpt-6.1-sol` と `gpt-5.6-sol` は、どちらも `sol` として有効である。表に無い系列は、従来どおり未知として拒否する。
- `src/memory/curation-ledger.ts` の Codex の下限は、ID の列挙をやめ、系列が `sol` であることとする。§3.1 の module は依存を持たないので、memory 層から参照しても循環しない。
- author model の導出で、候補の異なり値と申告値との一致は系列で比べる。同じ系列なら、版が最大の ID を採る。同じ PR の作業中に世代が上がっても `ambiguous` にならない。`author-model-delegation-record.md` §3.2 手順 6 と §3.3 の比較を、この点だけ置き換える。
- family の分離と、reviewer は author 以上という規則は変えない。

Astra は rank 5 で、これ以上の Claude のモデルは無い。Astra が書いた成果物は、既存の `reviewer_model_unselectable` で止まる。Astra は相談と判断に使い、成果物の作成には使わない。

## 6. effort

**6.1 基準と引き上げ**

base は両 family の全モデルで `middle`、shallow は `high` とする。Haiku もラダーに載せる。#733 の「Sonnet は high」は、この指示で置き換わる。

| モデル | base | shallow | それでも浅いとき |
|---|---|---|---|
| Astra | `middle` | `high` | なし (人の判断へ) |
| Sol | `middle` | `high` | Astra `middle` |
| Terra / Luna | `middle` | `high` | Sol `middle` |
| Fable / Opus | `middle` | `high` | Sol `middle` |
| Sonnet | `middle` | `high` | Opus `middle` |
| Haiku | `middle` | `high` | Sonnet `middle` |

- advisor、判断ゲートの既定値、proposal lane、ラダー外の既定も `middle` に揃える。
- `xhigh` 以上は既定にも引き上げ先にもしない。UI/UX だけ `xhigh` とする既存の PO 指示 (2026-07-08) は、作業の種類による例外として残す。明示の `--effort` は従来どおり優先する。

**6.2 CLI の値**

`middle` はリポジトリ内の語彙である。既存の `normalizeProviderEffort` が、Codex では `-c model_reasoning_effort=medium`、Claude では `medium` に直す。この対応は変えない。Codex の一覧では、4 系列とも `medium` と `high` に対応している。

## 7. 価格表

`OPENAI_PRICING` は変えない。公式の単価が載っていない新しい ID の費用は `null` のままとし、同じ系列の旧世代の単価で埋めない。費用が `null` でも、解決と起動は止めない。

## 8. 世代固定の再混入の検査

既存の `model-id-doc-drift` と `tests/model-id-ssot-drift.test.ts` の対象を広げ、次の選択箇所に世代付き ID があれば失敗させる。

- `src/team/`、`src/task/`、`src/setup/templates.ts`、`src/memory/curation-ledger.ts`、`src/shared/codex-model-series.ts`
- `docs/templates/adapter/`、`CLAUDE.md`、`AGENTS.md`、`docs/governance/operating-rules-*.md`

価格表、過去の記録、設計書の実測の記述は対象にしない。

## 9. 単体契約 (unit contract)

DbC は次のとおりとする。

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `parseCodexModelId` | 任意の文字列 | 形と系列が合えば系列と版、合わなければ undefined | 純粋関数。継承キーを系列として通さない |
| `selectLatestCodexModel` | 一覧の項目、系列、現在時刻 | 候補の最大の版の ID、無ければ undefined | 非表示、提供終了、別系列を返さない |
| `resolveCodexModel` | 系列、一覧の取得・cache・保存・時計の port | ID と出どころ、または §4.3 の reason | 1 回の起動で 1 回だけ呼ぶ。別系列へ替えない |

oracle の `CANDIDATE-U-CXSER-001`〜`020` の正本は L7 とする。

## 10. advisor への相談と実装順序

`ut-tdd advisor --decision design --current-model claude-opus-5-6 --execute` → `claude-fable-5-2` (2026-12-22、exit 0)。

- 当初の案は「出力が同梱の一覧と違えば最新」と判定していた。advisor は、古い cache も同梱とは違うので、世代が後退し、誤った停止も起きると反証した。cache の `fetched_at` を実測で確かめ、§4.2 の判定に替えた。
- 最新と確かめられないときに同じ系列で続けることは、review を含めて妥当とされた。条件は、出どころを記録に残すことである (§4.6)。
- 指摘のうち、保存先の worktree 間の共有、並行書き込み、打ち切り時間、版の組での比較、系列内だけの比較を採った。
- 「提供終了の ID が黙って別の ID に置き換わらないか」という未検証の前提は、一覧から外れた旧 ID を起動して確かめた (§2)。2 件ともエラーになった。`gpt-5.6-sol` の提供終了は 2026-12-23 なので、その ID では確かめていない。
- 連続して `unverified` になった回数を doctor で見せる案は採らない。stderr に最後の `refreshed` の時刻を出せば気づける。

実装順序 (別 PR、#733 の後に積む):

1. L7 の oracle を引用する Red。
2. 系列の module と解決の関数、起動経路への接続。
3. effort のラダー、drift 検査の対象、運用ルールの文書と配布用テンプレート。
