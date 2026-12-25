---
layer: L4
executed_at_layer: L10
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L4-basic-design/team-multi-pc-multi-repo.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
created: 2026-10-26
updated: 2026-11-25
issue: 1327
related_issues: [1330, 593]
---

# L9 テスト設計: チーム開発・複数 PC・複数 repo の識別子と共有状態

`dev/docs/design/harness/L4-basic-design/team-multi-pc-multi-repo.md` の対である。この文書の oracle はすべて候補 (CANDIDATE) で、
まだ実装も実行もしていない。GREEN を意味しない。実装の sub-issue (設計 §10) で `ST-` に昇格する。

受入シナリオは、社内の consumer project (非公開、以下 A) で起きた事例 (設計 §1) を再現する形で書く。

## 実行環境

- **2 PC の模擬**: 1 つの bare repo を origin にし、clone を 2 つ作る。それぞれに別の HOME (`~/.ut-tdd/machine.json` が別) と
  別の `gh` の login を与える。`gh` は fixture の stub で置き換えてよい。
- **2 repo 以上の模擬**: bare repo を 3 つ (サーバー = 契約の所有 repo かつ home、WEB、アプリ) 作り、各 clone を 1 PC に置く。
  他 repo の main を読む経路は fixture で差し替えてよい。
- **GitHub 実機**: CANDIDATE-ST-TEAM-004 と CANDIDATE-ST-MREPO-006 だけは、検証用の GitHub repo に対して 1 回実行し、
  結果 (push の exit code、ref の最終値、取得した digest) を証跡に残す。

## oracle 候補: 人と PC (#1327)

| ID | 対象 (設計の節) | Red (失敗とする状態) | Green (合格とする状態) |
|---|---|---|---|
| CANDIDATE-ST-TEAM-001 | `machine_id` (§3) | 同じ PC・同じ OS ユーザの 2 つの worktree で `machine_id` が違う。`machine.json` が壊れているのに黙って作り直す | `machine.json` が無ければ 1 回だけ作り、以後は全 worktree で同じ値。壊れていれば fail-close し、作り直しの手順を出す |
| CANDIDATE-ST-TEAM-002 | `principal` (§3) | git の `user.name` を書き換えると操作者が変わる。`gh` が使えないのに review request や宛先付き通知の送信が通る | 操作者は `gh` の login (小文字化) だけで決まる。`gh` が使えなければ review request・宛先付き通知の送信が `actor_unresolved` で止まり、読み取りは続く。claim (GitHub self-assign) は `gh` / GitHub の認証そのものに従い、ハーネス側の `principal` 解決には依存しない |
| CANDIDATE-ST-TEAM-003 | 二重 claim の拒否 (§4.1、UTV4-FR-005) — A の事例「PC2 が PC1 のチケットを拾う」 | PC1 の操作者が GitHub Issue を self-assign した後、PC2 の別の操作者の self-assign が lint / bot に拒否されずに残る。拒否の理由に現在の assignee が出ない | 2 人目の assign は lint または bot が拒否し、現在の assignee の login が示される。assignee は 1 人目のまま |
| CANDIDATE-ST-TEAM-004 | 同時 claim の排他 (§4.1、GitHub 実機) | 2 人がほぼ同時に同じ Issue を self-assign し、lint / bot が両方を残す、または両方を外す | 最終的に assignee がちょうど 1 人になり、もう 1 人の assign は拒否される。残る assignee は先に assign した側 |
| CANDIDATE-ST-TEAM-005 | 担当替え (§4.1) | 撤回 (2026-11-12、FR-004/005 簡素化、#1800) | 撤回。対象だった claim 鎖の transfer は作らず、担当替えは GitHub の assignee 変更の timeline に残る (UTV4-FR-030 の撤回)。ID は欠番として残す |
| CANDIDATE-ST-TEAM-006 | claim と権限 (§4.1、UTV4-FR-005) | Issue の assign があることで書き込みが許され、assign が無いことで手元の編集が止まる | assign (claim) は編集の可否に影響しない。assign の無い編集も止まらない |
| CANDIDATE-ST-TEAM-007 | 宛先付き通知 (§4.3) — A の事例「返事が別の PC の inbox に届く」 | PC1 宛ての通知を PC2 が取り込む。宛先の無い通知をどちらかが取り込む。`cli:unknown-session` だけの送り手の通知が送れる | PC1 宛ては PC1 だけが取り込み、PC2 は取り込まない。宛先の無い通知は誰も取り込まない。`principal` と `machine_id` の無い送り手は送信が止まる |
| CANDIDATE-ST-TEAM-008 | review request の一意性 (§4.2) | 同じ PR の同じ head に、PC1 と PC2 から request が 1 本ずつ立つ。PC2 の `ut-tdd pr merge` が PC1 の custody を見ずに進む、または理由なく詰まる | 2 本目の request は deny され、既存の依頼者と PC が返る。PC2 の merge は `review_custody_on_other_machine` で止まり、PC1 の `label` が返る |
| CANDIDATE-ST-TEAM-009 | 投影の作り直し (§4、UTV4-FR-006) | 撤回 (2026-11-12、FR-004/005 簡素化、#1800) | 撤回。対象だった claim の索引は、claim の正本を GitHub Issue にしたため持たない。ID は欠番として残す。review request / receipt の作り直しは設計 §4.2 (#530) の oracle が担う |
| CANDIDATE-ST-TEAM-010 | GitHub に届かないとき (§4.1) | GitHub に届かないのに claim (self-assign) が成功した扱いになる。手元の編集まで止まる | claim は成立せず (assign できない)、手元の編集は止まらない |
| CANDIDATE-ST-TEAM-011 | guard の repo 昇格 (§5) | 個人の `~/.claude` を持たない新しい clone で、`node_modules` への junction の作成や、`node_modules` の残る worktree の削除が通る | repo の hook だけで両方が拒否される。Codex 側は同じ拒否、または明記した非対称と補う検査の記録がある。`.claude/CLAUDE.md` の Hooks 一覧と `.claude/settings.json` が一致する |
| CANDIDATE-ST-TEAM-012 | 同時実行数の表示 (§3) | 撤回 (2026-11-12、FR-004/005 簡素化、#1800) | 撤回。要件 FR-004/005 と AC に provider 別の件数表示を求める文が無い。assign 済み Issue 数は同時実行数でも provider account 単位でもない。Issue → provider の対応の入力が無い。ID は欠番として残す。上限 8 は PC 単位で従来どおり (`agent-slots`) |
| CANDIDATE-ST-TEAM-013 | PC 喪失後の review request の引き取り (§4.2) — PC1 が request を出し receipt の前に停止、PC2 が `reason` と `head` 付きで引き取り同じ head を再レビュー (PASS)、その後 PC1 が復帰 | PC1 の旧 pending request が残っているために PC2 の merge が `pending_request_for_head` で止まる。PC1 の merge が通る。`reason` / `head` / `previous` の無い引き取りや、先頭以外を期待値にした CAS が通る。鎖に無い出所不明の pending request があっても merge が通る | 欠けた引き取りと古い期待値の CAS は deny。PC1 の merge は `review_custody_on_other_machine` で拒否され、PC1 の旧 request とその receipt は merge の根拠にならない。PC2 は PC1 の旧 request が残っていても merge できる。PC2 のローカル custody の digest が ref の先頭と違えば `review_request_superseded` で拒否。鎖に無い request が同じ head にあれば拒否 |
| CANDIDATE-ST-TEAM-014 | review receipt の正本 ref (§4.2、Issue #530、V4D-102) — GitHub 実機で導入先相当の資格情報を使う | custom ref の作成・競合・別 PC 取得が確かめられないまま、複数 PC 対応と表示される。ローカル custody と harness.db が空の新規 clone で再構築できず、merge gate が通る (または古いローカル PASS へ fallback する)。receipt の差替え、別 repo・別 head への流用、旧 request、公開途中で止まった custody が通る。request の transfer と merge が競合しても通る。導入先で custom ref が拒否されるのに複数 PC 対応と表示される merge と transfer の割込みを barrier で決定的に再現し、API 呼び出し回数・最終 ref・監査の鎖を確かめる: 検証後 `merging` の CAS 前の transfer (merge 側の CAS が負け、API 呼び出し 0)、`merging` の後の transfer (拒否し、request を維持)、API 送信直前の停止と OPEN の観測 (解除も transfer もしない)、同じ request での別 PC の再実行と元の PC の再開 (MERGED を照合して CAS で収束)、merge 受理後の応答喪失 (巻き戻さず収束)、`merged` 追記前の停止 (別 PC が追記)、結果不明・origin 不通・古い oid (解除せず、transfer と古い CAS を拒否)。 | 専用 ref の作成は create-only で、競合した 2 本目は拒否され、別 PC が明示 refspec で取得できる。空の clone で ref だけから再構築して merge gate が成功する。差替え・流用・旧 request・不完全公開・欠落は fail-close で拒否され、origin 不通でも古いローカル PASS を根拠にしない。公開途中のクラッシュは再実行で回復する。ref が拒否される環境では同一 PC 制約が残り、複数 PC 対応の表示が出ない |

## oracle 候補: repo とプロダクト (#1330)

| ID | 対象 (設計の節) | Red (失敗とする状態) | Green (合格とする状態) |
|---|---|---|---|
| CANDIDATE-ST-MREPO-001 | 1 repo のプロダクト (§6) | `ut-tdd.product.json` の無い repo で、プロダクトに関する検査が失敗や警告を出す | 何も宣言しない repo では、プロダクトの検査が何も出さない |
| CANDIDATE-ST-MREPO-002 | 双方向の登録 (§6) | home の `members` に載らない repo が `home` を宣言しても通る。逆に、home の `members` に載るのに自分の `home` を書かない repo が通る | どちらの片側宣言も、その repo の doctor で `product_membership_mismatch` の fail-close になる |
| CANDIDATE-ST-MREPO-003 | 陳腐化の検知 (§7) — 片側の契約変更で他方の陳腐化を検知する | サーバーが契約を変えて main に入れた後も、WEB の doctor が何も出さない | WEB の doctor が `contract_stale` を出し、契約名・pin の digest・現在の digest を示す |
| CANDIDATE-ST-MREPO-004 | 順序違反の merge を止める (§8) | サーバーの契約変更が main に入る前に、新しい digest を pin した WEB の PR が merge される | WEB の merge は `contract_pin_not_on_owner_main` で拒否される。サーバーの PR が merge された後は、同じ WEB の PR が merge できる |
| CANDIDATE-ST-MREPO-005 | lockstep にしない (§8) | サーバーが契約をさらに進めた後、1 つ前の digest を pin した進行中のアプリの PR が merge できない | 1 つ前の digest が所有 repo の main の first-parent の履歴にあれば merge でき、`contract_stale` が advisory で出る |
| CANDIDATE-ST-MREPO-006 | 大きな契約 (§6、GitHub 実機) | 1 MB を超える契約ファイルの digest が取れず、陳腐化の検知や pin の照合が黙って通る | 1 MB を超えるファイルでも正しい sha256 が取れる。取れなかったときは fail-close する |
| CANDIDATE-ST-MREPO-007 | GitHub に届かないとき (§8) | 所有 repo の main を読めないのに、pin を変えた PR の merge が通る | merge は拒否され、理由が読めなかったことを示す |

## 受入の組み合わせ

| A の事例 (設計 §1) | 確かめる oracle |
|---|---|
| PC2 の Codex が PC1 のレビューのチケットを拾った | CANDIDATE-ST-TEAM-003、CANDIDATE-ST-TEAM-004、CANDIDATE-ST-TEAM-008 |
| 返事が PC2 の inbox にだけ届いた | CANDIDATE-ST-TEAM-007 |
| 操作者の識別が無く、slot 番号を手で渡していた | CANDIDATE-ST-TEAM-001、CANDIDATE-ST-TEAM-002 |
| 同時に動かす数を PC をまたいで数えられない | 今回の契約外 (CANDIDATE-ST-TEAM-012 は撤回。別 Issue #1996 で扱う) |
| 共有部品の正本が無く、PC 用とスマホ用で重複 | CANDIDATE-ST-MREPO-003 (repo 分割後。1 repo の中の面どうしの重複は本書の範囲外) |
| 別 repo の成果物を複製して参照している | CANDIDATE-ST-MREPO-002、CANDIDATE-ST-MREPO-003 |
| (新しい repo 分割後) サーバー → WEB → アプリの順の変更 | CANDIDATE-ST-MREPO-004、CANDIDATE-ST-MREPO-005 |
