/**
 * ローカルの既定の Vitest worker 数の上限 (issue #1665) の Red (block E)。
 * 契約: docs/design/harness/L6-function-design/snapshot-runner-lock.md §16、
 * oracle: docs/test-design/harness/L7-snapshot-runner-lock-test-design.md §3.5。
 * 対象の新規 module `src/runtime/vitest-worker-cap.ts` は stub を置かず、動的 import の失敗で Red になる
 * (テスト設計 §1 の 2026-12-02 の順序の改訂)。実装 PR (Green) で `it.fails` を `it` に戻す。
 */
import { availableParallelism } from "node:os";
import { describe, expect, it, vi } from "vitest";

interface RedContextAsync {
  expect: typeof expect;
  mode: "red" | "pair";
}

const noop: unknown = new Proxy(() => noop, { get: () => noop, apply: () => noop });

// tests/support/red-pair.ts の async 版。対の通常 it は、同じ準備を最後まで通す。
function redWithPreparationPairAsync(
  name: string,
  body: (t: RedContextAsync) => Promise<void>,
): void {
  it.fails(name, async () => {
    await body({ expect, mode: "red" });
  });
  it(`${name} [preparation pair]`, async () => {
    let completed = false;
    await body({ expect: noop as typeof expect, mode: "pair" });
    completed = true;
    expect(completed).toBe(true);
  });
}

type Resolve = (input: { env: { CI?: string }; cpuCount: number }) => number | undefined;

// Red では実物を読み、対の通常 it では実装に依らない代用 (何もしない関数) を使う。
async function loadResolve(t: RedContextAsync): Promise<Resolve> {
  if (t.mode === "pair") return () => undefined;
  const modulePath = "../src/runtime/vitest-worker-cap.ts";
  const mod = (await import(/* @vite-ignore */ modulePath)) as Record<string, unknown>;
  t.expect(typeof mod.resolveLocalVitestMaxWorkers).toBe("function");
  return mod.resolveLocalVitestMaxWorkers as Resolve;
}

async function loadConfigMaxWorkers(ci: string): Promise<unknown> {
  vi.resetModules();
  vi.stubEnv("CI", ci);
  try {
    const mod = (await import("../vitest.config.ts")) as {
      default: { test?: { maxWorkers?: unknown } };
    };
    return mod.default.test?.maxWorkers;
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
}

describe("local vitest worker cap: block E", () => {
  redWithPreparationPairAsync(
    "U-SNAPLOCK-033: local default workers are min(4, floor(cpus / 2)) with a floor of 1, CI=true keeps the Vitest default",
    async (t) => {
      const resolve = await loadResolve(t);
      const counts = [12, 8, 9, 6, 3, 2, 1, 0, Number.NaN];
      t.expect(counts.map((cpuCount) => resolve({ env: {}, cpuCount }))).toEqual([
        4, 4, 4, 3, 1, 1, 1, 1, 1,
      ]);
      t.expect(resolve({ env: { CI: "true" }, cpuCount: 12 })).toBeUndefined();
      for (const ci of ["1", "false", ""]) {
        t.expect(resolve({ env: { CI: ci }, cpuCount: 12 })).toBe(4);
      }
    },
  );

  redWithPreparationPairAsync(
    "U-SNAPLOCK-034: vitest.config.ts sets test.maxWorkers from the cap outside CI and leaves it unset under CI=true",
    async (t) => {
      const resolve = await loadResolve(t);
      const local = await loadConfigMaxWorkers("");
      t.expect(typeof local).toBe("number");
      t.expect(local).toBe(resolve({ env: { CI: "" }, cpuCount: availableParallelism() }));
      // CI 側も純関数の値と比べる。CI の値そのもの (undefined) は 033 が見る (テスト設計 §4.4b、r1 の FLAG)。
      const ci = await loadConfigMaxWorkers("true");
      t.expect(ci).toBe(resolve({ env: { CI: "true" }, cpuCount: availableParallelism() }));
    },
  );
});
