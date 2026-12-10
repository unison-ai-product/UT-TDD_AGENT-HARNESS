import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SystemGitCommandPort } from "../src/github/git-diff.ts";
import {
  checkRestructureGate,
  countingCodemod,
  evaluateMoveFixture,
  fixturePin,
  loadGate,
} from "./support/design-protection-restructure-fixture.ts";
import { makeMoveFixture } from "./support/design-protection-restructure-move-fixture.ts";
import { makeAdvancedBaseScenario } from "./support/design-protection-restructure-scenarios.ts";
import { gitTextRaw as git } from "./support/git.ts";
import { removeTestTree } from "./support/temp-tree.ts";

describe("issue #2344 U-DPROT-033 U-DPROT-046 restructure move Red oracles", () => {
  it("U-DPROT-033(a): pin=null は通常の拒否を保って移動評価へ進まない", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [
        { kind: "modified", path: "src/a.ts" },
        { kind: "modified", path: "docs/design/harness/x.md" },
        {
          kind: "renamed",
          from: "docs/test-design/harness/y.md",
          path: "test-design/harness/y.md",
        },
      ],
      null,
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: false,
      classification: "implementation",
      violations: expect.arrayContaining([
        expect.objectContaining({ code: "protected-modified", path: "docs/design/harness/x.md" }),
        expect.objectContaining({
          code: "protected-renamed",
          from: "docs/test-design/harness/y.md",
          path: "test-design/harness/y.md",
        }),
      ]),
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-033(b): 非実装 PR は pin があっても移動評価へ進まない", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [{ kind: "modified", path: "docs/design/harness/readme.md" }],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "non-implementation",
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-033(c): 違反の無い実装 PR は移動評価へ進まない", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [{ kind: "modified", path: "src/a.ts" }],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "implementation",
      violations: [],
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-046(a): hook と保護文書だけの変更は非実装 PR のまま", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [
        { kind: "modified", path: ".claude/hooks/work-guard.ts" },
        { kind: "modified", path: "docs/design/harness/x.md" },
      ],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "non-implementation",
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-046(b): workflow と保護文書だけの変更は非実装 PR のまま", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [
        { kind: "modified", path: ".github/workflows/harness-check.yml" },
        { kind: "modified", path: "docs/test-design/harness/y.md" },
      ],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "non-implementation",
      restructure: { evaluated: false, reasons: [] },
    });
  });
});

const BOOKKEEPING_PATHS = [
  "docs/design/harness/L4-basic-design/repository-placement.md",
  "docs/design/harness/L6-function-design/design-protection-restructure-move.md",
  "src/github/design-protection.ts",
];

function treeEntries(
  fixture: ReturnType<typeof makeMoveFixture>,
  commit: string,
): Map<string, { mode: string; oid: string }> {
  return new Map(
    git(fixture.root, "ls-tree", "-r", "-z", "--full-tree", commit)
      .split("\0")
      .filter((record) => record !== "")
      .map((record) => {
        const [metadata, path] = record.split("\t");
        const [mode, , oid] = metadata?.split(" ") ?? [];
        if (!mode || !oid || !path) throw new Error(`invalid ls-tree record: ${record}`);
        return [path, { mode, oid }];
      }),
  );
}

function legacyTreeWithoutOverlay(fixture: ReturnType<typeof makeMoveFixture>): string {
  const reportPath = `${fixture.root}/without-overlay-report.json`;
  const result = spawnSync(
    process.execPath,
    [
      resolve("scripts/codemod-restructure.mjs"),
      "--base-commit",
      fixture.original,
      "--move-table",
      fixture.moveTablePath,
      "--move-table-sha256",
      fixture.moveTableSha256,
      "--codemod-commit",
      fixture.base,
      "--report-file",
      reportPath,
    ],
    { cwd: fixture.root, encoding: "utf8", windowsHide: true },
  );
  expect(result.status).toBe(0);
  expect(result.stdout.trim()).toMatch(/^[0-9a-f]{40}$/);
  return JSON.parse(readFileSync(reportPath, "utf8")).tree_oid as string;
}

function assertOverlayFixture(fixture: ReturnType<typeof makeMoveFixture>): void {
  const t0 = treeEntries(fixture, fixture.original);
  const base = treeEntries(fixture, fixture.base);
  const effective = treeEntries(fixture, fixture.effectiveCommit);
  const overlayPaths = [...BOOKKEEPING_PATHS].sort((left, right) => left.localeCompare(right));
  const allPaths = new Set([...t0.keys(), ...effective.keys()]);
  const changedPaths = [...allPaths]
    .filter((path) => {
      const before = t0.get(path);
      const after = effective.get(path);
      return before?.mode !== after?.mode || before?.oid !== after?.oid;
    })
    .sort((left, right) => left.localeCompare(right));

  expect(
    new Set([
      git(fixture.root, "rev-parse", `${fixture.original}^{tree}`).trim(),
      git(fixture.root, "rev-parse", `${fixture.base}^{tree}`).trim(),
      git(fixture.root, "rev-parse", `${fixture.effectiveCommit}^{tree}`).trim(),
    ]).size,
  ).toBe(3);
  expect(git(fixture.root, "rev-parse", `${fixture.effectiveCommit}^`).trim()).toBe(
    fixture.original,
  );
  expect(changedPaths).toEqual(overlayPaths);
  for (const path of BOOKKEEPING_PATHS) {
    const t0Entry = t0.get(path);
    const baseEntry = base.get(path);
    const effectiveEntry = effective.get(path);
    expect(t0Entry, `${path} exists at T0`).toBeDefined();
    expect(baseEntry, `${path} exists at B`).toBeDefined();
    expect(baseEntry, `${path} is advanced from T0 in B`).not.toEqual(t0Entry);
    expect(effectiveEntry, `${path} at T0′ is copied from B`).toEqual(baseEntry);
  }
  for (const path of allPaths) {
    if (BOOKKEEPING_PATHS.includes(path)) continue;
    expect(effective.get(path), `${path} outside overlay is unchanged from T0`).toEqual(
      t0.get(path),
    );
  }
  const overlayPath = BOOKKEEPING_PATHS[0];
  const movedPath = "docs/design/harness/x.md";
  const targetPath = "design/harness/x.md";
  expect(git(fixture.root, "show", `${fixture.original}:${overlayPath}`)).not.toContain(movedPath);
  expect(git(fixture.root, "show", `${fixture.base}:${overlayPath}`)).toContain(movedPath);
  expect(git(fixture.root, "show", `${fixture.effectiveCommit}:${overlayPath}`)).toContain(
    movedPath,
  );
  const expectedOverlay = git(fixture.root, "show", `${fixture.expectedTree}:${overlayPath}`);
  expect(expectedOverlay).toContain(targetPath);
  expect(expectedOverlay).not.toContain(movedPath);
  const noOverlayTree = legacyTreeWithoutOverlay(fixture);
  expect(noOverlayTree).not.toBe(fixture.expectedTree);
  expect(git(fixture.root, "show", `${noOverlayTree}:${overlayPath}`)).not.toContain(movedPath);
}

describe("issue #2344 bookkeeping overlay Red oracles", () => {
  it("CANDIDATE-U-DPROT-054 fixture control: B, T0, and T0′ contain exactly the three-path overlay", () => {
    const fixture = makeMoveFixture({ protectedMove: true, overlayMovedPathReference: true });
    try {
      assertOverlayFixture(fixture);
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails("CANDIDATE-U-DPROT-054: system port overlays all three B blobs onto trusted T0", async () => {
    const fixture = makeMoveFixture({ protectedMove: true, overlayMovedPathReference: true });
    const requests: unknown[] = [];
    try {
      assertOverlayFixture(fixture);

      const gitPort = new SystemGitCommandPort(fixture.root);
      const moduleName = "../src/github/design-protection-restructure-codemod.ts";
      const system = (await import(moduleName)) as {
        createSystemCodemodPort(port: SystemGitCommandPort): {
          buildExpectedTree(request: unknown): {
            ok: true;
            treeOid: string;
            report: unknown;
            effectiveTreeOid: string;
            effectiveTreeEntries: { path: string; mode: string; oid: string }[];
          };
        };
      };
      const systemPort = system.createSystemCodemodPort(gitPort);
      let portResult: ReturnType<typeof systemPort.buildExpectedTree> | undefined;
      const gate = await loadGate();
      const result = await gate.checkDesignProtection({
        baseRef: fixture.base,
        headRef: fixture.head,
        git: gitPort,
        pin: {
          moveTablePath: fixture.moveTablePath,
          moveTableSha256: fixture.moveTableSha256,
          handEditsPath: fixture.handEditsPath,
          handEditsSha256: fixture.handEditsSha256,
          codemodEntryPath: fixture.codemodEntryPath,
          resolutionsSha256: fixture.resolutionsSha256,
        },
        codemod: {
          buildExpectedTree: (request) => {
            requests.push(request);
            portResult = systemPort.buildExpectedTree(request);
            return portResult;
          },
        },
      });

      expect(result).toMatchObject({
        ok: true,
        classification: "restructure-move",
        violations: [],
        restructure: { expectedTree: fixture.expectedTree, reasons: [] },
      });
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        codemodCommit: fixture.base,
        effectiveTree: expect.arrayContaining(
          BOOKKEEPING_PATHS.map((path) => expect.objectContaining({ path })),
        ),
      });
      expect(portResult).toMatchObject({ ok: true, effectiveTreeOid: expect.any(String) });
      if (!portResult?.ok) throw new Error("system codemod port did not return a tree");
      const report = portResult.report as {
        base_commit: string;
        effective_tree: string;
        comparison_commit: { parent: string; tree: string; verified: boolean };
      };
      expect(report).toMatchObject({
        base_commit: fixture.original,
        effective_tree: portResult.effectiveTreeOid,
        comparison_commit: {
          parent: fixture.original,
          tree: fixture.expectedTree,
          verified: true,
        },
      });
      expect(portResult.effectiveTreeEntries.map((entry) => entry.path)).toEqual(BOOKKEEPING_PATHS);
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails.each([
    ["protected", "docs/design/harness/x.md"],
    ["codemod", "src/a.ts"],
  ] as const)("CANDIDATE-U-DPROT-055: non-bookkeeping advance %s remains frozen", async (kind, path) => {
    const scenario = makeAdvancedBaseScenario(kind);
    const { fixture, base, head } = scenario;
    const requests: unknown[] = [];
    try {
      const result = await evaluateMoveFixture(fixture, head, requests, { baseRef: base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual([
        expect.objectContaining({ code: "restructure-base-advanced", path }),
      ]);
      expect(result.restructure?.reasons).not.toEqual(
        expect.arrayContaining(
          BOOKKEEPING_PATHS.map((bookkeepingPath) =>
            expect.objectContaining({ path: bookkeepingPath }),
          ),
        ),
      );
    } finally {
      removeTestTree(fixture.root);
    }
  });
});
