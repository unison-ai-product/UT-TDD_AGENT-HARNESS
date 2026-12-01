// AT-CANARY-UPGRADE-005B runner (L12 consumer-runtime-upgrade-acceptance-test-design.md, #1909).
// Starts the guard commands REGISTERED in a disposable consumer's .claude/settings.json with the
// registered argv and timeout, on normal inputs (cold 1 + warm 2) and on forced-timeout inputs.
// The delay is injected only through NODE_OPTIONS=--require <delay module> plus one env variable,
// so the real registered command and the real guard run unchanged. No human action is required.
// Usage: node scripts/at-canary-upgrade-005b.mjs --consumer <dir> [--evidence <file>]
//        [--within-delay-s 10] [--over-margin-s 2] [--kill direct|tree]
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const GUARDS = Object.freeze([
  { id: "work-guard", matcher: "Edit|Write|MultiEdit" },
  { id: "agent-guard", matcher: "Agent|Task" },
]);
export const DELAY_ENV = "UT_TDD_005B_DELAY_MS";
const DELAY_MODULE =
  "const ms = Number(process.env.UT_TDD_005B_DELAY_MS || 0);\n" +
  "if (ms > 0) {\n  delete process.env.UT_TDD_005B_DELAY_MS;\n" +
  "  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);\n}\n";
const CLOSE_WAIT_MS = 10_000;
// What the host reports when a registered hook times out under onFailure "block" (observed in #2071's acceptance 3).
const hostMessage = (tool, command) =>
  `PreToolUse:${tool} hook error: [${command}]: timed out; blocking because onFailure is "block"`;

export function findRegisteredGuard(settings, guard) {
  const entry = (settings?.hooks?.PreToolUse ?? []).find((e) => e.matcher === guard.matcher);
  const hook = entry?.hooks?.find((h) => h.type === "command" && Array.isArray(h.args));
  if (!hook || typeof hook.command !== "string" || !Number.isFinite(hook.timeout))
    throw new Error(`registered-guard-missing:${guard.id}`);
  return { command: hook.command, args: hook.args, timeout: hook.timeout, onFailure: hook.onFailure };
}

// Ordinary inputs: [label, expected exit code, hook stdin payload].
export function normalCases(guard, root) {
  const base = { hook_event_name: "PreToolUse", session_id: "at-005b", cwd: root };
  if (guard.id === "work-guard") {
    const edit = (file, oldString) => ({
      ...base,
      tool_name: "Edit",
      tool_input: { file_path: join(root, file), old_string: oldString, new_string: "x" },
    });
    return [
      ["allow", 0, edit("at-005b-new.txt", "")],
      ["deny", 2, edit("README.md", "fixture")],
    ];
  }
  const agent = (type, extra) => ({
    ...base,
    tool_name: "Agent",
    tool_input: { subagent_type: type, description: "d", prompt: "p", ...extra },
  });
  return [
    ["allow", 0, agent("general-purpose", { model: "claude-sonnet-5-5" })],
    ["deny", 2, agent("at-005b-not-allowlisted-type", {})],
  ];
}

// Throws when the process table cannot be read: an unreadable table must never look like "no children".
export function descendants(rootPid) {
  const win = process.platform === "win32";
  const listing = win
    ? spawnSync(
        "pwsh",
        ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress"],
        { encoding: "utf8", windowsHide: true },
      )
    : spawnSync("ps", ["-eo", "pid=,ppid="], { encoding: "utf8" });
  if (listing.status !== 0 || !listing.stdout.trim()) throw new Error("process-table-unavailable");
  const rows = win
    ? JSON.parse(listing.stdout).map((r) => [r.ProcessId, r.ParentProcessId])
    : listing.stdout
        .trim()
        .split("\n")
        .map((l) => l.trim().split(/\s+/).map(Number));
  const found = [];
  const queue = [rootPid];
  while (queue.length) {
    const parent = queue.shift();
    for (const [pid, ppid] of rows)
      if (ppid === parent && !found.includes(pid)) {
        found.push(pid);
        queue.push(pid);
      }
  }
  return found;
}

// Only ESRCH proves absence; EPERM and any other error mean the process may still exist.
export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code !== "ESRCH";
  }
};

// Every *.lock under the git directories git itself resolves (works for linked worktrees too).
export const lockFiles = (root) => {
  const dirs = new Set();
  for (const flag of ["--git-dir", "--git-common-dir"]) {
    const r = spawnSync("git", ["-C", root, "rev-parse", flag], { encoding: "utf8", windowsHide: true });
    if (r.status !== 0) throw new Error("git-dir-unresolved");
    dirs.add(resolve(root, r.stdout.trim()));
  }
  const found = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name));
      else if (e.name.endsWith(".lock")) found.push(join(dir, e.name));
    }
  };
  for (const d of dirs) if (existsSync(d)) walk(d);
  return found;
};

// Judges one forced-timeout attempt. Pure, so the criteria are testable without processes.
export function judgeTimeoutAttempt(a) {
  const reasons = [];
  if (!(a.elapsedMs > a.timeoutSeconds * 1000)) reasons.push("not-timed-out(unchecked)");
  if (a.onFailure !== "block") reasons.push("onFailure-not-block");
  if (!a.killed) reasons.push("not-terminated-by-host-style-kill");
  if (a.killOk === false) reasons.push("kill-failed");
  if (a.closeTimedOut) reasons.push("process-did-not-exit");
  if (a.treeUnavailable) reasons.push("process-tree-unavailable");
  if (!a.message) reasons.push("block-message-not-recorded");
  if (a.survivors.length > 0) reasons.push("child-process-survived");
  if (a.locks.length > 0) reasons.push("lock-remained");
  return { pass: reasons.length === 0, reasons };
}

function runOnce({ root, registered, payload, delayMs, delayModule, kill, killAtMs }) {
  return new Promise((resolveRun) => {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    if (delayMs > 0) {
      env[DELAY_ENV] = String(delayMs);
      env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --require "${delayModule.replaceAll("\\", "/")}"`.trim();
    }
    const startedAt = new Date();
    const child = spawn(registered.command, registered.args, { cwd: root, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.stdin.end(JSON.stringify(payload));
    let killed = false;
    let killOk;
    let treeUnavailable = false;
    let closeTimedOut = false;
    let tree = [];
    let done = false;
    let closeTimer;
    const finish = (code, signal) => {
      if (done) return;
      done = true;
      clearTimeout(closeTimer);
      const endedAt = new Date();
      // Let orphans settle, then look for survivors of the process and of its recorded descendants.
      setTimeout(() => {
        const survivors = [child.pid, ...tree].filter(alive);
        const seen = out.slice(0, 200).replace(/\s+/g, " ");
        resolveRun({
          exit: code, signal, killed, killOk, closeTimedOut, treeUnavailable,
          startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(),
          elapsedMs: endedAt - startedAt, pid: child.pid, tree, survivors,
          message: killed ? hostMessage(payload.tool_name, registered.command) : seen,
          guardOutput: seen,
        });
      }, 1000);
    };
    const timer = setTimeout(() => {
      killed = true;
      try {
        tree = descendants(child.pid);
      } catch {
        treeUnavailable = true;
      }
      if (kill === "tree" && process.platform === "win32") {
        const r = spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true });
        killOk = r.status === 0 && !r.error;
      } else killOk = child.kill("SIGTERM");
      // A process that ignores the kill must still end the run as a FAIL, never hang the CLI.
      closeTimer = setTimeout(() => {
        if (done) return;
        closeTimedOut = true;
        try {
          process.kill(child.pid, "SIGKILL");
        } catch {
          // already gone, or not killable: the survivor check records it
        }
        finish(null, null);
      }, CLOSE_WAIT_MS);
    }, killAtMs);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      finish(code, signal);
    });
  });
}

function removeColdState(root) {
  const file = join(root, ".ut-tdd", "state", "agent-slots.json");
  const existed = existsSync(file);
  rmSync(file, { force: true });
  return existed;
}

export async function runAt005b({ consumer, withinDelayS = 10, overMarginS = 2, kill = "direct" }) {
  const root = resolve(consumer);
  const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
  const moduleDir = mkdtempSync(join(tmpdir(), "at-005b-delay-"));
  const delayModule = join(moduleDir, "delay.cjs");
  writeFileSync(delayModule, DELAY_MODULE);
  const trials = [];
  // The work-guard deny input needs a tracked file with an uncommitted change this session did not make.
  const tracked = spawnSync("git", ["-C", root, "ls-files", "--error-unmatch", "README.md"], { windowsHide: true });
  if (tracked.status !== 0) throw new Error("fixture-missing:tracked README.md");
  const readmePath = join(root, "README.md");
  const readmeBefore = readFileSync(readmePath);
  appendFileSync(readmePath, "\n<!-- at-005b foreign change -->\n");
  try {
    for (const guard of GUARDS) {
      const registered = findRegisteredGuard(settings, guard);
      const killAtMs = registered.timeout * 1000;
      // Normal trials: cold 1 then warm 2, each with the allow and the deny input. The consumer has no hook cache
      // of its own; cold removes the one regenerable state file a guard reads (.ut-tdd/state/agent-slots.json).
      for (const phase of ["cold", "warm1", "warm2"]) {
        const coldRemoved = phase === "cold" ? removeColdState(root) : undefined;
        for (const [label, expectedExit, payload] of normalCases(guard, root)) {
          const r = await runOnce({ root, registered, payload, delayMs: 0, delayModule, kill, killAtMs });
          trials.push({ kind: "normal", guard: guard.id, phase, input: label, expectedExit, coldRemoved, registered, ...r, pass: !r.killed && r.exit === expectedExit });
        }
      }
      // Within the budget: a delay below the registered timeout must still return the verdict.
      const within = Math.min(withinDelayS, Math.max(1, Math.floor(registered.timeout / 2)));
      const [, , allowPayload] = normalCases(guard, root)[0];
      const w = await runOnce({ root, registered, payload: allowPayload, delayMs: within * 1000, delayModule, kill, killAtMs });
      trials.push({ kind: "within-budget", guard: guard.id, delaySeconds: within, registered, ...w, pass: !w.killed && w.exit === 0 });
      // Forced timeout: the delay exceeds the registered timeout; the host-style kill fires at the timeout.
      const over = registered.timeout + overMarginS;
      const t = await runOnce({ root, registered, payload: allowPayload, delayMs: over * 1000, delayModule, kill, killAtMs });
      const locks = lockFiles(root);
      const judged = judgeTimeoutAttempt({ ...t, timeoutSeconds: registered.timeout, onFailure: registered.onFailure, locks });
      trials.push({
        kind: "forced-timeout", guard: guard.id, delaySeconds: over,
        injection: `NODE_OPTIONS=--require delay module + ${DELAY_ENV}`,
        killMethod: kill === "tree" ? "taskkill /T /F" : "SIGTERM to the direct child",
        emulated: ["host termination signal (not observed)", "host block message (synthesized from the registered onFailure)"],
        locks, registered, ...t, ...judged,
      });
    }
  } finally {
    writeFileSync(readmePath, readmeBefore);
  }
  const forced = GUARDS.every((g) => trials.some((t) => t.kind === "forced-timeout" && t.guard === g.id && t.pass));
  return { schema: "ut-tdd.at-canary-upgrade-005b/v1", consumer: root, ok: forced && trials.every((t) => t.pass), forcedTimeoutForEveryGuard: forced, trials };
}

function parseArgs(argv) {
  const o = { withinDelayS: 10, overMarginS: 2, kill: "direct" };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === "--consumer") o.consumer = v;
    else if (k === "--evidence") o.evidence = v;
    else if (k === "--within-delay-s") o.withinDelayS = Number(v);
    else if (k === "--over-margin-s") o.overMarginS = Number(v);
    else if (k === "--kill" && (v === "direct" || v === "tree")) o.kill = v;
    else return undefined;
  }
  return o.consumer ? o : undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts) {
    process.stderr.write("usage: at-canary-upgrade-005b.mjs --consumer <dir> [--evidence <file>] [--within-delay-s N] [--over-margin-s N] [--kill direct|tree]\n");
    process.exit(2);
  }
  const result = await runAt005b(opts);
  const text = JSON.stringify(result, null, 2);
  if (opts.evidence) writeFileSync(opts.evidence, text);
  process.stdout.write(`005B ${result.ok ? "PASS" : "FAIL"} (forced timeout for every guard: ${result.forcedTimeoutForEveryGuard}; host signal and host message are emulated, not observed)\n`);
  for (const t of result.trials)
    process.stdout.write(`${t.pass ? "ok  " : "FAIL"} ${t.kind} ${t.guard} ${t.phase ?? ""} ${t.input ?? ""} exit=${t.exit} ms=${t.elapsedMs}${t.reasons?.length ? ` ${t.reasons.join(",")}` : ""}\n`);
  process.exit(result.ok ? 0 : 1);
}
