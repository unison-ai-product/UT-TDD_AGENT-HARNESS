// 子 process ごとの所要時間を記録する。既定では gate の時間制限を変えない。TRACE_RELAX=1 のときだけ 10 倍にする。
import cp from "node:child_process";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";
const file = process.env.TRACE_FILE;
const role = process.argv.includes("--codemod-commit") ? "codemod" : "gate";
const original = cp.execFileSync;
const log = (row) => file && appendFileSync(file, `${JSON.stringify(row)}\n`);
cp.execFileSync = (cmd, args, options) => {
  const start = performance.now();
  const limit = options?.timeout;
  const used = limit && process.env.TRACE_RELAX === "1" ? { ...options, timeout: limit * 10 } : options;
  let ok = false;
  try {
    const result = original(cmd, args, used);
    ok = true;
    return result;
  } finally {
    const list = Array.isArray(args) ? args : [];
    const name = basename(cmd).startsWith("node") ? "node codemod" : `git ${list[0] === "-C" ? list[2] : list[0]}`;
    log({ role, name, ms: Math.round(performance.now() - start), limit: limit ?? null, ok });
  }
};
syncBuiltinESMExports();
const begin = performance.now();
process.on("exit", (code) => log({ role, name: "(process 全体)", ms: Math.round(performance.now() - begin), limit: null, ok: code === 0 }));
