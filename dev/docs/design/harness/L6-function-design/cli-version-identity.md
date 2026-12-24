---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_cli_version_identity
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-release-version-identity-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 867
---

# CLI version 表示と release identity 契約 — 関数設計 (Issue #867)

L6 contract marker: CLI の `--version` 表示と update-check の local version を、実行形態ごとの識別元から解決する。
DbC pre は無し (**never throws**)、post は表示が「識別済みの version」か明示的な `unknown` 表示 (`unknown (release_id=<id>)` または `unknown`) のどれかであり、
識別できないことを `0.0.0` で隠さないこと、oracle は `U-RELVER-010..016`、`018`、`019`
(`dev/docs/test-design/harness/L7-unit/L7-release-version-identity-test-design.md` §5) とする。

## 現状 (origin/main e8de1c457 の実測)

- `--version` は `readHarnessVersion(defaultHarnessRoot())` (`src/cli.ts:595`)。`defaultHarnessRoot()` は
  `import.meta.url` の 2 階層上を harness root とみなし (`src/setup/update-check.ts:370-376`)、
  `readHarnessVersion()` はその `package.json` の `version` を読み、root 不在・読取失敗・非 string のいずれでも
  `"0.0.0"` を返す (`src/setup/update-check.ts:379-389`)。
- sealed consumer の launcher (`.ut-tdd/bin/ut-tdd.mjs`) は activation pointer の `entry_path` にある世代内の `ut-tdd.mjs` を
  spawn する (`src/setup/consumer-node-runtime.ts` の `renderConsumerNodeWrapper`)。bundle は
  `<runtime_root>/bundles/<operation_id>/attempt-<n>-<digest>/` に置かれ (`bundlePathFor`、`src/setup/consumer-node-runtime.ts:503-512`)、
  entry の 2 階層上は `.ut-tdd/runtime/bundles` で harness の `package.json` が無い。このため `--version` は `0.0.0` になる
  (#867 の実測。canary.6、#1692 の再現、2026-12-07 の公開 canary.14 を入れた Windows の fresh consumer)。
  `update-check` も同じ root を使うので `status` は `harness package.json unreadable` で skip する (`src/setup/update-check.ts:294`)。
- installed identity `ConsumerNodeRuntimeIdentity` は `release_id` (`rel-sha256:<64hex>` の content identity) と
  `materializer_version` を持つが、release tag の field を持たない (`src/setup/consumer-node-runtime.ts:45-63`)。
  tag は release 文書の `release.tag` として読まれ (`src/setup/consumer-runtime-release.ts:232`)、installer が asset 名との一致を検証するが
  (`src/setup/consumer-runtime-release.ts:171`)、identity を作る `admitConsumerRuntimeIdentity` (`src/setup/consumer-runtime-install.ts:333`) は
  `release_id` と `materializer_version` だけを入れる (`:393-394`)。tag は identity に保存されない。
- `release_id` は content 由来の識別子で semver の代用にならない (`RELEASE_ID` 検査、`src/setup/consumer-node-runtime.ts:394-395`)。
  `materializer_version` は materializer の版であり、release の版ではない。
- identity は bundle の `bundle-manifest.json` に入り、`bundle_digest` は identity・files・history の canonical JSON から計算される
  (launcher の再計算は `renderConsumerNodeWrapper` 内)。`validIdentity` (`src/setup/consumer-node-runtime.ts:364`) は key の完全一致を
  要求しないので、field を足しても旧 identity は引き続き valid である。
- build は `__UT_TDD_BUNDLED__ = true` を define する (`dev/scripts/build-node.mjs:71`)。source 実行では未定義。
- source の `package.json` の version は SemVer として valid な値 (`parsePackageSemver`、`src/setup/package-semver.ts` で検証。特定の `0.2.0-canary.N` 系列を前提にしない。#2924 の `0.3.0-canary` bump を許容する)。`package.json` version、`package-lock.json` の top-level `.version` と `.packages[""].version`、git tag (対象時)、CLI `--version` は exact 一致を要求する (`U-RELVER-001`)。これと公開した release tag のずれは本書の範囲外で、
  #2272 が所有する (契約 6)。

## 契約

1. **識別元は実行形態で決まる (優先順位は固定)**。
   a. sealed bundle (`__UT_TDD_BUNDLED__ === true`) で、entry と同じディレクトリの `bundle-manifest.json` が検証を通り
      (`validateConsumerNodeRuntimeBundle` と `bundle_digest` の再計算一致)、`identity.release_tag` を持つ → その tag から先頭の `v` を除いた値を表示する。
   b. source checkout (`__UT_TDD_BUNDLED__` が未定義) → `package.json` の `version`。`package.json` へ降りるのはこの形態だけである。
   c. sealed で検証を通るが `identity.release_tag` が無い (tag を持たない旧 generation) → `unknown (release_id=<identity.release_id>)` を表示する。
   d. 上のどれにも当たらない → `unknown` を表示する。
   `0.0.0` を返す経路を持たない。sealed で manifest が無い・壊れている・digest が合わない場合は (a)(c) に落ちず、(b) へも降りず (d) とする
   (bundle 外の `package.json` を拾って別物の version を出さない。検証を通らない manifest の `release_id` も表示しない)。
   リポジトリ外へ手で置いた bundle (#1692 の再現) も (d) になる。
   **適用境界**: この (d) は bundle 内 entry を直接起動したとき (CLI 自体の識別失敗) の表示である。launcher (`.ut-tdd/bin/ut-tdd.mjs`) 経由では、起動前の検証が manifest 欠落・不正 JSON を `consumer_runtime_absent`、pointer・digest の不一致を `consumer_runtime_identity_mismatch` / `consumer_runtime_digest_mismatch` で deny し、CLI の起動に到達しないため `--version` は何も表示しない。この deny は本契約で緩めない (version 表示のために launcher の fail-close を緩めない)。launcher が通すのは、`release_tag` 欠落で digest が整合する旧 generation だけで、その場合は (c) の `unknown (release_id=<id>)` を表示する。
2. **`release_tag` は installed identity の field として保存し digest に含める**。値は installer が asset 名と release 文書の
   `release.tag` の一致を検証した後の tag だけで、`admitConsumerRuntimeIdentity` が identity に入れる。identity の一部なので
   `bundle_digest`、identity digest、generation identity digest の入力に自動で入る (追加の配線は要らない)。
   `release_id` や `materializer_version` から tag を導出しない。tag の書式は既存の `U-RELVER-006` と同じ `v<package version>` を要求し、一致しなければ
   `consumer_runtime_identity_mismatch` で deny する (新しい reason を足さない)。field は optional とし、`validIdentity` は
   field があれば書式を検査し、無ければ旧 generation として通す。
3. **読取は実行時に bundle 内だけから行う**。`--version` は導入元の Release ディレクトリ・network・Pack checkout を読まない
   (`U-PACKRT-005` の「Release ディレクトリ削除後も起動」と自己完結性を保つ)。entry のディレクトリは `fileURLToPath(import.meta.url)` から
   求め、Windows (drive letter、`\` 区切り) と POSIX で同じ結果になること。
4. **update-check の local version は 1 と同じ解決を使う**。sealed の local version は identity の tag から、source は `package.json`。
   解決結果が `unknown` 系 (1c / 1d) のときは `checked=false`、`detail` に `harness version unknown` を入れ、表示行にも `v0.0.0` を出さない。
   remote の解決 (`UT_TDD_UPDATE_CHECK_REMOTE` と `package.json` の `repository.url`) は変えない。
   sealed には `package.json` が無いので、override が無ければ従来どおり沈黙する。
5. **既存 bundle (canary.6 〜 canary.14 など `release_tag` を持たない generation)** は launch を妨げない。`--version` は
   `unknown (release_id=<id>)`、active pointer と bundle は変更しない。tag を後から補う修理 (導入元の release 文書を読み直す等) はしない
   (契約 3 の自己完結性を破るため)。update と rollback は本契約の範囲外 (`U-PACKRT-010`、#364)。
6. **producer は release asset を作る前に、artifact source の `package.json` の version と tag を照合する (#2272、条件 (2))**。
   `distribution package --tag <tag>` は、`resolveConsumerRuntimeReleaseSourceBinding` が確定した artifact source revision の
   `package.json` を読む (`src/cli/distribution.ts` の source root。asset 生成の入力そのもの)。その `version` が tag から先頭の `v` を除いた値と
   一致しなければ、依存の install・build・asset の書き出しより前に `ConsumerRuntimeReleaseProducerError("consumer_runtime_release_version_mismatch")`
   で止め、asset を 0 件にする (fail-close、oracle `CANDIDATE-U-RELVER-020`)。`version` が string でない場合も同じ reason とする。新しい検査は 1 箇所に限り、
   既存の公開側 (`sealPackPublicationIntent` の `release_version_mismatch` / `tag_version_mismatch`、Pack の commit entries の
   `package.json` と lockfile) は変えない。lockfile の照合は本契約では足さない (公開側が既に持つ)。
   release の手順 (`docs/reference/pack-release-runbook.md`) は、artifact source commit を決める前に `package.json` の version を
   tag の version へ揃える step を持つ。揃えた `package.json` を含む commit が artifact source になることで、source checkout の表示 (1b) が
   release の tag と一致する。表示側 (1b) は今までどおり checkout の `package.json` をそのまま出し、表示側で tag との一致は検査しない。

## 決定

### control、2026-11-16 (#1704)

いずれも高影響境界に当たらず、既存の契約 (digest で束縛した identity、`U-PACKRT-001` の決定論、#364 の update 未対応) から一意に決まるため、control の技術判断として確定した。

| 点 | 採った案 | 理由 (1 行) |
| --- | --- | --- |
| 識別の保存先 | A: installer が検証済みの `release_tag` を identity に入れて `bundle_digest` に含め、実行時は bundle 内の `bundle-manifest.json` を読む | B (build 時に `define`) は bundle bytes を tag ごとに変え、決定論 (`U-PACKRT-001`) の入力を増やすため採らない |
| 旧 generation | 1: `release_tag` なしも launch を許容 | 必須にして deny すると、update 未対応 (#364) で復旧の経路が無い |
| sealed の update 通知 | 現状維持 (override が無ければ沈黙) | bundle bytes と remote の正本を増やさない。通知は #364 が持つ |

### advisor (Fable)、2026-12-07 (公開 canary.14 での再現を受けた範囲の確定)

範囲を次の 3 点に限る。それ以外の変更は本書に入れない。

| 点 | 採った案 | 理由 (1 行) |
| --- | --- | --- |
| tag の伝搬 | `release.tag` を installed identity (`bundle-manifest.json` の `identity.release_tag`) へ保存する (契約 2) | 実行時に bundle 内だけで tag を得る唯一の経路 |
| 表示の優先順位 | installed identity の tag を優先し、`package.json` へ降りるのは source checkout のときだけ (契約 1) | sealed で bundle 外の `package.json` を拾うと別物の version を出す |
| tag の無い旧 bundle | `0.0.0` をやめ、`unknown (release_id=<id>)` を明示する (契約 1c、5)。検証を通らないときは `unknown` (1d) | 旧案の `unidentified` より、どの世代かを `release_id` で特定でき、semver として比較に混ざらない |
| producer の version 整合 | 本書から外し #2272 へ移す (契約 6)。2026-12-08 に契約 6 として本書へ戻した (下の決定) | 表示の識別元とは別の論点。旧 P1 決定 (2026-11-16) は #2272 の出発点とする |

### control、2026-12-08 (#2272、#867 条件 (2))

高影響境界に当たらず (release の生成物を増やさず、不一致を止める検査の追加だけ)、既存の契約から一意に決まるため技術判断として確定した。

| 点 | 採った案 | 理由 (1 行) |
| --- | --- | --- |
| 検査の置き場所 | `distribution package` の artifact source の `package.json` を asset 生成前に tag と照合 (契約 6) | asset の入力そのものを見るので、別の script や CI step を足さずに済み、公開 CLI の唯一の生成経路で漏れない |
| 揃える手順 | runbook に手順を足す。自動で `package.json` を書き換える bump は作らない | 書き換えは release commit の内容を変えるため、PO が見る commit に人手で含める |
| lockfile | 本契約では見ない | 公開側 (`sealPackPublicationIntent`) が package / lockfile / tag を既に照合している |

## 実装 PR の変更範囲

- `src/cli.ts` の変更は **必要**: `--version` の呼出しが `readHarnessVersion(defaultHarnessRoot())` 固定のため
  (`src/cli.ts:595`)、識別元を 1 の優先順位で解決する関数へ差し替える。`status` の update-check 配線 (`src/cli.ts:613`) も、
  local version の解決を共有するなら触れる。旧版で待っていた S7 (#1379) は close 済みで、直列の制約は無い。
- 同じ PR に入れてよい src: `ConsumerNodeRuntimeIdentity` への optional field `release_tag` の追加、`validIdentity` の書式検査、
  `admitConsumerRuntimeIdentity` での tag の受け渡し、version 解決関数 (`update-check.ts` 周辺)。producer の source binding は触れない (#2272)。
- producer の照合 (契約 6) は別 PR とする: `src/cli/distribution.ts` の `distribution package` 内、`name` を読む箇所の前後に
  version 照合を足し、reason 追加は `ConsumerRuntimeReleaseProducerError` の union 1 件だけに留める。
- 本契約の凍結 (設計と test design の pair-freeze) と review の後に実装へ進む。

## 単位契約 (unit contract)

契約 1〜5 を単位の入出力の形で書き直したものであり、新しい方式は含まない。関数名は実装 PR が採る契約上の名前である。

L6 contract marker: `resolveCliVersion(source: VersionSource) => CliVersionResolution`、`readSealedVersionIdentity(entryDir: string) => SealedVersionIdentity | null`、`checkForUpdate(deps: UpdateCheckDeps) => UpdateCheckResult`。
`SealedVersionIdentity` は `{ release_tag: string | null; release_id: string }` で、検証を通った manifest からだけ作る。

| 単位 | 入力 | pre | post | 不変条件 | oracle |
| --- | --- | --- | --- | --- | --- |
| `resolveCliVersion(source)` | 形態 (`__UT_TDD_BUNDLED__` の有無)、entry のディレクトリ、source の harness root | never throws | 契約 1 の優先順位 (a sealed の `release_tag` → b source の `package.json` → c `unknown (release_id=<id>)` → d `unknown`) の結果を返す。`0.0.0` を返す経路を持たない | sealed では b へ降りない。bundle 外の `package.json` を読まない | `U-RELVER-010`, `011`, `012`, `019` (012 と 019 は bundle 内 entry の直接起動で観測する) |
| `readSealedVersionIdentity(entryDir)` | bundle の entry と同じディレクトリ | `__UT_TDD_BUNDLED__ === true` | 検証順は、`bundle-manifest.json` の読取 → `validateConsumerNodeRuntimeBundle` → `bundle_digest` の再計算一致、の順。全て通ったときだけ `{ release_tag (先頭の v を除く、無ければ null), release_id }` を返し、それ以外は `null` | 導入元の Release ディレクトリ・network・Pack checkout を読まない。`release_id` から tag を導出しない。Windows と POSIX で同じ entry を解決する | `U-RELVER-012`, `013` (いずれも bundle 内 entry の直接起動で観測), `015`, `019` |
| installer の identity 構築 (`admitConsumerRuntimeIdentity`) | 検証済みの asset 名と release 文書の `release.tag` | tag が `v<package version>` の書式で asset 名・`release.tag` と一致 | `identity.release_tag` が保存され `bundle_digest` の入力に入る。不一致は `consumer_runtime_identity_mismatch` で deny、consumer root への write 0 | `release_tag` なしの旧 generation の launch を妨げない (`unknown (release_id=<id>)`) | `U-RELVER-014` |
| `checkForUpdate(deps)` | local version は `resolveCliVersion` と同じ解決 | never throws | `unknown` 系のとき `checked=false`、`detail` は `harness version unknown`、表示行に `v0.0.0` を出さない。remote の解決順は不変 | 沈黙の条件 (override も `repository.url` も無い) は従来どおり | `U-RELVER-016` |
| launcher の起動拒否 (既存、変更しない) | `.ut-tdd/bin/ut-tdd.mjs` 経由の起動、破損した manifest・pointer・digest | 既存の launcher 検証 | 検証失敗は deny し CLI を起動せず version を表示しない。`release_tag` 欠落で digest が整合する旧 generation だけ通り `unknown (release_id=<id>)` を表示する | version 表示のために launcher の fail-close を緩めない。`resolveCliVersion` の `unknown` は launcher の deny を代替しない | `U-RELVER-018` |

## 改訂履歴

| 日付 | Issue | 内容 |
|---|---|---|
| 2026-11-16 | #867 (#1704) | 新設。識別元の優先順位、`release_tag` の保存、`unidentified` 表示、producer の P1 を決定 |
| 2026-12-07 | #867 | 公開 canary.14 の Windows fresh consumer で `0.0.0` が再現したことを受け、advisor (Fable) の範囲 3 点で改訂。tag の無い旧 bundle の表示を `unidentified` から `unknown (release_id=<id>)` に、検証を通らないときを `unknown` に改めた (契約 1c/1d、4、5)。producer の version 整合 (旧契約 6、旧 `CANDIDATE-U-RELVER-017`) を #2272 へ移した。現状の行番号を e8de1c457 で取り直し、S7 (#1379) 待ちの制約を外した |
| 2026-12-07 | #867 oracle IDs | `010..016`, `018`, `019` を対応する Red oracle の固定 ID として昇格。これは実装の Green 確認を記録するものではない |
| 2026-12-08 | #2272 (#867 条件 2) | 契約 6 を「範囲外」から「producer の `distribution package` が artifact source の `package.json` と tag を照合して fail-close、runbook に揃える step」へ改訂。oracle は L7 の `CANDIDATE-U-RELVER-020` |
