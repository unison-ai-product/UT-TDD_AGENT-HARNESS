import { defineConfig } from "vitest/config";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { resolveLocalVitestMaxWorkers } from "./src/runtime/vitest-worker-cap.ts";

const assertionRequiredRunner = fileURLToPath(
  new URL("./tests/support/vitest-assertion-required-runner.mjs", import.meta.url),
);
const assertionRequiredExport = fileURLToPath(
  new URL("./tests/support/vitest-assertion-required-export.mjs", import.meta.url),
);

// testTimeout は既定 30 秒。Windows CI の job だけ UT_TDD_VITEST_TEST_TIMEOUT_MS (30000〜120000) で広げる。
// 不正・範囲外の値は 30 秒に戻す (無制限にはしない)。
export function resolveVitestTestTimeoutMs(env: Record<string, string | undefined>): number {
  const raw = env.UT_TDD_VITEST_TEST_TIMEOUT_MS;
  const value = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  return value >= 30_000 && value <= 120_000 ? value : 30_000;
}

// ローカルの既定の worker 数の上限 (issue #1665、docs/design/harness/L6-function-design/vitest-worker-cap.md)。
// CI=true では undefined (Vitest の既定のまま)。明示の --maxWorkers は Vitest の仕様で config より優先する。
const localMaxWorkers = resolveLocalVitestMaxWorkers({
  env: process.env,
  cpuCount: availableParallelism(),
});

export default defineConfig({
  resolve: {
    alias: [{ find: /^vitest$/, replacement: assertionRequiredExport }],
  },
  cacheDir: process.env.UT_TDD_VITEST_CACHE_DIR ?? "node_modules/.vite",
  test: {
    runner: assertionRequiredRunner,
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules/**", "dist/**", "coverage/**", ".git/**", "**/.ut-tdd/**"],
    testTimeout: resolveVitestTestTimeoutMs(process.env),
    ...(localMaxWorkers === undefined ? {} : { maxWorkers: localMaxWorkers }),
    setupFiles: ["tests/windows-hide-setup.ts", "tests/claude-probe-fence-setup.ts"],
    globalSetup: ["tests/global-setup.ts"],
    coverage: {
      reporter: ["text", "html", "clover", "json-summary"],
    },
  },
});
