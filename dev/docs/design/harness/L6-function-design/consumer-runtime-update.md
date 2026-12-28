---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_consumer_runtime_update
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-runtime-update-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 930
---

> **L6 contract marker**: 本書は consumer の main root で runtime の版を上げる入口 (setup の流し直し) と、active pointer の切り替え、失敗時の挙動、旧 generation の保持、canary.7 Claude guard の移行を凍結する契約である。対応 oracle は対の L7 の `U-RTUPD-001`〜`014` と、中断・破損からの復旧の `CANDIDATE-U-RTRECOV-001`〜`012`。共有の `function-spec.md` と L7 unit-test index への登録は #2016 (#1970 の契約) の merge 後に行う。#481 (自動検出・rollback ほか) の範囲は §8 に分け、切り替えの方式は本書を #481 が再利用する。行番号は 2026-11-26 の `origin/main` で測った。

# consumer runtime の版上げ — 関数設計 (issue #930)

> **改訂 2026-12-04 (#481)**: §5 と §8 の「rollback は pointer を旧 generation へ戻す」を、`consumer-runtime-rollback.md` の戻し方 (戻り先と同じ generation identity の新しい bundle を `operation_kind = "rollback"` で作り、本書の切り替えの方式でその bundle へ切り替える) に合わせて改めた。理由: 旧 bundle の directory へ pointer を付け替えると、active な history の tip が古い record へ戻り、update と rollback の record が active な鎖から消える (#481「receipt は append-only」)。本書の切り替えの方式・失敗時の挙動・oracle は変えない。

<a id="1-目的"></a>
## 1–2. 目的と範囲

現状、consumer が runtime の別の版を入れようとすると `consumer_runtime_update_unsupported` で拒否される (`src/setup/index.ts:524` / `:534` / `:548`)。版上げの経路が無いため、Pack の新しい版へ移れない。本書は、main の consumer root で、手元の Release asset と外部 anchor を使って `setup` を流し直すと、digest 検証の後に active pointer が新 generation へ切り替わる契約を凍結する。#481 (自動化) の土台として、旧 generation の bundle は消さずに残す。

経緯: 2026-10-13 に PO 判断で中断され、2026-11-26 に PO が版上げ自動化の順番 #930 → #481 → #1792 を承認して再開した (#930 の control コメント、2026-11-26 20:35)。

<a id="2-範囲"></a>

- **対象**: consumer の **main root** (linked worktree ではない root) の `setup --solo --consumer-runtime-release <dir> --expected-consumer-digest <digest>` の再実行。入力は従来どおりオフラインの Release directory と外部 anchor だけである。
- **対象外**: §8 の #481 の項目、linked worktree への版上げ (§6)。ネットワーク取得はしない。

## 3. 版上げの流れ

### 3.0 設定 file の事前検査 (#3182、F1〜F5)

版上げは consumer の `.claude/settings.json` と `.codex/hooks.json` の両方を、runtime の publish、canary.7 hook 移行、その他の生成 file 書き込みより前に検査する。両方とも通常 file であることを確認し、directory または symlink はその file が今回の書込対象でなくても path と理由を示して拒否する。読み取り不能・内容不正も同様に拒否する。書込可否は今回 bytes が変わる設定 file にだけ要求し、既存内容が有効で変更不要なら read-only file を許容する。設定 file が存在しない場合は正常な新規生成対象として扱い、生成予定ならその親 directory の書込可否を検査する。いずれかの検査に失敗した場合は file を一つも変更せず非 0 で終了する。

- JSON は UTF-8 として読む。先頭の UTF-8 BOM は除去して解析し、設定を書き出す場合も BOM なし UTF-8 に統一する (launcher の有無によらない)。BOM なし UTF-8 も受け付ける。UTF-8 として不正な byte 列は設定を変更せず、対象 path と `invalid UTF-8` の理由を表示して非 0 で終了する。UTF-8 として復号できても NUL byte (`0x00`) を含む入力は JSON 解析前に拒否し、path と `NUL byte is not allowed` の理由を表示する。
- JSON parse error は path と、取得可能なら行・列のみを表示する。例外 message や入力本文を含めず、秘密値の漏えいを防ぐ。
- `hooks` は object であり、各 event key の値は配列であることを直接検査する。生成 template に event key があるかどうかに依存せず、利用者独自 event も含む全 event を検査する。
- 両設定の事前検査を終えてから変更を開始する。設定検査の失敗は `update` の Promise を reject し、path と固定理由を持つ `Error` を返す。更新前の拒否は runtime publish 前なので active pointer と consumer tree は不変である。publish 後の migration 失敗は `consumer_runtime_indeterminate:post_publish=...` で reject し、同版再実行で完了する。検査結果を success payload に詰めて成功扱いにはしない。
- `hooks` が無い通常の JSON object は有効な設定として受け入れる。dry-run は検査だけを行い、設定 file や runtime を含む一切の副作用を起こさない。

この契約は F1〜F5 の対応 oracle を持つ L7 の `U-RTUPD-016`〜`020` により検証する。

1. 既存の Release 検証 (`verifyConsumerRuntimeReleaseAssets`) を、外部 anchor の digest に対して新 asset に実行する。検証に失敗したら何も書かずに終わる (既存の失敗符号を維持)。
2. 新 generation の bundle を、旧 generation と別の path へ実体化する (`generation_id` が bundle の置き場を分ける)。旧 bundle には書かない。
3. 新 bundle の identity・receipt・ファイル digest を、新規 install と同じ検査で確かめる。
4. 上の全てが成功した後にだけ、active pointer (`.ut-tdd/runtime/activation/active.json`) を新 generation へ切り替える。切り替えは 1 回の atomic な置き換え (同一 directory の一時ファイル + rename) とし、半端な内容の pointer を観測させない。
5. launcher (`.ut-tdd/bin/ut-tdd.mjs`) は pointer を介して bundle を解決するので、版上げで launcher を書き換えない (互換の判定は §9.1)。
6. 同じ版 (release_id・artifact_set_digest・compiled_esm_digest・generation_id が全て一致) の再実行は `status: "already-installed"` とし、bundle・pointer・history を書き換えない。設定移行や生成物更新があれば返却値に `written` を含めるが、何も書かなければ `written` は省略する。未移行の旧 guard 登録がある場合は §3.2 の処理で移行する。事前検査に失敗した場合は `already-installed` を返さず、path と理由で Promise を reject する。移行失敗は `consumer_runtime_indeterminate:settings_migration=...` で reject する。

### 3.1 契約上の関数シグネチャ

版上げが依存・新設する関数を次に挙げる (名前は契約上のもの。既存は実装済みの名前、新設は本書が足す)。

- `verifyConsumerRuntimeReleaseAssets(assets, anchorDigest) => VerifiedRelease`: 既存。外部 anchor の digest に対して新 asset を検証する。失敗は既存の検証失敗の符号 (§3 手順 1、§9 決定 b)。
- `isLinkedWorktreeCheckout(root) => boolean`: 既存。setup の入口で 1 回だけ main root か否かを判定し、結果は明示の引数で下層へ渡す (§9 決定 b)。
- `installConsumerNodeRuntime(input, isMainRoot) => InstallResult`: 既存の setup の本体に、判定済みの `isMainRoot` を渡すよう拡張する。main root では別の版を `updated` として通し、worktree に別の版がある場合だけ `consumer_runtime_update_unsupported` で拒否する。同じ版の再実行は `already-installed` (§3 手順 6、§9 決定 b)。公開入口 `installConsumerRuntimeRelease(input) => Promise<ConsumerRuntimeReleaseInstallResult>` の success union は `{ status: "installed", setup: SetupResult }` または `{ status: "already-installed", written?: string[], ... }`。設定検査・移行の失敗はこの union の別 status ではなく `Error` rejection とする。内部の `update` は `Promise<SetupResult>` を返し、設定検査を通った版上げ後に generation を更新して移行する。
- `assertLauncherCompatible(priorBundle, newBundle) => void` (新設): bundle のファイル集合と history の field の形式が変わらないことを、切り替えの前に確かめる。非互換は既存の検証失敗の符号で拒否する (§9.1)。
- `publishActivePointer(activation, newBundle) => ActivePointerResult` (新設): 手順 4 の atomic な置き換え (一時ファイル + rename)。rename の前の失敗は旧 pointer と mode を保つ。復元できない失敗と rename の後の失敗は `consumer_runtime_indeterminate` (§4、§9 技術 4)。
- `deriveOperationId(tag, generationId) => string` (新設の名前。実体は `consumer-runtime-install.ts` の operationId 生成): `hash(tag + NUL + generationId)` の決定的な生成を新 generation でも使う (§9 技術 2)。

- pre: Release の検証に成功している。新 bundle の identity・receipt・ファイル digest の検査に成功している (§3 手順 1〜3)。同じ `release_id` で artifact が違う入力は拒否する (§9 技術 3)。
- post: 成功時は active pointer が新 generation を指し、旧 generation の bundle は byte 同一のまま残る (§5)。失敗時 (indeterminate を除く) は consumer tree が実行前と同一である (§4)。

### 3.2 canary.7 の Claude guard 登録の移行 (#2038)

- Release asset と既存 runtime を検証できた main root の版上げと同版再実行に適用する。版上げでは active pointer の公開が成功してから設定を移行し、移行処理の終了後に成功を返す。
- `.claude/settings.json` の `hooks.PreToolUse` で、公開版 canary.7 が生成した `agent-guard` と `work-guard` の matcher entry に完全一致するものだけを移行する。matcher、hook の個数、command、引数の順序、timeout、`blockOnFailure`、statusMessage と追加フィールドの有無を比較する。JSON object のキー順と空白は一致条件に含めない。
- 移行先は現行の生成設定と同じ bootstrap 形と `onFailure: "block"` を使う。元ファイルのうち対象の matcher object の開始 `{` から終了 `}` までだけを置換する。その範囲外の bytes は、利用者が変更した entry、インデント、キー順、改行と末尾改行を含めて保持する。設定がない、有効な対象 entry がない、またはすでに移行済みの場合、BOM なしであれば migration は書き込みを行わない。BOM がある場合は §3.0 の正規化のための書込対象になる。欠落や誤登録は既存の `doctor --setup-smoke` で検出する。対象ファイルは Claude の設定1件であり、`.codex/hooks.json` は範囲外。
- 対象がある場合は元の mode を保ち、同じ directory の一時ファイルから rename で原子的に公開する。置換直前に元の内容を照合する。読み取り後の変更を検出した場合は、利用者の変更を保ったまま `consumer_runtime_indeterminate` で終了する。置換に失敗した場合は作った一時ファイルを片付ける。片付けにも失敗した場合は同じ符号で終了する。

### 3.3 生成物の更新

- §3.2 の移行の後に、main root の版上げと同版再実行で、新しい版の非対話 setup と同じ規則で生成物を書く (無い任意の生成物だけは扱いが違う。下の 3 つ目の項)。生成 CI は新しい checkout で同じ setup を流して差分を検査するので、書いた結果を commit すれば差分は出ない。
- 書くのは `AGENTS.md` / `CLAUDE.md` / `.claude/CLAUDE.md` の管理ブロックの中、`.gitignore` の管理範囲、無くなっている生成ファイル、skill assets と、harness の hook が 1 つも無い `.claude/settings.json` / `.codex/hooks.json` への harness の hook の追記だけとする。追記は利用者の設定を残し、harness の hook が 1 つでもある有効な設定には行わない (`mergeHarnessHooks`)。読み取り不能、invalid UTF-8、NUL byte、JSON 不正、root / `hooks` / event schema 不正は §3.0 の preflight が拒否する。`mergeHarnessHooks` の `null` は preflight 済みの有効設定で追記不要の場合に限って no-op として扱い、読み取り・parse・schema failure の成功扱いには使わない。BOM だけの除去は bytes を変える書込として扱うため、BOM 付きの既導入 hook 設定でもその file を write target に含める。BOM なしで内容変更が無い設定は書かない。追記しないと、生成 CI の setup だけが追記して差分の検査で止まる。launcher と、既にあるほかのファイルは書き換えない。
- 新しい版で増えた file と利用者が消した file は区別できないので、無い生成ファイルはどちらも作る。任意の生成物 (`setup-solo-team.md` の再生成規則) は、要らなければ消したまま commit してよく、CI の新しい checkout では作り直されない。
- 書いた path を出力し、commit を案内する。失敗は §4 の設定の置換の失敗と同じ扱いとし、同じ Release の再実行で完了できる。

## 4. active pointer の切り替えと失敗時の挙動

- 失敗は手順 1〜3 のどこでも起こりうる。手順 4 の前に失敗した場合、active pointer は旧 generation を指したままで、consumer tree は実行前と同一である (新 bundle の書きかけは巻き戻す)。
- 手順 4 の rename 自体が失敗した場合も旧 pointer のまま。新 bundle は残さず片付ける。片付けの失敗は偽って成功とせず `consumer_runtime_indeterminate` で fail-close する (`consumer-worktree-runtime.md` §5 の restore 失敗と同じ扱い)。
- 切り替え後の起動検証 (新 version で `status` が動くか) は本書では扱わない。失敗時の自動 rollback は #481 である。
- 切り替え後または同版再実行で §3.2 の設定の置換が失敗した場合は `consumer_runtime_indeterminate` を返す。active pointer は対象版のまま保持する。障害を解消してから同じ Release で再実行して設定の移行を完了できる。

### 4.1 中断・破損からの復旧

**(a) 強制終了の後の再実行 (B11)**

実測 (2026-12-24、公開済みの canary.15 / 16 の asset): 途中で強制終了すると lock が残り、以後の setup は `consumer_runtime_identity_mismatch` で止まった。lock を消しても、staging・未公開の bundle・pointer の一時ファイル・書き込み可能なままの `active.json` (Windows) のどれかで再実行が失敗した。

- consumer lock (`.ut-tdd/runtime/locks/<product>.lock/`) は `mkdir` で取り、中の `owner-<n>.json` に持ち主の pid と host を書く。最大の n が今の持ち主である。
- 同じ host で持ち主の process が死んでいるときだけ、次の setup が `owner-<n+1>.json` を排他作成して引き継ぐ。作成の後に元の記録が変わっていないことを確かめ、変わっていれば自分の記録を消して止まる。
- 生きた持ち主、別の host、記録が無い・読めない lock は残し、`consumer_runtime_lock_busy` で lock の path と持ち主を示す。canary.16 以前が残した lock は記録が無いので、ここに入る。lock を取る前の検証、lock の取得、lock を取った直後の pointer の照合のどれかで止まった setup は、runtime へ何も書いていないので tree の復元を行わない (持ち主や、先に完了した別の setup の file を消さないため)。その後の lock の解放に失敗しても同じとする。
- lock の directory を作れない失敗は `consumer_runtime_permission` とし、lock の競合や identity の不一致と分ける。
- lock を取った後、`active.json` の mode を 0444 に戻し、pointer が setup の始めに見た版のままであることを照合する。照合に通ったときだけ、同じ操作の残骸 (staging、pointer が指していない同じ path の bundle、`active.json` と record schema の一時ファイル) を消してから §3 を始める。照合の前には消さない。遅れて動いた setup の bundle の path は、先に進んだ版上げが §5 で残した旧 bundle と同じになるためである。pointer の内容は bundle の digest で確かめる。

**(b) 使えない active runtime の作り直し (B12)**

- 対象: 導入先の移動・改名・複製、または bundle や pointer の破損で、active な runtime が検査に通らないとき。
- 入力は §3 と同じ (外部 anchor で検証した Release)。新しい option は無い。
- 条件: `active.json` が通常のファイルで、それが示す名前の bundle の manifest を、この runtime root の中で読めること。その `product_id` が Release と一致し、`generation_id` を読めること。どれかを満たさなければ、従来の符号のまま何も書かずに拒否する。権限や I/O の失敗で読めないときも作り直さない。pointer にある絶対 path は読み書きに使わない。
- 方式: history を sequence 0 から始める新しい bundle を、同じ `operation_id` の使われていない attempt 番号で作る。古い bundle は消さない。lock を取った後も `active.json` が判定時と同じ bytes のときだけ、§3 手順 4 の方式で置き換える。
- 記録の版の検査は、置き換えられる `generation_id` の snapshot で行う。snapshot が不正なら拒否する。
- この条件を渡さない呼び出しでは、既存の pointer がある root への 2 つ目の genesis を従来どおり拒否する。
- 失敗したときは実行前の tree へ戻す ((a) の何も書いていない失敗を除く)。

**(c) 初回導入と作り直しでの hook の移行**

- §3.2 の移行は、版上げと同版再実行に加えて、初回導入と (b) の作り直しでも、setup が成功した後に行う。commit 済みの古い登録を持つ新しい clone や移動した導入先が、1 回の setup で `doctor --setup-smoke` を通るようにする。
- 移行の対象と置換の方式は §3.2 と記録 hook の移行のままとする。書いた file は、同版再実行も含めて §3.3 の出力に並べる。置換の失敗は `consumer_runtime_indeterminate` で、active pointer を保ち、同じ Release の再実行で完了する。

## 5. 旧 generation の保持

- 切り替え後も、旧 generation の bundle・receipt・identity は消さない。これが #481 の rollback の土台である (rollback は、保持した旧 bundle の bytes を源に、旧 generation と同じ identity の bundle を作り、本書の §3・§4 の方式で pointer をそこへ切り替える。`consumer-runtime-rollback.md` §6)。
- 保持する世代数の上限と、古い世代の掃除 (GC) は #481 で決める。本書は掃除をしない。
- 旧 bundle は不変であり、版上げが旧 bundle のバイトを 1 つも変えないことを oracle にする。

## 6. worktree の扱い

- linked worktree は main の pin に従い続ける (`consumer-worktree-runtime.md` §3・§5「入れる版は main の active pointer の版と常に一致する」)。
- main が新 generation へ切り替わった後、既に別の版が入っている worktree へ `setup --worktree` を流すと、従来どおり `consumer_runtime_update_unsupported` で拒否される。この符号は「worktree に別の版がある」専用として残す (§9 決定 b)。
- **main と版が合わない worktree は旧版のまま動く**。main の pointer 切り替えは worktree の `.ut-tdd/runtime/` にも共有キャッシュの既存 generation にも触れないので、切り替え後の worktree は旧 generation の bundle と launcher で従来どおり起動する。main の版へ切り替えるのは、利用者が `setup --worktree <path> --update` を流したときだけである (`consumer-worktree-runtime.md` §3.2)。
- 共有キャッシュ (`<git-common-dir>/ut-tdd/runtime-cache/`) への新版の複製は、`consumer-worktree-runtime.md` §3 の既存の契約 (main の setup が検証に成功したときに複製) のままとする。

## 7. 改訂が必要な凍結 oracle・文書

| path:line | 現状 | 新しい期待 |
| --- | --- | --- |
| `dev/tests/pack-consumer-runtime-release.test.ts:2224` (main root に別の tag の Release を setup し直す) | `consumer_runtime_update_unsupported` で非 0、consumer tree が実行前と同一 | 検証に成功した新 Release なら exit 0 で、active pointer が新 generation を指し、旧 generation の bundle が byte 同一のまま残る (`U-RTUPD-001`)。失敗系は対の L7 §3 の `U-RTUPD-002`〜`004`、`007`〜`011` が固定する |
| `dev/tests/consumer-worktree-setup-red.test.ts:470` (`U-CWTRT-005` の worktree 側、`it` は :462) | worktree で `consumer_runtime_update_unsupported` | **改訂しない**。worktree の拒否を維持する oracle として残す |
| `dev/docs/test-design/harness/L7-unit/L7-pack-consumer-runtime-release-install-test-design.md:32` の `CANDIDATE-U-PACKRT-010` | 別 tag の Release を `consumer_runtime_update_unsupported` で拒否し、更新は #364 とする | 本 slice で期待を「main root では版上げが成功し pointer が切り替わる。拒否は worktree に別の版がある場合に限る」へ改める。#364 への参照は #930 / #481 に置き換える。#2016 merge 後に行う共有 `function-spec.md` と L7 unit-test index の更新とは分ける |
| `docs/reference/setup-guide.md:90-91` (「いまの canary 版の制約」の 2 項目目)、`:93-122` (「新しい clone へ入れ直す手順」とその注意 `:95`・`:113-114`・`:122`)、`:143` (トラブルシュート表)、`:193` (符号の表) | 「新しい版で上書きできない。新しい clone へ入れ直す」「`consumer_runtime_update_unsupported` はすでに別の版が入っている」 | main root では setup の流し直しで版を上げられる手順へ改める。`consumer_runtime_update_unsupported` の説明を「worktree に別の版がある場合」へ絞る。Green の PR と同時に改める |
| `dev/docs/design/harness/L6-function-design/consumer-worktree-runtime.md:28` | 「既に別の版が入っている repo へ違う版を入れると拒否される (#930)」 | #930 は main root の版上げに限ると明記する (worktree の拒否は維持) |

control の指示にあった `setup-guide.md` の `:108`・`:158` は、2026-11-27 の `origin/main` では版上げに関係しない行 (動作確認の注意と手順 1 の見出し) だった。該当は上の行番号である。

`src/setup/index.ts:524` / `:534` / `:548` の拒否は、「main root での、検証済みの別 generation」では通し、worktree 経路と、検証に落ちた入力では拒否のまま残す。判定の分け方は §9 決定 b に従う。

設計書保護の三段階 (`CLAUDE.md` §PR スコープ規律 5) に従い、上の oracle は契約 PR → Red (`it.fails`) → Green の順で改める。#2023 の control 指示により、専用 L7 の正式 ID と `CANDIDATE-U-PACKRT-010` 契約を先に整え、共有文書 (`function-spec.md`、L7 unit-test index) への追記は #2016 (#1970 の契約) の merge 後に出す。

## 8. #481 で扱うこと (本書の範囲外)

- channel の検出 (新しい版があるかの判定)。
- plan → 承認 → apply の段取り。
- remote からの取得 (**高影響境界**: 外部 API・ネットワーク前提の変更であり、設計の時点で PO の承認を取る)。
- 自動 rollback (切り替え後の起動検証と、失敗時に旧 generation へ戻すこと。戻し方は `consumer-runtime-rollback.md`)。
- state migration (版をまたぐ状態の移行)。
- updater 自身の更新。
- 旧 generation の保持数と GC。
- 版の順序の判定と、「明示しない downgrade の拒否」(§9 決定 c)。

切り替えの方式 (§3・§4) は #481 が本書をそのまま使い、二重に決めない。

## 9. 採択した決定 (2026-11-27 control、#930 コメント)

設計 3 点は Fable (design)、技術 4 点は Sol (implementation) に掛け、control が採択した。引用の行番号は 2026-11-27 の `origin/main` で確かめた。control のコメントの範囲とずれた箇所は注記した。

**設計**

- **(a) worktree の追従**: 追従手段は別 Issue (その後 `consumer-worktree-runtime.md` §3.2 で決めた)。本書は「main と版が合わない worktree は旧版のまま動く」と明記し、oracle を 1 本足す (§6、対の L7 `U-RTUPD-006`)。
- **(b) 拒否の符号**: 新しい符号は足さない。`consumer_runtime_update_unsupported` は「worktree に別の版がある」専用として残す。main で検証に落ちた入力は既存の検証失敗の符号で落ちる。main root か否かは setup の入口で 1 回だけ、既存の `isLinkedWorktreeCheckout` (git-dir ≠ git-common-dir、`src/memory/project-memory-root.ts:174-186`) の事実から判定し、明示の引数で下へ渡す。下層 (`src/setup/index.ts:524` / `:534` の検査) は git を再判定しない。
  - 注記: `src/setup/consumer-worktree-runtime.ts:171-178` の `mainWorktreeCommonDir` も同じ判定 (git-dir と common-dir の一致) を持つ。実装時に 2 つを 1 つへ寄せるかは Refactor の段で決める。
- **(c) downgrade**: #930 では拒否しない。`release_id` は hash で順序を持たず、新旧を判定する材料が無い。外部 anchor の digest を人が渡すこと自体が明示指定であり、手動の再 setup は同じ pointer 切り替えの別の入口とする。順序と「明示しない downgrade の拒否」は #481 の契約のまま (§8)。

**技術**

1. **launcher**: 既存 launcher と互換な更新に限り据え置く。非互換なら **切り替えの前に** 拒否する。launcher に版の固定は無く、pointer から entry を解決する (`src/setup/consumer-node-runtime.ts:628-642`。pointer の読みは `:637`、`spawnSync` は `:702`)。ただし receipt / history の検証ロジックを内蔵する (`:697-701`) ので、互換性の判定を契約に書く (§9.1)。行は control の範囲 (`:628-642,702`) と一致した。
2. **`operation_id`**: 既存の決定的な生成 `hash(tag + NUL + generationId)` (`src/setup/consumer-runtime-install.ts:104-107`) を新 generation でも使う。ランダム採番や旧 ID の流用はしない。旧との連続性は `prior_bundle_digest`・`prior_history_tip_digest`・history の sequence で束縛する (`src/setup/consumer-node-runtime.ts:298-315`。実測の該当は `:301-303` と `:307-314`)。
3. **同じ `release_id` で artifact が違う場合**: #930 では拒否し、新しい `release_id` を求める。consumer が `generation_id` を採番し直して通してはいけない (`src/setup/consumer-runtime-release.ts:403-407`、`generation_receipt_mismatch`。同じ検査が `:517` にもある)。
4. **Windows の EPERM**: 自動で再試行しない。rename の前の失敗なら旧 pointer と mode を保って失敗を返す。復元できない場合と rename の後の失敗は indeterminate とする (`src/setup/consumer-node-runtime.ts:1186-1217`。fault 注入点 `atomicRenameActivePointerCAS` は `:1203`、rename は `:1204`。control の範囲 `:1188-1217` は pointer の temp 書き込み (`:1186`) の 2 行後から始まっていたので、`:1186` から数えた)。

### 9.1 launcher の互換判定

launcher は pointer の 3 つの key (`bundle_digest`・`bundle_path`・`entry_path`) を読み、bundle の 7 ファイルの存在と、marker / consumer receipt / history / operation の検証 (`history_sequence`・`prior_bundle_digest`・`history_tip_digest` の形式を含む) を内蔵する (`src/setup/consumer-node-runtime.ts:637-701`)。

- **互換の定義**: 版上げが、(1) bundle のファイル集合 (7 ファイル) を変えず、(2) launcher が検査する history の field の形式を変えないこと。この 2 つを満たす更新に限り、launcher は据え置く。
- **非互換の扱い**: どちらかを変える Release は、**切り替えの前に** 既存の検証失敗の符号で拒否する (§9 決定 b。新しい符号は足さない)。
- **観測 (固定値ではない)**: 公開済みの canary.8 と canary.9 の asset では、`.ut-tdd/bin/ut-tdd.mjs` の bytes が同一だった (11310 bytes、sha256 `3b1c3d67…`、control の実測、2026-11-27)。launcher は版に依らない汎用の実装で、版ごとの違いは bundle 側の `ut-tdd.mjs` にある。この sha256 は観測であり、契約の定数にしない (launcher の実装が変われば値は変わる)。互換の判定は byte 同一ではなく、上の定義で行う。
- **版の同一性の確かめ方**: `active.json` は `bundle_digest`・`bundle_path`・`entry_path` だけを持ち、`bundle_digest` は導入先の path を含む。同じ版でも導入先ごとに値が違うので、**版の同一性の判定に `bundle_digest` を使わない**。bundle の `ut-tdd.mjs` の bytes (compiled ESM の digest) か receipt で確かめる。対の L7 の 001・006・009 はこの方法で版を見る。

## 10. 凍結前の実測

control の実測 (使い捨ての consumer、公開済みの canary.8 と canary.9 の asset、Node v24、2026-11-27、#2018 と PR #2017 のコメント) の結果である。

1. **linked worktree を cwd にした `setup --solo --consumer-runtime-release`**: **確認済み**。入口で拒否されず、worktree に main と違う版が入る (§10.1)。
2. **新旧 Release 間の launcher の互換**: **完了**。launcher は canary.8 と canary.9 で byte 同一で、canary.8 から canary.9 の範囲では据え置きが成り立つ (§9.1)。
3. **Windows の EPERM の再現**: **再現していない**。契約の決定 (自動で再試行しない、rename の前の失敗は旧 pointer と mode を保つ、復元できない場合と rename の後の失敗は indeterminate) は変えず、対の L7 の Windows の oracle (`U-RTUPD-003`) で固定する。実 OS の再現は Green の段で、その oracle が実 Windows で通ることをもって確かめる。

### 10.1 実測 1 の結果: 確認済み、#2018 で塞ぐ

- 静読 (`src/cli.ts:3598-3615` に linked worktree の判定が無く、`expectedPin` も渡されない。`src/setup/consumer-worktree-runtime.ts:66-79` の pin 検査は何もしない) が示した仮説は、実行で確認された (#2018)。
  - A: main に何も入れず linked worktree の中から実行すると、入口で拒否されず、worktree に `active.json` と bundle が作られた。
  - B: main に入れた後、新しい linked worktree の中から実行しても拒否されず、worktree に独立した `.ut-tdd/` 一式ができた。main の pin と照合した形跡は出力に無い。
  - C: main に canary.8 を入れ、linked worktree の中から canary.9 を入れると、`consumer_runtime_update_unsupported` は出ず、worktree の bundle の `ut-tdd.mjs` は canary.9 と同じ bytes で、main は canary.8 のまま。**worktree が main の pin と違う版で動く状態を作れる**。`active.json` に release の digest が無く、照合はどこにも出ない。
  - D: canary.8 の main root で canary.9 を入れると `consumer_runtime_update_unsupported` で拒否され (exit 1)、`active.json` の sha256 は前後で同じ。main root の拒否は効いている。
- 終了コード 2 は origin remote が無いための `identity_repository_unbound` で、worktree と関係なく main でも同じ。runtime の導入はその前に済んでおり取り消されない。
- **#930 の Green の前提**: **#2018 の修正を #930 の Green の前提に置く**。#2018 は、setup の入口で linked worktree かを git の事実 (§9 決定 b の判定) から判定し、worktree からの `--consumer-runtime-release` の導入を塞ぐ。#930 が main root の拒否 (`:524` / `:534`) を開ける前に、この穴が塞がっていなければならない (開けると、worktree の既存 runtime への版違いの上書きが通る)。
- 対の L7 の `U-RTUPD-005` (worktree の拒否の維持) と `006` (main と版が合わない worktree は旧版のまま動く) は、#2018 の修正後の挙動と整合させる。005 は worktree を cwd にした `setup --solo --consumer-runtime-release` が、runtime の有無にかかわらず入口で拒否されることを含む。
