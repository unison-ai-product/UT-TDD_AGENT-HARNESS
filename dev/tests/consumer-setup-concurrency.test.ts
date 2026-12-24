/**
 * 並んだ setup、初回導入の hook の移行、`.gitignore` の管理範囲。
 * 契約: dev/docs/design/harness/L6-function-design/consumer-runtime-update.md §4.1、setup-solo-team.md の再生成規則。
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, it, vi } from "vitest";
import { checkSetupSmoke } from "../../src/doctor/setup-smoke.ts";
import { nodeSetupDeps } from "../../src/setup/index.ts";
import { canary7SettingsRaw } from "./support/canary7-claude-settings.ts";
import { canary7CodexHooksRaw } from "./support/canary7-codex-hooks.ts";
import {
  copyRuntimeUpdateInstallerCase,
  removeRuntimeUpdateFixtureTree,
} from "./support/consumer-runtime-update-fixture.ts";
import { createSetupRefreshHarness } from "./support/consumer-setup-refresh-harness.ts";
import { describe, heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";

const afterCapture = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));

vi.mock("../../src/setup/runtime-tree-snapshot.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/setup/runtime-tree-snapshot.ts")>();
  return {
    ...actual,
    captureRuntimeTree(root: string) {
      const snapshot = actual.captureRuntimeTree(root);
      const run = afterCapture.run;
      afterCapture.run = undefined;
      run?.();
      return snapshot;
    },
  };
});

const block = (body: string) => `# UT-TDD:skill-assets:start\n${body}\n# UT-TDD:skill-assets:end\n`;
/** canary.14〜16 が書いた管理範囲。 */
const oldIgnore = `node_modules/\n\n${block(".ut-tdd/assets/")}`;
const newIgnore = `node_modules/\n\n${block(".ut-tdd/*\n!.ut-tdd/overrides/\n!.ut-tdd/memory/")}`;

describe("consumer setup: concurrency, first-run hook migration and ignore range", () => {
  let harness: Awaited<ReturnType<typeof createSetupRefreshHarness>>;
  heavyBeforeAll("pack", async () => {
    harness = await createSetupRefreshHarness();
  });
  heavyAfterAll("teardown", () => harness?.remove());

  async function withConsumer(
    check: (input: { root: string; consumerRoot: string; releaseDir: string }) => Promise<void>,
  ): Promise<void> {
    const testCase = copyRuntimeUpdateInstallerCase(harness.fixture);
    try {
      await check(testCase);
    } finally {
      removeRuntimeUpdateFixtureTree(testCase.root);
    }
  }

  it("CANDIDATE-U-RTRECOV-009: a setup that wrote nothing keeps the files of the one that finished", async () => {
    await withConsumer(async (testCase) => {
      const { root, consumerRoot } = testCase;
      const pristine = join(root, "pristine");
      const finished = join(root, "finished");
      cpSync(consumerRoot, pristine, { recursive: true });
      await harness.install(harness.fixture, testCase);
      renameSync(consumerRoot, finished);
      renameSync(pristine, consumerRoot);
      // 後の setup が写しを取った直後に、先の setup の結果を同じ path へ置く。
      // .git は同じ内容で read-only なので写さない。
      afterCapture.run = () =>
        cpSync(finished, consumerRoot, {
          recursive: true,
          filter: (source) => basename(source) !== ".git",
        });

      await expect(harness.install(harness.fixture, testCase)).rejects.toThrow(
        "consumer_runtime_identity_mismatch",
      );
      expect(afterCapture.run).toBeUndefined();
      for (const path of [
        ".ut-tdd/runtime/activation/active.json",
        ".ut-tdd/bin/ut-tdd.mjs",
        "AGENTS.md",
      ])
        expect(existsSync(join(consumerRoot, path)), path).toBe(true);
    });
  });

  it("CANDIDATE-U-RTRECOV-010: the first install migrates committed canary.7 hooks", async () => {
    await withConsumer(async (testCase) => {
      const { consumerRoot } = testCase;
      for (const [path, text] of [
        [".claude/settings.json", canary7SettingsRaw],
        [".codex/hooks.json", canary7CodexHooksRaw],
      ] as const) {
        mkdirSync(join(consumerRoot, path, ".."), { recursive: true });
        writeFileSync(join(consumerRoot, path), text);
      }

      await harness.install(harness.fixture, testCase);

      expect(checkSetupSmoke(nodeSetupDeps(consumerRoot)).messages).toEqual([
        expect.stringContaining("setup-smoke - OK"),
      ]);
    });
  });

  it("CANDIDATE-U-CICONS-020: the ignore range keeps overrides and memory visible to git", async () => {
    await withConsumer(async (testCase) => {
      const { consumerRoot } = testCase;
      const ignorePath = join(consumerRoot, ".gitignore");
      writeFileSync(ignorePath, oldIgnore);
      await harness.install(harness.fixture, testCase);
      expect(readFileSync(ignorePath, "utf8")).toBe(newIgnore);

      for (const path of ["overrides/o.json", "memory/a.md", "state/s.json", "cache/c.txt"]) {
        mkdirSync(join(consumerRoot, ".ut-tdd", path, ".."), { recursive: true });
        writeFileSync(join(consumerRoot, ".ut-tdd", path), "{}\n");
      }
      const visible = execFileSync("git", ["status", "--porcelain", "-uall", "--", ".ut-tdd"], {
        cwd: consumerRoot,
        encoding: "utf8",
      });
      expect(visible.trim().split("\n").sort()).toEqual([
        "?? .ut-tdd/memory/a.md",
        "?? .ut-tdd/overrides/o.json",
      ]);

      // 版上げと同版再実行は、同じ書き手で旧形の範囲を置き換える。
      writeFileSync(ignorePath, oldIgnore);
      await harness.install(harness.fixture, testCase);
      expect(readFileSync(ignorePath, "utf8")).toBe(newIgnore);
    });
  });
});
