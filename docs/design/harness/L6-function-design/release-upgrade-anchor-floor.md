---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_release_upgrade_anchor_floor
pair_artifact: docs/test-design/harness/L7-release-harness-development-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
issue: 2066
---

> **L6 contract marker**: 本書は、CI の in-place 版上げ (`release-harness-development.md` §5) の起点の下限を定める。元は同文書の §5.4 だったものを、doc-split の責務数の上限 (16) のため分離した。内容は変えていない。対応 oracle は対の L7 の `CANDIDATE-U-CIUPG-001`〜`008` (`release-harness-development.md` の対応を参照)。

# release harness の版上げ起点の下限 — 関数設計 (issue #2066)

### 5.4 起点の下限 (PO 決定 2026-12-07)

- 版上げの起点として支える最も古い版を canary.14 とする。PO の判断 (2026-12-07): 「いま外で使われているのはカナリア14が最古だからそれ以前の互換性の検証っていらないんじゃないか？」。control (Fable) が、canary.14 より前の版を起点にする版上げの検証は範囲外、として採択した。
- よって CI の起点を canary.10 から canary.14 に上げ、pin の fixture を `canary14-pin.json` に替えた。job の手順 (§5.1) と取得の信頼 (§5.2) は変えない。
- **範囲に残すもの**: 今 canary.14 で動いているが、より古い版から上げてきたために古い版の状態を残している導入先 (例: canary.7 → 11 → 14 と上げ、古い agent-guard の登録や timeout 5 の記録 hook が残るもの。Pack #24 / #2317、Pack #12 / #2266・#2293)。これは「現場にある canary.14」であり、版上げの移行の表 (`src/setup/consumer-claude-guard-migration.ts` など) と、それを守る test は残す。

**現行の asset の組み立て (CI 検証専用、2026-12-04)**

- **CI 検証専用で、asset は公開しない**。job が作る現行の 5 asset と、組み立てに使う Pack の clone・C1・C2・tag は runner の一時 directory にだけ置き、job の終了で捨てる。workflow に upload・publish・release の作成・`git push` の step を置かない。これを `CANDIDATE-U-CIUPG-007` の構造検査に含める。
- 手順は §8 の未決 2 の実測 (#2131) のとおり: 公開 Pack の clone → `distribution sync-pack --prune-local` → C1 (trailer `Source-Commit: <source の HEAD>`) → `distribution c2-manifest` → C2 と tag → `distribution package`。§5.1 の手順 3 は `package` を Pack の形の checkout の上で動かすため、PR head の source から Pack の形の tree を作る `sync-pack` を省けない。tag は使い捨ての `v0.2.0-canary.99` とし、公開しない。
- **私有 denylist と home の扱い**: `sync-pack` と `package` を動かす step に限り、環境変数で `HOME` と `USERPROFILE` を `$RUNNER_TEMP` 配下の directory に向け、そこに合成の privacy denylist (`.ut-tdd/privacy-denylist.txt`、最低 1 語) を置く。置くのは test と同じ helper (`tests/support/privacy-denylist-home.ts` の `writeSyntheticPrivacyDenylist`) で、合成語はその中で連結して作るため、Pack の走査対象に自分で当たらない。workflow には denylist の path も語も書かない (`U-PRIVSCAN-016`)。これで、私有の denylist が CI に無いこと (§8 の未決 2 の前提 A) と、Linux の runner で repo が home 配下にあると `package` が拒否すること (前提 B、`src/cli/distribution.ts` の `pathWithin(homeDirectory, repoRoot)`) を、製品の guard を変えずに解く。免除のスイッチは作らず、secret も使わない (control 決定、#2066 のコメント。advisor `claude-fable-5-2` と合意)。
- 現行の identity は、C1 の `Source-Commit` が source の HEAD と一致し、asset の `release.source_revision` が C1 と一致することで確かめる (`CANDIDATE-U-CIUPG-006`。asset の `source_revision` は C1 の SHA であり、PR head の SHA ではない)。
- 最初の run で `HOME`・`USERPROFILE`・workspace・`RUNNER_TEMP` の位置と各段の所要時間を job summary に記録し、§8 の未決 2 の CI での所要時間の証跡にする。
