---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-source-checkout-hook-registration-test-design.md
issue: 961
---

# source checkout の自己導入 hook 登録 (Issue #961)

## 1. 適用範囲と正本

UT-TDD 本体の source checkout では、既存の source adapter を各責務の正本にする。consumer setup は `.ut-tdd/bin/ut-tdd.mjs` wrapper を従来どおり使う。この設計は、source 形式の hook が既にある責務へ wrapper entry を重ねないためのもの。

#3168 の使い捨て clone では Claude / Codex の source adapter と consumer wrapper が同じ責務を二重に登録した。別途照合された `3a6eb5741` の tracked config と adapter template では Claude が source 7 entry + wrapper 7 entry、Codex が source 6 + wrapper 5 であった。これは登録 entry 数であり hook の実行回数の測定ではない。Claude Stop の summary と memory wake は別責務で各1回必要で、Codex source の `UserPromptSubmit` は source 固有である。二重登録状態は commit されておらず、既存 entry を探索・削除する自動復旧は設けない。

対象は `.claude/settings.json` と `.codex/hooks.json` の UT-TDD hook registration だけ。hook の matcher、処理、timeout、順序、runtime installer と他の generated files は変更しない。

### unit contract (U-SHOOK-001〜006)

`mergeHarnessHooks(path: string, existing: string, rendered: string) => string | null` は通常 consumer の既存追記契約を保つ。source / consumer の区別はこの3引数関数へ持ち込まない。source-aware の追加対象算出は `consumerSettingsWritePaths(input: ConsumerSettingsWritePathsInput) => string[]` が `input.repoRoot` から既存 `isHarnessSourceCheckout(repoRoot)` を使って選び、同じ追加結果を preflight と実際の書込みで再利用する。

`consumerSettingsWritePaths(input: ConsumerSettingsWritePathsInput) => string[]` は、実際に差分が生じる settings file だけを返す。pre: file の存在・種別・読取可否と既存 merge 規則を入力どおり評価する。post: source checkout では各責務の sourceArgs / wrapperArgs との照合結果から必要な wrapper だけを加え、通常 consumer では既存 `mergeHarnessHooks` の結果を使う。戻り値は実際の追加結果と一致する path 集合で、setup の preflight と書込みは同じ判定を共有する。invariant: source / wrapper の責務判定を別表に複製せず、初回導入・update・同版 replay では旧 hook 移行の実書込 path との和集合を preflight する。U-SHOOK-001〜005 は source / consumer の設定状態別結果を、U-SHOOK-006 は3経路の書込集合を照合する。

## 2. 追加規則と書込対象

| source checkout の状態 | 動作 |
| --- | --- |
| `isHarnessSourceCheckout(repoRoot)` が true で、同じ責務の source 形式 hook がある | consumer template の wrapper entry を足さない。 |
| source checkout で、その責務の source 形式 hook が無い | その責務には従来の consumer wrapper entry を足す。source hook 欠落を黙認しない。 |
| source checkout の印がない (既存 helper が false) | source 側の特別扱いをせず、通常 consumer の既存動作を保つ。 |

source 形式の期待引数は新しい表に複製せず、Claude は `src/lint/project-hook.ts` の `REQUIRED[].sourceArgs`、Codex は `src/lint/codex-hook-adapter-policy.ts` の `CODEX_REQUIRED[].sourceArgs` を使う。event / matcher と command invocation から責務を識別する。wrapper の有無は `project-hook.ts` の `isWrapperForm` と同じ規則で判定し、Claude guard は `guardBootstrapHookArgs` を使う。Claude の `node -e <bootstrap> .ut-tdd/bin/ut-tdd.mjs hook agent-guard` は wrapper 形式であり、source 形式と取り違えない。source 形式がある責務だけ wrapper を省き、別責務の同一 event entry は残す。

source 判定と hook ごとの追加対象算出は `consumerSettingsWritePaths` に置く。settings の事前検査と実際の書込みは、その関数が返す同一の判定結果を使い、別の source 判定や別の書込 path リストを作らない。初回導入 `installThroughSetup`、`update`、同版 replay `replayInstalledConsumerRuntime` の各 preflight write path は、旧 hook の移行が実際に書く file と `consumerSettingsWritePaths` の結果の和集合にする。この和集合は3経路すべてで公開前の書込可否を検査する。前者を落とすと canary.7 などの導入先で公開後の移行が書込不能時に失敗するため、#3182 側でこの和集合を実装し、本設計はその結果を使う。`.claude/settings.json` / `.codex/hooks.json` の固定 list には戻さない。

source checkout の2設定は wholesale overwrite 対象から外す。対話で上書きに `y` と答えても source hook や利用者 hook を置換しない。責務ごとの不足分を足す必要がある場合だけ merge 書込み対象にし、既存 JSON の他の設定・hook entry を保持する。sourceArgs に一致する source hook と既存 wrapperArgs のどちらも無い責務だけ wrapper を追加する。既存の正しい partial wrapper が一部にあっても source-specific path は残りの不足責務を補い、既にある wrapper を二重追加しない。全責務が満たされれば設定 bytes を変えない (BOM 除去が必要な場合を除く)。settings file が無い、または `hooks` が無い / 空の source checkout では、全責務が不足しているため必要な wrapper を追加する。

既存 `mergeHarnessHooks` は設定内に一つでも launcher entry があると、その file 全体への追加を早期 return する。source checkout の per-responsibility 判定・追加はこの early return より前に行い、ある責務の wrapper があるために別の不足責務を見落とさない。この source-specific path は正しい existing wrapper を保持するが、source hook と既存 wrapper が同じ責務で二重にある状態を削除しない。二重状態の自動掃除や曖昧な entry による setup failure は設けない。二重登録状態は commit されておらず、復旧は §4 の設定復元手順による。

## 3. Doctor と受入

`doctor --setup-smoke` は source checkout のときだけ、`sourceArgs` と一致する source 形式を正規 hook として受け付ける。wrapper が必要な不足責務は従来の wrapper 期待値で検査する。これにより、本体に source hooks が揃った状態は成功し、必要責務が欠けた状態は wrapper を追加した後に成功する。

`portable-hook-paths` も、source checkout では定義済みの sourceArgs と一致する command を受理し、通常 consumer では現在の launcher path 検査を維持する。source 形式だけの設定は導入先の setup-smoke では従来どおり失敗する。例外を source 印のある本体に限定し、consumer の wrapper 検査を弱めない。

## 4. 版上げと戻し

本体への最初の Pack 導入は、この source-aware hook 修理を含む版から始める。この修理を含まない版へ戻すと、その版の `setup-smoke` は source 形式を認めない。標準 rollback は元の版の公開 asset を使い `setup --solo` を実行する。旧版 setup は wrapper を再追加し得るため、その後に `.claude/settings.json` と `.codex/hooks.json` の現差分を確認し、利用者変更を保全してから、導入前に保存した tracked 設定へ戻す。旧版の source hook 対応は保証しない。setup の版上げ後に設定を refresh する場合も、source 判定により source hook を正本に保つ。`consumer-runtime-update.md` §3.3 の「harness hook が 1 つでもあれば追記しない」規則の例外は本体のこの source-aware 処理だけである。通常の導入先では同節の追記規則を保つ。自己導入で確認できる Pack 範囲は launcher、runtime 版上げ、active pointer であり、本体 hook 自体は Pack runtime を通らないため、その hook 実行を Pack 経由の受入として主張しない。

rollback 時は `docs/reference/setup-guide.md` §戻し方に従い、元の版の asset で `setup --solo` を実行する。続けて版上げで変更された tracked 設定を戻す前に `.claude/settings.json` と `.codex/hooks.json` の現差分を確認し、利用者変更を退避・保全する。差分が導入時に増えた wrapper だけと確認できる場合に限り、`git restore -- .claude/settings.json .codex/hooks.json` を使う。利用者の変更が混ざる場合は無条件 restore せず、保存した内容と利用者変更を照合して戻す。

## 5. 既存設計との境界

- `src/git/harness-source-checkout.ts` の `isHarnessSourceCheckout` のみを source 印に使い、#3205 と同じ判定を共有する。false は既存 consumer 動作のままで、新しい failure 条件にしない。
- #3182 の `consumerSettingsWritePaths` による preflight / write target の同一判定を使う。設定の UTF-8 / JSON / event schema 検査や失敗時の両 file 非書込みは #3182 の契約を変えない。
- `setup-solo-team.md` の consumer wrapper 契約と `consumer-runtime-update.md` の bundle / launcher / pointer 契約を変更しない。`consumer-runtime-update.md` / `setup-guide.md` の標準 rollback が旧版 setup を再実行する点だけ、本体の settings 復旧手順を明確にする。
- 新しい marker、ownership ledger、baseline、自動 cleanup、利用者確認 gate は追加しない。

## 6. 自己導入時の記録可視性と consumer 資産の再生成 (#3205)

本体への初回導入、runtime refresh、同版 replay、版上げ、戻しの setup path は、既存の `isHarnessSourceCheckout(repoRoot)` を共通の判定として使う。source の識別方法を別途作らず、`package.json` の `utTdd.artifactProfile === "source"` という既存印を共有する。印が false の通常 consumer は、この節による出力変更を受けない。

source checkout で setup が管理する `.gitignore` block は、`.ut-tdd/*` と既存の `overrides` / `memory` の例外を保ち、記録を追跡する次の親ディレクトリだけを再度見えるようにする。

```gitignore
!.ut-tdd/audit/
!.ut-tdd/evidence/
!.ut-tdd/handover/
!.ut-tdd/review/
```

これにより、この4領域に新しく置く通常の記録は `git status` で見える。例外は親ディレクトリだけに適用し、既存の個別除外を消さない。`.ut-tdd/audit/*.jsonl`、`.ut-tdd/audit/escalation_state.json`、`.ut-tdd/handover/CURRENT.*`、`.ut-tdd/handover/*.bak`、`.ut-tdd/review/requests/`、`receipts/`、`verdicts/` は従来どおり ignore される。`bin/`、`runtime/`、`assets/`、`harness.db` とその journal / WAL 群など、実行に使う `.ut-tdd/` の path も ignore を維持する。一般化した `.ut-tdd/**` の再包含は行わない。

source checkout への setup artifact refresh は、consumer 向けの任意ファイルのうち本体に存在しない次の4件を新規作成しない。

- `commitlint.config.cjs`
- `.github/workflows/escalation-stale.yml`
- `.github/ISSUE_TEMPLATE/add-feature.md`
- `.github/ISSUE_TEMPLATE/recovery.md`

この除外は初回 setup、同版 replay、版上げ、戻しで共通にする。すでに source checkout に存在する file は削除・変更しない。通常 consumer では4件を現在の setup と refresh の規則どおり生成し、他の生成資産も従来の規則で refresh する。`.gitignore` block の更新も4経路で同じ source 判定を使い、管理 block 外の利用者行を保持する。

U-SHOOK-007a / 007b は source marker 付き初回 install と同版 replay を別 fixture で確認する。U-SHOOK-008a / 008b は実際の runtime update と旧 runtime への戻しを同じ consumer root で続け、4記録領域への新規記録が見えること、run-use path が無視されること、開始時に存在しない4つの任意 file が再作成されないことを確認する。戻し前にそのうち1 pathへ利用者の内容を置き、戻し後も bytes が保たれることを確認する。U-SHOOK-009 は source 印のない通常 consumer の初回生成と同版 replay を確認する。通常 consumer の hook 回帰は `U-SHOOK-003` / `004` と既存 `U-CICONS-019` を共有する。
