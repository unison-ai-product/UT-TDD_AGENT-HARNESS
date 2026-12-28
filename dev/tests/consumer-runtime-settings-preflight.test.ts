import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { expect, it, vi } from "vitest";
import * as setupApi from "../../src/setup/index.ts";
import { canary7SettingsRaw } from "./support/canary7-claude-settings.ts";
import {
  copyRuntimeUpdateInstallerCase,
  createRuntimeUpdateFixture,
  type RuntimeFixture,
  removeRuntimeUpdateFixtureTree,
  runtimeUpdateActivePointer,
  snapshotRuntimeUpdateTree,
} from "./support/consumer-runtime-update-fixture.ts";
import { runtimePointerIo } from "./support/consumer-runtime-update-fs-spy.ts";
import { createRuntimeUpdateOracleRunner } from "./support/consumer-runtime-update-red-helper.ts";
import { describe, heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const { createRuntimeUpdateFsSpy } = await import("./support/consumer-runtime-update-fs-spy.ts");
  return createRuntimeUpdateFsSpy(actual);
});

describe("consumer runtime settings preflight", () => {
  let fixture: RuntimeFixture;

  heavyBeforeAll("pack", async () => {
    fixture = await createRuntimeUpdateFixture();
  });

  heavyAfterAll("teardown", () => {
    if (fixture) removeRuntimeUpdateFixtureTree(fixture.root);
  });

  const installRuntime = (
    releaseFixture: RuntimeFixture,
    installOptions: {
      readonly consumerRoot: string;
      readonly fault?: (barrier: string) => void;
      readonly updateWorktree?: boolean;
      readonly isLinkedWorktree?: boolean;
      readonly runtimeOnly?: boolean;
      readonly setupDeps?: () => setupApi.SetupDeps;
    },
  ) =>
    setupApi.installConsumerRuntimeRelease({
      releaseDirectory: releaseFixture.releaseDir,
      expectedConsumerDigest: releaseFixture.anchor,
      consumerRoot: installOptions.consumerRoot,
      tag: releaseFixture.tag,
      executingModulePath: join(
        releaseFixture.releaseDir,
        setupApi.releaseArtifactFileNames(releaseFixture.tag).compiledEsm,
      ),
      runtimeOnly: installOptions.runtimeOnly ?? true,
      ...(installOptions.fault ? { fault: installOptions.fault } : {}),
      ...(installOptions.updateWorktree ? { updateWorktree: true } : {}),
      ...(installOptions.isLinkedWorktree ? { isLinkedWorktree: true } : {}),
      ...(installOptions.setupDeps ? { setupDeps: installOptions.setupDeps } : {}),
    });
  const runOracle = createRuntimeUpdateOracleRunner(() => fixture, installRuntime);

  it("linked worktree setup installs without inspecting invalid consumer settings", async () => {
    const testCase = copyRuntimeUpdateInstallerCase(fixture);
    const worktreeRoot = join(testCase.root, "settings-preflight-worktree");
    try {
      await installRuntime(fixture, { consumerRoot: testCase.consumerRoot });
      execFileSync("git", ["worktree", "add", "--quiet", worktreeRoot, "HEAD"], {
        cwd: testCase.consumerRoot,
      });
      const settings = join(worktreeRoot, ".claude", "settings.json");
      mkdirSync(dirname(settings), { recursive: true });
      writeFileSync(settings, '{"hooks":{"Broken":"invalid"}}\n', "utf8");
      const before = readFileSync(settings);
      const result = await setupApi.setupConsumerWorktreeRuntime({
        currentRoot: testCase.consumerRoot,
        worktreePath: worktreeRoot,
        releaseDirectory: fixture.releaseDir,
        expectedConsumerDigest: fixture.anchor,
      });
      expect(result.status).toBe("installed");
      expect(readFileSync(settings)).toEqual(before);
      expect(runtimeUpdateActivePointer(worktreeRoot).bytes).not.toEqual(Buffer.alloc(0));
    } finally {
      removeRuntimeUpdateFixtureTree(testCase.root);
    }
  });

  it("U-RTUPD-015: rejects a main runtime update with a missing launcher before changing the tree", async () => {
    let treeBefore: string[] = [];
    await runOracle({
      beforeUpdate: ({ consumerRoot }) => {
        unlinkSync(join(consumerRoot, ".ut-tdd", "bin", "ut-tdd.mjs"));
        treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
      },
      expectUpdateError: (error, { consumerRoot, priorPointer }) => {
        expect(error).toHaveProperty("message", "consumer_runtime_setup_snapshot:launcher");
        expect(readFileSync(priorPointer.path)).toEqual(priorPointer.bytes);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
      },
    });
  });

  it("U-RTUPD-017: update rejects invalid settings before publishing the new runtime", async () => {
    let secondPriorBytes = Buffer.alloc(0);
    await runOracle({
      beforeUpdate: ({ consumerRoot, priorPointer }) => {
        const settings = join(consumerRoot, ".claude", "settings.json");
        mkdirSync(dirname(settings), { recursive: true });
        writeFileSync(settings, '{"hooks":{"Custom":"invalid"}}\n', "utf8");
        secondPriorBytes = readFileSync(priorPointer.path);
      },
      expectUpdateError: (error, { priorPointer }) => {
        expect(String(error)).toContain("settings.json");
        expect(readFileSync(priorPointer.path)).toEqual(secondPriorBytes);
      },
    });

    let treeBefore = [] as string[];
    let priorBytes = Buffer.alloc(0);
    let claudeSettingsBytes = Buffer.alloc(0);
    let codexSettingsBytes = Buffer.alloc(0);
    await runOracle({
      beforeUpdate: ({ consumerRoot, priorPointer }) => {
        const claudeSettings = join(consumerRoot, ".claude", "settings.json");
        const codexSettings = join(consumerRoot, ".codex", "hooks.json");
        mkdirSync(dirname(claudeSettings), { recursive: true });
        mkdirSync(dirname(codexSettings), { recursive: true });
        claudeSettingsBytes = Buffer.from(canary7SettingsRaw, "utf8");
        writeFileSync(claudeSettings, claudeSettingsBytes);
        const legacyCodexSettings = JSON.parse(
          setupApi.nodeSetupDeps(realpathSync.native(consumerRoot)).templates[
            "adapter/.codex/hooks.json"
          ] ?? "{}",
        ) as {
          hooks: { SessionStart: Array<{ hooks: Array<{ timeout?: number }> }> };
        };
        const sessionStartHook = legacyCodexSettings.hooks.SessionStart[0]?.hooks[0];
        if (!sessionStartHook) throw new Error("codex-session-start-hook-missing");
        sessionStartHook.timeout = 5;
        codexSettingsBytes = Buffer.from(`${JSON.stringify(legacyCodexSettings, null, 2)}\n`);
        writeFileSync(codexSettings, codexSettingsBytes);
        priorBytes = readFileSync(priorPointer.path);
        treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: (nextFixture, { consumerRoot, fault }) =>
        installRuntime(nextFixture, {
          consumerRoot,
          ...(fault ? { fault } : {}),
          setupDeps: () => {
            const deps = setupApi.nodeSetupDeps(realpathSync.native(consumerRoot));
            const legacyCodexSettings = JSON.parse(codexSettingsBytes.toString("utf8")) as {
              hooks: { SessionStart: Array<{ hooks: Array<{ timeout?: number }> }> };
            };
            return {
              ...deps,
              templates: {
                ...deps.templates,
                "adapter/.codex/hooks.json": `${JSON.stringify(legacyCodexSettings, null, 2)}\n`,
              },
              assertWritable: (path) => {
                const relativePath = join(".codex", "hooks.json");
                if (path.endsWith(relativePath)) {
                  throw new Error(`${relativePath}: settings not writable`);
                }
                deps.assertWritable?.(path);
              },
            };
          },
        }),
      expectUpdateError: (error, { consumerRoot, priorPointer }) => {
        const claudeSettings = join(consumerRoot, ".claude", "settings.json");
        const codexSettings = join(consumerRoot, ".codex", "hooks.json");
        const relativePath = join(".codex", "hooks.json");
        expect(String(error)).toContain(`${relativePath}: settings not writable`);
        expect(readFileSync(priorPointer.path)).toEqual(priorBytes);
        expect(readFileSync(claudeSettings)).toEqual(claudeSettingsBytes);
        expect(readFileSync(codexSettings)).toEqual(codexSettingsBytes);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
      },
    });
  });

  it("U-RTUPD-016/017: update rejects invalid UTF-8 and NUL before publish", async () => {
    for (const [bytes, reason] of [
      [Buffer.from([0x7b, 0x22, 0xff, 0x7d]), "invalid UTF-8"],
      [Buffer.from('{"note":"a\0b"}', "utf8"), "NUL byte is not allowed"],
    ] as const) {
      let treeBefore = [] as string[];
      await runOracle({
        beforeUpdate: ({ consumerRoot }) => {
          const settings = join(consumerRoot, ".claude", "settings.json");
          mkdirSync(dirname(settings), { recursive: true });
          writeFileSync(settings, bytes);
          treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
        },
        expectUpdateError: (error, { consumerRoot, priorPointer }) => {
          const relativePath = join(".claude", "settings.json");
          expect(String(error)).toContain(`${relativePath}: ${reason}`);
          expect(readFileSync(priorPointer.path)).toEqual(priorPointer.bytes);
          expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
        },
      });
    }
  });

  it("U-RTUPD-017: same-version replay rejects invalid settings instead of returning already-installed", async () => {
    for (const useSetupDeps of [false, true]) {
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
            ...(useSetupDeps
              ? {
                  setupDeps: () =>
                    setupApi.nodeSetupDeps(realpathSync.native(testCase.consumerRoot)),
                }
              : {}),
          });
        } catch (caught) {
          error = caught;
        }
        expect(String(error)).toContain(`${join(".claude", "settings.json")}: invalid UTF-8`);
        expect(runtimeUpdateActivePointer(testCase.consumerRoot).bytes).toEqual(
          pointerBefore.bytes,
        );
        expect(snapshotRuntimeUpdateTree(testCase.consumerRoot)).toEqual(treeBefore);
      } finally {
        removeRuntimeUpdateFixtureTree(testCase.root);
      }
    }
  });

  it("U-RTUPD-018: update JSON diagnostics do not expose the settings body", async () => {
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

  it("U-RTUPD-019: update checks root, hooks, and consumer event schemas", async () => {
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

  it("U-RTUPD-020: update rejects an unwritable generated settings target before publish", async () => {
    let treeBefore = [] as string[];
    await runOracle({
      beforeUpdate: ({ consumerRoot }) => {
        expect(existsSync(join(consumerRoot, ".codex", "hooks.json"))).toBe(false);
        treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: (nextFixture, { consumerRoot, fault }) =>
        installRuntime(nextFixture, {
          consumerRoot,
          ...(fault ? { fault } : {}),
          setupDeps: () => {
            const deps = setupApi.nodeSetupDeps(realpathSync.native(consumerRoot));
            return {
              ...deps,
              assertWritable: (path) => {
                const relativePath = join(".codex", "hooks.json");
                if (path.endsWith(relativePath)) {
                  throw new Error(`${relativePath}: settings parent not writable`);
                }
                deps.assertWritable?.(path);
              },
            };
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

  it("U-SHOOK-006: install, update, and replay preflight only the settings paths that will be written", async () => {
    const claudePath = join(".claude", "settings.json");
    const codexPath = join(".codex", "hooks.json");
    const allSettingsPaths = [claudePath, codexPath];
    const seedSettings = (
      consumerRoot: string,
      options: { readonly claude: "legacy" | "installed"; readonly codex: "empty" | "installed" },
    ) => {
      const claudeSettings = join(consumerRoot, claudePath);
      const codexSettings = join(consumerRoot, codexPath);
      const templates = setupApi.nodeSetupDeps(realpathSync.native(consumerRoot)).templates;
      const installedClaude = templates["adapter/.claude/settings.json"];
      const installedCodex = templates["adapter/.codex/hooks.json"];
      if (installedClaude === undefined || installedCodex === undefined)
        throw new Error("consumer-settings-template-missing");
      mkdirSync(dirname(claudeSettings), { recursive: true });
      mkdirSync(dirname(codexSettings), { recursive: true });
      writeFileSync(
        claudeSettings,
        options.claude === "legacy" ? canary7SettingsRaw : installedClaude,
        "utf8",
      );
      writeFileSync(
        codexSettings,
        options.codex === "empty" ? `${JSON.stringify({ hooks: {} }, null, 2)}\n` : installedCodex,
        "utf8",
      );
    };
    const recordingSetupDeps = (consumerRoot: string, checks: string[]) => {
      const deps = setupApi.nodeSetupDeps(realpathSync.native(consumerRoot));
      return {
        ...deps,
        assertWritable: (path: string) => {
          checks.push(relative(consumerRoot, path));
          deps.assertWritable?.(path);
        },
      };
    };
    const assertWriteIntent = (
      checks: string[],
      written: readonly string[],
      expectedPaths: readonly string[],
    ) => {
      expect([...new Set(checks)].sort()).toEqual([...expectedPaths].sort());
      expect(written.filter((path) => allSettingsPaths.includes(path)).sort()).toEqual(
        [...expectedPaths].sort(),
      );
    };

    const initialCase = copyRuntimeUpdateInstallerCase(fixture);
    try {
      seedSettings(initialCase.consumerRoot, { claude: "legacy", codex: "installed" });
      const checks: string[] = [];
      const result = await installRuntime(fixture, {
        consumerRoot: initialCase.consumerRoot,
        runtimeOnly: false,
        setupDeps: () => recordingSetupDeps(initialCase.consumerRoot, checks),
      });
      expect(result.status).toBe("installed");
      if (result.status === "installed")
        assertWriteIntent(checks, result.setup.written, [claudePath]);
    } finally {
      removeRuntimeUpdateFixtureTree(initialCase.root);
    }

    let updateChecks: string[] = [];
    let updateWritten: readonly string[] = [];
    await runOracle({
      beforeUpdate: ({ consumerRoot }) =>
        seedSettings(consumerRoot, { claude: "legacy", codex: "empty" }),
      installUpdate: async (nextFixture, { consumerRoot }) => {
        updateChecks = [];
        const result = await installRuntime(nextFixture, {
          consumerRoot,
          setupDeps: () => recordingSetupDeps(consumerRoot, updateChecks),
        });
        if (result.status === "installed") updateWritten = result.setup.written;
        return result;
      },
      afterUpdate: () => assertWriteIntent(updateChecks, updateWritten, allSettingsPaths),
    });

    const replayCase = copyRuntimeUpdateInstallerCase(fixture);
    try {
      await installRuntime(fixture, { consumerRoot: replayCase.consumerRoot });
      seedSettings(replayCase.consumerRoot, { claude: "installed", codex: "empty" });
      const checks: string[] = [];
      const result = await installRuntime(fixture, {
        consumerRoot: replayCase.consumerRoot,
        setupDeps: () => recordingSetupDeps(replayCase.consumerRoot, checks),
      });
      expect(result.status).toBe("already-installed");
      if (result.status === "already-installed")
        assertWriteIntent(checks, result.written ?? [], [codexPath]);
    } finally {
      removeRuntimeUpdateFixtureTree(replayCase.root);
    }
  });

  it.fails("U-SHOOK-007: source update and rollback keep records visible without restoring optional consumer files", async () => {
    const visibleRecords = [
      ".ut-tdd/audit/redteam/issue-3205.json",
      ".ut-tdd/evidence/issue-3205.json",
      ".ut-tdd/handover/provider/issue-3205.json",
      ".ut-tdd/review/issue-3205.md",
    ];
    const runUsePaths = [
      ".ut-tdd/bin/ut-tdd.mjs",
      ".ut-tdd/runtime/entry.mjs",
      ".ut-tdd/assets/skill.md",
      ".ut-tdd/harness.db",
      ".ut-tdd/harness.db-wal",
      ".ut-tdd/audit/generated.jsonl",
      ".ut-tdd/audit/escalation_state.json",
      ".ut-tdd/handover/CURRENT.json",
      ".ut-tdd/handover/local.bak",
      ".ut-tdd/review/requests/request.json",
      ".ut-tdd/review/receipts/receipt.json",
      ".ut-tdd/review/verdicts/verdict.json",
    ];
    const optionalConsumerFiles = [
      "commitlint.config.cjs",
      ".github/workflows/escalation-stale.yml",
      ".github/ISSUE_TEMPLATE/add-feature.md",
      ".github/ISSUE_TEMPLATE/recovery.md",
    ];
    const preservedPath = "commitlint.config.cjs";
    const gitIgnoreStatus = (consumerRoot: string, path: string): boolean => {
      const result = spawnSync(
        "git",
        ["check-ignore", "--quiet", "--no-index", "--", path.replaceAll("\\", "/")],
        { cwd: consumerRoot, encoding: "utf8", windowsHide: true },
      );
      if (result.status === 0) return true;
      if (result.status === 1) return false;
      throw new Error(`git check-ignore failed for ${path}: ${result.stderr}`);
    };
    const assertSourceRefresh = (consumerRoot: string, preservedBytes?: string) => {
      const gitignore = readFileSync(join(consumerRoot, ".gitignore"), "utf8");
      expect.soft(gitignore).toContain("# fixture-owned ignore rule\nlocal-only/\n");
      for (const path of optionalConsumerFiles) {
        if (path === preservedPath && preservedBytes !== undefined) {
          expect.soft(existsSync(join(consumerRoot, path)), path).toBe(true);
          expect.soft(readFileSync(join(consumerRoot, path), "utf8"), path).toBe(preservedBytes);
        } else expect.soft(existsSync(join(consumerRoot, path)), path).toBe(false);
      }

      for (const path of visibleRecords) {
        const absolute = join(consumerRoot, path);
        mkdirSync(dirname(absolute), { recursive: true });
        writeFileSync(absolute, "source record\n", "utf8");
        expect.soft(gitIgnoreStatus(consumerRoot, path), path).toBe(false);
      }
      for (const path of runUsePaths)
        expect.soft(gitIgnoreStatus(consumerRoot, path), path).toBe(true);

      const status = execFileSync(
        "git",
        [
          "status",
          "--porcelain",
          "--untracked-files=all",
          "--",
          ...visibleRecords.map((path) => path.replaceAll("\\", "/")),
        ],
        { cwd: consumerRoot, encoding: "utf8", windowsHide: true },
      );
      expect
        .soft(status.trim().split(/\r?\n/).sort())
        .toEqual(visibleRecords.map((path) => `?? ${path}`).sort());
    };

    await runOracle({
      beforeUpdate: ({ consumerRoot }) => {
        writeFileSync(
          join(consumerRoot, "package.json"),
          JSON.stringify({ name: "ut-tdd", utTdd: { artifactProfile: "source" } }),
          "utf8",
        );
        const baseIgnore = readFileSync(join(process.cwd(), ".gitignore"), "utf8").trimEnd();
        writeFileSync(
          join(consumerRoot, ".gitignore"),
          `${baseIgnore}\n\n# fixture-owned ignore rule\nlocal-only/\n\n# UT-TDD:skill-assets:start\n.ut-tdd/*\n!.ut-tdd/overrides/\n!.ut-tdd/memory/\n# UT-TDD:skill-assets:end\n`,
          "utf8",
        );
      },
      installUpdate: (nextFixture, { consumerRoot }) =>
        installRuntime(nextFixture, {
          consumerRoot,
          setupDeps: () => ({
            ...setupApi.nodeSetupDeps(consumerRoot),
            gh: () => ({ ok: false, stdout: "" }),
            isInteractive: false,
            initializeHarnessDb: undefined,
            bootstrapProjectIdentity: undefined,
            ensureGitHooksPath: undefined,
          }),
        }),
      afterUpdate: async ({ consumerRoot }) => {
        assertSourceRefresh(consumerRoot);
        const preservedBytes = "user-owned commitlint policy\n";
        writeFileSync(join(consumerRoot, preservedPath), preservedBytes, "utf8");
        const rollback = await installRuntime(fixture, {
          consumerRoot,
          updateWorktree: true,
          setupDeps: () => ({
            ...setupApi.nodeSetupDeps(consumerRoot),
            gh: () => ({ ok: false, stdout: "" }),
            isInteractive: false,
            initializeHarnessDb: undefined,
            bootstrapProjectIdentity: undefined,
            ensureGitHooksPath: undefined,
          }),
        });
        expect(rollback).toMatchObject({ status: "installed" });
        assertSourceRefresh(consumerRoot, preservedBytes);
      },
    });
  });

  it("runtime update permits read-only installed hooks and refuses read-only legacy hooks before publish", async () => {
    let installedSettings = Buffer.alloc(0);
    try {
      await runOracle({
        beforeUpdate: ({ consumerRoot }) => {
          const settings = join(consumerRoot, ".claude", "settings.json");
          mkdirSync(dirname(settings), { recursive: true });
          installedSettings = Buffer.from(
            '{"hooks":{"Stop":[{"hooks":[{"command":"node .ut-tdd/bin/ut-tdd.mjs"}]}]}}\n',
          );
          writeFileSync(settings, installedSettings);
          runtimePointerIo.settingsReadOnlyPath = join(
            realpathSync.native(consumerRoot),
            ".claude",
            "settings.json",
          );
        },
        afterUpdate: ({ consumerRoot }) => {
          expect(readFileSync(join(consumerRoot, ".claude", "settings.json"))).toEqual(
            installedSettings,
          );
        },
      });
    } finally {
      runtimePointerIo.settingsReadOnlyPath = "";
    }

    let treeBefore = [] as string[];
    let legacySettings = Buffer.alloc(0);
    try {
      await runOracle({
        beforeUpdate: ({ consumerRoot }) => {
          const claudeSettings = join(consumerRoot, ".claude", "settings.json");
          mkdirSync(dirname(claudeSettings), { recursive: true });
          legacySettings = Buffer.from(canary7SettingsRaw, "utf8");
          writeFileSync(claudeSettings, legacySettings);
          runtimePointerIo.settingsReadOnlyPath = join(
            realpathSync.native(consumerRoot),
            ".claude",
            "settings.json",
          );
          treeBefore = snapshotRuntimeUpdateTree(consumerRoot);
        },
        expectUpdateError: (error, { consumerRoot, priorPointer }) => {
          const claudeSettings = join(consumerRoot, ".claude", "settings.json");
          const relativeSettingsPath = join(".claude", "settings.json");
          expect(String(error)).toContain(`${relativeSettingsPath}: settings not writable`);
          expect(readFileSync(priorPointer.path)).toEqual(priorPointer.bytes);
          expect(readFileSync(claudeSettings)).toEqual(legacySettings);
          expect(existsSync(join(consumerRoot, ".codex", "hooks.json"))).toBe(false);
          expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(treeBefore);
        },
      });
    } finally {
      runtimePointerIo.settingsReadOnlyPath = "";
    }
  });
});
