# Issue #2235: path 参照の影響範囲の測定方法と再現結果

## 測定方法

再現可能な計測は [`dev/scripts/measure-path-impact.mjs`](../../../../../scripts/measure-path-impact.mjs) で行う。入力は `git ls-tree -r -z <base_commit>` が列挙する追跡済み blob と、その commit が指す blob の bytes である。作業ツリー、Git filter、改行変換は読まない。headline は `src/` 配下で一致した**ファイル数**であり、出現数も別に報告する。比較対象は大文字小文字を区別する。

| 区分 | 正規表現 | 単位 |
|---|---|---|
| 設計書・テスト設計への参照 | `docs\/(?:design|test-design)` | 一致を 1 件以上含む `src/` の追跡済みファイル数 |
| 層ディレクトリ名 | `L[0-9]+-[a-z][a-z-]*` | 一致を 1 件以上含む `src/` の追跡済みファイル数 |
| テンプレートへの参照 | `docs\/templates` | 一致を 1 件以上含む `src/` の追跡済みファイル数 |

3 区分の一致一覧に加え、同じ式で全追跡済みテキスト blob を走査した一覧を出す。`.github/` の YAML、`.claude/` の JSON、`dev/tests/fixtures/` を含め、path を実行時に使う記述、コメント・文書の言及、その他の文字列を `runtime` / `mention` / `other` に分ける。分類規則は script の `classifyReferenceContext` と同じである。移動表を使う full scan の走査規則は [`restructure-codemod.md`](../../../../design/harness/L6-function-design/restructure-codemod.md) §§3–5 を正本とする。

## 再現結果

| base commit | 設計書・テスト設計 | 層ディレクトリ名 | `docs/templates` |
|---|---:|---:|---:|
| `d6f895e6f87d76bdc859bf5acc67a689a8976074` (Issue #2196 の記録) | 73 | 74 | 12 |
| `6ea8a973c5198216b9d7179dec077e0f3851d0f8` (計測時の `origin/main`) | 87 | 86 | 13 |

再現コマンド:

```powershell
node dev/scripts/measure-path-impact.mjs --metrics-only --base-commit d6f895e6f87d76bdc859bf5acc67a689a8976074
node dev/scripts/measure-path-impact.mjs --metrics-only --base-commit 6ea8a973c5198216b9d7179dec077e0f3851d0f8
```

Issue #2196 の 73 / 74 / 12 は同じ式で再現した。6ea8a973 では `src/` に後続の追加があるため 87 / 86 / 13 となる。起草時の 62 / 37 / 37 / 153 は計測 scope・式・ファイル数と出現数の区別が記録されておらず、同じ条件として再現できない。よって本 script の固定式と raw Git tree を新しい比較基準とし、過去値へ一致させるための調整は行わない。

## L6 / L7 ケースとの対応

以下の L7 ID は候補のまま扱う。実装した fixture の範囲を明示し、未実施の候補を Green と主張しない。

| L6 条項 | L7 候補 | この slice の証拠 |
|---|---|---|
| §3 Git tree のみ、特殊 blob | 001、004、006 | `dev/tests/restructure-reference-scan.test.ts`: 選択 commit に対する scan、NUL / 不正 UTF-8 の block、rewrite 内 symlink の block、除外下の NUL blob と symlink の優先順位を確認 |
| §2・§8 移動表 digest、Git 入力 | 007、008 | full scan 入力で codemod commit の tree bytes、期待 SHA-256、schema version、base との一致、RP §4.1 rules 1–7 と Git 2.40 を走査前に検証。入力失敗は exit 2 |
| §4 file の分類 | 002 | 同 test: `docs/archive/` 配下を除外として集計 |
| §5 path / relative | 010、011 | 同 test: path 境界、TS import と Markdown 相対 link を確認 |
| §5 pinned / foreign URL | 013、014、018 | 同 test: pinned・main・他 repo の URL、同じ行にある pinned path と通常 path の非重複を確認 |
| §5 segment split / tail | 015、016、017 | 同 test: join、配列、escaped slash / backslash、generic と distinctive tail を確認 |
| §8 決定的な報告・走査の共有 | 037、038、039(ii) | full scan mode は `scanReferences` と共通 sidecar validator を使い、移動・書き換え件数を 0 とする。内容の unresolved を含め報告後は exit 0。入力失敗は exit 2 |

`CANDIDATE-U-RCODEMOD-006` の symlink 交差、003、relative の外向き参照や ambiguous の全て、解決表と full report の全組合せは #2237 の残りの fixture / integration 範囲である。

移動表を用いる full scan は `--base-commit`、`--move-table`、期待値の `--move-table-sha256`、`--codemod-commit` を明示する。移動表 bytes は codemod commit の tree から読み、期待 SHA-256 と一致することを確認する。schema version は 1、埋め込まれた `base_commit` は選択した base と一致する必要がある。入力の不備は終了コード 2、内容の未解決分類を含む計測は報告を出して終了コード 0 とする。現在の `issue2196-move-table-rehearsal-canary15.json` は base `0394be4a2...` の歴史的な例であり、他の commit の計測表として読み替えない。
