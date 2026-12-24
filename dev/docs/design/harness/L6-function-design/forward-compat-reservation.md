---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_forward_compat_reservation
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-forward-compat-reservation-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 2319
---

> **L6 contract marker**: `checkRecordProvenance(input)`、`checkStorageImports(input)`、`checkIssueRefs(input)`、`checkProductManifest(input)`、`deriveOperatorId({ salt, repository_identity, principal })` (§3。HMAC) は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。いずれも純関数で、file・`process`・時刻に触れず、入力 (`{ path, text }` の配列、family の一覧、import の一覧) を書き換えない。違反は finding の配列で返し、例外を投げない。置き場は `src/lint/forward-compat-*.ts` を想定する。oracle は `dev/docs/test-design/harness/L7-unit/L7-forward-compat-reservation-test-design.md` の `CANDIDATE-U-FCR-001`〜`017` が固定する (正式 ID への昇格は、src を含まない昇格 PR で行う)。

# 2.0.0 互換の予約 (記録の出どころと書き手・保存先の interface・Issue 参照・product 宣言) — 関数設計 (Issue #2319、親 #1327、UTV4-FR-095 / UTV4-AC-111)

## 1. 目的と範囲

UTV4-FR-095 は、2.0.0 (チーム・複数 PC・複数 repo) への版上げを破壊的な移行にしないため、形だけを 1.0.0 で決める。UTV4-AC-111 の (a)〜(d) を機械検査にする。本書はその検査の契約を定める。

| AC-111 | 検査 | 本書 |
| --- | --- | --- |
| (a) | 記録に操作者・PC の識別と schema の版の欄が無い | §3、§4 |
| (b) | 状態の保存先を interface を通さずに直接書く | §5 |
| (c) | Issue の参照が `#N` だけの形になっている | §6 |
| (d) | repository が 1 つで `ut-tdd.product.json` が無い | §7 |
| (e) | 作業の lease の key に操作者が含まれない | 範囲外 (W0 で撤回。受入の根拠は FR-095 (e) のまま残るが、本書は定めない) |

Issue #2319 の本文は、メモリの記録に出どころ (発注者の言葉 / 発注者の着想 / エージェントの解釈) と書き手 (人・PC・レーン) を持たせることを求める。(a) の「操作者・PC の識別」の欄は、その書き手の欄と同じものにする (§3)。出どころの欄の運用 (発注者の言葉の機械検査) は AC-001 の範囲で、本書は欄の形だけを定める。

### 1.1 凍結 (S04) との関係と、既存の `#N` 参照の扱い

- 本書は新規の文書であり、`docs/design/` の既存本文を編集しない。
- 既存の設計文書・テスト設計の本文にある `#N` だけの Issue 参照を `owner/repo#N` の形へ直す作業は、**12/14 の切り替えの後**に行う (S04 の凍結のため)。それまで (c) の検査は、既存の文書を `grandfathered` の一覧で受ける (§6)。一覧は増やせず、直すと縮む。
- (a)(b)(d) は既存本文を変えないので、切り替えの前に実装できる。

### 1.2 PII と個人識別子の扱い

操作者・PC の欄に、人を特定できる値 (氏名・メールアドレス・hostname・OS のユーザ名・git の `user.name` / `user.email`) を入れてはならない。欄はすべて**不透明な識別子**にする (§3)。要件が求める「操作者の識別」は、GitHub の login そのものではなく、login から作る不透明な識別子で満たす。この欄は認証・認可の根拠にしない (L4 §3 のとおり、`principal` は session の開始時に解決し、記録の欄は事後の追跡用)。

## 2. 決定

| 論点 | 決定 | 根拠 |
| --- | --- | --- |
| 欄の名前 | envelope の最上位に `writer` (object) を 1 つ持つ。`schema_id` / `schema_revision` は `record-schema-compat.md` §3 のとおり | 欄を 1 か所にまとめ、検査を単純にする |
| 1 人のとき | 欄を省略せず、単一の値を入れる (FR-095 (a))。値が単一でも形は同じ | 2.0.0 で欄を足す破壊的な移行を避ける |
| 検査の対象 | 登録簿 (`record-schema-registry.json`) に載った family の記録だけ。登録簿に無い family は `record-schema-unknown-family` で止まり、本書は重ねない | 二重の定義を避ける (Q1 は compat 側) |
| 保存先の interface | 状態の保存は `StateStore` interface (型の名前は仮) の import だけを通す。具象の実装への import は、実装 module と composition root に限る | 差し替えられる形にするため |
| 参照の形 | Issue の参照は `owner/repo#N` を正とする。`#N` だけの形は検査で拒否する | FR-095 (c) |
| product 宣言 | repo が 1 つでも tracked の `ut-tdd.product.json` を 1 本置く。形は L4 `team-multi-pc-multi-repo.md` §6 に従う | FR-095 (d) |

## 3. 記録の書き手の欄 (`writer`)

```json
{
  "schema_id": "memory-entry", "schema_revision": 1,
  "writer": {
    "operator_id": "op_3f9a1c0d5b7e2a48",
    "machine_id": "9b2e5c1a-0000-4000-8000-000000000001",
    "lane": { "provider": "claude", "session_id": "session-example" }
  }
}
```

| 欄 | 形 | 意味 | 個人識別子にしない理由 |
| --- | --- | --- | --- |
| `operator_id` | `^op_[0-9a-f]{16}$` | 操作者の不透明な識別子。`HMAC-SHA256(key = operator_salt, msg = "ut-tdd-operator\0" + repository_identity + "\0" + <L4 §3 の principal>)` の先頭 16 桁 (hex)。`operator_salt` は PC ごとの秘密で、初回に CSPRNG の 32 byte を生成して `~/.ut-tdd/machine.json` の `operator_salt` (hex) に置く (0600 相当。repo・記録・log・finding・report へ書かず、export もしない)。同じ PC・同じ repo の同じ操作者は同じ値、repo または PC が違えば別の値 | 秘密の salt を持たない者は、repo の識別子と候補の login から値を再計算できず、記録だけから元の principal を特定・検証できない (salt が無い単純 hash は候補の総当たりで逆引きできるので使わない)。repo をまたいだ名寄せもできない。元の login へ戻す表は持たない。別 PC の同じ操作者は別の値になる (PC をまたぐ同一性は本書の範囲外で、必要なら別の設計で足す) |
| `machine_id` | UUID v4 | L4 §3 の PC の識別子 (`~/.ut-tdd/machine.json`)。乱数で、hostname や OS ユーザ名を含まない | 表示名 `label` (hostname 由来) は記録へ書かない |
| `lane` | `{ provider: "claude" \| "codex", session_id }` | 既存の session の記録の形。`session_id` は文字列で、`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` に合うものだけ受理する (`alice` のように人名に見えても、この形に合えば受理する。意味は判定しない) | `session_id` は不透明な値 |

- 1 人・1 PC のときも 3 つの欄を持つ (単一の値)。解決できないとき (`actor_unresolved`) は、`operator_id` に固定の値 `op_0000000000000000` を入れて書かず、(`operator_salt` が無い・読めない・32 byte でないときも `actor_unresolved` と同じく書き込みを止める。salt を黙って生成し直して値を変えない)、**書き込みを fail-close する** (記録を書かない。読み取りだけの操作は続けてよい)。
- 出どころ (`provenance`: `po_words` / `po_idea` / `agent_interpretation`) と、発注者の言葉の引用の欄は、メモリの記録の family の本文で持つ。本書は envelope の `writer` だけを検査する。
- 欄の値に、`@` を含む文字列、`/` や `\` を含む path 風の文字列、空白を含む文字列を許さない (`operator_id` と `machine_id` と `session_id` は、上表の形に合うものだけ。`session_id` が文字列でない・空・形違反のときは、PII の形 (`@`・path・空白) なら `record-writer-pii-shaped`、それ以外は `record-writer-field-malformed`)。これで、メールアドレスや氏名が紛れ込む入口を塞ぐ。

## 4. 欄の検査 (`checkRecordProvenance`、AC-111 (a))

`checkRecordProvenance({ registry, records }) => Finding[]`。`records` は `{ path, schema_id, raw }` (JSON を parse した値)。登録簿の family に属する記録ごとに、次を順に評価し、最初に当たる 1 つを出す。

1. `raw` が object でない、または `schema_id` / `schema_revision` が無い → `record-envelope-missing`。
2. `raw.writer` が無い、または object でない → `record-writer-missing`。
3. `operator_id` / `machine_id` / `lane.provider` / `lane.session_id` のどれかが無い → `record-writer-field-missing` (欠けた欄名を載せる)。
4. 値が個人識別子の形 (`@` を含む、空白を含む、path 風) → `record-writer-pii-shaped`。値そのものを finding に載せず、欄名だけを載せる (finding 経由で漏らさない)。
5. 値が §3 の形に合わない (正規表現、UUID v4、provider の値) → `record-writer-field-malformed`。

finding は `{ rule, subject (path)、field? }` で、(`rule`、`subject`) の code point 昇順に並べる。記録が 0 件でも例外を投げない。

## 5. 保存先の import の限定 (`checkStorageImports`、AC-111 (b))

`checkStorageImports({ imports, config }) => Finding[]`。`imports` は `{ from (importer の path)、specifier (解決済みの path) }` の一覧、`config` は次を持つ。

- `interface_module`: `StateStore` interface を定義する module。
- `implementations`: 具象の実装の module の一覧。
- `allowed_importers`: 具象の実装を import してよい module (実装の module 自身と composition root)。

規則:

- `specifier` が `implementations` のどれかで、`from` が `allowed_importers` に無い → `storage-direct-import`。
- `from` が `src/` の外 (`dev/tests/` を含む) でも、同じ規則で見る。test は `interface_module` の fake を使う。
- `implementations` が空の config は `storage-config-empty` で止まる (検査が何も見ずに通る誤りを防ぐ)。
- 保存先の面 (table 名・`.ut-tdd/` の正本ディレクトリの literal) を直接書く module の許可は、`dev/tests/memory-service.test.ts` の `U-MEMORY-018` と同じ構造の一覧で持ち、本書の一覧と重ねない。本書は **import の向き**を限定する。

実装の候補は、`U-MEMORY-018` と同型の test (`src/` を walk して import 文を集める) である。一覧に足して黙らせるのではなく、面が増えたら赤くする (許可の一覧が増えるときは設計の変更として review する)。

## 6. Issue 参照の lint (`checkIssueRefs`、AC-111 (c))

`checkIssueRefs({ docs, config }) => Finding[]`。`docs` は `{ path, text }`。

- **拒否する形**: `#<数字>` で、直前が `owner/repo` (`[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+`) でないもの。title の併記 (`#N <title>`) があっても、qualifier が無ければ拒否する (qualifier が正、title は任意)。
- **数えない場所**: fenced code block、inline code、URL の中 (`.../issues/2319` の `#` を含む anchor)、見出しの anchor (`[x](#section)`)、色コード (`#ffffff`)、16 進の短い列、`PLAN-L7-#`・`ADR-#` のような他の体系の ID。`#<数字>` が数字だけでない (`#12a`) ものは数えない。
- 対象の path: `docs/**/*.md`、Issue / PR のテンプレート、`src/**` の user に見える文面 (message の literal)。コメントは数えない。
- **猶予 (`grandfathered`)**: 既存の文書は path の一覧で受ける。一覧は増やせない (導入 PR を除く)。文書から違反が無くなったのに一覧に残る path は `issue-ref-baseline-stale` にする (一覧が縮む)。**既存の本文の `#N` を直す作業は 12/14 の切り替えの後**で、それまで本検査は既存の文書を一覧で受ける。
- finding は `{ rule: "issue-ref-bare", subject (path)、line }`。並びは (`subject`、`line`)。

### 6.1 記録の側

新しく書く記録 (メモリ・receipt・verdict) の本文と、`gh` へ送る本文を組み立てる関数は、`owner/repo#N` の形だけを出す (`formatIssueRef({ repository, number })`、型の名前は仮)。`repository` は `repository_identity` (`owner/name`)。

## 7. `ut-tdd.product.json` の存在 (`checkProductManifest`、AC-111 (d))

`checkProductManifest({ files, projectIdentity }) => Finding[]`。`files` は tracked の path と `ut-tdd.product.json` の text (あれば)。

- tracked の `ut-tdd.product.json` が無い → `product-manifest-missing` (repo が 1 つでも置く)。
- 解釈できない JSON、`schema_version` が `ut-tdd.product/v1` でない → `product-manifest-invalid`。
- 1 repo のとき (`members` が home だけ、または空) は、`home` が自分の `repository_identity` と一致すれば pass。一致しなければ `product-manifest-home-mismatch`。
- 複数 repo の双方向の登録検査 (`product_membership_mismatch`) は L4 §6 の範囲で、本書は 1 repo の最小の形 (存在・版・home) だけを見る。
- 最小の中身 (1 repo): `{ "schema_version": "ut-tdd.product/v1", "home": "<owner/name>", "product_name": "<名前>", "members": ["<owner/name>"], "contracts": {}, "pins": {} }`。product_name に個人名・氏名を入れない。
- `ut-tdd.project.json` は strict v1 のまま変えない (L4 §6)。

## 8. 他の文書との境界

- `record-schema-compat.md`: envelope の `schema_id` / `schema_revision` の読み書きと移行の判定。本書は欄の**有無と形**の静的検査 (AC-111 の手段欄がそう分けている)。登録簿 (family 0 件) への family の登録は、family ごとの別 PR (compat §12 Q1)。
- `team-multi-pc-multi-repo.md`: `principal`・`machine_id`・product の形の正本。本書は新しい識別子を作らず、`operator_id` はそこで定義済みの `principal` から作る不透明な値である。
- `design-doc-owner-lint.md`: 文書の owner の lint。本書の `writer` は記録の書き手で、別のもの。

## 9. 段階と未決

- 段階: (1) 契約 PR (本書と L7、本 PR)、(2) Red PR、(3) Green PR。(c) の既存本文の是正は 12/14 の切り替えの後の別 PR。
- 骨格 (欄は envelope の `writer` に集約、不透明な識別子、import の向きの限定、`owner/repo#N` を正、1 repo でも product 宣言を置く) は、FR-095 の本文と L4 の既存の定義から一意に導いた技術判断である。個人識別子を記録へ入れない方向に倒したので、高影響境界 (PII) を広げない。

| ID | 内容 | 扱い |
| --- | --- | --- |
| Q1 | `operator_id` の導出の入力 (`principal`) が解決できない環境 (GitHub に届かない) | fail-close (書かない)。GitHub 停止時の縮退は #902 |
| Q2 | `StateStore` interface の具象の一覧 (`implementations`) と、interface の置き場 | Red PR の実測で決める。本書は規則だけを固定する |
| Q3 | 既存の記録 (`writer` 無し) の移行 | family を登録簿へ載せる PR で、compat の移行 (`migration_ref`) に乗せる |
