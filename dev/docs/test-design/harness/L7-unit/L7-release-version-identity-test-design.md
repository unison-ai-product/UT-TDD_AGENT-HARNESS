---
artifact_type: test_design
layer: L7
executed_at_layer: L7
pair_artifact: dev/docs/design/harness/L6-function-design/
parent_doc: dev/docs/design/harness/L6-function-design/cli-version-identity.md
status: confirmed
plan_id: PLAN-L7-523-release-version-identity
---

# L7 初回canary version locator identity test design

## 1. 対象境界

`PLAN-L7-523`専用のpair artifactである。package/CLI prerelease version、annotated tag locator、
content-derived release ID、release Pack commit/treeの束縛だけを検証する。manifestのrelease ID導出、
asset bytes/naming、remote publication FSMは既存oracleを再所有しない。

未実装の oracle は原則 `CANDIDATE-*` とし、Red→Green を観測したものだけを同番号の正規 ID へ昇格する。§5 の `U-RELVER-010..016/018/019` は Red oracle の固定 ID に昇格したが、この変更は Green 確認を意味せず、対応する Red test と candidate-preparation helper は保つ。
`U-RELVER-001..006/009`と`P-RELVER-001`は本実装でRed→Greenを確認済みであり、
RELVER candidate 007/008は未実装の負系候補として正規oracleへ昇格しない。

## 2. Candidate oracle matrix

| Candidate | 独立変異・入力 | 期待結果 |
| --- | --- | --- |
| `U-RELVER-001` | root `package.json.version`、`package-lock.json` top-level `.version`、同 `.packages[""].version` を別々に読む | version は既存 `parsePackageSemver` (`src/setup/package-semver.ts`、`src/setup/update-check.ts` から re-export) で SemVer として valid (非null)。`package.json.version`、`package-lock.json` top-level `.version`、`.packages[""].version`、git tag (対象時、`v<version>`) と CLI `--version` が exact 一致する。特定の version 値 (`0.2.0-canary.N` 等) を固定しない。version定数の別実装0 |
| `U-RELVER-002` | 新package parserへ`0.2.0-canary.1`、numeric/non-numeric prerelease、stableを個別入力 | canonical package prereleaseをparseしSemVer precedenceどおり。stableは同core prereleaseより高い |
| `U-RELVER-003` | package parserへleading `v`、空identifier、空白、不正leading zero、巨大numeric version | parse失敗をtyped/fail-open advisoryとして保持し、trim/coerceしない。既存stable tag parserは変更しない |
| `U-RELVER-004` | sealed entriesのpackage欠落/重複、invalid JSON、version欠落/non-string | seal前typed deny、全remote write 0 |
| `U-RELVER-005` | package versionまたはlockfile top-level/root versionを一軸ずつ`0.1.4`へ変異 | `release_version_mismatch`、seal前にdenyし全remote write 0。他digest軸はvalidに固定 |
| `U-RELVER-006` | tagだけbare、`v0.1.4`、`v0.2.0-canary.2`へ変異 | `tag_version_mismatch`、全remote write 0 |
| `CANDIDATE-U-RELVER-007` | intent/receiptの`releaseVersion`または`tagName`を各一軸変異 | reconcile/receipt受理をdenyし、新規remote write 0 |
| `CANDIDATE-U-RELVER-008` | staging seal後にpackage entry bytesを変え、version/tagだけ整合させる | entry/content/manifest/intent digest mismatch、最初のremote write 0 |
| `U-RELVER-009` | stable tag、`v0.2.0-canary.1`、別prerelease、nightlyを混ぜて`latestReleaseTag`と`checkForUpdate`を実行 | prereleaseをstable候補へ選ばず、既存`U-UPDCHK-001/002`を保持。local canary対stable tagだけpackage SemVer precedenceで比較 |
| `P-RELVER-001` | package/CLI=`0.2.0-canary.1`、tag=`v0.2.0-canary.1`、既存content-derived releaseIdを入力 | manifest releaseId式を変えず、同じrelease Pack commit/treeへ束縛したsealed intentを一意生成 |

## 3. 判別性

各負系はpackage/tag/version以外のrelease ID、source revision、entry digest、sidecar、asset digest、
approval、nonceをvalidに固定する。digest不一致だけで全caseを落とさず、versionとtagのtyped reasonおよび
port call ledgerを直接観測する。`releaseId`をsemverへ置換するmutationは正系をRedにしなければならない。
既存`parseSemver`をprerelease対応へ広げるmutation、または`latestReleaseTag`がcanary tagを選ぶmutationは
`U-RELVER-009`をRedにしなければならない。

## 4. 実装・検証順

1. TerraがcandidateごとのRedとnegative controlを実装する。
2. Lunaがpackage/lock、prerelease parser、publication linkageを最小実装する。
3. targeted test、typecheck、Biome、PLAN lint、Linux/Windows/aggregateを同一exact HEADで実行する。
4. OpusまたはSolがrelease ID式、tag target、sealed entry、write 0を非著者攻撃する。

実credential、実remote mutation、Bun撤去、clean consumer L12、stable昇格、Product A/Bは非Scopeとする。

## 5. CLI version 表示と sealed release identity の oracle (Issue #867)

契約は `dev/docs/design/harness/L6-function-design/cli-version-identity.md`。
§2 の `U-RELVER-001..006/009` は publication 側の oracle であり再所有しない。本節は CLI と update-check の
表示元だけを扱う。本節の `010..016`、`018`、`019` は対応する Red oracle の固定 ID とする。この ID 昇格は Red→Green の観測や実装の Green 確認を意味しない。Red test は `it.fails` と candidate-preparation helper の状態を保ち、実装側で Green が確認されるまで変更しない。
番号は既存の candidate `007/008` と重ならないよう `010` から振る。`017` は退役済みで使わない。producer の version 整合 (L6 契約 6) は新番号 `020` を割り当てる (#2272)。

各 case は表示元以外 (digest・receipt・active pointer・tag 書式) を valid に固定し、1 軸だけを変える。
表示の期待値は stdout の bytes の exact 一致 (値 + `\n`) で判定する。表示の語は 3 種類で、識別済みは `<version>`、
tag の無い検証済み旧 generation は `unknown (release_id=<identity.release_id>)`、検証を通らない sealed は `unknown` とする (L6 契約 1)。

| Oracle | 独立変異・入力 | 期待結果 |
| --- | --- | --- |
| `U-RELVER-010` | Release asset だけから導入した sealed consumer (tag `v0.2.0-canary.8`) で、`node .ut-tdd/bin/ut-tdd.mjs --version` を実行する。cwd は harness の `package.json` が無い consumer root。bundle の entry の 2 階層上 (`.ut-tdd/runtime/bundles`) にも `package.json` は無い | 出力は exact に `0.2.0-canary.8\n` (先頭の `v` なし)。`0.0.0` を含まない。`package.json` の version、`release_id`、`materializer_version` を表示する変異は Red |
| `U-RELVER-011` | source checkout で `node src/cli.ts --version` を実行する (`__UT_TDD_BUNDLED__` 未定義)。一時 fixture 上で `package.json` の version を別値へ変え、近傍に偽の `bundle-manifest.json` (検証を通る形、`release_tag` 付き) を置く | 出力は fixture の `package.json` の version と exact 一致 (`U-RELVER-001` の CLI 軸を保持)。sealed 用の manifest 探索を source で行う変異は偽 manifest の tag が出て Red |
| `U-RELVER-012` | **観測境界は bundle 内 entry の直接起動** (`node <bundle>/ut-tdd.mjs --version`、launcher `.ut-tdd/bin/ut-tdd.mjs` を経由しない。launcher は起動前に manifest・pointer・digest を検証して deny するので、この破損は launcher 経由では CLI に届かない。`018` が所有する)。sealed bundle の `bundle-manifest.json` を (a) 削除、(b) 不正 JSON にする。別に (c) リポジトリ外へ手で置いた bundle (`dev/scripts/build-node.mjs` の出力を `bundle-manifest.json` なしで実行)。全 case で bundle の外の近傍に別 version の `package.json` を置く | 全て exit 0 で出力は exact に `unknown\n`。`0.0.0` を出さない。bundle 外の `package.json` を拾う変異は近傍の別 version が出て Red。`readHarnessVersion` の fail-open を残す変異は `0.0.0` が出て Red |
| `U-RELVER-013` | **観測境界は `012` と同じ (bundle 内 entry の直接起動)**。sealed bundle の `bundle-manifest.json` で (a) `identity.release_tag` だけを別 tag へ書き換える、(b) `release_tag` を持たない旧 generation の `identity.release_id` だけを別の `rel-sha256:` 値へ書き換える。どちらも `bundle_digest` は再計算しない | 両方とも exit 0 で出力は exact に `unknown\n` (書き換え後の tag も `release_id` も表示しない)。launcher 経由なら digest 不一致で deny される (`018`)。digest の再計算を省く変異は (a) で書き換え後の tag、(b) で `unknown (release_id=<書き換え後>)` が出て Red |
| `U-RELVER-014` | installer (`admitConsumerRuntimeIdentity` 経路) で tag `v0.2.0-canary.8` の Release を導入し、保存された identity を test 側で独立に読む。別 axis で (a) identity 構築の tag 入力を `release_id` に置換する変異、(b) tag 入力を `materializer_version` に置換する変異、(c) 書式不一致 (`v` 欠落) の `release.tag` を持つ release 文書を入れる | `identity.release_tag` が asset 名・release 文書の `release.tag` と exact 一致し、`bundle_digest` の入力に含まれる (他を固定して `release_tag` だけ変えると digest が変わる)。(c) は `consumer_runtime_identity_mismatch` で deny、consumer root への write 0。(a)(b) の変異は Red |
| `U-RELVER-015` | `U-RELVER-010` の導入後、`<release-dir>` を削除し、network を遮断 (git remote・env の remote を空) して `--version` を実行する | 出力は exact に `0.2.0-canary.8\n`。release-dir・Pack checkout・network のいずれかを読む変異は削除後に `unknown` か失敗となり Red (`U-PACKRT-005` と同じ fixture を再利用し、再所有しない) |
| `U-RELVER-016` | `checkForUpdate` の local version 入力を (a) sealed identity の tag `v0.2.0-canary.8`、(b) `unknown (release_id=<id>)`、(c) `unknown` とし、remote は fixture の stable tag `v0.2.0` を返す | (a) は `localVersion = 0.2.0-canary.8`、`checked=true`、`updateAvailable` は package SemVer precedence どおり (stable `0.2.0` が canary より高い)。(b)(c) は `checked=false`、`detail` に `harness version unknown`、`renderUpdateLine` に `v0.0.0` を含まない。`unknown` 系を prerelease として比較へ渡す変異は (b)(c) が `checked=true` になり Red。remote の解決順 (`U-UPDCHK-*`) は不変 |
| `U-RELVER-018` | launcher 経由の破損は既存の deny を保持する。`node .ut-tdd/bin/ut-tdd.mjs --version` を、各 case を 1 軸ずつ変えた sealed consumer で実行する: (a) `bundle-manifest.json` 削除、(b) 不正 JSON、(c) manifest の `identity.release_tag` だけ書き換え (`bundle_digest` は再計算しない)、(d) `release_tag` 欠落 (旧 generation 相当、digest は整合して再計算した場合は launcher の検証を通るので `019` の経路。(a)(b)(c) と区別して別 case に置く) | (a)(b) は `consumer_runtime_absent`、(c) は `consumer_runtime_digest_mismatch` で deny し、CLI を起動せず version 表示も出さない (exit 非 0)。(d) は launcher が通して exact に `unknown (release_id=<identity.release_id>)\n` を表示する (`--version` のために launcher の fail-close を緩める変異は (a)(b)(c) が表示付きで通り Red)。launcher の deny の reason と順序は既存の `src/setup/consumer-node-runtime.ts` の検証を保持し、本契約は変えない |
| `U-RELVER-019` | **tag の無い旧 generation の明示表示**。`release_tag` を持たず digest が整合する sealed bundle (canary.6〜canary.14 の identity 形) を、(a) bundle 内 entry の直接起動、(b) launcher 経由、の両方で `--version` に掛ける。bundle の外の近傍に別 version の `package.json` を置く | 両方とも exit 0 で、出力は exact に `unknown (release_id=<identity.release_id>)\n` (`<identity.release_id>` は test 側が manifest から独立に読んだ `rel-sha256:<64hex>`)。`0.0.0` を出す変異、`release_id` を省いて `unknown` だけを出す変異、`materializer_version` や近傍の `package.json` を版として出す変異、`release_id` から tag を作る変異は Red。active pointer と bundle の bytes は実行の前後で不変 |
| `CANDIDATE-U-RELVER-020` | **producer の version 照合 (L6 契約 6)**。`distribution package --tag v<X>` を、artifact source の `package.json` の `version` を 1 軸だけ変えて実行する (他は valid 固定、`installDependencies` / `buildGeneration` は spy): (a) `version` が `<X>` と一致、(b) `version` が別値 (例: `0.2.0-canary.1`)、(c) `version` が欠落または string でない、(d) `version` が `v<X>` (先頭 `v` 付き) | (a) は照合を通り従来どおり 5 asset を作る。(b)(c)(d) は `ConsumerRuntimeReleaseProducerError` の `consumer_runtime_release_version_mismatch` で止まり、`installDependencies` と `buildGeneration` が 0 回呼ばれ、出力 directory に asset が 0 件。照合を省く変異は (b) で asset ができて Red、`v` を除かずに比較する変異は (a) が止まって Red、lockfile の不一致を理由に止める変異 (契約の範囲外) は lockfile だけ変えた (a) 相当が止まって Red |

### 実行環境 (Windows と POSIX)

- §5 の全 oracle は Windows と POSIX (Linux) の CI job の両方で同じ test を実行する。`it.skipIf` / `it.runIf` / `describe.skipIf`、
  `process.platform` による分岐で case を外すことをしない。OS で変わるのは fixture の path の組み立て (`path.join`、一時ディレクトリ) だけである。
- `010`・`015`・`019` は entry のディレクトリを `fileURLToPath(import.meta.url)` から求める実装を前提とする。`new URL(import.meta.url).pathname` を
  使う変異は Windows で `/C:/...` となり manifest を見つけられず `unknown` を出して Red になる。POSIX だけで走らせるとこの変異を逃すため、
  Windows の実行を省かない。
- 出力の改行は両 OS で `\n` とする。`os.EOL` で改行する変異は Windows で `\r\n` になり exact 一致が Red になる。
- `012`・`019` の近傍 `package.json` は、Windows では大文字小文字の違う path (`Package.json`) でも置く。大文字小文字を無視するファイルシステムで
  bundle 外を拾う変異を検出するためである。

### 判別性

- `020` は producer の入力 (artifact source の `package.json`) だけを変える。表示側の `010..019` と観測境界が違い、互いを代用しない。公開側の `release_version_mismatch` (`sealPackPublicationIntent`) は既存 oracle が所有し、`020` は asset 生成前の照合だけを固定する。
- `010` と `011` は形態 (sealed / source) を分け、識別元の取り違えを互いに落とす。`011` の偽 manifest は sealed 用探索の混入を、
  `012`・`019` の近傍 `package.json` は bundle 外の拾い食いを個別に落とす。
- `012`/`013` (CLI の識別失敗の表示 `unknown`) と `018` (launcher の起動拒否) は観測境界で分ける。同じ破損入力でも、直接起動なら `unknown`、launcher 経由なら deny となり、どちらか一方の期待で他方を代用しない。
- `019` (検証済みで tag なし → `unknown (release_id=<id>)`) と `013(b)` (検証を通らない → `unknown`) は、`release_id` を表示してよい条件を分ける。`019` だけでは未検証の manifest の `release_id` を出す実装を検出できないため `013(b)` も置く。
- `013` は identity の digest 束縛を、`014` は保存の書き込み側 (installer) を、`015` は自己完結性を個別に固定する。
  `013` だけでは「保存されない」実装を検出できないため `014` も置く。
- `0.0.0` への fail-open は `012`・`019` (表示) と `016(b)(c)` (update-check) で別々に落とす。
- 実装 PR は oracle ごとに Red (`it.fails`) を先に入れる。Green の確認までは Red test と candidate-preparation helper を保つ。fixture は一時ディレクトリだけを使う。

### 改訂履歴

- 2026-11-16 (#867、#1704): 新設。`010..018` を定めた。
- 2026-12-07 (#867): 公開 canary.14 の Windows fresh consumer で `0.0.0` が再現したことを受け、L6 の advisor 決定 (範囲 3 点) に合わせて改訂した。表示語を `unidentified` から `unknown` / `unknown (release_id=<id>)` に改め、旧 `012(c)` (tag 欠落) を `019` へ分けて `release_id` の明示を oracle にした。`013(b)` (未検証の `release_id` を出さない)、`014(b)` (`materializer_version` からの導出)、`016(b)(c)` の区別、Windows と POSIX の実行環境の節を足した。`017` (producer の version 整合) は #2272 へ移管し、本節から外した。S7 (#1379) は close 済みのため実装の待ちを外した。
- 2026-12-07 (#867 oracle IDs): `010..016`, `018`, `019` を対応する Red oracle の固定 ID に昇格した。Red→Green の観測または実装の Green 確認を記録する変更ではない。
- 2026-12-08 (#2272、#867 条件 2): producer の version 照合 (L6 契約 6) の oracle として `CANDIDATE-U-RELVER-020` を追加した。実装前のため candidate とし、Red→Green の観測後に正規 ID へ昇格する。
