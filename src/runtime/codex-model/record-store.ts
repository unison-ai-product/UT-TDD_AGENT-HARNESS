/**
 * 最後の解決結果の保存 (Issue #2939)。
 * 契約: docs/design/harness/L6-function-design/codex-model-series-resolution.md §4.4
 *
 * 置き場は git common dir の下で、全 worktree が共有する。系列ごとに別の file にして、
 * 並行した更新が他の系列の記録を消さないようにする。
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runHookReadOnlyGit } from "../../git/hook-read-only-git.ts";
import { type CodexModelSeries, parseCodexModelId } from "../../shared/codex-model-series.ts";
import type { CodexModelRecord } from "./resolution.ts";

export type CodexModelRoute = "gui" | "cli";

const GIT_TIMEOUT_MS = 5_000;

export interface CodexModelRecordStore {
  readonly read: (series: CodexModelSeries) => CodexModelRecord | undefined;
  readonly write: (series: CodexModelSeries, record: CodexModelRecord) => void;
}

/** `<git common dir>/ut-tdd-runtime/codex-models`。git repository でなければ undefined。 */
export function codexModelRecordRoot(repoRoot: string): string | undefined {
  try {
    const common = runHookReadOnlyGit(["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
    }).trim();
    return common ? join(common, "ut-tdd-runtime", "codex-models") : undefined;
  } catch {
    return undefined;
  }
}

const isTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

/** 形が不正なら undefined (記録なしとして扱う)。 */
export function parseCodexModelRecord(
  text: string,
  series: CodexModelSeries,
): CodexModelRecord | undefined {
  let value: Record<string, unknown> | null;
  try {
    value = JSON.parse(text) as Record<string, unknown> | null;
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const { model, retirementAt, fetchedAt, resolvedAt } = value;
  if (!isTime(fetchedAt) || !isTime(resolvedAt)) return undefined;
  if (retirementAt !== null && !isTime(retirementAt)) return undefined;
  if (model === null) return { model, retirementAt, fetchedAt, resolvedAt };
  if (typeof model !== "string" || parseCodexModelId(model)?.series !== series) return undefined;
  return { model, retirementAt, fetchedAt, resolvedAt };
}

/** root が undefined なら、読み取りは記録なし、書き込みは何もしない。 */
export function createCodexModelRecordStore(
  root: string | undefined,
  route: CodexModelRoute,
  deps: { readonly rename: (from: string, to: string) => void } = { rename: renameSync },
): CodexModelRecordStore {
  const pathOf = (series: CodexModelSeries) => join(root ?? "", route, `${series}.json`);
  const read = (series: CodexModelSeries): CodexModelRecord | undefined => {
    if (root === undefined) return undefined;
    try {
      return parseCodexModelRecord(readFileSync(pathOf(series), "utf8"), series);
    } catch {
      return undefined;
    }
  };
  const write = (series: CodexModelSeries, record: CodexModelRecord): void => {
    if (root === undefined) return;
    const stored = read(series);
    if (stored && Date.parse(stored.fetchedAt) > Date.parse(record.fetchedAt)) return;
    mkdirSync(join(root, route), { recursive: true });
    const temporary = `${pathOf(series)}.${process.pid}-${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(record)}\n`, { encoding: "utf8", flag: "wx" });
      deps.rename(temporary, pathOf(series));
    } finally {
      rmSync(temporary, { force: true });
    }
  };
  return { read, write };
}
