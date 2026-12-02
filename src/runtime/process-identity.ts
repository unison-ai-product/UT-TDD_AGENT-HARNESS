// 単一の pid の identity (process の開始時刻) の観測 (issue #1665)。
// 契約: docs/design/harness/L6-function-design/snapshot-runner-lock.md §11 の前提と §14 の 4。
// 同じ process に対して、生きている間ずっと同じ startToken を返す (正規化した値)。
// Windows は CIM の CreationDate、Linux は /proc/<pid>/stat の starttime、その他は `ps -o lstart=`。
// timeout は 15 秒 (設計 §14 の 4)、再試行しない。観測できないときは "query_failed"、process が無いときは null。

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { ProcessObservation } from "./snapshot-runner-lock.ts";

const TIMEOUT_MS = 15_000;

/** /proc/<pid>/stat の starttime (22 番目の値)。comm に空白や括弧が入っても最後の ')' から数える。 */
export function linuxStartTimeFromStat(stat: string): string | null {
  const close = stat.lastIndexOf(")");
  if (close < 0) return null;
  const fields = stat
    .slice(close + 2)
    .trim()
    .split(/\s+/);
  // fields[0] は state (3 番目の値)。starttime は 22 番目なので fields[19]。
  const value = fields[19];
  return value !== undefined && /^[0-9]+$/.test(value) ? value : null;
}

function observeLinux(pid: number): ProcessObservation {
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch (error) {
    return (error as { code?: string }).code === "ENOENT" ? null : "query_failed";
  }
  const start = linuxStartTimeFromStat(stat);
  if (start === null) return "query_failed";
  let boot = "";
  try {
    boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  } catch {
    // boot_id が読めない環境では starttime だけで識別する。
  }
  return { pid, startToken: `linux:${boot}:${start}` };
}

function observeWindows(pid: number): ProcessObservation {
  const script =
    `$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' -ErrorAction Stop; ` +
    "if ($null -eq $p) { 'NONE' } else { $p.CreationDate.ToUniversalTime().ToString('o') }";
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", timeout: TIMEOUT_MS, windowsHide: true },
  );
  if (result.error || result.status !== 0) return "query_failed";
  const out = result.stdout.trim();
  if (out === "NONE") return null;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(out)) return "query_failed";
  return { pid, startToken: `win32:${out}` };
}

function observePs(pid: number): ProcessObservation {
  const result = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], {
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    env: { ...process.env, LC_ALL: "C" },
  });
  if (result.error) return "query_failed";
  const out = result.stdout.trim().replace(/\s+/g, " ");
  if (result.status !== 0) return out === "" ? null : "query_failed";
  if (out === "") return null;
  return { pid, startToken: `ps:${out}` };
}

export function observeProcessIdentity(
  pid: number,
  platform: NodeJS.Platform = process.platform,
): ProcessObservation {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (platform === "win32") return observeWindows(pid);
  if (platform === "linux") return observeLinux(pid);
  return observePs(pid);
}
