---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_hosted_pack_release_acceptance
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-hosted-pack-release-acceptance-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
issue: 961
next_pair_freeze: L7
---

# Hosted Pack canary リリース受け入れ (Issue #961)

本書は、Pack 側の hosted acceptance と公開の境界を定める。目的は、公開 prerelease を作成する前に、候補 canary がサポート対象の Windows consumer で動くことを確認することである。実行可能な oracle は対となる L7 が定める。Linux の独立した acceptance 経路 (#928) は本書の対象外とする。

> **L6 contract marker**: `checkPackBuildInputBinding(sourceSha, packC1Sha, git) => BuildInputBindingResult` は固定した二つの committed tree から、対象 path、両 blob OID、一致結果を返す。失敗時は理由付きで build を拒否する。読み取りを注入し、checkout と公開物への書き込みは行わない。対応 oracle は `CANDIDATE-U-HPR-024` と `U-HPR-025`。`U-HPR-025` の関数検査は `dev/tests/pack-build-input-binding-red.test.ts` が担い、workflow による `distribution package` の前段での拒否と照合証跡の保存は L7 の同 oracle の結合検査が担う。

`git` は `sourceRepository` と `packRepository` を持ち、既存の `LocalGitObjectReader.listTree(repository, revision)` で対応する repository と固定 SHA の tree をそれぞれ読む。`BuildInputBindingResult` は `ok`、`sourceSha`、`packC1Sha` を返す。成功時は `count` と全選定 path の `paths` を返す。各行は `path`、`sourceOid`、`packC1Oid`、`matches` を示す。拒否時は `reason` を返し、blob 欠落や不一致の path は取得できた OID と `matches: false` を示す。

`admitHostedPrerelease(subject, evidence) => HostedPrereleaseDecision` は exact tag、Pack C1/C2 と source SHA に結び付く §5 の証跡を受け取る。必須結果がそろったときにだけ公開可とし、それ以外は最初に不成立となった項目を返す。公開自体は呼び出し側が行う。対応 oracle は `CANDIDATE-U-HPR-017`、`CANDIDATE-U-HPR-023` と `CANDIDATE-U-HPR-027`。

## 1. 識別情報と正本

workflow の正本は `product/parts/templates/github/common/pack-release-acceptance.yml` とする。`distribution sync-pack` は明示した Pack 専用の source-to-target mapping と allowlist entry を通じて、Pack repository の `.github/workflows/release-acceptance.yml` に配置する。mapping はコピーした bytes を追跡対象の source template blob に結び付ける。workflow を consumer artifact として配布してはならず、Pack 側のコピーを直接編集しない。 配布先 `.github/workflows/release-acceptance.yml` は `src/setup/distribution.ts` の `CLEAN_ALLOW_FILES` に登録し、対応する source template を明示的に解決する。

各 run は正確な canary tag と、その tag が指す Pack C2 commit に結び付ける。tag push は `v*-canary.*` のみを受け付ける。`workflow_dispatch` はその形式の tag ref 自体を target とし、同じ tag を checkout する。dispatch の branch、移動する branch、代替 tag、`latest` を使ってはならない。tag、解決した ref、Pack C2 SHA を記録し、一致しなければ build や provider 起動より前に失敗させる。PR event (`pull_request_target` を含む) は禁止する。

固定した Pack C2 と Pack C1 を既存の正規 Pack PR のレビュー記録と照合する。記録が指す承認済み exact C2、C2 の唯一の親である C1、両 commit 間の差分が `release/` 内に収まることを確認する。レビュー記録の欠落、未承認、別 C2、親や差分の不一致は build 前に拒否する。Pack C1 の `Source-Commit` trailer から正確な source repository の SHA を得る。acceptance より前に、source repository でその SHA に対する `harness-check` の成功を確認する。別 SHA の結果、pending、failed、skipped、未取得は証拠にならない。候補は Pack C2 から正確な source CLI を使って build する。候補の manifest、provenance、artifact digest、外部 consumer anchor は候補そのものの証拠であり、過去 release の正本となる公開記録の代用にはできない。

候補の `distribution package` より前に、#1897 の [runbook §4.1 の照合](../../../../../docs/reference/pack-release-runbook.md) を自動実行する。Pack C1 に有効な40桁の `Source-Commit` trailer が1件あることと、source checkout がその commit に固定されていることを確認する。その source commit の tracked tree から、同じ revision の `selectPackBuildInputs` で対象 path 一覧を生成する。各 path について、Pack C1 と固定 source commit にある blob OID を読み、存在と一致を確認する。記録には Pack C1 SHA、source SHA、対象件数、path ごとの両 OID と一致結果を残す。trailer 不正・source 未解決、一覧の取得失敗、blob 欠落、OID 不一致のいずれかで build 前に失敗させる。比較は commit 済みの blob に対して行い、作業木のファイルは比較に使わない。

### source trailer と checkout の事前照合 (U-HPR-024)

正規 Pack PR で承認された exact C2 とその唯一の親 C1 を先に確定し、レビュー済み Pack workflow に直接書いた step で照合する。照合 step が呼ぶ外部コマンドは Git plumbing に限定し、件数・形式・等値の判定は同じ step のシェルで行う。照合が成立するまで、source checkout のファイル、npm script、Node や source CLI の起動回数は 0 とする。Pack C1 と指定 source commit の取得には明示した fetch または必要な full history を使い、shallow checkout による未取得を成功扱いしない。

固定 C1 の commit object から Git の trailer 機能で `Source-Commit` の全レコードを key を含めて取得し、空値を含む件数を数える。0 件または複数件は拒否し、唯一の値も完全な 40 桁の小文字 hex SHA でなければ拒否する。空値を取り除いてから件数を判定しない。Git plumbing の例は `git diff-tree --no-patch --always --root '--format=format:%(trailers:key=Source-Commit,only,separator=%x00)' <C1>` である。source repository にその SHA の object が取得でき、`git cat-file -t <SHA>` が `commit` を返すことと、source checkout の `git rev-parse --verify HEAD` が同じ SHA であることを確認する。C1 / source の取得失敗、object 不在・型不一致、checkout HEAD 不一致、またはいずれかの確認が不確定な場合は fail-close とする。

拒否時は理由、対象 Pack C2・C1 と、取得できた source SHA または取得不能を run の証跡に残し、build、候補 artifact 作成、provider 起動、Release 作成を解除しない。両 event は同じ前段を通り、照合済み source SHA と Pack C1 / C2 だけを後続の共通 build 入口に渡す。この記載は既存の Pack PR 承認や C2 / C1 の認定を置き換えず、未実装の workflow を実行済みとしない。

### 共通 build 入口と照合証跡 (#1897)

canonical workflow の canary tag `push` と `workflow_dispatch` は、どちらも同じ `node <buildScript> --input <run-input.json>` (`<buildScript>` は `<sourceRoot>` 基準の `dev/scripts/hosted-pack-build.mjs` を解決したパス) を呼ぶ。sourceRoot は検証済み sourceSha の checkout、packRoot は指定 tag の検証済み Pack C2 checkout に固定する。呼び出し側は U-HPR-024 の C1/C2・Source-Commit・source checkout の照合を先に完了する。入力 JSON は信頼済み job が作り、`eventName` (`push` または `workflow_dispatch`)、`runId`、`runAttempt`、`tag`、`sourceSha`、`packC1Sha`、`packC2Sha`、`sourceRoot`、`packRoot`、`evidenceDir`、`outDir` を渡す。`runId` は run を識別する文字列、`runAttempt` は正の整数とする。evidenceDir は当該 run と attempt に隔離された directory とする。

同じ script は `runHostedPackBuild(input, ports)` を export し、CLI と注入可能な test の双方がその関数を呼ぶ。ports は、固定された両 repository の committed tree を読む `checkPackBuildInputBinding` 用 Git reader、当該 run/attempt の証跡を保存する `writeEvidence` と読み戻す `readEvidence`、および `runPackage` とする。関数は次の順序を守る。

1. 指定 sourceSha と packC1Sha を使い `checkPackBuildInputBinding` を呼ぶ。拒否、取得不能、選定不能、blob 欠落、不一致のいずれも理由付き失敗とし、package を呼ばない。
2. 成功した照合結果を当該 attempt の専用 directory 内の `<evidenceDir>/build-input-binding.json` に新規作成する。leaf が既に存在する場合は拒否し、上書き、既存証跡の再利用、前 attempt の保存先への fallback を行わない。JSON は `schema_version: "ut-tdd.hosted-build-input-binding/v1"`、`eventName`、`runId`、`runAttempt`、`tag`、`sourceSha`、`packC1Sha`、`packC2Sha`、`ok: true`、`count`、`paths` を持つ。`paths` の各行は `path`、`sourceOid`、`packC1Oid`、`matches: true` を持ち、選定された全 path を重複なく含む。
3. 同じ run/attempt の保存先から証跡を読み戻し、今回の input と照合結果に対して `schema_version`、`eventName`、`tag`、`runId`、`runAttempt`、`sourceSha`・`packC1Sha`・`packC2Sha`、件数、重複のない完全な path 集合、各行の両 OID と一致判定、全体判定が意味的に一致することを確認する。JSON の key 順は問わない。保存失敗、取得失敗、欠落、部分記録、別 subject や attempt、重複、不一致、今回新たに保存されたと確認できない既存証跡は拒否する。
4. 確認後に限り `runPackage` を一度呼ぶ。実装は packRoot を cwd とし、`node <sourceRoot>/src/cli.ts distribution package --tag <tag> --out <outDir> --json` を実行する。package の失敗も失敗として返す。

失敗時は package 前の拒否理由を呼び出し側へ返し、CLI は非ゼロで終了する。証跡の書き込み自体が失敗した場合も、書き込み先に依存せず stderr に理由を出す。Release の作成・変更はこの script の責務に含めず、後続の publication gate が所有する。実 template の job dependency は §5 の公開条件を維持し、build が拒否・失敗・skip された場合に publication を動かさない。これらの関数・CLI・workflow は設計対象であり、この契約の記載だけで実装済みや実 hosted run の成功を意味しない。

## 2. 過去の公開 release の採用

upgrade の基準は、候補と同じ `vMAJOR.MINOR.PATCH` release train に属する、より前の公開済み prerelease のうち最も新しいものとする。Pack の canonical な公開 release から決定的に選び、候補 tag と未公開または draft の release は除外する。採用する release は、正確な tag、canonical release URL、C1/C2 identity、公開 asset 5 点の digest、manifest、独立記録された外部 consumer anchor を結び付ける authoritative public record を持つこと。#2136 の契約に従い、setup より前に公開 asset 5 点の bytes を独立に download し、記録値と照合する。record の source comment URL は Pack Release body から流用せず、独立して選択する。公開 release と download した asset が record に一致しなければならない。該当 release がない場合や値が不一致の場合は fail closed とし、別の基準を黙って選んだり、候補の証拠で代用したりしない。

過去の公開 release を、サポート対象の実 consumer install/update surface を使って使い捨て Windows consumer に導入する。upgrade 前に active pointer と hook settings の raw bytes、旧 bundle 全ファイルの SHA-256、runtime identity、work-guard と agent-guard の完全な登録 entry を保存する。entry には `statusMessage` を含め、インストーラーが実際に書いた設定 bytes として取得する。両 guard の command、timeout、その他の field を含む entry 全体を証跡に結び付ける。実際に過去の公開 release が導入した registration を使い、配布済み旧 guard の状態を更新試験する。新規 consumer を upgrade と呼び替えてはならない。

## 3. workflow 境界と credential

canonical Pack repository のみで実行する。trigger は条件を満たす canary tag push と、同じ canary tag ref を target にした明示的な dispatch とする。workflow_dispatch は branch 上の workflow run にしてはならない。GitHub Environment `release-acceptance` は tag deployment pattern `v*-canary.*` を設定し、required reviewer は設定しない。dispatch の ref も同じ tag に限定する。dispatch の前提として workflow が Pack の default branch に存在しなければならない。GitHub は Environment の tag deployment rule と workflow dispatch の ref 選択を別々に定義しているため、両方を設定する: [deployment environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) および [workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)。

### Pack 側の tag 保護と開始時の照合

control と PO は本契約を merge した後、GitHub 側で次の設定を行う。両 tag ruleset は `active`、target は `tag`、対象は `refs/tags/v*-canary.*`、除外は 0 件とする。

| 設定 | 期待値 |
| --- | --- |
| 作成用 tag ruleset | `creation` を制限し、control/PO が承認した Pack maintainer のみを作成用の bypass actor に登録する。actor の種類、ID、mode を承認済みの集合に束縛する |
| 変更防止用 tag ruleset | `update` と `deletion` を制限し、bypass actor は 0 件とする。作成用 ruleset を迂回できても既存 tag は変更できない |
| Environment `release-acceptance` | 選択した tag のみを許可し、tag policy は `v*-canary.*` 1 件、branch policy と required reviewer は 0 件とする |

Environment の tag pattern と ruleset は GitHub 上の別設定である。開始 job は canonical Pack の ruleset と Environment / deployment policy を API で読み、上表の対象範囲、適用状態、rule、required reviewer と全ページの policy を検査する。build と provider job はこの検査の PASS に依存する。

設定証跡の取得元は canonical source repository `unison-ai-product/UT-TDD_AGENT-HARNESS` の `docs/reference/pack-release-acceptance-settings.json` に固定する。Pack C1 の唯一の有効な `Source-Commit` と、control/PO が Pack 候補から独立してレビュー・承認した source commit の完全 SHA が一致することを先に確認する。その SHA の tree で固定 path が指す正確な Git blob を取得する。revision は取得元の commit で確定し、JSON 内に自己参照 SHA は持たせない。

JSON は `schema_version: 1`、`pack_repository_id`、`rulesets.creation` と `rulesets.immutability` (各 `id`、`updated_at`、`bypass_actors[{actor_type,actor_id,bypass_mode}]`)、`environment` (`id`、`name`、`updated_at`、`policies[{id,name,type}]`) を必須とする。現行 API の repository、ruleset、Environment の ID と対応する更新時刻を照合し、actor と policy は型を検証したうえで重複を拒否し、順序に依存しない全件集合で比較する。actor が API で省略された場合は、現行 ID・更新時刻に束縛できる承認済み証跡の集合を使用し、省略を空集合と扱わない。policy の種別が一覧で省略された場合は個別 GET で確認する。それでも取得できない場合は、正確な policy ID と承認済みの種別を変更不能な identity に束縛できる場合に限り証跡を採用する。名前や Environment の更新時刻だけでは種別を確定できない。API 未取得、証跡の欠落・未承認・陳腐化、照合不一致、別 repository・revision・path への fallback はすべて拒否する。[Rulesets API](https://docs.github.com/en/rest/repos/rules#get-a-repository-ruleset) · [Environment API](https://docs.github.com/en/rest/deployments/environments#get-an-environment) · [Deployment policies API](https://docs.github.com/en/rest/deployments/branch-policies#list-deployment-branch-policies)

### job 権限と出力の取り扱い

開始 job は Environment と provider secret を持たず、Environment / deployment policy の取得に `actions: read`、ruleset の取得に暗黙の Metadata read を使う。public source の設定証跡は canonical source の exact commit と固定 path への匿名 GET で取得する。この job に管理 scope や管理用 credential を渡さない。[Rulesets API の権限](https://docs.github.com/en/rest/repos/rules#get-a-repository-ruleset) · [Environment API の権限](https://docs.github.com/en/rest/deployments/environments#get-an-environment) · [公開 source blob の取得](https://docs.github.com/en/rest/repos/contents#get-repository-content)

build と acceptance job は `contents: read` とする。全 acceptance 結果に依存する publication job のみ `contents: write` を持てる。必須結果がすべて完了し PASS になるまで公開を開始してはならない。他の write permission は付与しない。publication の `contents: write` token と audit の `actions: read` token は各 job 内の必要な API 利用に限定する。全 checkout は `persist-credentials: false` とし、依存 Action と reusable workflow はレビュー済みの完全な commit SHA で固定する。token をログ、証跡、artifact、子 job への出力に残さない。PR trigger は設定しない。

唯一の provider credential は `ANTHROPIC_API_KEY` とし、control/PO が `release-acceptance` Environment に登録する。これを参照できるのは個別の real-Claude provider step だけとする。build、publication、dispatch parsing、その他の step に公開しない。provider step 内で、CLI の stdout/stderr と生成証跡を公開前に捕捉し、実 credential の完全一致をメモリ内で走査する。検出時は内容を出す前に処理を止め、値を含まない sanitize 済み理由だけを出す。未検出時に限り、秘密を含まない boolean、件数、case metadata のみを出力する。実 credential の値・形式・prefix は出力、変換、保存しない。

同じ step で生成した非秘密の mask-probe sentinel を GitHub mask command に登録し、その sentinel をラベル `mask-probe` とともに出力する。sentinel は非秘密の run ID、attempt、OS から決定的に導出し、audit が同じ期待値を再計算する。acceptance 完了後の別の read-only audit は、対象の run/attempt と acceptance job に結び付いた完了済み log と in-memory scanner の PASS 結果を読み取る。audit は `actions: read` のみを持ち、secret を使わず、write permission を持たず、取得した log を再出力しない。audit はラベル付き probe が `***` に redact され、元の合成 sentinel が log に存在せず、scanner が PASS であることを確認する。job log 取得に必要な権限と masking の動作は GitHub の [log download API](https://docs.github.com/en/rest/actions/workflow-jobs#download-job-logs-for-a-workflow-run) と [masking documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#masking-a-value-in-a-log) に従う。publication はこの audit の PASS に依存する。controlled offline sentinel test は scanner の検査能力を確かめる単体証拠であり、実 hosted log の redaction を証明しない。実 hosted log の probe audit が別途必須である。

workflow run ごとの real Claude CLI process start は OS ごとに最大 4 回とする。各 start の直前に累積予算を確認・予約し、各 invocation に `--max-turns 2` を渡す。5 回目は process を作る前に遮断する。retry や再開で counter を reset しない。累積使用数を確定できない場合は fail closed とする。hosted workflow の初期対象 OS は Windows 1 種とし、Linux は #928 の独立した acceptance 範囲に残す。

### 公開前の 005B と公開後の E4 の起動予算

公開前の Windows run は、upgrade 済み consumer と fresh consumer でそれぞれ work-guard と agent-guard の実 host timeout を測定する。この 005B に 4 起動を割り当てる。公開完了後の E4 (`AT-CANARY-UPGRADE-005`、#2163) は、control が指定した公開済み exact tag と公開記録を照合し、当該 Release の asset を使って独立の run で実施する。両 run にそれぞれ上記の起動予約、OS ごと 4 起動、各起動 `--max-turns 2`、再試行を含む累積上限を適用する。

E4 の順序は旧版での開始、更新後に同じ session を `--resume` する cold、warm 1、warm 2 とする。各起動で Edit と Agent の許可・拒否を実際の tool 結果で確かめる。2 turns 以内に必要な判定がそろわなければ未達として、取得できた証跡を control に返す。計測と終了コードの判定は [L12 の版上げ受入](../../../test-design/harness/L12-acceptance/L12-consumer-runtime-upgrade-acceptance-test-design.md) に従う。[control 決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7332878535)

公開入力と consumer を照合した後、runner は `runAt005Phases` でこの 4 起動を指揮する。予約、host の起動、版上げを呼び出し、session の tool use と result、hook の観測、終了後の lock 検査から各回の結果を組み立てる。途中で判定できなくなった場合も、それまでの証跡と理由を返す。コマンド全体の合格には、L12 §6 が定める公開記録・asset・実行環境の照合と実 host の証跡も要る。

## 4. Windows acceptance 順序

正確な Pack C2 から候補 release asset 5 点を build する。各 asset と外部 `.consumer.sha256` anchor の SHA-256 を独立に計算する。consumer のどちらかに書き込む前に、完全な asset set、候補 manifest と provenance を解決済みの tag/C2、および独立記録値と照合する。埋め込み metadata だけでは外部 anchor の証明にならない。

採用済みの過去公開 canary を導入した既存 consumer で次の順に実施する。

1. consumer root を作り直さずに、サポート対象の update surface で候補を既存環境へ適用する。
2. 005B の前に、更新後の work-guard と agent-guard の完全な標準 registration entry が、候補インストーラーの正確な出力と一致し、旧 entry が一つも残っていないことを確認する。`statusMessage` を含む全 field と settings の raw bytes を検査する。005B 前に正規化、補完、置換して一致させてはならない。不一致なら試験を開始せず失敗する。条件を満たした実 registration に対して 005B を実行し、両 guard の host-observed timeout case が block し、子 process を終了し、残留 lock を残さないこと。更新前後の settings bytes と両 guard の全 entry を記録する。
3. 保存した旧 active pointer と hook settings の bytes を復元する。両方の復元 bytes と旧 bundle 全ファイルの SHA-256 が更新前と一致することを確認し、旧 runtime identity を確認し、status と setup smoke の成功を必須とする。

次に、別の空の Windows consumer root を作り、候補だけを導入し、setup smoke と両方の real-host 005B timeout case を実行する。fresh root が upgrade root と異なることを証明する。失敗、skip、timeout、証拠不足、予期しない書き込み、候補 bytes の不一致があれば run を失敗させ、公開を止める。

build 後、install/update 前、公開直前の最終 gate、および公開 staging directory で、候補 asset 5 点すべての SHA-256 と外部 anchor を独立に再確認する。bytes が変わった場合、その phase の PASS 証拠は無効となる。依存する acceptance を再計算・再実行するか、失敗させる。確認を通過した staging bytes そのものを公開する。

## 5. 公開と公開後の確認

公開を許可するのは、Pack C1 の `Source-Commit` が指す source SHA の `harness-check` が green であり、定義済み acceptance と read-only log audit がすべて完了して PASS、Windows upgrade/rollback/fresh-install 順序が成功し、asset 5 点と外部 anchor が一致し、provider 使用量が予算内の場合だけである。failure、skip、証拠欠落、timeout があれば prerelease を作成しない。

最終 gate は受入完了後、Release を作成または既存 Release を受理する直前に、canonical Pack の exact tag ref から到達する commit を API で解決し直す。受入時の Pack C2 と一致しない、tag がない、または取得不能なら公開・既存 Release の受理を止める。注釈付き tag は tag object と最終 commit を区別し、確定した commit SHA を照合する。

### Pack PR の merge 照合 (公開前の機械検査、Issue #2428)

> **L6 contract marker**: `evaluatePackMergeGate(facts) => PackMergeGateDecision` は、Pack PR の取得結果と tag の解決結果を受け取る純関数である。Pack PR が `main` へ merged であり、PR の head commit (承認済みの C2) が公開する tag の解決先と一致し、C2 が単独の親を持ち、かつ C2 が Pack `main` から到達できるときにだけ `ok: true` を返す。それ以外は最初に不成立となった理由を返す。入出力 (gh 呼び出し) は持たない。`checkPackMergeGate(input, runGh) => PackMergeGateDecision` は `src/github/gh-command.ts` の既存の gh 呼び出し規約で facts を読み、純関数へ渡す薄い adapter である。対応 oracle は `CANDIDATE-U-HPR-038`。

canary.15 は Pack PR #45 の head を指す tag で Release が公開され、その PR は公開の後に merge された。承認された Pack の内容が `main` に入っていることを、Release 作成前に機械で照合する段が無かったためである。本節はその段を定める。人手の操作は追加しない。

tag が指すべき commit は、既存の定めどおり承認済みの exact C2 (単独の親が C1) である。merge commit ではない。したがって本検査は tag と merge commit の一致を要求しない。

- 入力は Pack repository、Pack PR 番号、公開する tag とする。facts は PR の `state`、`baseRefName`、`headRefOid`、`mergeCommit.oid` (証跡用)、tag の最終 commit SHA (注釈付き tag は tag object を辿る)、C2 の親の数、C2 が Pack `main` の祖先 (または一致) かどうかとする。
- 次のいずれかで公開を止める (fail-close)。PR または tag の取得が失敗する、または facts が欠落する (`facts_unavailable`)。PR が merged でない (`pr_not_merged`)。PR の base が `main` でない (`base_not_main`)。PR の head SHA が不正である (`head_sha_invalid`)。tag が解決できない (`tag_unresolved`)。tag の指す commit が PR の head (C2) でない (`tag_not_pr_head`)。C2 の親が 1 つでない (`pr_head_not_single_parent`)。C2 が `main` から到達できない (`pr_head_not_on_main`)。例外は取得失敗と同じく拒否し、握りつぶして成功扱いにしない。
- 到達可否は merge 方式で決まる。merge commit 方式と fast-forward は PR の head を履歴に残すので C2 は `main` から到達でき、通る。squash と rebase は head を別 commit に書き換えるので C2 は `main` から到達できず、`pr_head_not_on_main` で拒否する。
- 成功時と失敗時のいずれも、PR 番号、merge commit SHA、head SHA (C2)、tag、tag の解決先 SHA を証跡として返す。公開を行う側はこの証跡を公開記録に残す。
- 配線: `distribution release-plan` が出力する手順の `gh release create` の直前に、本検査の呼び出し (`distribution pack-merge-gate`) を置く。prerelease の tag (`vX.Y.Z-<識別子>`) では `gh release create` に `--prerelease --latest=false` を付ける。安定版 (`v0.3.0`) と build metadata だけの版 (`v0.3.0+build.1`) には付けない。失敗時の終了コードは 1 とする。本検査は Release の作成や tag の書き込みを行わない。`gh release create` の直叩きまでは阻止しない。公開の入口への強制は後続の課題とする。
- 既存の「最終 gate」(受入時の Pack C2 との一致) と「Pack PR の exact C2 の承認」(C2 の唯一の親が C1) を置き換えず、両方と同時に成立させる追加の必須条件である。

対象 tag に Release が無い場合は、受け入れ済みの asset で prerelease を作成し、既存 release を置き換えたり書き換えたりしない。同じ tag の release がすでにある場合は immutable として扱う。tag、canonical release URL、asset 5 点すべての bytes と digest、manifest、外部 anchor が受け入れ済み候補と完全一致した場合だけ冪等 retry を認める。不一致があれば削除、上書き、二重公開を行わず失敗する。

作成する Release 本文に、既存の公開指示で対象 tag に結び付けられた source issue の comment URL を `publish-record: <canonical comment URL>` として記載する。公開後の照合済み digest は同じ公開記録に接合できる JSON として出力する。

公開後、public release と canonical Pack の exact tag ref を独立に取得し、asset 5 点の bytes/digest、manifest、anchor、tag、release URL を受け入れ済み候補と照合する。解決した tag の commit は公開記録に束縛した C2 と一致させる。後続 run が前版を採用する際にも同じ照合を繰り返す。取得不能や C2 不一致なら公開検証を失敗させ、その版を前版の正本として採用しない。独立検証済みの公開結果だけを、後続 run の過去 release authoritative record にできる。公開前の候補証拠を、自分自身の公開 provenance の確立に使ってはならない。この確認と記録形式は #2136 の post-publication collector 契約と整合させる。

## 6. 証跡と test の境界

完了した run の証跡は、workflow run と event、tag/ref/Pack C2、前後の tag 解決、ruleset・Environment 検査、正規 Pack PR の exact C2 の承認と Pack C1 の照合、Pack C1 と `Source-Commit`、その source SHA の `harness-check`、過去の公開 record と tag、候補 manifest/provenance、asset 5 点の名前と digest、外部 anchor、Windows consumer identity、upgrade/rollback/fresh の結果、両方の 005B 結果、provider start 数と invocation limit、公開結果、独立した公開後取得を結び付ける。credential や個人情報を記録しない。証拠の欠落または結び付きの欠如は FAIL とする。

### U-HPR-025 の関数と workflow の検証境界

関数の失敗結果 `ok: false` は、`reason` に失敗の種類を示す文字列リテラルを返す。`tree_unavailable` は committed tree の取得失敗、`selector_rejected` は対象選定の拒否、`blob_missing` は選定済み path の committed blob 欠落、`oid_mismatch` は両 blob OID の不一致とする。関数 Red は各失敗で対応する値を検証する。

workflow 結合検査は、上記の Pack C1 と source SHA に束縛した照合証跡を完了 run から読み戻す。対象件数、各 path の source と Pack C1 の blob OID、各 path の一致判定と全体判定を保存する。全件一致し、完全な証跡が保存された場合のみ `distribution package` に進む。照合の拒否または証跡の保存失敗では理由を記録し、`distribution package` の呼び出し前に build を停止する。

対となる L7 は、trigger/ref binding、source template の配布、permission と secret 範囲、provider 予算と安全な出力走査、実 hosted log audit、過去 record の正確な選択、asset と anchor の完全性、実 upgrade の前提、registration 全体の一致、rollback と fresh root の分離、公開 gate、同一 tag の immutability、公開後取得の negative case を定める。静的 test は保守対象 workflow source と mapping を検査し、orchestrator test は gate と副作用を観測する。controlled offline sentinel test は実 hosted log の証拠と区別する。

## 7. 公開受入の脅威モデル

守る資産は provider の secret、publication job の `contents: write` の `GITHUB_TOKEN`、audit job の `actions: read` の `GITHUB_TOKEN`、Pack の tag、workflow 正本と配布コピー、公開 Release と5 asset、公開記録、consumer の導入先と復元用の状態である。

タグを push できる人と dispatch を実行できる人は、候補の受入を起動する。PR 作者と fork は workflow を変更提案できる。依存 Action と hosted runner はビルド・受入・公開の処理を実行する。consumer は公開物を受け取る。信頼境界は source から Pack への配布、Pack の tag と実行 ref の解決、job 間の証跡と asset の受け渡し、secret を受け取る provider step、公開面と consumer の間に置く。

Pack repository の実効権限が write 以上の主体の集合を信頼された Pack maintainer の集合と一致させる。control/PO は個別付与、Team、Role、継承、App 等による実効権限とその変更を管理する。tag ruleset は tag の操作を制限する。既存 tag への Release 直接作成は、maintainer 本人の credential や別 workflow の明示的な `contents: write` でも可能である。既定 workflow 権限は明示された `permissions` の上限にならないため、直接公開への防御には数えない。

配布後は #2136 の consumer 導入前検査を適用する。control が Release 本文と独立に選んだ canonical source issue の comment URL を信頼できる経路から取得し、その記録との URL、公開 Release identity、exact tag、記録内 C2、5 点すべての asset 名と digest の組、独立取得した公開 bytes、外部 consumer anchor の照合が成立した場合にのみ setup に進める。公開 tag が実際に指す commit と記録の C2 の照合は §5 が担う。source repository に write 権限を持たない主体も issue comment を作成できるため、canonical source issue にコメントがあることだけでは承認を示せない。control による URL の選定元と、選定済み記録の完全性を信頼境界とし、その確認が成立しなければ導入を拒否する。

| 脅威 | 対策と観測する結果 | L7 oracle |
| --- | --- | --- |
| PR や fork の PR 起動で secret を使う | tag push と tag を対象とする dispatch に入口を限定する。PR event を追加した構成を静的検査で拒否する | `CANDIDATE-U-HPR-003` |
| 正規 Pack 以外から同じ workflow を起動する | Pack repository の完全一致を build や secret 使用より前に検査する | `CANDIDATE-U-HPR-031` |
| 別 job が provider secret を参照する | `release-acceptance` の実 provider step に参照を限定し、step 外の参照を拒否する | `CANDIDATE-U-HPR-006` |
| provider の出力、ログまたは証跡に secret が混入する | 出力と証跡を同じ step 内で走査し、許可した情報だけを出す。別の read-only audit が非秘密 probe のマスクを観測する | `CANDIDATE-U-HPR-027` |
| raw 証跡や意図しないファイルが artifact に含まれる | 5 asset と検査済み証跡の明示的な許可集合だけを upload 対象とし、他の入力を upload 前に拒否する | `CANDIDATE-U-HPR-029` |
| build 後から公開までに候補 bytes が変わる | install 前、公開の最終判定と staging で SHA-256 を再照合して、食い違う候補を公開しない | `CANDIDATE-U-HPR-016` |
| 公開後に asset が差し替わる | 公開 endpoint から独立取得した bytes の差を検知し、その版を後続 run の信頼根に採用しない | `CANDIDATE-U-HPR-020` |
| tag 入力と実行 ref、Pack C2 の一部が食い違う | dispatch event 自体の tag ref を含め、指定、解決した ref、checkout を exact 照合する | `CANDIDATE-U-HPR-002` |
| 公開記録の出所を別 comment にすり替える | 公開指示に束縛した comment URL を Release 本文へ渡し、collector が公開本文の URL と照合する | `CANDIDATE-U-HPR-023` |
| 配布経路で workflow コピーが正本からずれる | `sync-pack` の allowlist と Pack C1 の workflow blob を追跡済み source template と照合し、配布差分を検知する | `U-HPR-021` |
| 承認済み maintainer 以外が、変更した workflow を canary tag で起動する | workflow の外で GitHub の tag 作成制限と作成後の変更禁止を適用する。開始時に ruleset と Environment を照合する | `CANDIDATE-U-HPR-032` |
| 未承認の C2 または別 C1 に結び付いた C2 を候補にする | 正規 Pack PR の exact C2 の承認、実際の親 C1 と差分範囲を検査する | `CANDIDATE-U-HPR-035` |
| 受入後に tag の指す C2 が変わる | 公開直前に canonical Pack の tag を解決し直し、受入時の C2 と異なる場合は公開しない | `CANDIDATE-U-HPR-033` |
| 公開後に tag が別 commit を指す | 公開後と次回の前版選択時に実 tag の commit を公開記録の C2 と照合する | `CANDIDATE-U-HPR-034` |
| checkout に残った credential や依存 Action を経由して publication / audit の token が漏れる | checkout の認証情報を永続化せず、依存 Action の SHA、job ごとの最小 permissions と token の出力境界を検査する | `CANDIDATE-U-HPR-036` |
| Pack writer が workflow 外で公開し、対応する公開記録が無い Release を consumer に導入させる | writer を承認済み maintainer に限定する。配布後は独立に選定した source の記録を照合し、不成立なら setup を開始しない | `CANDIDATE-U-HPR-037`。collector の補助検証は #2136 `U-ST-PACKCANARY-015` |
| 依存 Action や reusable workflow が移動する ref を読む | 外部の `uses:` をレビュー済みの完全な commit SHA に固定し、未固定や指定 SHA の不一致を拒否する | `CANDIDATE-U-HPR-028` |
| build や acceptance が公開権限を持つ | `contents: write` を publication job のみに与え、それ以外の書き込み権限を拒否する | `CANDIDATE-U-HPR-004` |
| Environment が対象外の ref を受け入れる | `release-acceptance` の tag rule と dispatch が対象とする tag ref を検査する | `CANDIDATE-U-HPR-005` |
| 受入結果が欠けたまま公開する | 失敗・skip・時間切れ・欠落があれば publication job を開始しない | `CANDIDATE-U-HPR-017` |
| provider 起動数や turn が上限を超える | 1 OS 最大4起動、各 `--max-turns 2` を起動前に検査し、予約できない場合は止める | `CANDIDATE-U-HPR-007` |
| retry で起動数を初期化する | 同じ run の累積使用数を照合し、上限を証明できない場合は追加起動を拒否する | `CANDIDATE-U-HPR-019` |
| consumer の install、update または rollback が作業領域外へ書き込む | 実パスで一時作業領域内の使い捨て root を確認し、fresh と upgrade の保存・復元先もその範囲に束縛する | `CANDIDATE-U-HPR-030` |

悪意のある Pack maintainer による tag の初回作成・workflow 外の直接公開と、設定を変えられる管理者による特権操作は残余リスクとして受け入れる。実行 workflow 自身の照合でその workflow の安全を証明できない。PO の即時公開要件により required reviewer は設けず、control/PO による maintainer の権限管理と GitHub 側の ruleset を運用の前提とする。Team や Role を actor に使う場合、その所属の変更は ruleset の更新時刻だけでは観測できないため、control/PO が actor 集合とともに管理する。run をまたいだ provider 使用量の合算上限も未対応とする。1 run の上限を保ち、新しい tag の作成を承認済み maintainer に、既存 tag の再実行を dispatch 権限者に限定する。残余リスクには GitHub の管理基盤や runner 自体の侵害、レビュー済み Action の内部と依存先の動作も含む。これらの侵害を検知する oracle は未対応で、同じ基盤上の workflow は管理基盤を独立に検証できない。管理者権限と利用する Action のレビューを信頼の前提に置き、job 権限を限定し、独立の公開照合で後続 run への波及を抑える。secret の値に一致しない変形や外部持ち出しを log probe で検知する oracle も未対応である。raw 出力を公開対象に入れず、実 provider の step を分離することで露出範囲を絞る。実運用開始時はこれらの前提を control が受け入れる。権限や Environment の範囲を広げる必要が生じた場合は control に判断を戻す。
