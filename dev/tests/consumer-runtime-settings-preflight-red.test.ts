import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import * as setupApi from "../../src/setup/index.ts";
import {
  copyRuntimeUpdateInstallerCase,
  createRuntimeUpdateFixture,
  type RuntimeFixture,
  removeRuntimeUpdateFixtureTree,
  runtimeUpdateActivePointer,
  snapshotRuntimeUpdateTree,
} from "./support/consumer-runtime-update-fixture.ts";
import { createRuntimeUpdateOracleRunner } from "./support/consumer-runtime-update-red-helper.ts";
import { describe, heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";

describe("consumer runtime settings preflight Red", () => {
  let fixture: RuntimeFixture;

  heavyBeforeAll("pack", async () => {
    fixture = await createRuntimeUpdateFixture();
  });

  heavyAfterAll("teardown", () => {
    if (fixture) removeRuntimeUpdateFixtureTree(fixture.root);
  });

  const installRuntime = (
    releaseFixture: RuntimeFixture,
    options: {
      readonly consumerRoot: string;
      readonly fault?: (barrier: string) => void;
      readonly setupDeps?: () => setupApi.SetupDeps;
    },
  ) =>
    setupApi.installConsumerRuntimeRelease({
      releaseDirectory: releaseFixture.releaseDir,
      expectedConsumerDigest: releaseFixture.anchor,
      consumerRoot: options.consumerRoot,
      tag: releaseFixture.tag,
      executingModulePath: join(
        releaseFixture.releaseDir,
        setupApi.releaseArtifactFileNames(releaseFixture.tag).compiledEsm,
      ),
      runtimeOnly: true,
      ...(options.fault ? { fault: options.fault } : {}),
      ...(options.setupDeps ? { setupDeps: options.setupDeps } : {}),
    });
  const runOracle = createRuntimeUpdateOracleRunner(() => fixture, installRuntime);

  it.fails("U-RTUPD-016: update rejects invalid UTF-8 and NUL before publishing", async () => {
    for (const [bytes, reason] of [
      [Buffer.from([0x7b, 0x22, 0xff, 0x7d]), "invalid UTF-8"],
      [Buffer.from('{"note":"a\0b"}', "utf8"), "NUL byte is not allowed"],
    ] as const) {
      let treeBefore: string[] = [];
      await runOracle({
        beforeUpdate: ({ consumerRoot }) => {
          const settings = join(consumerRoot, ".claude", "settings.json");
          mkdirSync(dirname(settings), { recursive: true });
          writeFileSync(settings, bytes);
          treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
        },
        installUpdate: (nextFixture, { consumerRoot }) =>
          installRuntime(nextFixture, {
            consumerRoot,
            setupDeps: () => setupApi.nodeSetupDeps(realpathSync.native(consumerRoot)),
          }),
        expectUpdateError: (error, { consumerRoot, priorPointer }) => {
          const relativePath = join(".claude", "settings.json");
          expect(String(error)).toContain(`${relativePath}: ${reason}`);
          expect(readFileSync(priorPointer.path)).toEqual(priorPointer.bytes);
          expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
        },
      });
    }
  });

  it.fails("U-RTUPD-017: same-version replay rejects invalid settings instead of returning already-installed", async () => {
    const testCase = copyRuntimeUpdateInstallerCase(fixture);
    try {
      await installRuntime(fixture, { consumerRoot: testCase.consumerRoot });
      const settings = join(testCase.consumerRoot, ".claude", "settings.json");
      mkdirSync(dirname(settings), { recursive: true });
      writeFileSync(settings, Buffer.from([0x7b, 0x22, 0xff, 0x7d]));
      const pointerBefore = runtimeUpdateActivePointer(testCase.consumerRoot);
      const treeBefore = snapshotRuntimeUpdateTree(testCase.consumerRoot);
      let error: unknown;
      try {
        await installRuntime(fixture, {
          consumerRoot: testCase.consumerRoot,
          setupDeps: () => setupApi.nodeSetupDeps(realpathSync.native(testCase.consumerRoot)),
        });
      } catch (caught) {
        error = caught;
      }
      expect(String(error)).toContain(`${join(".claude", "settings.json")}: invalid UTF-8`);
      expect(runtimeUpdateActivePointer(testCase.consumerRoot).bytes).toEqual(pointerBefore.bytes);
      expect(snapshotRuntimeUpdateTree(testCase.consumerRoot)).toEqual(treeBefore);
    } finally {
      removeRuntimeUpdateFixtureTree(testCase.root);
    }
  });

  it.fails("U-RTUPD-018: invalid JSON diagnostics do not expose the settings body", async () => {
    const marker = "FAKE_SECRET_MARKER_RTUPD_018";
    let treeBefore: string[] = [];
    await runOracle({
      beforeUpdate: ({ consumerRoot }) => {
        const settings = join(consumerRoot, ".claude", "settings.json");
        mkdirSync(dirname(settings), { recursive: true });
        writeFileSync(settings, `{"note":"${marker}",}`, "utf8");
        treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: (nextFixture, { consumerRoot }) =>
        installRuntime(nextFixture, {
          consumerRoot,
          setupDeps: () => setupApi.nodeSetupDeps(realpathSync.native(consumerRoot)),
        }),
      expectUpdateError: (error, { consumerRoot, priorPointer }) => {
        const message = String(error);
        expect(message).toContain(`${join(".claude", "settings.json")}: invalid JSON`);
        expect(message).not.toContain(marker);
        expect(readFileSync(priorPointer.path)).toEqual(priorPointer.bytes);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
      },
    });
  });

  it.fails("U-RTUPD-019: root, hooks, and consumer event schemas are checked", async () => {
    for (const [text, reason] of [
      ["[]", "expected JSON object"],
      ['{"hooks":[]} ', "hooks must be an object"],
      ['{"hooks":{"CustomEvent":{"command":"echo"}}}', "hooks event value must be an array"],
    ] as const) {
      let treeBefore: string[] = [];
      await runOracle({
        beforeUpdate: ({ consumerRoot }) => {
          const settings = join(consumerRoot, ".claude", "settings.json");
          mkdirSync(dirname(settings), { recursive: true });
          writeFileSync(settings, text, "utf8");
          treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
        },
        installUpdate: (nextFixture, { consumerRoot }) =>
          installRuntime(nextFixture, {
            consumerRoot,
            setupDeps: () => setupApi.nodeSetupDeps(realpathSync.native(consumerRoot)),
          }),
        expectUpdateError: (error, { consumerRoot, priorPointer }) => {
          expect(String(error)).toContain(`${join(".claude", "settings.json")}: ${reason}`);
          expect(readFileSync(priorPointer.path)).toEqual(priorPointer.bytes);
          expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
        },
      });
    }
  });

  it.fails("U-RTUPD-020: a read-only generated settings target blocks publish before mutation", async () => {
    let treeBefore: string[] = [];
    await runOracle({
      beforeUpdate: ({ consumerRoot }) => {
        expect(existsSync(join(consumerRoot, ".codex", "hooks.json"))).toBe(false);
        treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: (nextFixture, { consumerRoot }) =>
        installRuntime(nextFixture, {
          consumerRoot,
          setupDeps: () => {
            const deps = setupApi.nodeSetupDeps(realpathSync.native(consumerRoot));
            return Object.assign(deps, {
              assertWritable: (path: string) => {
                const relativePath = join(".codex", "hooks.json");
                if (path.endsWith(relativePath))
                  throw new Error(`${relativePath}: settings parent not writable`);
              },
            });
          },
        }),
      expectUpdateError: (error, { consumerRoot, priorPointer }) => {
        const relativePath = join(".codex", "hooks.json");
        expect(String(error)).toContain(`${relativePath}: settings parent not writable`);
        expect(readFileSync(priorPointer.path)).toEqual(priorPointer.bytes);
        expect(existsSync(join(consumerRoot, relativePath))).toBe(false);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
      },
    });
  });
});
