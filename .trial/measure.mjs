// repo の root で動かす: node measure.mjs <B の sha>。本物の port で期待 tree を作り、段ごとの時間を出す。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
const [base] = process.argv.slice(2);
const inner = `
const { buildTrustedRestructureExpectedTree } = await import("./src/github/design-protection-restructure-move.ts");
const { RESTRUCTURE_MOVE_PIN } = await import("./src/github/design-protection.ts");
const { SystemGitCommandPort } = await import("./src/github/git-diff.ts");
const r = buildTrustedRestructureExpectedTree({ git: new SystemGitCommandPort(process.cwd()), trustedBase: ${JSON.stringify(base)}, pin: RESTRUCTURE_MOVE_PIN });
console.log(r.ok ? "OK " + r.treeOid : "NG " + JSON.stringify(r.reasons.slice(0, 10)));
process.exitCode = r.ok ? 0 : 1;`;
const once = (relax) => {
  const trace = resolve(`trace-${relax ? "relaxed" : "gate"}.jsonl`);
  rmSync(trace, { force: true });
  const env = { ...process.env, TRACE_FILE: trace, TRACE_RELAX: relax ? "1" : "0", NODE_OPTIONS: `--import ${new URL("./trace.mjs", import.meta.url).href}` };
  let ok = true;
  try {
    console.log(execFileSync(process.execPath, ["--input-type=module", "-e", inner], { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim());
  } catch (error) {
    ok = false;
    console.log(String(error.stdout ?? error).trim());
  }
  console.log(`== ${relax ? "制限 10 倍" : "gate と同じ制限"}`);
  const rows = existsSync(trace) ? readFileSync(trace, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  for (const r of rows.filter((x) => x.role === "gate" || x.ms >= 500 || x.name.startsWith("("))) console.log(`${r.role}\t${(r.ms / 1000).toFixed(2)}s\t制限 ${r.limit ? r.limit / 1000 : "-"}s\t${r.ok ? "ok" : "失敗"}\t${r.name}`);
  return ok;
};
if (!once(false)) process.exitCode = once(true) ? 0 : 1;
