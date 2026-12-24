/**
 * merge gate の CI 状態の判定 (純粋関数)。
 * 契約: merge-gate-consumer.md §2・§3、同じ check の古い run の扱いは merge-gate-check-run-selection.md §4。
 */

export type CiState = "green" | "failed" | "pending" | "not_run" | "skipped";

interface RollupEntry {
  __typename?: unknown;
  workflowName?: unknown;
  name?: unknown;
  context?: unknown;
  conclusion?: unknown;
  state?: unknown;
  detailsUrl?: unknown;
  startedAt?: unknown;
}

function checkRunId(entry: RollupEntry): string | undefined {
  if (typeof entry.detailsUrl !== "string") return undefined;
  // L6 §2: GitHub Actions job URL だけを URL の構造として解析する。
  let url: URL;
  try {
    url = new URL(entry.detailsUrl);
  } catch {
    return undefined;
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "github.com" ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    return undefined;
  }
  if (entry.detailsUrl !== `https://github.com${url.pathname}` || url.pathname.includes("%")) {
    return undefined;
  }
  return /^\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/job\/\d+$/.exec(url.pathname)?.[1];
}

/** 同じ check 名の重複から最新 run だけを選ぶ。順序を決められなければ undefined。 */
function pickLatestRunEntry(group: RollupEntry[]): RollupEntry | undefined {
  const startedByRun = new Map<string, { time: number; entries: RollupEntry[] }>();
  for (const entry of group) {
    const runId = checkRunId(entry);
    const time = typeof entry.startedAt === "string" ? Date.parse(entry.startedAt) : Number.NaN;
    if (
      entry.__typename !== "CheckRun" ||
      typeof entry.workflowName !== "string" ||
      entry.workflowName === "" ||
      runId === undefined ||
      Number.isNaN(time)
    ) {
      return undefined;
    }
    const current = startedByRun.get(runId);
    if (current) {
      current.time = Math.min(current.time, time);
      current.entries.push(entry);
    } else {
      startedByRun.set(runId, { time, entries: [entry] });
    }
  }
  if (startedByRun.size < 2) return undefined;
  const runs = [...startedByRun.values()].sort((a, b) => b.time - a.time);
  const [latest, next] = runs;
  if (latest === undefined || next === undefined) return undefined;
  if (latest.time === next.time || latest.entries.length !== 1) return undefined;
  return latest.entries[0];
}

function isMissing(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

// CheckRun は conclusion、commit status (StatusContext) は state で判定する。
// どちらでもない entry (未知の __typename を含む) は failed (#2598)。
function entryState(entry: RollupEntry): Exclude<CiState, "not_run"> {
  if (entry.__typename === "StatusContext") {
    if (entry.state === "SUCCESS") return "green";
    const waiting = entry.state === "PENDING" || entry.state === "EXPECTED";
    return waiting || isMissing(entry.state) ? "pending" : "failed";
  }
  if (entry.__typename !== "CheckRun") return "failed";
  if (entry.conclusion === "SUCCESS") return "green";
  if (entry.conclusion === "SKIPPED" || entry.conclusion === "NEUTRAL") return "skipped";
  return isMissing(entry.conclusion) ? "pending" : "failed";
}

function checkName(entry: RollupEntry): string {
  const name = typeof entry.name === "string" ? entry.name : entry.context;
  return typeof name === "string" ? name : "";
}

/** requiredChecks が null なら全エントリを、あればその名前の check だけを判定する。 */
export function evaluateCiState(
  rollup: readonly unknown[],
  requiredChecks: readonly string[] | null = null,
): CiState {
  if (rollup.some((raw) => raw === null || typeof raw !== "object")) return "failed";
  const all = rollup as readonly RollupEntry[];
  const entries = requiredChecks
    ? all.filter((entry) => requiredChecks.includes(checkName(entry)))
    : all;
  const names = new Set(entries.map(checkName));
  if (entries.length === 0 || requiredChecks?.some((name) => !names.has(name))) return "not_run";

  const groups = new Map<string, RollupEntry[]>();
  for (const entry of entries) {
    const workflow = typeof entry.workflowName === "string" ? entry.workflowName : "";
    const key = JSON.stringify([workflow, checkName(entry)]);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  const states = [...groups.values()].map((group) => {
    const selected = group.length === 1 ? group[0] : pickLatestRunEntry(group);
    return selected ? entryState(selected) : "failed";
  });
  return (["failed", "pending", "skipped"] as const).find((s) => states.includes(s)) ?? "green";
}
