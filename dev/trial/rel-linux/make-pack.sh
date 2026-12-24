# Pack の C1、§4.1 の照合、C2、手元の tag を作る。
# 使い方: bash make-pack.sh <source clone> <新しい Pack checkout> <tag> <作業 dir>。push はしない
set -eu; S=$1; P=$2; TAG=$3; W=$4; mkdir -p "$W"; t(){ echo "  ($(( $(date +%s)-s ))s)"; }
s=$(date +%s); git -c core.autocrlf=false clone -q -c core.longpaths=true https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS-Pack.git "$P"
git -C "$P" config core.autocrlf false; git -C "$P" remote set-url --push origin no-push
git -C "$P" config user.name unison-ai-product; git -C "$P" config user.email 253932653+unison-ai-product@users.noreply.github.com
PREV=$(git -C "$P" rev-parse HEAD); git -C "$P" switch -q -c "release/$TAG"; echo "clone PREV=$PREV"; t
s=$(date +%s); (cd "$S" && node src/cli.ts distribution sync-pack --repo-dir "$P" --tag "$TAG" --prune-local --json > "$W/sync.json")
node -e 'const f=require("fs"),[w]=process.argv.slice(1),j=JSON.parse(f.readFileSync(w+"/sync.json","utf8"));console.log("sync ok="+j.ok,"secret="+j.secretScan.violations.length,"privacy="+j.privacyScan.findings.length,"inputs="+j.pack.buildInputs.count);f.writeFileSync(w+"/stage.sh",j.pack.nextCommands.filter(c=>/^git -C \S+ (add|rm) /.test(c)).join("\n")+"\n")' "$W"; t
s=$(date +%s); bash -e "$W/stage.sh" > /dev/null; git -C "$P" update-index --chmod=+x -- scripts/ut-tdd scripts/git-hooks/pre-push
[ -z "$(git -C "$P" status --short | grep -vE '^[MADR]  ' || true)" ] || { echo "STOP: stage 漏れ"; exit 1; }
SHA=$(git -C "$S" rev-parse HEAD); git -C "$P" commit -q -m "chore: sync clean pack $TAG" -m "Source-Commit: $SHA"; C1=$(git -C "$P" rev-parse HEAD); echo "C1=$C1 Source-Commit=$SHA"; t
# 手順書 §4.1: C1 のビルド入力の blob が source commit と同じこと
s=$(date +%s); node "$(dirname "$0")/build-input-oids.mjs" "$S" "$SHA" "$P" "$C1" "$W/build-input-oids.txt"; t
s=$(date +%s); (cd "$P" && node "$S/src/cli.ts" distribution c2-manifest --c1 "$C1" --tag "$TAG" --previous "$PREV" --json > "$W/c2.json")
git -C "$P" add -- release/manifest.yaml; git -C "$P" commit -q -m "chore: release manifest $TAG"; git -C "$P" tag "$TAG"; echo "C2=$(git -C "$P" rev-parse HEAD) 差分=$(git -C "$P" diff --name-only HEAD~1 HEAD)"; t
