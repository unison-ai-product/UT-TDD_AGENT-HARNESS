---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_restructure_independent_check
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-restructure-codemod-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
owner: PM
issue: 2238
---

> **L6 contract marker**: `checkPostMoveReferences(input) => IndependentCheck6And8Result` は Issue #2238 の独立検査 6・8 の slice result を返す。no-op 座標の独立導出、pin literal の残存に対する独立な exact occurrence 証明、および URL / absolute path 分類を定める。oracle は対の L7 `L7-restructure-codemod-test-design.md` §6 の CANDIDATE-U-RCODEMOD-083〜088・099・100。

この契約を実装入力として使うのは、対に含まれるすべての L6/L7 文書の `status` が `confirmed` で、その確定 revision が `main` に合流した後に限る。

# 再編の独立参照検査 6・8 (Issue #2238)

## 1. 目的と境界

本書は `restructure-codemod.md` §9 の検査 6 (旧 path 残存) と検査 8 (報告の検証) の未確定な境界を定める。検査は codemod の走査・分類・計画・書換え module を import せず、入力 Git object と凍結した移動表・解決表の規則から独立に結論を出す。検査 8 は検査 6 より先に行い、検査 8 が fail なら検査 6 は `report_not_admitted` で fail し、no-op を許可しない。

本書は `restructure-codemod.md` §9 と §13、および `restructure-codemod-classification.md` §1 の補足契約である。§9 と本書は同じ入力境界を共有し、検査 1〜5・7 の責任は §9 に残る。

## 2. 入力 tree と表

- `T0` は `baseCommit` の tree。`T0'` は明示された `effectiveTree` があればその tree、なければ `T0`。
- `C` は `codemodCommit`。移動表は caller の `{ path, sha256 }` と `C` の tree 内 blob bytes を照合し、選択した解決表は `C` の tree から §6 の規則で独立に選ぶ。
- `H` は `head` commit の tree。`head^{tree}` と明示入力を比較し、trusted root がある場合はその Git root / HEAD / tree も `H` と一致させる。
- trusted root は `realpath` で canonicalize し、backslash を `/` に変え、drive root (`C:/`) 以外の末尾 `/` を除いてから比較する。証跡には canonical root の UTF-8 bytes の SHA-256 と exact H commit/tree oid だけを記録し、絶対 path 自体は含めない。
- 報告 JSON は未信頼の証跡であり、report 内の分類・置換一覧・head 座標を、そのまま判定または offset 計算の入力にしない。report の全識別子、件数、digest、source/head span は上記 object と規則に照らして検証する。
- Git object の読取り以外に、remote、GitHub、branch/tag の存在確認などの外部照会をしない。固定 URL 分類で用いる repository identity は本移行契約の `unison-ai-product/UT-TDD_AGENT-HARNESS` であり、owner/repo は大文字小文字を区別せず比較する。

## 3. 検査単位の戻り値

この入口は検査 6 と検査 8 の slice のみを返す。両方の key が常に存在し、各 value は独立した `status` と `reasons` を持つ。検査 1〜5・7 の status はこの戻り値に含めず、存在しない検査を pass と見なさない。全検査の集約結果を組み立てる型と処理は、この入口の所有外であり、本 result を aggregate pass として扱わない。

```ts
type IndependentCheckStatus = "pass" | "fail";
interface IndependentCheck6And8Result {
  checks: {
    "6": Check6Result;
    "8": Check8Result;
  };
}
```

`status: "pass"` なら `reasons` は空、`status: "fail"` なら閉じた reason set から 1 件以上とする。検査 8 の失敗を検査 6 の成功が覆うことはない。検査 8 が失敗したときの検査 6 は `report_not_admitted` を返す。

## 4. no-op occurrence と exact head 座標

### 4.1 source 側の資格と edit map

`prose_bare` / `suffix_stable` の no-op 資格と `class` は、報告の値を信頼せず、`T0'` の blob bytes と `restructure-codemod-classification.md` §1 の規則から独立に検証する。`prose_bare` が機械読取 file 集合 M に含まれないこと、解決表に同じ source occurrence の row が無いことも確かめる。

source occurrence は厳密な `(file, blob, offset, end, text)` で特定する。`T0'` 上の bytes がその tuple と一致し、移動表から得る head path と `H` の blob を特定できることを要する。no-op occurrence の `head_offset` は codemod report の申告値や codemod planner の出力から採らない。

検査側は `T0'` の file bytes、`C` から独立に読んだ移動表と選択解決表、§5・§5.1 の固定規則から同じ file の edit interval を独自に導出する。自動の path / relative / 契約分類による置換と、解決表の `replace` row を含める。codemod の計画・報告上の hit 一覧を edit source にせず、分類器・planner・rewriter の module も import しない。

edit intervals が重なる、no-op source span と重なる、または分類・replacement を一意に証明できないときは map を作らず fail-close する。source occurrence より前で完了する各 edit の byte delta を合計し、次で期待座標を導く。

```text
head_file   = Table A の file / directory path mapping を適用した source.file
              (mapping が無ければ source.file)
head_offset = source.offset + Σ(UTF-8 bytes(replacement) - UTF-8 bytes(source span))
              for each independently derived edit ending at/before source.offset
head_end    = head_offset + UTF-8 byte length(source.text)
```

期待した `head_file` / offset / end / text が `H` の blob bytes と一致し、各 source span と head span の対応が全体で一対一であることを確認する。報告の no-op entry は、この independently derived tuple と完全一致しなければならない。重複・再利用・別の同一文字列 occurrence への付替え、overlap、または一意な導出不能は fail-close し、対応する `no_op_head_file_mismatch`、`no_op_head_span_bytes_mismatch`、`no_op_head_mapping_not_one_to_one`、`no_op_class_invalid` reason を返す。UTF-8 byte offset を使い、文字数・行番号に置き換えない。

### 4.2 exact head の残存許可

検査 6 は `H` の Git blob bytes から旧 full relative path の残存を raw scan し、検査 8 が承認した no-op entry の exact `(head_file, head_blob, head_offset, head_end, text, class)` に一対一で一致した occurrence だけを許可する。余った entry は残存の許可を拡張しない。entry にない old-path occurrence は `unpermitted_old_path_occurrence` で fail する。移動先 path の子要素や、別 path の suffix は §9.6 の境界規則により hit にしない。

解決表 `keep` の source tuple も `T0'` 上で検証し、§9.6 の独立 lineage 規則で H の head span に対応させる。keep の証跡には T0、effective tree (あれば)、C、H の oid、移動前後 path、source/target blob oid と offset/end/text、および先行置換による byte delta を残す。

### 4.3 再編 pin の唯一の旧 path hit

`src/github/design-protection.ts` の `RESTRUCTURE_MOVE_PIN.codemodEntryPath` に含まれる旧 path hit は、検査 8 の no-op list や変換器 report を根拠にしない。pin の source tree は有効入力 `T0'` (§2.1) であり、gate が B から作り §4 で許可した exact bookkeeping path だけを重ねたと検証した tree に限る。pin path が §4 の許可対象でない場合は T0 の値を使い、手で作った tree や未許可 overlay は source として受理しない。検査 6 は T0' と H の Git blob bytes を独立に読み、両方で次の条件を満たすときだけ raw scan の 1 hit を残存許可の対象にする。したがって T0 の pin が `null` でも、§4 で許可された `B` の blob が T0' に反映されて active pin を与える場合は判定対象になる。T0' が T0 のままなら null pin は許可しない。

1. T0' と H の `src/github/design-protection.ts` に `RESTRUCTURE_MOVE_PIN` variable declaration がちょうど 1 件あり、その declaration に属する `codemodEntryPath` property がちょうど 1 件ある。各 property value は既存 parser が認識する double-quoted string literal で、expression / identifier / single-quoted string / template literal ではない。
2. T0' と H の literal contents の UTF-8 bytes が同一で、path 全体が移動表の file `from` と等しいか、`kind: dir` の `from` に `/` boundary で続く子孫 path である。
3. 独立 checker 自身の構文読取りから各 tree の literal content byte span を導き、T0' と H で declaration 名、property 名、literal value を照合する。H の raw old-path occurrence はその literal value の先頭にある 1 span だけで、head file/blob/offset/end/text と T0' source file/blob/offset/end/text の対応が一意である。`scripts` → `dev/scripts` の場合は preserved literal 全体が `scripts/codemod-restructure-internal.mjs`、許可する raw hit は literal contents 先頭の `scripts` prefix である。
4. T0' / H の pin property / literal が、上記から外れて欠落・重複・不正・値不一致になった場合、または H の別位置 / 別 file にもう 1 つ旧 path hit が残る場合は、特例を広げず `unpermitted_old_path_occurrence` で検査 6 を fail にする。

この証明は report `excluded` の `kind: excluded_pinned` entry とは独立に行う。entry が無い場合や誤った span を示す場合もそれだけで残存許可にならず、別途 report の整合性違反を検査 8 で扱う。逆に変換器 report の正しい entry だけでは check 6 を pass させない。検査 6 は codemod の parser / scanner / planner / rewrite module を import・共有せずにこの判定を行う。

## 5. URL 内の old path

URL を filesystem absolute spelling の判定より先に構文分類する。認識 host は `github.com` と `raw.githubusercontent.com`。まず URL から owner/repo を取り出し、判別できる異なる owner/repo は route/ref を問わず foreign とする。同じ repo は、以下の既知形を認識する: `github.com/<owner>/<repo>/(blob|tree|raw|blame|commits)/<ref>/<path>` と `raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>`。path component だけを分類し、query/fragment は対象にしない。ref の文字列だけで分類し、ネットワークへ問い合わせて branch/tag/ref の存在や内容を推測しない。

- 同じ repository の URL で ref がちょうど 40 桁の ASCII hexadecimal SHA (`[0-9A-Fa-f]{40}`) のときだけ `excluded_pinned` とし、bytes を保ち、残存扱いにしない。
- 上記以外の同じ repository の ref はすべて mutable として扱う。`main`、他の branch 名、tag、短縮 SHA、その他の文字列を含み、path 部分の old full path は通常の `path` occurrence とする。codemod は移動先へ書き換え、検査 6 は残っていれば fail する。ref の実在確認や lookup はしない。
- owner/repo が異なる URL は ref を問わず `excluded_foreign_repo`。bytes を保ち、残存扱いにしない。owner/repo の比較は case-insensitive とする。
- 上記 host で candidate old full path を含み、owner/repo を foreign と判別できず、same-repo route/ref/path を既知形として一意に parse できない URL occurrence は skip せず `url_occurrence_unresolved` で fail-close する。same-repo の既知形でない URL route や曖昧な URL 構造を pinned 扱いに広げない。
- URL の外に同じ行・同じ blob で独立した old path があれば、URL の分類で覆わず個別に走査する。

## 6. 絶対 filesystem path

raw scan が candidate movable old full path を含むと認めた URL 以外の absolute spelling は、trusted root で検証した canonical root の直後に `/` または `\\` の path separator がある境界一致の場合に限り、その root 相対 path として扱う。該当 candidate が root 自身だけ、root の文字列だけを接頭辞として持つ境界不一致、root 外、または absolute path として一意に解析できない場合は、old path suffix として無視せず `absolute_path_unresolved` で fail-close する。candidate を含まない unrelated absolute path はこの規則の対象外。trusted root の欠落・不一致も §9.6 のとおり candidate absolute path を解決しない。

検査 6 は absolute path を含む文字列から repo 外部の情報を探さない。URL の same-repo / pinned / foreign 分類は §5 が所有し、URL を root-relative filesystem path に読み替えない。

### 6.1 導入先の CODEOWNERS のルート指定（#2237・#2238）

検査6は filesystem path を正規化する前に、導入先リポジトリの QA 担当を指定するパターンだけを次の条件で識別する。対象は T0 の `product/parts/templates/github/team/CODEOWNERS` と `src/setup/templates.ts` のみ。検査器が T0 と`T0'` と exact H の blob を直接読み、凍結した移動表から各元ファイルの H 側のパスを一意に導く。非移動なら元パスを使う。変換器の分類結果や keep の申告を根拠にしない。

1. どの tree にも両方の対象がない fixture では通常の §6 を使う。一方でも対象がある場合は両経路を照合する。ファイルや指定行が消えた場合も検出するため、raw hit の有無にかかわらず照合する。
2. パターンは区切り文字 `/`、ディレクトリ名 `tests`、区切り文字 `/` をこの順に連結したものに限る。CODEOWNERS 側は行頭のパターン、1個以上の空白またはタブ、`{{QA_TEAM}}` だけからなる行。TS 側は `"team/CODEOWNERS"` のテンプレート配列内で、パターンと `{{QA_TEAM}}` を半角空白1個で結んだ二重引用符の文字列要素1個だけの行（行頭の字下げと末尾のカンマを許す）。コメントや別の配列は対象外。
3. 各経路にこの指定が1回だけあり、T0・`T0'`・H でその行の bytes（行末の改行を除く）が一致すること。各 H blob 内の当該パターンの byte 範囲に一致する出現だけは bytes を保ち、§6 と §4.2 のどちらでも残存に数えない。同じ行や同じファイルの他の出現をまとめて許可しない。

経路の不一致、非一意な導出、指定の欠落・重複・改変は `absolute_path_unresolved` で検査6を失敗させる。別用途の同じ文字列と一般の絶対パスには従来の §6 を適用する。検査8の判定と配布するテンプレートの内容は変えない。

## 7. 対の L7

`L7-restructure-codemod-test-design.md` §6 の候補 083〜089 と 099〜100 が、本書の座標写像、pin literal の独立な exact-span 許可、失敗時の fail-close、URL/path 分類、slice result の完全性を固定する。検査 6 の pin 許可は変換器の parser / scanner / planner / rewrite 実装と code を共有しない。
