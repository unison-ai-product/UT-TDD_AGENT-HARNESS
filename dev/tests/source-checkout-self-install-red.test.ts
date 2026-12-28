import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as setupApi from "../../src/setup/index.ts";
import {
  copyRuntimeUpdateInstallerCase,
  createRuntimeUpdateFixture,
  type RuntimeFixture,
  removeRuntimeUpdateFixtureTree,
} from "./support/consumer-runtime-update-fixture.ts";
import { createRuntimeUpdateOracleRunner } from "./support/consumer-runtime-update-red-helper.ts";
import { heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const { createRuntimeUpdateFsSpy } = await import("./support/consumer-runtime-update-fs-spy.ts");
  return createRuntimeUpdateFsSpy(actual);
});

const optionalFiles = [
  "commitlint.config.cjs",
  ".github/workflows/escalation-stale.yml",
  ".github/ISSUE_TEMPLATE/add-feature.md",
  ".github/ISSUE_TEMPLATE/recovery.md",
] as const;
const visibleRecords = [
  ".ut-tdd/audit/redteam/issue-3205.json",
  ".ut-tdd/evidence/issue-3205.json",
  ".ut-tdd/handover/provider/issue-3205.json",
  ".ut-tdd/review/issue-3205.md",
] as const;
const runUsePaths = [
  ".ut-tdd/bin/ut-tdd.mjs",
  ".ut-tdd/runtime/entry.mjs",
  ".ut-tdd/assets/skill.md",
  ".ut-tdd/harness.db",
  ".ut-tdd/harness.db-journal",
  ".ut-tdd/harness.db-wal",
  ".ut-tdd/harness.db-shm",
  ".ut-tdd/audit/generated.jsonl",
  ".ut-tdd/audit/escalation_state.json",
  ".ut-tdd/handover/CURRENT.json",
  ".ut-tdd/handover/local.bak",
  ".ut-tdd/review/requests/request.json",
  ".ut-tdd/review/receipts/receipt.json",
  ".ut-tdd/review/verdicts/verdict.json",
] as const;
const managedBlock = [
  "# UT-TDD:skill-assets:start",
  ".ut-tdd/*",
  "!.ut-tdd/overrides/",
  "!.ut-tdd/memory/",
  "# UT-TDD:skill-assets:end",
].join("\n");
const expectedManagedBlock = [
  "# UT-TDD:skill-assets:start",
  ".ut-tdd/*",
  "!.ut-tdd/overrides/",
  "!.ut-tdd/memory/",
  "!.ut-tdd/audit/",
  "!.ut-tdd/evidence/",
  "!.ut-tdd/handover/",
  "!.ut-tdd/review/",
  "# UT-TDD:skill-assets:end",
].join("\n");

describe("source checkout self-install (#3205)", () => {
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
      readonly updateWorktree?: boolean;
      readonly runtimeOnly?: boolean;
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
      runtimeOnly: options.runtimeOnly ?? true,
      ...(options.updateWorktree ? { updateWorktree: true } : {}),
      ...(options.setupDeps ? { setupDeps: options.setupDeps } : {}),
    });
  const runOracle = createRuntimeUpdateOracleRunner(() => fixture, installRuntime);
  const setupDeps = (consumerRoot: string): setupApi.SetupDeps => ({
    ...setupApi.nodeSetupDeps(consumerRoot),
    gh: () => ({ ok: false, stdout: "" }),
    isInteractive: false,
    initializeHarnessDb: undefined,
    bootstrapProjectIdentity: undefined,
    ensureGitHooksPath: undefined,
  });

  function seedSourceCheckout(consumerRoot: string): void {
    writeFileSync(
      join(consumerRoot, "package.json"),
      JSON.stringify({ name: "ut-tdd", utTdd: { artifactProfile: "source" } }),
      "utf8",
    );
    const outsideRule = "# fixture-owned ignore rule\nlocal-only/";
    const afterRule = "# later consumer rule\nconsumer-only/";
    writeFileSync(
      join(consumerRoot, ".gitignore"),
      `${readFileSync(new URL("../../.gitignore", import.meta.url), "utf8").trimEnd()}\n\n${outsideRule}\n\n${managedBlock}\n\n${afterRule}\n`,
      "utf8",
    );
  }

  function ignored(consumerRoot: string, path: string): boolean {
    const result = spawnSync("git", ["check-ignore", "--quiet", "--no-index", "--", path], {
      cwd: consumerRoot,
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.status === 0) return true;
    if (result.status === 1) return false;
    throw new Error(`git check-ignore failed for ${path}: ${result.stderr}`);
  }

  function assertSourceRecordsVisible(consumerRoot: string): void {
    assertManagedIgnoreBlock(consumerRoot);
    for (const path of visibleRecords) {
      const absolute = join(consumerRoot, path);
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, "source record\n", "utf8");
      expect.soft(ignored(consumerRoot, path), path).toBe(false);
    }
    for (const path of runUsePaths) expect.soft(ignored(consumerRoot, path), path).toBe(true);
    for (const path of [".ut-tdd/overrides/user.json", ".ut-tdd/memory/shared.md"]) {
      const absolute = join(consumerRoot, path);
      mkdirSync(dirname(absolute), { recursive: true });
      writeFileSync(absolute, "consumer-owned setting\n", "utf8");
      expect.soft(ignored(consumerRoot, path), path).toBe(false);
    }
    const status = execFileSync(
      "git",
      ["status", "--porcelain", "--untracked-files=all", "--", ...visibleRecords],
      { cwd: consumerRoot, encoding: "utf8", windowsHide: true },
    );
    expect
      .soft(status.trim().split(/\r?\n/).sort())
      .toEqual(visibleRecords.map((path) => `?? ${path}`).sort());
    expect
      .soft(readFileSync(join(consumerRoot, ".gitignore"), "utf8"))
      .toContain("# fixture-owned ignore rule\nlocal-only/\n");
    expect
      .soft(readFileSync(join(consumerRoot, ".gitignore"), "utf8"))
      .toContain("# later consumer rule\nconsumer-only/\n");
  }

  function assertManagedIgnoreBlock(consumerRoot: string): void {
    const contents = readFileSync(join(consumerRoot, ".gitignore"), "utf8");
    const startMarker = "# UT-TDD:skill-assets:start";
    const endMarker = "# UT-TDD:skill-assets:end";
    const start = contents.indexOf(startMarker);
    const end = contents.indexOf(endMarker);
    expect.soft(contents.split(startMarker).length - 1).toBe(1);
    expect.soft(contents.split(endMarker).length - 1).toBe(1);
    expect.soft(start).toBeGreaterThanOrEqual(0);
    expect.soft(end).toBeGreaterThan(start);
    if (start < 0 || end < start) return;
    const endExclusive = end + endMarker.length;
    expect.soft(contents.slice(start, endExclusive)).toBe(expectedManagedBlock);
    expect.soft(contents).not.toContain("!.ut-tdd/**");
    const outside = `${contents.slice(0, start)}${contents.slice(endExclusive)}`;
    const sourceIgnore = readFileSync(
      new URL("../../.gitignore", import.meta.url),
      "utf8",
    ).trimEnd();
    expect
      .soft(outside)
      .toBe(
        `${sourceIgnore}\n\n# fixture-owned ignore rule\nlocal-only/\n\n\n\n# later consumer rule\nconsumer-only/\n`,
      );
  }

  function expectOptionalFiles(
    consumerRoot: string,
    expected: Partial<Record<(typeof optionalFiles)[number], string>> = {},
  ): void {
    for (const path of optionalFiles) {
      const absolute = join(consumerRoot, path);
      if (path in expected) {
        expect.soft(existsSync(absolute), path).toBe(true);
        if (existsSync(absolute))
          expect.soft(readFileSync(absolute, "utf8"), path).toBe(expected[path]);
      } else expect.soft(existsSync(absolute), path).toBe(false);
    }
  }

  it.fails("U-SHOOK-007a: initial source install preserves a user file and exposes records", async () => {
    const testCase = copyRuntimeUpdateInstallerCase(fixture);
    try {
      seedSourceCheckout(testCase.consumerRoot);
      const userBytes = "pre-existing source commitlint policy\n";
      writeFileSync(join(testCase.consumerRoot, optionalFiles[0]), userBytes, "utf8");
      const result = await installRuntime(fixture, {
        consumerRoot: testCase.consumerRoot,
        runtimeOnly: false,
        setupDeps: () => setupDeps(testCase.consumerRoot),
      });
      expect.soft(result.status).toBe("installed");
      expectOptionalFiles(testCase.consumerRoot, { [optionalFiles[0]]: userBytes });
      assertSourceRecordsVisible(testCase.consumerRoot);
    } finally {
      removeRuntimeUpdateFixtureTree(testCase.root);
    }
  });

  it.fails("U-SHOOK-007b: source same-version replay preserves a user file and does not recreate absent files", async () => {
    const testCase = copyRuntimeUpdateInstallerCase(fixture);
    try {
      seedSourceCheckout(testCase.consumerRoot);
      await installRuntime(fixture, {
        consumerRoot: testCase.consumerRoot,
        runtimeOnly: false,
        setupDeps: () => setupDeps(testCase.consumerRoot),
      });
      const userBytes = "user-owned commitlint policy\n";
      writeFileSync(join(testCase.consumerRoot, optionalFiles[0]), userBytes, "utf8");
      for (const path of optionalFiles.slice(1)) {
        const absolute = join(testCase.consumerRoot, path);
        if (existsSync(absolute)) unlinkSync(absolute);
      }
      const replay = await installRuntime(fixture, {
        consumerRoot: testCase.consumerRoot,
        runtimeOnly: false,
        setupDeps: () => setupDeps(testCase.consumerRoot),
      });
      expect.soft(replay.status).toBe("already-installed");
      expectOptionalFiles(testCase.consumerRoot, { [optionalFiles[0]]: userBytes });
      assertSourceRecordsVisible(testCase.consumerRoot);
    } finally {
      removeRuntimeUpdateFixtureTree(testCase.root);
    }
  });

  it.fails("U-SHOOK-008a: source update keeps the four record roots visible and optional files absent", async () => {
    await runOracle({
      beforeUpdate: ({ consumerRoot }) => seedSourceCheckout(consumerRoot),
      installUpdate: (nextFixture, { consumerRoot }) =>
        installRuntime(nextFixture, {
          consumerRoot,
          runtimeOnly: false,
          setupDeps: () => setupDeps(consumerRoot),
        }),
      afterUpdate: ({ consumerRoot }) => {
        expectOptionalFiles(consumerRoot);
        assertSourceRecordsVisible(consumerRoot);
      },
    });
  });

  it.fails("U-SHOOK-008b: source rollback preserves user bytes and leaves other optional files absent", async () => {
    await runOracle({
      beforeUpdate: ({ consumerRoot }) => seedSourceCheckout(consumerRoot),
      installUpdate: (nextFixture, { consumerRoot }) =>
        installRuntime(nextFixture, {
          consumerRoot,
          runtimeOnly: false,
          setupDeps: () => setupDeps(consumerRoot),
        }),
      afterUpdate: async ({ consumerRoot }) => {
        const userBytes = "user-owned commitlint policy\n";
        writeFileSync(join(consumerRoot, optionalFiles[0]), userBytes, "utf8");
        for (const path of optionalFiles.slice(1)) {
          const absolute = join(consumerRoot, path);
          if (existsSync(absolute)) unlinkSync(absolute);
        }
        const rollback = await installRuntime(fixture, {
          consumerRoot,
          updateWorktree: true,
          runtimeOnly: false,
          setupDeps: () => setupDeps(consumerRoot),
        });
        expect.soft(rollback.status).toBe("installed");
        expectOptionalFiles(consumerRoot, { [optionalFiles[0]]: userBytes });
        assertSourceRecordsVisible(consumerRoot);
      },
    });
  });

  it("U-SHOOK-009: ordinary consumer setup and replay retain generated-file behavior", async () => {
    const testCase = copyRuntimeUpdateInstallerCase(fixture);
    try {
      const first = await installRuntime(fixture, {
        consumerRoot: testCase.consumerRoot,
        runtimeOnly: false,
        setupDeps: () => setupDeps(testCase.consumerRoot),
      });
      expect(first.status).toBe("installed");
      for (const path of optionalFiles)
        expect(existsSync(join(testCase.consumerRoot, path))).toBe(true);
      const userBytes = "consumer-owned commitlint policy\n";
      writeFileSync(join(testCase.consumerRoot, optionalFiles[0]), userBytes, "utf8");
      const removed = join(testCase.consumerRoot, optionalFiles[3]);
      unlinkSync(removed);
      const replay = await installRuntime(fixture, {
        consumerRoot: testCase.consumerRoot,
        runtimeOnly: false,
        setupDeps: () => setupDeps(testCase.consumerRoot),
      });
      expect(replay.status).toBe("already-installed");
      expect(readFileSync(join(testCase.consumerRoot, optionalFiles[0]), "utf8")).toBe(userBytes);
      for (const path of optionalFiles)
        expect(existsSync(join(testCase.consumerRoot, path))).toBe(true);
      expect(existsSync(removed)).toBe(true);
      const gitignore = readFileSync(join(testCase.consumerRoot, ".gitignore"), "utf8");
      expect(gitignore).not.toContain("!.ut-tdd/audit/");
      expect(gitignore).not.toContain("!.ut-tdd/evidence/");
      expect(gitignore).not.toContain("!.ut-tdd/handover/");
      expect(gitignore).not.toContain("!.ut-tdd/review/");
    } finally {
      removeRuntimeUpdateFixtureTree(testCase.root);
    }
  });
});
