#!/usr/bin/env bash
# (a) harness.db を旧版で作り、更新先で進め、旧版へ戻したときの動き。(b) node_modules の無い linked worktree で配布 hook が許可と拒否を返すか。
# 使い方: bash db-and-worktree.sh <upgrade-rollback.sh の作業 dir> <14|15|16> <更新先 dir> <更新先 tag>
set -u; W=$(cd "$1" && (pwd -W 2>/dev/null || pwd)); OT=v0.2.0-canary.$2; POST=$3; PT=$4; export HOME="$W/home" USERPROFILE="$W/home"
sum(){ sha256sum "$1" | cut -d' ' -f1 | tr -d '\\'; }; cd "$W/consumer" || exit 2; U=.ut-tdd/bin/ut-tdd.mjs
inst(){ node "$1/$2.ut-tdd.mjs" setup --solo --consumer-runtime-release "$1" --expected-consumer-digest "sha256:$(sum "$1/$2.consumer.sha256")" > "$W/log/d.txt" 2>&1; echo "setup $2 exit=$?"; }
uv(){ node -e 'const {DatabaseSync:D}=require("node:sqlite");const d=new D(process.argv[1],{readOnly:true});console.log("  user_version="+d.prepare("PRAGMA user_version").get().user_version)' .ut-tdd/harness.db 2>/dev/null; }
r(){ echo "\$ ut-tdd $* ($(node $U --version))"; node $U "$@" > "$W/log/d.txt" 2>&1; e=$?; head -c 400 "$W/log/d.txt" | head -4 | sed 's/^/  /'; echo "  exit=$e"; }
echo "## (a) harness.db"; inst "$W/origin" "$OT"; rm -f .ut-tdd/harness.db*; r db rebuild; uv; cp .ut-tdd/harness.db "$W/saved/harness.db"
inst "$POST" "$PT"; r db status; r db rebuild; uv
inst "$W/origin" "$OT"; r db status; r db rebuild; r status; uv
echo "-- 更新前の harness.db を戻す"; rm -f .ut-tdd/harness.db*; cp "$W/saved/harness.db" .ut-tdd/harness.db; r db status; r db rebuild; uv
echo "## (b) linked worktree"; inst "$POST" "$PT"; git add -A; git commit -qm "test: state" ; git worktree add -q -b feat/wt-check "$W/wt"; ls "$W/wt/node_modules" 2>/dev/null || echo "node_modules なし"
node -e '
const f=require("fs"),cp=require("child_process"),wt=process.argv[1],main=process.argv[2];
const env={...process.env,CLAUDE_PROJECT_DIR:wt};
const run=(m,input,label)=>{const j=JSON.parse(f.readFileSync(wt+"/.claude/settings.json","utf8"));const h=j.hooks.PreToolUse.find(e=>e.matcher.includes(m)).hooks[0];const r=cp.spawnSync(h.command,h.args,{cwd:wt,env,input:JSON.stringify(input),encoding:"utf8",windowsHide:true});console.log("  "+label+": exit="+r.status+" "+(r.stderr||r.stdout).trim().split("\n")[0].slice(0,200))};
const base={session_id:"s",cwd:wt,hook_event_name:"PreToolUse"};
const A=(t,l)=>run("Agent",{...base,tool_name:"Agent",tool_input:t},l);
const E=(p,l)=>run("Edit",{...base,tool_name:"Write",tool_input:{file_path:p,content:"x"}},l);
console.log(" setup --worktree の前");A({subagent_type:"Explore",model:"haiku",description:"look",prompt:"find a file"},"agent-guard");
const s=cp.spawnSync("node",[main+"/.ut-tdd/bin/ut-tdd.mjs","setup","--worktree",wt],{cwd:main,encoding:"utf8",env});console.log(" setup --worktree exit="+s.status+" "+(s.stderr||"").trim().slice(0,200));
A({subagent_type:"Explore",model:"haiku",description:"look",prompt:"find a file"},"agent-guard 許可を期待 (Explore/haiku)");
A({subagent_type:"unknown-agent",model:"haiku",description:"x",prompt:"x"},"agent-guard 拒否を期待 (一覧に無い型)");
A({subagent_type:"general-purpose",model:"fable",description:"x",prompt:"x"},"agent-guard 拒否を期待 (fable)");
E(wt+"/docs/new-note.md","work-guard 新規 file");
f.writeFileSync(wt+"/README.md","changed by other\n");E(wt+"/README.md","work-guard 他者の変更がある file");
const m=cp.spawnSync("node",[wt+"/.ut-tdd/bin/ut-tdd.mjs","doctor","--setup-smoke"],{cwd:wt,encoding:"utf8",env});console.log("  smoke: "+m.stdout.split("\n")[0]);
' "$W/wt" "$W/consumer"
