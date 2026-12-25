import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  evaluateWorkGuardTargets,
  extractEditTargets,
  normalizeRepoRelative,
  resolveForeignEditOverride,
  type WorkGuardTargetsResult,
} from "../runtime/work-guard.ts";

export function parseHookInput<T>(raw: string): T | null {
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, "") || "{}") as T;
  } catch {
    return null;
  }
}

export function hookTargetPaths(
  input: { tool_input?: unknown } | null,
  repoRoot: string,
): string[] {
  return extractEditTargets(input?.tool_input).map((target) =>
    normalizeRepoRelative(target, repoRoot),
  );
}

export function sessionTouchedFilesForGuard(
  repoRoot: string,
  sessionId: string | undefined,
): string[] {
  if (!sessionId) return [];
  const safe = sessionId.replace(/[\\/]+/g, "_");
  const file = join(repoRoot, ".ut-tdd", "logs", "session", `${safe}.jsonl`);
  if (!existsSync(file)) return [];
  const touched: string[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line) as { target?: string };
      if (ev.target) touched.push(...sessionLogTargetCandidates(ev.target, repoRoot));
    } catch {
      // Ignore malformed session-log rows; preflight should keep checking other rows.
    }
  }
  return touched;
}

/**
 * session-log の `target` は `summarize()` (src/runtime/session-log.ts) が書く
 * `${tool_name} ${path}` 形 (path 系ツールのみ、frozen: U-SLOG-007 系)。work-guard が突合する
 * `targetPath` は path 単体なので、生の target をそのまま touched set に入れるだけでは
 * 常に不一致になる (2026-09-24 是正: own-session の apply_patch/write_file が誤って
 * foreign-uncommitted 扱いされていた)。raw 値に加え、先頭の空白区切りトークン (tool_name) を
 * 剥がした残り (= path 候補) も候補に含める。
 */
function sessionLogTargetCandidates(target: string, repoRoot: string): string[] {
  const candidates = [normalizeRepoRelative(target, repoRoot)];
  const spaceIdx = target.indexOf(" ");
  if (spaceIdx > 0) {
    candidates.push(normalizeRepoRelative(target.slice(spaceIdx + 1), repoRoot));
  }
  return candidates;
}

/** 別の session を作業中とみなす、最後の記録からの時間。 */
const ACTIVE_SESSION_MS = 30 * 60 * 1000;
/** hook の session ではない記録 (手動 CLI と session 不明)。 */
const NON_SESSION_LOGS = new Set([
  "ut-tdd-cli.jsonl",
  "unknown.jsonl",
  "cli_unknown-session.jsonl",
]);

/**
 * 別の session が同じ作業木で作業中かを session log から判定する。最後の記録が 30 分以内で、
 * turn の終了 (session_end / forced_stop) でないものを作業中とする。
 */
export function otherSessionActive(
  repoRoot: string,
  sessionId: string | undefined,
  now = Date.now(),
): boolean {
  const dir = join(repoRoot, ".ut-tdd", "logs", "session");
  if (!existsSync(dir)) return false;
  const own = `${(sessionId ?? "").replace(/[\\/]+/g, "_")}.jsonl`;
  return readdirSync(dir).some((name) => {
    if (!name.endsWith(".jsonl") || name === own || NON_SESSION_LOGS.has(name)) return false;
    const lines = readRecentLog(join(dir, name), now).split("\n").reverse();
    for (const line of lines) {
      try {
        const ev = JSON.parse(line) as { ts?: string; event_type?: string };
        if (ev.event_type === "memory_promotion_missed") continue;
        if (ev.event_type === "session_end" || ev.event_type === "forced_stop") return false;
        return now - Date.parse(ev.ts ?? "") <= ACTIVE_SESSION_MS;
      } catch {
        // 空行と壊れ行は読み飛ばす。
      }
    }
    return false;
  });
}

/** 30 分以内に書かれた log の本文。それより古い file は読まずに空を返す。 */
function readRecentLog(file: string, now: number): string {
  const handle = openSync(file, "r");
  try {
    return now - fstatSync(handle).mtimeMs > ACTIVE_SESSION_MS ? "" : readFileSync(handle, "utf8");
  } finally {
    closeSync(handle);
  }
}

function overrideMarkerPath(repoRoot: string): string {
  return join(repoRoot, ".ut-tdd", "state", "foreign-edit-override");
}

/** agent が書ける override marker (`.ut-tdd/state/foreign-edit-override`) の本文 (= 理由) を読む。 */
export function readForeignEditMarker(repoRoot: string): string | null {
  try {
    const marker = overrideMarkerPath(repoRoot);
    return existsSync(marker) ? readFileSync(marker, "utf8") : null;
  } catch {
    return null;
  }
}

/**
 * marker による override を監査 log へ残し、marker を消す (one-shot)。古い marker が残って
 * 以後の編集も通し続けるのを防ぐ。log や削除の失敗は override を妨げない。
 */
export function consumeForeignEditMarker(
  repoRoot: string,
  entry: { target: string; reason: string; sessionId: string },
): void {
  try {
    const audit = join(repoRoot, ".ut-tdd", "logs", "foreign-edit-overrides.jsonl");
    mkdirSync(dirname(audit), { recursive: true });
    appendFileSync(audit, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`);
  } catch {
    // 監査の失敗は通す。
  }
  try {
    rmSync(overrideMarkerPath(repoRoot), { force: true });
  } catch {
    // 削除の失敗は通す。
  }
}

/** CLI の work-guard (hook と preflight) の判定。`marker` が真なら one-shot の marker も使う。 */
export function evaluateRepoWorkGuard(input: {
  repoRoot: string;
  targetPaths: string[];
  uncommittedFiles: string[];
  sessionId: string | undefined;
  env: string | undefined;
  marker: boolean;
}): { result: WorkGuardTargetsResult; override: ReturnType<typeof resolveForeignEditOverride> } {
  const { repoRoot, targetPaths, sessionId } = input;
  const override = resolveForeignEditOverride({
    env: input.env,
    markerReason: input.marker ? readForeignEditMarker(repoRoot) : null,
  });
  const result = evaluateWorkGuardTargets({
    targetPaths,
    uncommittedFiles: input.uncommittedFiles,
    sessionTouchedFiles: sessionTouchedFilesForGuard(repoRoot, sessionId),
    bypass: override.bypass,
    otherSessionActive: otherSessionActive(repoRoot, sessionId),
  });
  if (override.source === "marker" && targetPaths.length > 0) {
    consumeForeignEditMarker(repoRoot, {
      target: targetPaths.join(", "),
      reason: override.reason,
      sessionId: sessionId ?? "unknown",
    });
  }
  if (result.warning) process.stderr.write(`${result.warning}\n`);
  return { result, override };
}
