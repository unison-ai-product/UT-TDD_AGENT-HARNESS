/**
 * hook を登録どおりの timeout で起動する決定的な実行器 (FR-085 / AC-101 (b))。
 * 契約: docs/design/harness/L6-function-design/human-free-acceptance.md §6、§9 (I3、I4、I8)
 *
 * `.claude/settings.json` から対象 hook の command・`timeout` (秒)・`onFailure` を読み、host と同じ条件で
 * process を起動する。時間切れのときは process tree ごと終了させる。判定は `onFailure` から導く。
 * 実行器は host の kill の模型であり、host と同じ挙動かは実 CLI との突き合わせ (L7 017) が要る。
 * settings と hook の script は読むだけで、書き換えない。
 */
import { execFile, spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

export type HookHostVerdict = "block" | "allow_on_failure" | "allow";

export interface HookHostOptions {
  settingsPath: string;
  event: string;
  matcher: string;
  cwd: string;
}

export interface HookHostResult {
  verdict: HookHostVerdict;
  timedOut: boolean;
  elapsedMs: number;
  exitCode: number | null;
}

interface RegisteredHook {
  command: string;
  timeoutMs: number;
  onFailure: string | undefined;
}

interface SettingsHook {
  command?: unknown;
  timeout?: unknown;
  onFailure?: unknown;
}
interface SettingsEntry {
  matcher?: unknown;
  hooks?: SettingsHook[];
}

function registeredHook(options: HookHostOptions): RegisteredHook {
  const settings = JSON.parse(readFileSync(options.settingsPath, "utf8")) as {
    hooks?: Record<string, SettingsEntry[]>;
  };
  const entries = settings.hooks?.[options.event] ?? [];
  const entry = entries.find((candidate) => candidate.matcher === options.matcher);
  const hook = entry?.hooks?.[0];
  if (!hook || typeof hook.command !== "string") {
    throw new Error(`no hook registered for ${options.event} / ${options.matcher}`);
  }
  if (typeof hook.timeout !== "number" || !(hook.timeout > 0)) {
    throw new Error(`hook for ${options.event} / ${options.matcher} has no registered timeout`);
  }
  return {
    command: hook.command,
    timeoutMs: hook.timeout * 1000,
    onFailure: typeof hook.onFailure === "string" ? hook.onFailure : undefined,
  };
}

/**
 * Windows の taskkill /T /F を待つ上限。負荷時の Windows では tree の列挙と終了に 2.5〜3.5 秒かかった
 * (#2177 r1 の実測: 打ち切りの run の所要 5568〜6535ms、外側の上限 3000ms)。上限が無いと後始末が無制限に延びる。
 */
export const TASKKILL_TIMEOUT_MS = 5000;

/**
 * process tree ごと終了させる。Windows は taskkill、POSIX は process group。
 * 戻り値は終了させた pid (Windows は taskkill の出力から読む)。`reapDescendants` に渡す。
 */
export function killProcessTree(pid: number): number[] {
  if (process.platform === "win32") {
    const result = spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
      timeout: TASKKILL_TIMEOUT_MS,
      encoding: "utf8",
    });
    const reported = [...(result.stdout ?? "").matchAll(/PID\s+(\d+)/g)].map((m) => Number(m[1]));
    return [...new Set([pid, ...reported])];
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // 既に終了している。
    }
  }
  return [pid];
}

/** Windows の process 一覧 (pid、親 pid、起動時刻の epoch ms) の上限と、回収を繰り返す回数の上限。 */
export const PROCESS_LIST_TIMEOUT_MS = 20000;
const REAP_MAX_ROUNDS = 10;
const PROCESS_LIST_SCRIPT =
  "Get-CimInstance Win32_Process | ForEach-Object { if ($_.CreationDate) { '{0},{1},{2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } }";

interface ProcessRow {
  pid: number;
  ppid: number;
  createdMs: number;
}

function listProcesses(): Promise<ProcessRow[]> {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", PROCESS_LIST_SCRIPT],
      { windowsHide: true, timeout: PROCESS_LIST_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
      (_error, stdout) => {
        const rows: ProcessRow[] = [];
        for (const line of String(stdout ?? "").split(/\r?\n/)) {
          const [pid, ppid, createdMs] = line.trim().split(",").map(Number);
          if (pid && ppid !== undefined && createdMs) rows.push({ pid, ppid, createdMs });
        }
        resolve(rows);
      },
    );
  });
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Windows で、taskkill /T が取りこぼした子孫を回収する。taskkill は tree を列挙してから終了させるため、
 * 列挙の後に (まだ生きていた) 親が起動した子は終了されず、親の終了後は /T でたどれない (負荷時の実測で再現、
 * #2752)。親が終了しても子の ParentProcessId は残るので、終了させた pid を親に持ち、`sinceMs` 以降に
 * 起動した process を終了させ、新しい子孫が出なくなるまで繰り返す。起動時刻の条件は pid の再利用への備え。
 * POSIX は process group の終了 (`waitForGroupGone`) で足りるので、何もしない。
 */
export async function reapDescendants(killed: number[], sinceMs: number): Promise<void> {
  if (process.platform !== "win32") return;
  const known = new Set(killed);
  const reaped: number[] = [];
  for (let round = 0; round < REAP_MAX_ROUNDS; round++) {
    const found = (await listProcesses()).filter(
      (row) => known.has(row.ppid) && !known.has(row.pid) && row.createdMs >= sinceMs - 1000,
    );
    if (found.length === 0) break;
    for (const row of found) {
      known.add(row.pid);
      reaped.push(row.pid);
      try {
        process.kill(row.pid);
      } catch {
        // 既に終了している。
      }
    }
  }
  // TerminateProcess は非同期なので、回収した process が消えるまで短く待つ。
  for (let i = 0; i < 250 && reaped.some(alive); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** POSIX で、process group (detached で起動した子とその孫) が消えるまで短く待つ。Windows は `reapDescendants` が受け持つ。 */
export async function waitForGroupGone(pid: number | undefined): Promise<void> {
  if (pid === undefined || process.platform === "win32") return;
  for (let i = 0; i < 25; i++) {
    try {
      process.kill(-pid, 0);
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export function runHookUnderHostTimeout(options: HookHostOptions): Promise<HookHostResult> {
  const hook = registeredHook(options);
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(hook.command, {
      cwd: options.cwd,
      shell: true,
      stdio: "ignore",
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    let timedOut = false;
    let settled = false;
    let killed: number[] = [];
    let fallback: NodeJS.Timeout | undefined;
    const finish = (exitCode: number | null, endedAt = Date.now()): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(fallback);
      const failed = timedOut || exitCode === null || (exitCode !== 0 && exitCode !== 2);
      const verdict: HookHostVerdict =
        exitCode === 2
          ? "block"
          : failed
            ? hook.onFailure === "block"
              ? "block"
              : "allow_on_failure"
            : "allow";
      resolve({ verdict, timedOut, elapsedMs: endedAt - started, exitCode });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killed = killProcessTree(child.pid);
      // tree の終了後に exit が来ない場合の保険。
      fallback = setTimeout(() => finish(null), 2000);
      fallback.unref();
    }, hook.timeoutMs);
    child.on("exit", () => {
      if (!timedOut) return;
      clearTimeout(fallback);
      // 孫が残らないよう、process group の終了 (POSIX) を待つ。elapsed はそこで確定し、
      // taskkill が取りこぼした子孫の回収 (Windows) は、終わってから結果を返すが elapsed に含めない。
      void waitForGroupGone(child.pid).then(async () => {
        const endedAt = Date.now();
        await reapDescendants(killed, started);
        finish(null, endedAt);
      });
    });
    child.on("error", () => finish(null));
    child.on("close", (code) => {
      if (!timedOut) finish(code);
    });
  });
}
