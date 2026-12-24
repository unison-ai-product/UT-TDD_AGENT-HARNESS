#!/usr/bin/env bash
# 既存の版 (canary.14 / 15 / 16) → 更新先の 5 asset → 元の版、を使い捨て consumer で実証する。
# 作った asset をそのまま使うので build しない。公開もしない。Git Bash / Linux の bash で動く。
# v2 (12/24): 版上げが管理ブロックと生成物を新しい版にする契約 (B03) と、中断後の再更新の復旧 (B11〜B13) に期待を合わせた。
#   setup が管理する file は記録の照合から外し、代わりに利用者がその file に足した行が残ることを見る。
# 使い方: bash upgrade-rollback.sh <14|15|16> <更新先 asset の dir> <更新先 tag> <新しい空の作業 dir>
# 終了: 0 合格 / 1 判定の失敗 / 2 取得・入力の誤り / 3 digest の不一致
set -uo pipefail
N=$1; POST=$2; POST_TAG=$3; W=$4
OT=v0.2.0-canary.$N; PACK=unison-ai-product/UT-TDD_AGENT-HARNESS-Pack
[ -e "$W" ] && { echo "work が既にある: $W"; exit 2; }
mkdir -p "$W/origin" "$W/home" "$W/saved" "$W/log"; W=$(cd "$W" && (pwd -W 2>/dev/null || pwd)); POST=$(cd "$POST" && (pwd -W 2>/dev/null || pwd))
export HOME="$W/home" USERPROFILE="$W/home"
bad=0; ok(){ if [ "$2" = 0 ]; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
sum(){ sha256sum "$1" | cut -d' ' -f1 | tr -d '\\'; }
# release の公開時の digest。14 と 15 は repo の pin、16 は release API と release note の表で一致を確認した値。
case $N in
14) D="tar.gz=6354b9477f31b67bacdb5e0505941191c14b8154dfbf6ac8a8166ab293edf82b tar.gz.sha256=f61ab8407947ad7f0ad8d0d0ac3c0b397870a8582d88734d886b2e8e3d630e72 ut-tdd.mjs=3a695ee91f2a57ba3b59aa4e333a21feaeb9d5bd49ff2ac5c65334c2e6e32a3e consumer-runtime.json=8690d7ee9e27996b3210af45500a0bcde42ddb26d14fb1941e1e43ddecbf85ab consumer.sha256=13303317072cd59efddada051cbdeb16aae19d0a89237eb2d475aed3726796b9";;
15) D="tar.gz=6eaf4cb6c03a57bfcad992156d12190a6238ac829fee52d976df81b3e51593d2 tar.gz.sha256=86c6765103f8825814eb65cc4a39e5447dba8626674367884903d08e296525ba ut-tdd.mjs=569f09083b1f66cf549feacf250b6f39d3da8c49d5eca8ffed33d2b9c5be5434 consumer-runtime.json=3a4b0b3eb3de101f95984d24edd61aa567ff761258112e92185122f7a6f15de8 consumer.sha256=61f10f58a982c079c580d8f850fffe2ce0d6168936b0570e3d7ad9fe62feefdd";;
16) D="tar.gz=8422f94d2022b29766d62e7eadd2850106f3d0aea312e1949a6a10d62294291c tar.gz.sha256=e142a7a638e5bd28e4c4331996eed791e81f8ab73eb6b9e5d1f0fefb9050a841 ut-tdd.mjs=e6464c763e79655bc3de18ae30dcbc608efc121fea3205ba5020e153618f0ea1 consumer-runtime.json=301124ddb73fbbc53363a661656e6bdd89575815d2b1b96f938b3ff8731b175b consumer.sha256=9e5f2dbb4975c4306a98f15e6749cdd711d8a01c72381e3540c713217af6f778";;
*) echo "起点は 14 / 15 / 16"; exit 2;; esac
for kv in $D; do f="$W/origin/$OT.${kv%%=*}"
  curl -fsSL --retry 3 -o "$f" "https://github.com/$PACK/releases/download/$OT/$OT.${kv%%=*}" || { echo "取得失敗 $f"; exit 2; }
  [ "$(sum "$f")" = "${kv#*=}" ] || { echo "digest 不一致 $f"; exit 3; }; done
OA="sha256:$(sum "$W/origin/$OT.consumer.sha256")"; PA="sha256:$(sum "$POST/$POST_TAG.consumer.sha256")"
C="$W/consumer"; mkdir "$C"; cd "$C" || exit 2
git init -q --initial-branch=main; git config user.name acceptance; git config user.email acceptance@example.invalid; git config core.autocrlf false
git remote add origin https://github.com/ut-tdd-fixture/upgrade-rollback.git; echo '# disposable' > README.md; git add README.md; git commit -qm "test: init"
printf '\n.ut-tdd/\n' >> .git/info/exclude
U=.ut-tdd/bin/ut-tdd.mjs; A=.ut-tdd/runtime/activation/active.json; S=.claude/settings.json
inst(){ node "$1/$2.ut-tdd.mjs" setup --solo --consumer-runtime-release "$1" --expected-consumer-digest "$3" > "$W/log/$4.txt" 2>&1; }
works(){ node $U status > "$W/log/$1-status.txt" 2>&1 && node $U doctor --setup-smoke > "$W/log/$1-smoke.txt" 2>&1 && grep -q 'failed=0' "$W/log/$1-smoke.txt"; }
smoke(){ grep -o 'checked=[0-9]*, failed=[0-9]*' "$W/log/$1-smoke.txt" | head -1; }
MANAGED="AGENTS.md CLAUDE.md .claude/CLAUDE.md .gitignore .github/workflows/harness-check.yml"
userlines(){ for f in AGENTS.md CLAUDE.md .claude/CLAUDE.md .gitignore; do grep -qx '# user line kept' "$f" || { echo "     利用者の行が無い: $f"; return 1; }; done; }
records(){ find . -type f -not -path './.ut-tdd/assets/*' $(for f in $MANAGED; do printf -- '-not -path ./%s ' "$f"; done) -not -path './.git/*' -not -path './.ut-tdd/runtime/*' -not -path './.ut-tdd/bin/*' -not -path "./$S" -print0 | sort -z | xargs -0 sha256sum; }
kept(){ sort "$1" > "$W/a"; sort "$2" > "$W/b"; [ -z "$(comm -23 "$W/a" "$W/b")" ]; }
esm(){ node -e 'const f=require("fs"),j=p=>JSON.parse(f.readFileSync(p,"utf8"));const p=j(process.argv[1]);console.log(j(p.bundle_path+"/bundle-manifest.json").identity.compiled_esm_digest)' "$A"; }
want(){ node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).generation.compiled_esm_digest)' "$1"; }
bundle(){ node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).bundle_path)' "$A"; }

inst "$W/origin" "$OT" "$OA" 1-origin; ok "1 $OT の導入" $?
# 利用者の設定 1 件と記録 2 件を置く
node -e 'const f=require("fs"),p=process.argv[1],j=JSON.parse(f.readFileSync(p,"utf8"));j.acceptanceSeed="kept";f.writeFileSync(p,JSON.stringify(j,null,2)+"\n")' "$S"
for f in AGENTS.md CLAUDE.md .claude/CLAUDE.md .gitignore; do printf '\n# user line kept\n' >> "$f"; done
mkdir -p docs/records .ut-tdd/records; echo '# seed' > docs/records/seed.md; echo '{"seed":"record"}' > .ut-tdd/records/seed.json; git add -A; git commit -qm "test: seed"
works 1; ok "1 $OT が動く ($(smoke 1))" $?
E0=$(esm); B0=$(bundle); cp "$A" "$W/saved/active.json"; cp "$S" "$W/saved/settings.json"; records > "$W/rec0"; (cd "$B0" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$W/bun0"

# 失敗その 1: anchor の誤り。失敗その 2: asset の 1 byte 改変。どちらも切り替えの前に止まり、元の版が動き続けること
inst "$POST" "$POST_TAG" "sha256:$(printf '0%.0s' $(seq 64))" 2-bad-anchor; r=$?
[ $r != 0 ] && cmp -s "$A" "$W/saved/active.json" && cmp -s "$S" "$W/saved/settings.json"; ok "2 anchor の誤りを拒否、active.json と settings.json は不変 (exit $r)" $?
mkdir "$W/tampered"; cp "$POST"/* "$W/tampered/"; printf ' ' >> "$W/tampered/$POST_TAG.consumer-runtime.json"
inst "$W/tampered" "$POST_TAG" "$PA" 3-tampered; r=$?
[ $r != 0 ] && cmp -s "$A" "$W/saved/active.json" && cmp -s "$S" "$W/saved/settings.json"; ok "3 改変した asset を拒否、active.json と settings.json は不変 (exit $r)" $?
works 3; ok "3 失敗の後も $OT が動く ($(smoke 3))" $?

inst "$POST" "$POST_TAG" "$PA" 4-upgrade; ok "4 $POST_TAG へ更新" $?
[ "$(esm)" = "$(want "$POST/$POST_TAG.consumer-runtime.json")" ] && [ "$(esm)" != "$E0" ]; ok "4 active.json が更新先を指す" $?
works 4; ok "4 更新先が動く ($(smoke 4))" $?
records > "$W/rec1"; kept "$W/rec0" "$W/rec1"; ok "4 記録と設計文書が同じ bytes で残る" $?
grep -q '"acceptanceSeed": *"kept"' "$S"; ok "4 利用者の設定が残る" $?
userlines; ok "4 管理 file に利用者が足した行が残る" $?
cp "$A" "$W/saved/new-active.json"; cp "$S" "$W/saved/new-settings.json"; diff "$W/saved/settings.json" "$S" > "$W/log/4-settings.diff"; echo "     settings.json の差分 $(grep -c '^[<>]' "$W/log/4-settings.diff") 行"
(cd "$B0" && find . -type f -print0 | sort -z | xargs -0 sha256sum) | cmp -s - "$W/bun0"; ok "4 元の版の bundle が不変" $?

# 復旧。active.json は read-only なので消してから戻す
rm -f "$A" && cp "$W/saved/active.json" "$A" && cp "$W/saved/settings.json" "$S"; ok "5 active.json と settings.json を戻す" $?
[ "$(esm)" = "$E0" ]; ok "5 active.json が $OT を指す" $?
works 5; [ $? = 0 ] && [ "$(smoke 5)" = "$(smoke 1)" ]; ok "5 $OT が元の件数で動く ($(smoke 5))" $?
records > "$W/rec2"; kept "$W/rec0" "$W/rec2"; ok "5 記録が残る" $?

# pointer を戻しただけの状態からも、同じ版へもう一度上げられる
inst "$POST" "$POST_TAG" "$PA" 6-again; ok "6 pointer で戻した後の再更新" $?
[ "$(esm)" != "$E0" ] && works 6; ok "6 更新先が動く ($(smoke 6))" $?
rm -f "$A" && cp "$W/saved/active.json" "$A" && cp "$W/saved/settings.json" "$S"
# 更新先へ進め直す: 更新直後に保存した pointer と設定を戻す
rm -f "$A" && cp "$W/saved/new-active.json" "$A" && cp "$W/saved/new-settings.json" "$S" && works 7; ok "7 保存した更新先の pointer で進め直す ($(smoke 7))" $?
# 別の戻し方: 元の版の公開 asset の setup を流す。この後の再更新は衝突しない
inst "$W/origin" "$OT" "$OA" 8-back; ok "8 $OT の asset の setup で戻す" $?
[ "$(esm)" = "$E0" ] && works 8; ok "8 $OT が動く ($(smoke 8))" $?
cmp -s "$S" "$W/saved/settings.json"; echo "     settings.json は更新前と$([ $? = 0 ] && echo 同じ || echo 違う)"
inst "$POST" "$POST_TAG" "$PA" 9-again && works 9; ok "9 再更新 ($(smoke 9))" $?
records > "$W/rec3"; kept "$W/rec0" "$W/rec3"; ok "9 記録が残る" $?; userlines; ok "9 利用者の行が残る" $?
node $U --version 2>&1 | sed 's/^/     version: /'
[ $bad = 0 ] && echo "PASS canary.$N <-> $POST_TAG" || echo "FAIL canary.$N <-> $POST_TAG"; exit $bad
