import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

/** repo が tracked の git hook を置く場所 (FR-084)。`core.hooksPath` はここを指す。 */
export const TRACKED_HOOKS_PATH = "scripts/git-hooks";

/** `git config --get core.hooksPath` の値。未設定なら null。 */
export type HooksPathReader = (repoRoot: string) => string | null;

export const readCoreHooksPath: HooksPathReader = (repoRoot) => {
  try {
    const value = execFileSync("git", ["config", "--get", "core.hooksPath"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return value === "" ? null : value;
  } catch {
    return null;
  }
};

function normalize(value: string): string {
  return value
    .replaceAll("\\", "/")
    .replace(/^(\.\/)+/, "")
    .replace(/\/+$/, "");
}

/** 設定値が repo の tracked hook directory を指すか。相対 (`scripts/git-hooks`) と、同じ場所を指す絶対 path を受理する。 */
export function pointsAtTrackedHooks(configured: string | null, repoRoot: string): boolean {
  if (configured === null) return false;
  if (normalize(configured) === TRACKED_HOOKS_PATH) return true;
  if (!isAbsolute(configured)) return false;
  return normalize(relative(resolve(repoRoot), resolve(configured))) === TRACKED_HOOKS_PATH;
}

export interface EnsureHooksPathResult {
  status: "set" | "already" | "skipped";
  reason?: string;
}

/**
 * tracked hook を有効にする。repo に `scripts/git-hooks` が無い (consumer など) 場合は何もしない。
 * 設定は local config だけに書く (global には触れない)。
 */
export function ensureTrackedHooksPath(
  repoRoot: string,
  read: HooksPathReader = readCoreHooksPath,
): EnsureHooksPathResult {
  if (!existsSync(join(repoRoot, TRACKED_HOOKS_PATH))) {
    return { status: "skipped", reason: `${TRACKED_HOOKS_PATH} がありません` };
  }
  if (pointsAtTrackedHooks(read(repoRoot), repoRoot)) return { status: "already" };
  try {
    execFileSync("git", ["config", "--local", "core.hooksPath", TRACKED_HOOKS_PATH], {
      cwd: repoRoot,
      stdio: ["ignore", "ignore", "ignore"],
    });
  } catch {
    return { status: "skipped", reason: "git config の書き込みに失敗しました" };
  }
  return { status: "set" };
}
