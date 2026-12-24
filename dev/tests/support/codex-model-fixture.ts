import type {
  CodexModelListOutput,
  CodexModelPorts,
  CodexModelRecord,
} from "../../../src/runtime/codex-model/resolution.ts";
import type { CodexModelSeries } from "../../../src/shared/codex-model-series.ts";

/** Issue #2939 の fixture。実 Codex、実ネットワーク、実 `~/.codex` は使わない。 */
export const NOW = new Date("2026-12-22T12:00:00.000Z");
export const HOUR_MS = 60 * 60_000;
export const DAY_MS = 24 * HOUR_MS;

export interface ListedModel {
  readonly slug: string;
  readonly visibility?: string;
  readonly upgrade?: { readonly retirement_at?: string } | null;
}

const show = (slug: string): ListedModel => ({ slug, visibility: "list", upgrade: null });
const hide = (slug: string): ListedModel => ({ slug, visibility: "hide", upgrade: null });

/** 一覧 A (最新)。 */
export const LIST_A: readonly ListedModel[] = [
  show("gpt-6.3-astra"),
  show("gpt-6.2-astra"),
  show("gpt-6.2-sol"),
  hide("gpt-reserve"),
  show("gpt-6.1-terra"),
  show("gpt-6.1-sol"),
  show("gpt-6-luna"),
  show("gpt-5.6-luna"),
  hide("gpt-5.6-sol"),
  hide("codex-auto-review"),
];

/** 一覧 B (engine に同梱の古い一覧)。 */
export const LIST_B: readonly ListedModel[] = [
  show("gpt-6-astra"),
  show("gpt-6.1-sol"),
  show("gpt-6-sol"),
  show("gpt-6-terra"),
  show("gpt-5.6-luna"),
];

export const listJson = (models: readonly ListedModel[]): string => JSON.stringify({ models });

export const cacheJson = (models: readonly ListedModel[], fetchedAt: Date): string =>
  JSON.stringify({ fetched_at: fetchedAt.toISOString(), client_version: "0.0.0", models });

/** 今回更新された一覧。 */
export const refreshedOutput = (
  models: readonly ListedModel[],
  at: Date = NOW,
): CodexModelListOutput => ({
  stdout: listJson(models),
  cacheText: cacheJson(models, at),
  endedAt: at,
});

/** 更新できず、同梱の一覧だけが返った場合。 */
export const bundledOutput = (
  models: readonly ListedModel[] = LIST_B,
  at: Date = NOW,
): CodexModelListOutput => ({ stdout: listJson(models), cacheText: undefined, endedAt: at });

export const recordOf = (
  model: string | null,
  ageMs = 0,
  retirementAt: string | null = null,
): CodexModelRecord => {
  const at = new Date(NOW.getTime() - ageMs).toISOString();
  return { model, retirementAt, fetchedAt: at, resolvedAt: at };
};

export type RecordTable = Partial<Record<CodexModelSeries, CodexModelRecord>>;

export interface MemoryPorts extends CodexModelPorts {
  readonly gui: RecordTable;
  readonly calls: { fetch: number };
}

export function memoryPorts(options: {
  readonly outputs?: ReadonlyArray<CodexModelListOutput | undefined>;
  readonly gui?: RecordTable;
  readonly now?: () => Date;
}): MemoryPorts {
  const gui: RecordTable = { ...options.gui };
  const calls = { fetch: 0 };
  return {
    gui,
    calls,
    fetchList: () => {
      const output = options.outputs?.[calls.fetch];
      calls.fetch += 1;
      return output;
    },
    readRecord: (series) => gui[series],
    writeRecord: (series, record) => {
      gui[series] = record;
    },
    now: options.now ?? (() => NOW),
  };
}
