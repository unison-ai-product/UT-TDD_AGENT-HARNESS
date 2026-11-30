# v0.2.0-canary.11 リリースノート (下書き)

> 状態: **下書き (準備段階)**。`<TBD>` と `<PR #TBD>` は、対象の PR が merge され、pack-release-runbook.md §2〜§6 の手順で値を確定させてから埋めます。公開は PO の承認後です。まだ公開していません。構成は `canary10-release-note-draft.md` に合わせています (版ごとに 1 ファイル)。

- tag: `v0.2.0-canary.11` (prerelease。`latest` は変えません)
- 主題: guard hook の安定化
- 固定した source の SHA: `<TBD>`
- C1 (Pack の commit) の SHA: `<TBD>`
- C2 (`release/` の manifest) の SHA: `<TBD>`
- 直前の Pack main の SHA (`c2-manifest --previous`): `<TBD>` (canary.10 の C2 は `0add3fd28a32c4994a2ad2877bfc5e3e64922e39`)
- ビルド入力の件数: `<TBD>` 件 (`pack-release-runbook.md` §4.1 の照合で、全件 `ok` であったこと。canary.10 は 52 件)

## 変更点

### hook の read-only な git 呼び出しが `.git/index.lock` を残さなくなりました (#1909)

canary.10 の実機受入 (AT-CANARY-UPGRADE-005、cold 1 回目) で、`work-guard` が timeout で打ち切られたときに `.git/index.lock` が残りました。read-only の git 呼び出しが index を更新しようとして lock を取り、その最中に hook が kill されたためです。

- hook の read-only な git 呼び出しは、共通の helper を通し、`GIT_OPTIONAL_LOCKS=0` を付けて実行します。timeout で kill されても lock を残しません。
- 契約: `<PR #2059>` (merge 済みの場合は SHA を記入: `<TBD>`)。実装 (Green): `<PR #TBD>`。
- 出口の確認 (v4 の梯子): 「hook を timeout で打ち切っても lock が残らない」回帰試験と、「helper の外での git の spawn を拒否する」検査が、どちらも Green であること。

### guard と同期的に記録する hook の timeout を 5 秒から 60 秒にしました (#1057)

canary.10 では、負荷のある環境で cold の最初の `Edit` が `work-guard` の 5 秒 timeout に当たりました。guard と、同期的に記録する hook の予算を 60 秒にしました。実装: `<PR #TBD>`。

- timeout は fail-close です (guard を素通りする方向の失敗ではありません)。60 秒は、素通りさせずに、遅い環境でも判定を返せるようにするための値です。
- `.claude/settings.json` の hook 登録の timeout が変わるため、版上げのときに利用者の登録の扱いが変わる場合は、setup-guide.md §3 の「Claude の guard 登録の書き換え」の記述を、この版に合わせて確認してください: `<TBD: 登録の書き換えが必要か、PR の差分で確認する>`。

## 既知の制限

- release asset から入れた環境では、`ut-tdd status` の更新通知が動きません (#867)。新しい版は Pack の Releases を Watch して知ってください。
- **linked worktree は版上げの対象外です** (#2018)。main を上げても、linked worktree は旧版のまま動きます。
- canary.6 以前の環境は、「新しい clone へ入れ直す手順」を使ってください。canary.7 より前の launcher との互換は試していません。
- 動作保証は Windows だけです。macOS は検証していません。Linux / WSL2 はベストエフォートです (#928)。
- 戻す手順は定めていません (#481)。旧版の bundle は消えずに残ります。

## canary.10 から上げる手順 (その場の版上げ)

canary.10 は、main root でのその場の版上げに対応しています。canary.11 へは、次の手順で上げます (詳細は `docs/reference/setup-guide.md` §3)。

1. canary.11 の asset 5 つだけを、**新しく作った空のフォルダ**に置きます。
2. **main root** で、次を実行します (linked worktree では実行しないでください)。`<consumer anchor>` は、下の表の値です。

   ```sh
   node <フォルダ>/v0.2.0-canary.11.ut-tdd.mjs setup --solo --consumer-runtime-release <フォルダ> --expected-consumer-digest <consumer anchor>
   ```

3. `node .ut-tdd/bin/ut-tdd.mjs doctor --setup-smoke` が `OK (checked=23, failed=0)` になることを確かめます。

launcher は書き換えません。canary.10 の launcher はそのまま使えます (`<TBD>`: リハーサルで launcher の bytes が変わらないことを確かめた結果を記入)。

## canary.11 より前に使い始めた利用者へ (`.git/index.lock` が残っている場合)

canary.10 以前では、hook が timeout で打ち切られたときに `.git/index.lock` が残ることがありました。git の操作が `Unable to create '.git/index.lock': File exists` で失敗する場合は、次の順で対処してください。

1. **git の process が動いていないことを確かめます。** VS Code の git 拡張、別の端末、ほかのエージェントの作業も含みます。
   - Git Bash: `ps -W | grep -i git`
   - PowerShell: `Get-Process git -ErrorAction SilentlyContinue`
2. git の process が 1 つでも動いている場合は、**lock を消さず**、その処理が終わるのを待ってください。
3. 動いていないことを確かめてから、その repository の lock だけを消します (`<repo>` は main root か、linked worktree の場合は `git rev-parse --git-dir` が示す directory)。

   ```sh
   rm .git/index.lock
   ```

4. `git status` が成功することを確かめます。

canary.11 に上げた後は、hook の timeout が原因で lock が残ることはありません。上げた後にまた lock が残る場合は、#1909 に報告してください。

## リハーサルと公開の手順 (明朝)

目標は、人の作業が 0 であることです。人が必要な手順には **[人]** を付け、理由を書きます。コマンドは Git Bash で、1 つずつ実行します (負荷の高い環境のため)。`doctor` は実行しません。

共通の変数 (空の作業 directory は、毎回新しく作ります。home の外 (`C:\dev\` の下) に置きます):

```bash
SRC_DIR=/c/dev/ut-canary11-src-<日付>      # 手順 A1 で作る新しい clone
PACK_DIR=/c/dev/ut-canary11-pack-<日付>    # 手順 A1 で作る新しい clone
TAG=v0.2.0-canary.11
OUT=/c/dev/ut-canary11-out-<日付>          # 空の directory
WORK=/c/dev/ut-canary11-work-<日付>        # 空の directory (Pack の外)
```

### A. 前提の確認 (runbook §0〜§2)

1. **前提の merge を確かめます**: #1909 と #1057 の Green PR が、非著者の closing review の PASS の後に merge 済みであること。出口の 2 つ (lock が残らない回帰試験、helper の外の git spawn を拒否する検査) が main で Green であること。未 merge なら、ここで止めます。
   ```bash
   gh pr list --repo unison-ai-product/UT-TDD_AGENT-HARNESS --state merged --search "1909 OR 1057 in:body" --json number,mergeCommit,title
   ```
2. **Node と denylist**: `node -v` が `.node-version` と一致すること、`which -a node npm` が home の外であること、`~/.ut-tdd/privacy-denylist.txt` が在って空でないこと (サイズだけ。`cat` しない)。
   ```bash
   node -v; cat .node-version; which -a node npm; test -s ~/.ut-tdd/privacy-denylist.txt && echo denylist-present
   ```
3. **新しい clone** (runbook §1。既存の checkout を使い回さない):
   ```bash
   git clone https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS.git "$SRC_DIR"
   git clone https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS-Pack.git "$PACK_DIR"
   cd "$SRC_DIR" && npm ci --ignore-scripts
   git -C "$PACK_DIR" status --short   # 空であること
   ```
4. **source の SHA を固定** (runbook §2)。この 40 桁を全手順で使い、release note の `<TBD>` に書きます。
   ```bash
   git -C "$SRC_DIR" rev-parse HEAD; git -C "$SRC_DIR" status --short
   gh run list --repo unison-ai-product/UT-TDD_AGENT-HARNESS --commit "$(git -C "$SRC_DIR" rev-parse HEAD)" --workflow harness-check --json conclusion,status
   ```

### B. Pack を作る (runbook §3〜§6)

1. **`sync-pack`** (§3): 
   ```bash
   cd "$SRC_DIR" && node src/cli.ts distribution sync-pack --repo-dir "$PACK_DIR" --tag "$TAG" --prune-local --json
   ```
   `privacyScan` / `secretScan` の該当が 0 件であること。`--prune-local` はビルド入力を消すため、固定した SHA の tracked file から、ビルド入力を同じ相対 path で bytes を変えずに Pack へ戻し、件数を `git ls-tree` と照合します (canary.8 / canary.10 は 52 件。#1882 が Green なら `sync-pack` が copy します。どちらかは `nextCommands` と JSON で確かめる)。実行 bit は `git add` の後に `git update-index --chmod=+x -- scripts/ut-tdd scripts/git-hooks/pre-push`。
2. **C1** (§4): Pack で作業 branch を切り、`nextCommands` の `git add` の後に commit します。message の末尾に `Source-Commit: <40 桁>` の trailer を書きます。
3. **§4.1 の照合**: runbook §4.1 のコマンドをそのまま実行し、`build-input-oids.txt` の全行と最後の `OK` を記録します。
4. **C2** (§4): Pack の checkout を cwd にして実行し、`release/manifest.yaml` だけを commit します。
   ```bash
   cd "$PACK_DIR" && node "$SRC_DIR/src/cli.ts" distribution c2-manifest --c1 <C1 の SHA> --tag "$TAG" --previous <Pack main の SHA> --json
   ```
5. **Pack の Draft PR** を出し、Pack の CI を green にします。tag はこの時点では付けません。
6. **`package`** (§5): 空の出力先で、cwd を Pack の checkout にして実行します。
   ```bash
   mkdir -p "$OUT" && cd "$PACK_DIR" && node "$SRC_DIR/src/cli.ts" distribution package --tag "$TAG" --out "$OUT" --json
   ```
7. **sha256 の独立検証** (§6): 別の道具で 5 asset を計算し、producer の JSON と照合します。
   ```bash
   cd "$OUT" && sha256sum v0.2.0-canary.11.* ; cat v0.2.0-canary.11.tar.gz.sha256 v0.2.0-canary.11.consumer.sha256
   ```
   再現性は、別の Pack の checkout (同じ C1 / C2) で `package` を再実行し、5 asset の sha256 が一致することで確かめます (同じ PC なので 5 つとも一致するはずです)。

### C. 公開前の受け入れ (canary.10 と同じ順。1 と 2 は公開前)

結果は公開 Issue (#2023 と同じ系列) のコメントに残します。fixture は、受入専用に作って捨てるものだけを使います。

1. **canary.10 の環境から canary.11 へその場で版上げ**: 公開前の asset (`$OUT`) を使います。`$FIX` は新しい空の directory に、canary.10 を入れた git repository (origin に GitHub 形式の URL を付ける。ローカルの bare repository を origin にすると `identity_repository_unbound` で止まります) です。
   ```bash
   cd "$FIX" && sha256sum .ut-tdd/bin/ut-tdd.mjs > "$WORK/launcher-before.txt" && cp .claude/settings.json "$WORK/settings-before.json" && cp .ut-tdd/runtime/activation/active.json "$WORK/active-before.json"
   node "$OUT/v0.2.0-canary.11.ut-tdd.mjs" setup --solo --consumer-runtime-release "$OUT" --expected-consumer-digest <consumer anchor>
   sha256sum .ut-tdd/bin/ut-tdd.mjs | diff - "$WORK/launcher-before.txt" && echo launcher-unchanged
   node .ut-tdd/bin/ut-tdd.mjs status && node .ut-tdd/bin/ut-tdd.mjs doctor --setup-smoke
   ```
   launcher の bytes が変わらず、`doctor --setup-smoke` が `checked=23, failed=0` であること。`.claude/settings.json` の差分が、変更点で説明できるものだけであること (`diff "$WORK/settings-before.json" .claude/settings.json`)。必要なら canary.7 を入れた fixture でも同じことを行います (canary.10 の AT-CANARY-UPGRADE-001 と同じ)。
2. **旧 pointer への手動の戻し (捨てる fixture の中だけ)**: 1 の後に、保存した `active-before.json` と `settings-before.json` の bytes で戻し、旧版の `status` と `doctor --setup-smoke` が動くことを確かめます。
   ```bash
   cp "$WORK/active-before.json" .ut-tdd/runtime/activation/active.json && cp "$WORK/settings-before.json" .claude/settings.json
   node .ut-tdd/bin/ut-tdd.mjs status && node .ut-tdd/bin/ut-tdd.mjs doctor --setup-smoke
   ```

### D. 公開 (runbook §7)

1. **[人] PO の公開の承認**。runbook §7 は「公開は PO の承認後です (取り消せません)」と定めています。これは設計・進行の判断ではなく、取り消せない公開操作 (高影響) なので、自動化の対象にしません。ほかの人の作業は、この承認 1 点だけです。
2. 承認後の操作 (control が行う): Pack の PR を merge し、tag を C2 に付け、`--prerelease` かつ `--latest=false` で作ります。
   ```bash
   node "$SRC_DIR/src/cli.ts" distribution release-plan --tag "$TAG" --json   # 確認だけ
   gh release create "$TAG" --repo unison-ai-product/UT-TDD_AGENT-HARNESS-Pack --target <C2 の SHA> --prerelease --latest=false --title "$TAG" --notes-file <本書から作った release note> "$OUT"/v0.2.0-canary.11.*
   ```
3. ダウンロードし直して、5 asset の sha256 が B7 の値と一致することを確かめます (§7.3)。
   ```bash
   mkdir -p "$WORK/dl" && gh release download "$TAG" --repo unison-ai-product/UT-TDD_AGENT-HARNESS-Pack --dir "$WORK/dl" && cd "$WORK/dl" && sha256sum *
   ```

### E. 公開後の受け入れ (3 と 4 は公開後。runbook §8)

3. **Windows で新しい導入**: 新しい空の directory と、GitHub 形式の origin を付けた新しい git repository を作り、公開した asset だけ (E3 でダウンロードしたもの) で導入します。source / worktree / Pack の checkout は参照しません。
   ```bash
   cd "$NEW_REPO" && echo ".ut-tdd/" >> .git/info/exclude
   node "$WORK/dl/v0.2.0-canary.11.ut-tdd.mjs" setup --solo --consumer-runtime-release "$WORK/dl" --expected-consumer-digest <consumer anchor>
   node .ut-tdd/bin/ut-tdd.mjs doctor --setup-smoke && node .ut-tdd/bin/ut-tdd.mjs status
   ```
   `setup` が exit 0、`doctor --setup-smoke` が `OK (checked=23, failed=0)`、`status` が exit 0 であること。
4. **hook の cold / warm の確認 (AT-CANARY-UPGRADE-005 の置き換え)**: PO の指示 (2026-11-30) で、実機の VS Code の操作は人に求めません。#2023 の control の記録のとおり、拡張が同梱する本体 (`anthropic.claude-code-<版>\resources\native-binary\claude.exe`) を `-p` で直接起動し、公開した canary.11 を入れた consumer で、`Edit` の許可 / 拒否と `Agent` の許可 / 拒否を流します。canary.11 の合否は、次の 2 点です。
   - guard hook が全件で判定を返し、**`.git/index.lock` が残らない** (`test ! -e .git/index.lock`)。
   - hook を登録どおりの timeout で直接起動する検査 (#1909) が Green であること (cold の再現は CLI では 1 回の実行で出なかったため、この検査で補います)。

   CLI は 4 項目の後に `Stop` の hook (`claude-memory-wake`、timeout 930 秒) の待ちで止まるため、最後の tool result で打ち切ります (上限を置く)。

### 人が必要な手順

| 手順 | 理由 |
|---|---|
| D1 PO の公開の承認 | 取り消せない公開操作 (runbook §7)。承認は advisor の代替にならない高影響の境界です |
| (条件付き) E4 | L12 受入テスト設計の `AT-CANARY-UPGRADE-005` は、いまも「人操作による VS Code Claude の cold / warm 受入」と定義されています。CLI への置き換えの改訂は、#1909 の切り分けの結果を待って出す予定 (#2023 の control の記録) です。改訂が merge されるまでは、E4 は設計上は人操作の項目のままで、CLI による結果は代替の証跡という扱いになります |

上記以外の手順には、人の作業はありません。A〜C と D2〜D3、E は、コマンドだけで実行できます。

## 事前に実行できる検査 (ローカル、破壊しないもの)

runbook が「安全で元に戻せる」と明記している dry-run は、`release-plan` (コマンドを出すだけ、実行しない) だけです。version の bump の dry-run や bundle の build の dry-run は、runbook に定めがありません。`sync-pack` は Pack の checkout に書き込み、`package` は出力先に asset を作るため、これらは事前の検査として実行していません。`release-plan` も、準備の段階では実行していません (source の checkout が変更中で、実行すると `.ut-tdd/` の状態を書き得るため)。明朝、A3 で新しい clone を作った後に実行します。

## 5 つの asset と sha256

| asset | sha256 |
|---|---|
| `v0.2.0-canary.11.tar.gz` | `<TBD>` |
| `v0.2.0-canary.11.tar.gz.sha256` | `<TBD>` |
| `v0.2.0-canary.11.ut-tdd.mjs` | `<TBD>` |
| `v0.2.0-canary.11.consumer-runtime.json` | `<TBD>` |
| `v0.2.0-canary.11.consumer.sha256` | `<TBD>` |

consumer anchor (`sha256:...`): `<TBD>`
