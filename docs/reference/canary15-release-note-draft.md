# v0.2.0-canary.15 リリースノート (下書き)

> 状態: **下書き (準備段階、2026-12-04 時点)**。未確定の値は `<TBD:...>` で置いています。公開する SHA が決まり、公開前の受入 (pack-release-runbook.md §2〜§6) を終えるまで埋めません。公開は PO の承認後で、まだ公開していません。公開 Issue は #2236 です。構成は `canary14-release-note-draft.md` に合わせています (版ごとに 1 ファイル)。
>
> **この下書きの AC の状態は、2026-12-04 時点の open PR との照合です。** 月曜 (12/7) の朝に、merge の状況で書き直します。merge されていない PR の内容は、「入った」と書きません。

- tag: `v0.2.0-canary.15` (prerelease。`latest` は変えません)
- 主題: 記録の版互換 (FR-079)、canary.14 から送った 3 件、CI の step の配線 (AC-096 / AC-100)。実際に入ったものは、下の「変更点」の各節の状態で確かめてください
- 固定した source の SHA: `<TBD:公開する source commit の 40 桁>`
- C1 (Pack の commit) の SHA: `<TBD:C1 の 40 桁>`
- C2 (`release/` の manifest) の SHA: `<TBD:C2 の 40 桁>`
- 直前の Pack main の SHA (`c2-manifest --previous`): `<TBD:previous の 40 桁>`
- ビルド入力の件数: `<TBD:件数>` 件 (`pack-release-runbook.md` §4.1 の照合で、全件 `ok` であること)

## 公開の条件 (案。PO の確定は月曜の朝、#2236)

1. 公開する SHA から作った pack で、canary.14 からの in-place 更新の setup-smoke が 23/23 になること。22/23 以下なら公開しません。`<TBD:canary.11 からの更新も確かめるか (PO 決定)>`
2. 公開する head で harness-check が Green であること。
3. 部分合格・未検証の AC は、そのとおりに記録すること (「合格」と書かない)。
4. この release note に、物理 E4 が「未検証」であると明記すること (下の「未検証」)。

## 出口 AC の結果 (README 版2.13 の canary.15 の行)

結果の欄は、公開する head で確かめた値だけを書きます。確かめていないものは「未検証」です。2026-12-04 時点の状態は参考です。

| AC | 内容 | 2026-12-04 時点の状態 | 公開時の結果 |
|---|---|---|---|
| AC-095 (FR-079) | 記録の版互換 (a)〜(e) | Green の PR が無い (設計と Red のみ main にある) | `<TBD:合格 / 部分合格 / 未達>` |
| (出口外) 再編のリハーサル | canary.15 の出口外 (#2196 の PO 決定 C')。工程④の凍結の入口条件へ移った | - | 対象外 |
| AC-084 slice B (FR-071) | CI での canary.10 からの in-place 版上げ | #2233 が open で CI が fail (両 OS の release-upgrade)。12/4 中に両 OS で green でなければ未達 | `<TBD:12/4 中に Linux と Windows の両方で green なら合格。それ以外は「未達、CI 上の実行は未検証」で canary.16 へ送る>` |
| AC-098 (FR-082) | `ut-tdd roadmap next` | #2228 (slice 1) は merge 済み。取得の層は未実装。部分 | `<TBD:合格 / 部分合格>` |
| AC-077 G2 (FR-064) | 実 CI での 021 / 022 | #2179 に対応する PR が無い。未達 | `<TBD:合格 / 未達>` |
| AC-096 の CI step (FR-080) | `regenerate --check` の CI での fail | #2230 (設計) と #2232 (配線) が open | `<TBD:合格 / 部分合格>` |
| AC-100 の CI step (FR-084) | `autofix --check --base` の CI の step | #2224 が open (conflict) | `<TBD:合格 / 部分合格>` |

## 変更点

> **公開直前に作り直す (列車方式)**: 公開時には、canary.14 の source SHA (`7b9400087131b194ade1bbb22e91e141089c0093`) から、固定した source の SHA までの `git log --first-parent --merges` で、同乗した変更の一覧をこの節の後ろに足します。以下は、公開時に merge 済みであることを確かめてから書きます。それまでは各項目を `<TBD:...>` とします。

### 記録の版互換と rollback の限界 (FR-079 / AC-095、#2098)

- 内容: (a) readable_versions 外の記録は型付きの finding で止まる、(b)(c) 書き込みの版違反は deny、(d) 全記録が新しい readable_versions に入らなければ更新を始めない、(e) rollback できない範囲を更新前に示す。
- 設計と Red は main にあります (#2102 / #2121 / #2128 / #2132)。Green: `<TBD:PR 番号と merge commit。2026-12-04 時点で PR は無い>`
- **Green が公開する head に入らなければ、AC-095 は「未達」と書きます。**

### CI での in-place 版上げ (FR-071 / AC-084 slice B、#2066 / #2169 / #2131)

- CI で canary.10 から現行への in-place の版上げを検査する workflow (`release-upgrade.yml`) です。実測 (#2229) は merge 済みです。
- workflow 本体: `<TBD:#2233 の merge commit。2026-12-04 時点で open かつ CI が fail>`。CIUPG-001 の期待 Red (#2216) と CIUPG-006 の oracle 改訂 (#2231): merge 済み (`e5e3a38615bc516c28dedb2ab75546378e38439e`)
- **PO 決定 (#530 の 2026-12-04 午後のコメント、README 版2.14) のとおり、2026-12-04 中に Linux と Windows の両方で green にならなければ、canary.15 では「未達、CI 上の実行は未検証」と記録し、出口を canary.16 に移します。12/4 中に両 OS で green になった場合だけ、canary.15 で合格とします。期限後 (12/5 以降) に green になっても、canary.15 の合格とは書きません。**

### 次の作業の選定 (FR-082 / AC-098、#2082 / #2151 / #2125)

- `ut-tdd roadmap next` の純粋関数と `--lane` の検証 (slice 1、#2228): merge 済み (merge commit `fe6426d3e142b68bba2b07b1f88a12385997d3ac`)
- 取得の層 (#2125 の schema_version と保存構造): `<TBD:2026-12-04 時点で未実装 (oracle は it.fails)>`
- **取得の層が入らなければ、AC-098 は部分合格です。「同じ入力で同じ 1 件と理由を出す」を全体として「合格」とは書きません。**

### CI の分割 (FR-064 / AC-077 の G2、#2179)

- 実 CI での 021 / 022 です。`<TBD:対応 PR と merge commit。2026-12-04 時点で PR は無い>`
- **G2 が確かめられていなければ、AC-077 は G1 のみの部分合格のままです。**

### 派生一覧の再生成の CI step (FR-080 / AC-096、#2159)

- `regenerate --check` を CI に配線し、手編集で CI が fail するようにします。設計の改訂 (#2230) と配線 (#2232): `<TBD:merge の状況。#2230 が先>`
- **配線が入らなければ、AC-096 は部分合格のままです (純関数・CLI・登録簿まで)。**

### 落とす前の自動修正の CI step (FR-084 / AC-100、#2074)

- `autofix --check --base` を `harness-check-static` に配線します (#2224): `<TBD:merge の状況。2026-12-04 時点で conflict>`
- **配線が入らなければ、AC-100 は部分合格のままです。**

### 再編のリハーサル (#2196): canary.15 の出口外

- canary.15 の出口外 (#2196 の PO 決定 C')。工程④の凍結の入口条件に移りました (README 版2.14、#2243 は merge 済み)。

## 未検証

次は、canary.15 では**検証していません** (公開時に確かめた結果で、この節を書き直します)。合格とは読まないでください。

- **物理 E4 (AC-101 (a))**: 版の切り替えをまたいで同じ session が続き、人の操作なしで完了すること。guard receipt に初めて対応する公開版を canary.15 とすると、最短の組は旧版 canary.16 → 更新先 canary.17 です (README 版2.13、L12 consumer-runtime-upgrade test-design)。公開直後の受入は、「未実施、provider 起動数 0」と記録します。
- 上の表で「合格」と記録できなかった AC。`<TBD:公開時に列挙>`

## canary.16 へ送るもの

`<TBD:公開時に未達だった AC を書く (README の改訂で正式に送る)。2026-12-04 時点の候補は、AC-084 の CI での in-place 版上げ (PO 決定済み)>`

## 既知の制限

- release asset から入れた環境では、`ut-tdd status` の更新通知が動きません (#867)。新しい版は Pack の Releases を Watch して知ってください。
- **linked worktree は版上げの対象外です** (#2018)。main を上げても、linked worktree は旧版のまま動きます。
- canary.6 以前の環境は、「新しい clone へ入れ直す手順」を使ってください。canary.7 より前の launcher との互換は試していません。
- 動作保証は Windows だけです。macOS は検証していません。Linux / WSL2 はベストエフォートです (#928)。
- 上の「未検証」の項目。

## canary.14 から上げる手順 (その場の版上げ)

canary.14 は、main root でのその場の版上げに対応しています。canary.15 へは、次の手順で上げます (詳細は `docs/reference/setup-guide.md` §3)。

1. canary.15 の asset 5 つだけを、**新しく作った空のフォルダ**に置きます。
2. **main root** で、次を実行します (linked worktree では実行しないでください)。`<consumer anchor>` は、下の表の値です。

   ```sh
   node <フォルダ>/v0.2.0-canary.15.ut-tdd.mjs setup --solo --consumer-runtime-release <フォルダ> --expected-consumer-digest <consumer anchor>
   ```

3. `node .ut-tdd/bin/ut-tdd.mjs doctor --setup-smoke` が `OK (checked=23, failed=0)` になることを確かめます。

launcher は書き換えません。`<TBD:公開する SHA の受入で、.ut-tdd/bin/ut-tdd.mjs の sha256 が更新の前後で同じであること>`

### 公開前の受入の結果 (#2236 のコメント)

| 項目 | 結果 |
|---|---|
| `doctor --setup-smoke` (canary.14 から in-place) | `<TBD:checked=?, failed=?>` (23/23 が条件) |
| `.claude/settings.json` の差分 | `<TBD:差分の要約>` |
| 005B (in-place で上げた consumer) | `<TBD:ok / 件数>` |
| 公開する head の harness-check | `<TBD:run の結論と URL>` (Green が条件) |
| 旧 pointer への戻し | `<TBD:戻した後の status と setup-smoke>` |

## 戻す手順 (rollback)

戻す手順は、正式には定めていません (#481)。旧版の bundle は消えずに残るため、捨てる fixture では次のように戻せます (リハーサルで確かめる範囲です)。

1. 上げる前に、`.ut-tdd/runtime/activation/active.json` と `.claude/settings.json` を保存しておきます。
2. 戻すときは、`active.json` が read-only (0444) なので、`rm -f` で消してから、保存した bytes を戻します。

   ```sh
   rm -f .ut-tdd/runtime/activation/active.json && cp <保存した active.json> .ut-tdd/runtime/activation/active.json && cp <保存した settings.json> .claude/settings.json
   ```

3. 旧版の `node .ut-tdd/bin/ut-tdd.mjs status` と `doctor --setup-smoke` が動くことを確かめます。

公開した版を取り下げる場合は、Pack の release を prerelease のまま残し、`latest` を変えない運用で、新しい版 (canary.16) に積みます。

## リハーサルと公開の手順

手順は `canary14-release-note-draft.md` と同じです (版の文字列と asset 名を canary.15 に読み替えます)。コマンドは Git Bash で、1 つずつ実行します。`doctor` は実行しません。

- **A (前提の確認)**: 公開する source の SHA の harness-check が Green であることを確かめます (`gh run list`)。Green でなければ止めます。
- **B (Pack を作る)**: ビルド入力の照合 (§4.1) は、全件 `ok` が条件です。
- **C (公開前の受入)**: canary.14 から in-place で版上げした `doctor --setup-smoke` が `checked=23, failed=0`、005B が PASS、旧 pointer への戻しが動くことが条件です。**22/23 以下なら公開しません。**
- **D (公開)**: PO の公開の承認 (取り消せない操作のため、自動化しません)。承認後に、`--prerelease` かつ `--latest=false` で作り、ダウンロードし直して 5 asset の sha256 を照合します。
- **E (公開後の受入)**: Windows での新規導入で 23/23。物理 E4 (#2163) は canary.17 の公開後の受入で、この版では「未検証」のままです。

## 5 つの asset と sha256

| asset | sha256 |
|---|---|
| `v0.2.0-canary.15.tar.gz` | `<TBD:sha256>` |
| `v0.2.0-canary.15.tar.gz.sha256` | `<TBD:sha256>` |
| `v0.2.0-canary.15.ut-tdd.mjs` | `<TBD:sha256>` |
| `v0.2.0-canary.15.consumer-runtime.json` | `<TBD:sha256>` |
| `v0.2.0-canary.15.consumer.sha256` | `<TBD:sha256>` |

consumer anchor (`sha256:...`): `<TBD:sha256: を付けた consumer anchor。package の JSON の consumerAnchorDigest>`
