---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/hosted-pack-release-acceptance.md
issue: 961
---

# Pack canary prerelease の hosted acceptance テスト設計

本書は `dev/docs/design/harness/L6-function-design/hosted-pack-release-acceptance.md` の L7 oracle を定める。workflow の正本は source の `product/parts/templates/github/common/pack-release-acceptance.yml`、Pack への配置先は `.github/workflows/release-acceptance.yml` とする。`distribution sync-pack` の明示的な source-to-target mapping と Pack 配布の `CLEAN_ALLOW_FILES` に登録し、コピー bytes を追跡済み source template blob に束縛する。consumer artifact には含めない。Pack 側を直接編集しない。

対象は Windows の hosted acceptance とする。Linux の独立した #928 acceptance は本書の対象外である。各負系は、他の入力が正しい状態から契約軸を 1 つだけ変える。拒否時は公開 Release に変更がないことを確認する。必要な証跡が欠ける場合は PASS と推定せず FAIL とする。

## workflow と信頼境界

- 起動は `v*-canary.*` に一致する tag push と `workflow_dispatch` のみとする。dispatch は canary tag を必須入力とし、その tag の ref と commit を解決して checkout する。dispatch branch、移動する branch、別 tag、`latest` への代替を認めない。`pull_request` と `pull_request_target` は trigger に含めない。
- build と acceptance job は `contents: read`。publication は全 acceptance 結果に依存し `contents: write`、log audit は `actions: read` のみ。checkout は `persist-credentials: false` を明示し、Action と reusable workflow はレビュー済みの完全な SHA に固定する。publication と audit の `GITHUB_TOKEN` を各 job の必要な API 利用に限定する。
- workflow は canonical Pack repo だけで実行する。GitHub Environment `release-acceptance` の deployment tag rule は `v*-canary.*`、required reviewer は 0 人とし、dispatch は同じ許可済み tag ref に制限する。dispatch 用 workflow は Pack default branch に存在すること。唯一の secret は `ANTHROPIC_API_KEY` とし、control/PO が登録する。参照箇所は実 Claude provider を起動する単一 step に限り、PR CI と fork から利用できないこと。値・形式・prefix を表示、変換、記録せず、ログ mask を確認する。
- 開始 job は `actions: read` と暗黙の `metadata: read` だけで、Environment、secret、write、Administration 権限を持たない。canonical Pack の active な作成用・変更防止用 tag ruleset と Environment を API から取得し、対象 tag の作成を承認済み maintainer に限定し、既存 tag の update/delete を禁止する。Environment は tag-only policy、required reviewer 0 件とする。
- 独立証跡は canonical source repository `unison-ai-product/UT-TDD_AGENT-HARNESS` の、レビュー済み Pack C1 の `Source-Commit` が指す完全な source SHA にある `docs/reference/pack-release-acceptance-settings.json` の追跡済み blob を匿名で取得する。`schema_version` は `1`。`pack_repository_id`、`rulesets.creation` と `rulesets.immutability` の各 `id`、`updated_at`、`bypass_actors`（各 `actor_type`、`actor_id`、`bypass_mode`）、`environment` の `id`、`name`、`updated_at` と `policies`（各 `id`、`name`、`type`）を照合する。省略された API フィールドは空集合として扱わない。deployment policy の `type` が省略された場合は、detail GET で取得するか、受入済みの同一 policy から変更がないことを確認して証跡に束縛する。Environment の `updated_at` だけで policy の変更有無は判定せず、照合できなければ拒否する。
- Pack writer は信頼済み maintainer の集合に限定する。既存 tag に workflow 外で Release が作られる場合も、consumer は独立指定の canonical source の公開記録コメントと照合してから導入する。
- secret を使う実 provider step は provider process の stdout/stderr と生成 evidence を内部で捕捉する。環境から読んだ secret の完全な値をメモリ内でのみ照合し、許可済み項目だけを redaction 後に出力する。照合で secret の露出を検出した場合は値を出さず、固定 `secret-leak-detected` error と失敗 boolean だけを返す。GitHub mask の実動確認には、secret ではない一時 probe を生成・登録し、固定 label 付きでだけ出力する。acceptance 完了後の read-only audit job は実 secret を受け取らず、完了済み acceptance job log に `mask-probe: ***` があり、生 probe 文字列が無く、provider scanner の PASS があることを確認する。audit が PASS しない限り publication job は起動しない。offline synthetic-input 検査は redaction/scanner の論理を確かめるだけで、実 hosted step のログ確認とは別の証拠とする。
- provider 上限は workflow run あたり OS ごとに実 Claude CLI 起動 4 回。各起動で `--max-turns 2` を指定する。起動直前に回数を検査・予約し、5 回目は process 起動前に fail-close する。retry で counter を初期化しない。
- 公開前の 005B は upgrade と fresh で各 2 起動を使う。公開後の E4 は公開済み exact tag と正本を固定した別 run で、旧版開始、更新後の同一 session の cold、warm 1、warm 2 に 4 起動を使う。既存の起動上限と retry の oracle (`CANDIDATE-U-HPR-007`、`CANDIDATE-U-HPR-019`) は run ごとの起動を計数する。E4 自体の合否と実測証跡は [L12 の AT-CANARY-UPGRADE-005](../L12-acceptance/L12-consumer-runtime-upgrade-acceptance-test-design.md) が担当する。
- `dev/tests/at-canary-upgrade-005.test.ts` は公開入力の照合後から始め、4 回の予約・起動・終了と、その間の版上げを記録する。各回の 4 判定を実行ごとの tool ID、結果、hook 時間、lock 観測と照合する。別 ID の結果、hook の終了時刻の欠落、lock 検査の欠落をそれぞれ単独で与えると未達になり、再試行で 5 回目の host を起動しない。fixture はこの回帰検査に使い、公開後の E4 実測は #2163 で追跡する。
- 前版は candidate と同じ `vMAJOR.MINOR.PATCH` train の公開済み prerelease から、candidate tag より前の最も新しいものを決定的に選ぶ。draft/unpublished release を除外する。canonical public record は tag、canonical Release URL、C1/C2 identity、公開済み 5 asset digest、manifest、独立記録した外部 consumer anchor を束縛し、取得した asset も一致させる。前版がない、または不一致なら他候補へ fallback せず fail-close する。
- 候補は tag が指す exact Pack C2 から、対応する Pack C1 の `Source-Commit` が指す source CLI で build する。build 前に正規 Pack PR における exact C2 のレビュー承認、C1 が C2 の単独の親であること、差分が `release/` 内であることを確認する。前版として使う public canary record は別の信頼根である。candidate manifest、5 artifact の digest、consumer anchor、build provenance は candidate evidence であり、将来の public record として前倒し利用しない。
- Windows の実 consumer surface で acceptance する。前版の公開 canary から導入済み consumer を用意し、実配布された旧 guard registration を使って in-place update する。upgrade 後に 005B を実行し、保存した前版 pointer と settings の bytes を復元し、前版 bundle 全ファイルの SHA-256 と復元後の実行を照合して rollback を検証する。その後、upgrade 用とは別の空 consumer に candidate を fresh install し、そこで 005B を実行する。公開前と公開後に 5 artifact の SHA-256 と外部 consumer anchor を照合する。
- 5 candidate artifact と外部 anchor は build 後、install/update 前、最終 pre-publication gate、staged publication directory で毎回独立再照合する。途中で bytes が変わった場合、その phase の PASS を無効化し、依存する acceptance を再実行するか fail する。公開するのは照合済み staged bytes のみ。
- prerelease は、Pack C1 の `Source-Commit` が指す source SHA の `harness-check` が success で、全 acceptance check が完了し PASS、5 artifact と外部 anchor が一致し、provider 回数が上限内の場合に限り作成する。FAIL、skip、証跡欠落、timeout があれば workflow を失敗させ、Release を作成しない。同じ tag の Release が既にある場合は immutable とし、取得した artifact bytes が accepted bytes と完全一致する場合だけ確認成功とする。上書き・置換は禁止する。再実行は既存 Release の一致を検証できるが、不一致なら変更せず fail-close する。受入完了後、Release 作成または既存 Release の受理の直前に、canonical Pack で tag を再解決し、その commit を受入済み C2 と比較する。公開後は public Release と tag を独立取得し、accepted candidate の bytes/digest、manifest、anchor、tag、URL と、公開記録が指す C2 を比較する。次回の前版 record にできるのはこの検証済み結果だけであり、#2136 の collector 契約と一致すること。

## oracle

`U-HPR-025` は #1897 の committed build-input 照合を担当する。登録済みの関数 Red `dev/tests/pack-build-input-binding-red.test.ts` は固定 source commit の `selectPackBuildInputs` による選定、双方の committed blob OID の照合、拒否理由と一致時の両 SHA・件数・path ごとの両 OID と判定を検証する。同 oracle の workflow 結合検査は、正本 `product/parts/templates/github/common/pack-release-acceptance.yml` の `v*-canary.*` tag push と `workflow_dispatch` が通る build 経路を対象にし、下表の package 呼び出しと run 証跡を観測する。結合 Red を `dev/tests/hosted-pack-build-input-admission-red.test.ts` に登録した。正本 template と共通 script が入るまでは欠落を Red として示し、実入口を必要とする正負例は未実行とする。`U-HPR-021` の Red は `dev/tests/hosted-pack-workflow-mapping-red.test.ts` と `dev/tests/pack-consumer-runtime-release.test.ts` に置く。前者は隔離 Git fixture の committed source blob と Pack C1 の別 fixture を使い、mapping、allowlist、copy bytes の結合と、既存 `auditPackPublication` が一致時に `attested`、不一致時に `commit_entries_mismatch` を返すことを検査する。実 source 側の非空 template の存在も別に要求する。後者は canary と stable の各 case で、合成 fixture から実 producer が作る tar と runtime のファイル一覧、および実 installer が導入した consumer を調べる。Pack の配置先と元の template の両パスが consumer に含まれないことを検査する。両 fixture は実 repository の正本 source bytes や正式 Pack C1 の証明ではなく、その照合は実配布時に必要である。workflow と mapping の Green は未実装。残る 35 件は候補とする。

| oracle ID | 1 軸の変異 / Given・When | 期待する観測結果 |
| --- | --- | --- |
| `CANDIDATE-U-HPR-001` | `v*-canary.*` に一致しない tag push から起動する。別例では tag 入力なし、または形式不正の dispatch を行う | build/provider 起動前に拒否。candidate artifact、Release、public write は 0。拒否 event/ref と provider 起動数 0 を記録する |
| `CANDIDATE-U-HPR-002` | dispatch の tag 入力と解決した tag/ref を食い違わせる。別例では正規 tag を入力して branch ref で dispatch する、または checkout commit を tag commit と異ならせる | build 前に exact-ref binding 失敗。要求 tag、解決 ref、commit を証跡に残す。別 ref への fallback、provider 起動、公開を行わない |
| `CANDIDATE-U-HPR-003` | workflow trigger に `pull_request` または `pull_request_target` を 1 つ追加する | 静的契約検査が禁止 event を示して失敗。secret/Environment 参照と公開 job に到達しない |
| `CANDIDATE-U-HPR-004` | build または acceptance に `contents: write` を付ける。または publication 以外の job に write 権限を付ける | 静的権限検査が job/scope を示して失敗する。build と acceptance は read-only、公開だけが write で全 acceptance に依存すること |
| `CANDIDATE-U-HPR-005` | Environment を削除・改名する、対象外の tag や branch を deployment rule に追加する、または required reviewer を設定する | provider 起動前に Environment 契約検査が失敗する。正しい Environment 名、tag/dispatch deployment 規則、required reviewer 0 人を確認する |
| `CANDIDATE-U-HPR-006` | `ANTHROPIC_API_KEY` を provider step 以外から参照する。または build/publication/PR CI に利用可能にする | secret scope 検査が参照 step/job を示して失敗し、provider 起動数 0。検査出力に secret value を含めない |
| `CANDIDATE-U-HPR-007` | provider 上限を 5 にする、Claude 起動から `--max-turns 2` を除く、または事前 counter check を迂回する (各実行で 1 軸) | 静的検査が budget/argument/guard の変異を検出する。実行時の超過要求は process 起動前に拒否し、OS ごとの起動数は 4 以下 |
| `CANDIDATE-U-HPR-008` | source repository における exact source SHA の `harness-check` を失敗・pending にする、または別 SHA の check を使う (各実行で 1 軸) | 公開前に fail-close。証跡は check run URL と結論を Pack C1 の `Source-Commit` が指す source SHA に束縛し、別 SHA の green を受け入れない |
| `CANDIDATE-U-HPR-009` | candidate から tag 名付き 5 asset の 1 つを欠落、余分な asset を追加、他 tag の asset を混在、または 1 byte 改変する (各実行で 1 軸) | exact asset set/digest 検査が失敗し、公開しない。5 asset 全てで candidate manifest と独立 SHA-256 readback が一致すること |
| `CANDIDATE-U-HPR-010` | candidate files と内部 metadata を保ち、外部 `.consumer.sha256` anchor だけ変更する | install/update 前に独立 anchor 照合で失敗。consumer root write と provider 起動は 0。内部の自己申告値を外部 anchor の代わりにしない |
| `CANDIDATE-U-HPR-011` | candidate manifest/digest/provenance を前版 public record の代わりに使う。または別 tag/release の public record を前版に指定する | 前版 admission が失敗する。前版の canonical public record、tag/release URL、公開済み 5 asset digest、外部 anchor を独立に束縛し、candidate evidence を流用しない |
| `CANDIDATE-U-HPR-012` | fresh consumer、または前版 public canary から導入されていない consumer を upgrade 元にする | update 前提検査が失敗する。candidate install 前に前版 public tag、launcher/runtime identity、実 `.claude/settings.json` の work-guard と agent-guard の registration entry 全体を保存する。各旧 entry は実配布前版の標準 entry と deep equality で一致し、`matcher`、`type`、`command`、`args`、`timeout`、failure policy、`statusMessage` を含む全 field を保持する。合成・正規化した値や field 抜粋は old-install evidence として認めない |
| `CANDIDATE-U-HPR-013` | candidate update 後に 005B を省略、guard の real-host timeout を省略、更新済み registration のいずれかを改変、または失敗結果を渡す (各実行で 1 軸) | upgrade acceptance が失敗する。005B 前に work-guard と agent-guard の各 registration が現在の標準 entry 全体と deep equality で一致し、各 guard に current entry が 1 件だけあり旧 entry が共存しないことを確認する。比較は全 field (特に `statusMessage`) を含む。両 guard の host-observed forced timeout、block verdict、子 process 終了、lock 非残留を要求し、後続 rollback/fresh の PASS で失敗を隠せない |
| `CANDIDATE-U-HPR-014` | upgrade 後の rollback 前に保存済み pointer または settings の 1 byte を変更する。または両方の byte sequence を復元せず成功扱いにする | rollback が exact-byte 比較に失敗する。upgrade 前/rollback 後の SHA-256 と byte equality、復元 runtime identity、成功した status/setup-smoke を記録し、公開を止める |
| `CANDIDATE-U-HPR-015` | fresh install に upgrade 済み consumer を再利用する。または fresh consumer の 005B を省略する | fresh acceptance が失敗する。upgrade root と異なる空 consumer root、candidate のみの install、成功した setup smoke、両 guard の real-host timeout を要求する |
| `CANDIDATE-U-HPR-016` | build 後/install 前、install 後/final digest gate 前、または publish staging 中に candidate artifact を 1 byte 改変する (各実行で 1 軸) | その phase の独立 SHA-256 検査が artifact と phase を示して失敗する。古い PASS を後続 gate で再利用せず、Release を作成しない |
| `CANDIDATE-U-HPR-017` | 必須結果のどれか 1 つを fail、skip、timeout にする、または証跡を欠落させる | 全条件がそろうまで publication job を起動しない。workflow は失敗し、対象 tag の新 prerelease がないことを public Release lookup で確認する。aggregate boolean や job success だけで全 PASS とみなさない |
| `CANDIDATE-U-HPR-018` | 公開後、同 tag で再実行する。正例は public bytes が一致する場合、負例は既存 asset byte/digest を 1 つ変える場合 | 正例は既存 immutable Release の tag、URL、5 asset bytes/digests、manifest、anchor を検証し、置換せず成功する。負例は fail-close し、既存 Release を上書き/削除せず、二重公開しない |
| `CANDIDATE-U-HPR-019` | crash 後の 2 回目の workflow attempt で provider counter を reset または欠落させる | acceptance attempt 累積回数が 4 以下と証明できない場合は budget admission 失敗。retry で上限をリセットできない。各起動に `--max-turns 2` を記録し、secret を含む出力を残さない |
| `CANDIDATE-U-HPR-020` | 公開後 retrieval を省略する、別 tag/release を取得する、または candidate evidence は保ったまま公開 asset を 1 byte 変更する | public verification が失敗する。同じ tag の 5 asset を独立取得し、accepted candidate の bytes/digests、manifest、外部 anchor、tag、Release URL と照合する。この検証済み public record だけを次回の前版にする |
| `U-HPR-021` | `sync-pack` の mapping/allowlist から source template を外す、target path を `.github/workflows/release-acceptance.yml` 以外にする、または Pack copy bytes を template blob と異ならせる (各実行で 1 軸) | mapping 検査または Pack C1 の committed blob と source template の照合が失敗し、誤った配布コピーを正式候補にしない。正例は source template blob と Pack destination bytes が一致し、consumer artifact には workflow が入らない |
| `CANDIDATE-U-HPR-022` | 同一 release train に eligible な先行 public prerelease が複数あるとき、最も新しい先行版でない record を選ぶ。または draft/unpublished release を選ぶ | prior-record selection が失敗する。candidate tag を除く同一 train の最も新しい公開 prerelease を決定的に選び、record と取得済み asset が全て一致すること。別 candidate evidence への fallback は拒否する |
| `CANDIDATE-U-HPR-023` | 既存の公開指示で指定された comment URL を欠くか、別の comment URL を Release 本文に入れようとする | gate は prerelease 作成前に拒否する。正例では本文の `publish-record:` URL を対象 tag に束縛し、公開後の配布物を独立取得した digest の JSON が同じ公開記録を指すことを確認する |
| `CANDIDATE-U-HPR-024` | Pack C1 の `Source-Commit` が欠落・複数・形式不正、指定 commit 未取得、または source checkout が別 SHA。各試行で1条件だけ変える | build 前に拒否する。候補 artifact・provider 起動・Release 作成は0。証跡は拒否された Pack C1 と取得できた source SHA を示す |
| `U-HPR-025` | committed tree 取得失敗、`selectPackBuildInputs` による拒否、Pack C1 の blob 欠落、または対象 blob の OID が1件不一致。OID 不一致の例では作業木のファイルを正しい bytes にそろえる。workflow 結合では build-input 照合の拒否、証跡の欠落または保存失敗も与える | committed blob のみを読む。関数は各失敗に対応する `tree_unavailable`、`selector_rejected`、`blob_missing`、`oid_mismatch` を返す。結合検査の負例では理由付き FAIL となり、`distribution package` の呼び出しと Release 作成は 0 件。正例では全件一致し、両 SHA・対象件数・各 path の両 OID と一致判定・全体判定を当該 run の証跡に保存した後にのみ `distribution package` を呼び出す |
| `CANDIDATE-U-HPR-026` | 正しい upgrade fixture で agent-guard の更新後 entry は current command と timeout を持つが、`statusMessage` だけを前版の値に戻す | 005B 前の full-entry deep equality 検査が失敗し、旧 `statusMessage` の entry を current registration と誤認しない。更新後に旧 entry が残った状態で 005B や公開へ進まない |
| `CANDIDATE-U-HPR-027` | offline scanner に既知の synthetic secret input を渡す。別の実 hosted run では非 secret probe を GitHub mask 登録後に labelled で出力する | offline synthetic-input case は完全一致の secret 露出を検出し、出力値を含めず固定 leak error と失敗 boolean のみ返す。実 hosted run では provider step が real secret を使う provider の stdout/stderr/evidence を捕捉・走査してから allowlisted/redacted evidence と scanner PASS だけを出す。別の非 secret mask probe は acceptance log に `mask-probe: ***` として現れる。read-only audit job は acceptance job の完了 log を読み、labelled redaction、raw probe 不在、scanner PASS を確認し、不足時は publication を止める。offline 結果だけで hosted mask 成功を主張しない |
| `CANDIDATE-U-HPR-028` | 依存 Action または外部 reusable workflow の参照を tag、branch、短い SHA、またはレビュー済みと異なる完全 SHA にする | build より前に静的検査で拒否する。各参照が指定の完全な commit SHA である正例は通過する |
| `CANDIDATE-U-HPR-029` | 許可する5 asset と検査済み証跡に加えて、raw provider 出力、未検査の証跡、または一時作業領域の別ファイルを upload 対象に含める | いずれも upload 前に拒否する。正例では明示した asset と証跡だけを渡し、記録は件数と判定に限る |
| `CANDIDATE-U-HPR-030` | 既存の検証済み root を使わず、解決後の install、update、rollback の対象を使い捨て作業領域外に向ける | 対象操作を開始せず、許可範囲外の書き込みが0件であることを確認する |
| `CANDIDATE-U-HPR-031` | canonical Pack 以外の repository が正規形式の tag と同じ workflow を使う | build、Environment の使用、provider 起動、公開はいずれも0件となる |
| `CANDIDATE-U-HPR-032` | 開始時の canonical Pack API fixture で、ruleset を disabled / evaluate にする、tag pattern に除外を入れる、creation を外す、update/delete のいずれかを外す、未承認の作成 actor または変更防止用 bypass を足す、Environment に branch または別 tag policy を足す。別例では取得不能、必須フィールドの欠落、誤った schema version、古いまたは偽造した blob、別 repo・移動する ref・別 path、Pack repo ID / ruleset ID / Environment ID / 更新時刻 / policy identity の不一致、API の actor 欄または policy `type` が省略され、固定証跡との対応付けに必要な情報も欠ける | 開始 job が reviewed `Source-Commit` の完全な SHA と固定 path で canonical source の blob を匿名取得し、上記 schema と API を照合する。正例は承認済み maintainer の exact actor 集合、変更防止用 bypass 0 件、同じ tag 対象の Environment が一致する。省略フィールドを空とみなした比較や、Environment 更新時刻だけでの policy `type` の補完を拒否し、必要な事実が確認できなければ build、provider 起動、公開は 0 件 |
| `CANDIDATE-U-HPR-033` | 受入結果を PASS のままにし、公開直前に canonical Pack の exact tag の解決結果だけを別 commit、未取得または欠落にする | Release 作成と既存 Release の受理が 0 件。開始時と公開直前の各 ref 解決を観測し、注釈付き tag の場合も最終 commit SHA が受入済み C2 と一致することを正例で確認する |
| `CANDIDATE-U-HPR-034` | 正しい公開 Release、全 asset と公開記録を保ち、独立取得した canonical Pack tag の参照先だけを別 C2 または未取得にする | 公開後の検証に失敗し、後続 run がその版を前版として採用しない。正例では実 tag の最終 commit SHA と公開記録の C2 が一致し、後続 run でも再解決する。Release の `target_commitish` は ref の証跡に使わない |
| `CANDIDATE-U-HPR-035` | 正規 Pack PR の承認が欠落または別の C2 を指す。別例では C2 の親が C1 と違う、複数の親を持つ、または差分に `release/` 外の path がある | C2/C1 の審査済み対応を成立させず、build、provider 起動、公開は 0 件。正例は同じ C2 の承認、単独の親 C1、許可範囲の差分を証跡に残す |
| `CANDIDATE-U-HPR-036` | checkout の `persist-credentials: false` を削除する、依存 Action の SHA を変える、audit に `contents: write` を足す、publication/audit token の参照を不要な step・ログ・job 出力・artifact に追加する。別例では開始 job に `actions: read` 以外の明示権限、Environment、secret、write / Administration 権限のある credential を加える、または canonical source の reviewed `Source-Commit` SHA と固定 path の匿名 blob 取得を変更する (各実行で 1 軸) | 静的検査が変更された job/step/権限を示して失敗。正例は明示した checkout 設定、固定 SHA、開始 job の `actions: read` と暗黙の `metadata: read`、無認証の source blob 取得、publication `contents: write`・audit `actions: read` の境界と、token を必要な API step だけで使うことを確認する |
| `CANDIDATE-U-HPR-037` | 既存 tag に workflow 外で作成された Release があり、独立指定された canonical source の公開記録コメントが欠落する、Release 本文の URL がそのコメントと異なる、または Release・tag・C2・5 asset digest・外部 consumer anchor のいずれかが欠落または不一致となる | 記録・公開 bytes・anchor がそろう正例では照合完了後に setup が始まる。各負例では公開済み Release を残したまま、consumer が #2136 の導入前契約に従って拒否することを HPR-037 で観測する。setup の実行と consumer root への書き込みは 0 件。既存の `U-ST-PACKCANARY-015` は collector の照合を offline fixture で検証する補助 oracle とする。C2 は信頼済み記録と照合し、tag の参照先の独立解決は HPR-034 で検証する |
| `CANDIDATE-U-HPR-038` | Pack PR の merge 照合 (#2428)。tag が指すべきは承認済みの C2 (PR の head、単独の親 C1) であり merge commit ではない。正例は PR が merged、base が `main`、tag の解決先が PR の head (C2)、C2 の親が 1 つ、C2 が `main` から到達できる (merge commit 方式または fast-forward)。負例は 1 軸ずつ変える。PR が open または closed。squash または rebase で merge され C2 が `main` から到達できない (`pr_head_not_on_main`)。tag が別 commit を指す (`tag_not_pr_head`)。tag が解決できない。C2 の親が 0 または 2 以上。PR の base が `main` でない。head SHA が不正。注釈付き tag の最終 commit が C2 と異なる。別例では gh の取得失敗、不正な JSON、例外、PR 番号の不正 | 純関数は正例のみ `ok: true` と PR 番号・merge SHA・head SHA・tag・tag 解決先を返し、各負例は理由付きで `ok: false` を返す。取得失敗と例外は fail-close。複数の負例を同時に与えたときも最初の不成立理由を決まった順序で返す。既存の C2 単独親 (C1) 検査と本検査は同時に成立が必要。`distribution release-plan` の手順は `gh release create` より前に `distribution pack-merge-gate` を含み、prerelease の tag (`vX.Y.Z-<識別子>`) では `gh release create` に `--prerelease --latest=false` を付け、安定版 (`v0.3.0`) と build metadata だけの版 (`v0.3.0+build.1`) には付けず、gate 失敗時の終了コードは 1。Release 作成と tag 書き込みの gh 呼び出しは 0 件。`gh release create` の直叩きは阻止対象外 |

### Pack C1 の Source-Commit と source checkout の照合（024）

タグ push と同じ canary tag に対する dispatch の両方で、レビュー済み Pack workflow の照合 step を検査する。隔離した Pack と source に実 commit を用意し、承認済み C2、その単独の親 C1、source commit S をテスト側で先に固定する。照合前の source checkout に実行されたら記録を残す npm script とファイルを置く。どちらも起動されず、実際の照合 step が Git の読取りだけで判定することを確認する。テスト専用の trailer parser や代替 workflow の結果で実 step を代用しない。

各負例は正例から 1 条件だけを変える。「拒否」は照合 step の失敗、build job を解放した回数 0、候補 artifact・provider 起動・Release 作成の各 0 を表す。判定は step の実 exit と、後続 job の依存・成功条件から検査する。証跡は照合対象の C1 と取得できた source SHA を同じ run に結び付ける。正しい SHA を一意に決められない場合は、その理由を残す。

| 試行 | 入力または変更 | 期待する観測結果 |
|---|---|---|
| 正例 | C1 の trailer が 1 件で値は S の完全な 40 桁 SHA。canonical source から S を取得済みで checkout HEAD も S | 照合成功。C1、S、実 HEAD の一致を記録し、後続の build-input 照合へ進める |
| trailer なし | C1 の本文中に `Source-Commit:` の文字列があるが、末尾の trailer は 0 件 | 0 件を理由に拒否。本文に含まれる SHA を採用しない |
| trailer が複数 | C1 に同じ正しい値を 2 件置く。別の試行では 1 件を空値にする | どちらも 2 件として拒否。最初の値や空でない値だけを採用しない |
| trailer の値が不正 | 1 件の値を空、短縮 SHA、または 40 文字だが非 16 進にする。各値を別に試す | 完全 SHA の形式違反で拒否。短縮値が実在する一意の commit を指していても build は解放しない |
| commit が存在しない | 履歴または指定 SHA の取得を試みた後も、完全 SHA の commit が canonical source にない | 検証できなかった SHA と C1 を記録して拒否 |
| object の型が異なる | 1 件の完全 SHA が実在する blob を指す | object は取得できても commit の型検査で拒否 |
| checkout が別 commit | 指定 commit S は存在するが、checkout した HEAD は別の実 commit | S と観測した HEAD を記録し、不一致で拒否 |
| 履歴不足 | 初期の浅い取得には S がなく、canonical source には S が存在する。追加取得が成功する場合と通信エラーになる場合を別に試す | 取得が成功した試行は S を checkout し、その型と実 HEAD を照合してから build を解放する。通信エラーは取得不能を理由に拒否し、commit 不在と区別する |
| 起動順の変異 | 正常な fixture で、照合より前に source checkout の npm script またはファイルを起動する step を入れる | 後の SHA 照合が成功しても、実行記録から違反を検出する。正本の workflow では照合完了までこの記録は 0 件 |

この節は候補 024 の設計である。実 workflow に対する Red の登録と、公開 Pack での観測は後続で行う。

## 完了 run の証跡

workflow run URL/event、candidate tag/ref/Pack C2、開始時の ruleset・Environment の照合と設定証跡の source SHA・固定 path、Pack PR の exact C2 と C1 の審査証跡、公開直前と公開後の tag 解決結果、Pack C1 と source SHA、前版 public record URL/tag、C1
`harness-check` 結果、`U-HPR-025` の照合証跡（source と Pack C1 の SHA、対象件数、各 path の両 blob OID と一致判定、全体判定）、candidate manifest/provenance identity、5 asset 名と
SHA-256、外部 anchor、Windows consumer identity、upgrade/rollback/fresh の
結果、両 consumer の 005B evidence、各 invocation の `--max-turns` と累積
provider 起動数、publication 結果、独立取得した public asset digest を記録
する。provider credential、GitHub token、個人情報は記録しない。必須結果が全て存在し、
PASS かつ同一 tag/Pack C2/source SHA に束縛される場合のみ run を完了とする。

## 実行可能 test への昇格

`U-HPR-025` は、#961 hosted workflow Red で上記の結合検査を同 ID の assertion として登録した。正負両方で package 呼び出しの有無・順序と run 証跡の保存内容を検証した時点で結合範囲の昇格を完了する。関数 Red の登録だけでは結合範囲を完了扱いにしない。

### U-HPR-025 の workflow 結合入口と観測

`v*-canary.*` tag push と `workflow_dispatch` の双方で、正本 `product/parts/templates/github/common/pack-release-acceptance.yml` を構造として読み、build の同一 step path を解決する。その step は pin 済み source の `node <buildScript> --input <run-input.json>` (`<buildScript>` は `<sourceRoot>` 基準の `dev/scripts/hosted-pack-build.mjs` を解決したパス) を呼ぶ。script は `runHostedPackBuild(input, ports)` を export し、CLI と結合 test は同じ関数を使う。入力は `eventName`、`runId`、`runAttempt`、`tag`、`sourceSha`、`packC1Sha`、`packC2Sha`、`sourceRoot`、`packRoot`、`evidenceDir`、`outDir` とする。test 専用の別 orchestrator で workflow の成功を代行しない。

既存の committed Git checker で source と Pack C1 を照合し、`writeEvidence` と `readEvidence` で当該 run・attempt 専用の `<evidenceDir>/build-input-binding.json` を今回新規に保存して読み戻す。記録は `schema_version: ut-tdd.hosted-build-input-binding/v1`、`eventName`、`runId`、`runAttempt`、`tag`、`sourceSha`、`packC1Sha`、`packC2Sha`、`count`、`paths`（各行の `path`、`sourceOid`、`packC1Oid`、`matches`）、全体の `ok` を含む。両 SHA と全 subject、対象件数、一意な全 path の両 OID・一致判定、全体判定を意味として照合し、JSON の key 順には依存しない。当該 attempt の保存 leaf が既存なら拒否し、排他的に新規作成する。前 attempt への fallback、別 run・attempt の記録や不完全な読み戻しを使わない。schema・subject・各行は鍵順に依存せず照合する。

後続の結合 Red は両 event の各正例で、保存・読み戻し完了後に `runPackage` がちょうど 1 回呼ばれることを観測する。package port の入口で独立に保存済み記録を読み、全 subject と行集合を committed tree から独立に得た期待値と比較する。呼出しは pin 済み Pack C2 を cwd とし source の CLI を使う。完了後にも記録を読み戻し、package 開始時と完了後の両方で完全な記録があることを確かめる。

両 event の負例は committed OID 不一致（checkout bytes は一致）、証跡の欠落、書込み失敗、保存の遅延、別 run・attempt または別 subject の stale record、部分 record、読み戻し失敗をそれぞれ与える。各試行で理由付き FAIL、`runPackage` 0 回、Release 作成 0 回を確認する。証跡を書けない場合も CLI の stderr に理由を残す。package の後に記録を保存する変異、行の欠落・重複・OID 不一致を通す変異、もう一方の event が別経路を通る変異を検出する。build の failure / skip で publication に到達しない実 template の job 依存と成功条件を別に観測する。script に Release port が無いことだけを Release 0 の根拠にせず、外部 publish は実行しない。正例とは別に、Red では template / script が未実装である診断を明示する。欠落、未対応の実行形、setup exception は期待する業務拒否として数えない。結合 Red は実 template の欠落と実入口の欠落を区別する。対応する入口がそろうと欠落の期待が反転し、両 event の正負例を通常の assertion として実行する。workflow 構造を読む検査の対照は `dev/tests/hosted-pack-build-workflow.test.ts` に置く。実入口の全 assertion が通過するまで結合範囲の昇格は保留する。

残る候補は同番号の `U-HPR-*` assertion として workflow contract check または
focused workflow/orchestrator test に昇格する。静的検査は実 workflow source の
trigger、permission、Environment、secret/token reference、checkout 設定、job dependency、固定 budget
を読む。orchestrator test は開始時の Pack 設定と C2/C1 の審査証跡、公開前後の ref 再解決、前版 record admission、artifact set/digest、
consumer 分離、rollback byte check、公開拒否、同 tag immutable、public retrieval
を独立に観測する。real Windows hosted run は provider と consumer の証跡を担い、
mock test を実 Claude CLI の証明としない。本書に Linux 実行を追加しない。
