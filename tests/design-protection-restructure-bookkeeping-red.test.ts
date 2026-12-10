import { describe, expect, it } from "vitest";
import { SystemGitCommandPort } from "../src/github/git-diff.ts";
import {
  commit,
  evaluateMoveFixture,
  makeMoveFixture,
  writeRepoFile,
} from "./support/design-protection-restructure-fixture.ts";
import { loadGate } from "./support/design-protection-restructure-gate.ts";
import { makeAdvancedBaseScenario } from "./support/design-protection-restructure-scenarios.ts";
import { gitTextRaw as git } from "./support/git.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const BOOKKEEPING_PATHS = [
  "docs/design/harness/L4-basic-design/repository-placement.md",
  "docs/design/harness/L6-function-design/design-protection-restructure-move.md",
  "src/github/design-protection.ts",
];

function commitBaseMutation(
  fixture: ReturnType<typeof makeMoveFixture>,
  mutation: () => void,
): { base: string; head: string } {
  git(fixture.root, "checkout", "-B", "mutated-base", fixture.base);
  mutation();
  const base = commit(fixture.root, "mutate trusted base input");
  fixture.report = { ...fixture.report, codemod_commit: base };
  git(fixture.root, "checkout", "-B", "mutated-head", base);
  git(fixture.root, "merge", "--quiet", "--no-ff", fixture.pr, "-m", "mutated H");
  return { base, head: git(fixture.root, "rev-parse", "HEAD").trim() };
}

function commitHeadMutation(
  fixture: ReturnType<typeof makeMoveFixture>,
  path: string,
  content: string,
): string {
  git(fixture.root, "checkout", "-B", "mutated-head-only", fixture.head);
  writeRepoFile(fixture.root, path, content);
  commit(fixture.root, "mutate PR head input");
  return git(fixture.root, "rev-parse", "HEAD").trim();
}

function baseFile(fixture: ReturnType<typeof makeMoveFixture>, path: string): string {
  return git(fixture.root, "show", `${fixture.base}:${path}`);
}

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
}

describe("issue #2344 bookkeeping overlay Red oracles", () => {
  it("CANDIDATE-U-DPROT-054 fixture control: B, T0, and T0′ contain exactly the three-path overlay", () => {
    const fixture = makeMoveFixture({ protectedMove: true });
    try {
      assertOverlayFixture(fixture);
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails("CANDIDATE-U-DPROT-054: system port overlays all three B blobs onto trusted T0", async () => {
    const fixture = makeMoveFixture({ protectedMove: true });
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

  it.fails.each([
    "deleted",
    "added",
    "mode",
    "renamed",
  ] as const)("CANDIDATE-U-DPROT-056: %s bookkeeping path mutation blocks before codemod", async (variant) => {
    const missingFromT0 = variant === "added" ? BOOKKEEPING_PATHS[1] : undefined;
    const fixture = makeMoveFixture({
      protectedMove: true,
      ...(missingFromT0 ? { omitBookkeepingFromT0: missingFromT0 } : {}),
    });
    const requests: unknown[] = [];
    try {
      const target = variant === "added" ? BOOKKEEPING_PATHS[1] : BOOKKEEPING_PATHS[2];
      const { base, head } = commitBaseMutation(fixture, () => {
        if (variant === "deleted") git(fixture.root, "rm", "--", target);
        else if (variant === "renamed") git(fixture.root, "mv", target, `${target}.moved`);
        else if (variant === "mode") {
          git(fixture.root, "config", "core.filemode", "true");
          git(fixture.root, "update-index", "--chmod=+x", "--", target);
        } else if (variant === "added") {
          writeRepoFile(
            fixture.root,
            target,
            `${git(fixture.root, "show", `${fixture.base}:${target}`)}\nnew base version\n`,
          );
        }
      });

      const result = await evaluateMoveFixture(fixture, head, requests, { baseRef: base });
      expect(result.ok).toBe(false);
      expect(result.classification).toBe("implementation");
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "restructure-bookkeeping-invalid", path: target }),
        ]),
      );
      expect(requests).toHaveLength(0);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-057: a moved bookkeeping document is overlaid at its source path", async () => {
    const fixture = makeMoveFixture({ protectedMove: true, moveBookkeepingDesign: true });
    const requests: unknown[] = [];
    try {
      const result = await evaluateMoveFixture(fixture, fixture.head, requests);
      expect(result).toMatchObject({ ok: true, classification: "restructure-move" });
      const request = requests[0] as { effectiveTree?: { path: string }[] };
      expect(request.effectiveTree?.map((entry) => entry.path)).toContain(BOOKKEEPING_PATHS[1]);
      expect(request.effectiveTree?.map((entry) => entry.path)).not.toContain(
        "docs/archive/design-protection-restructure-move.md",
      );
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails.each([
    ["pin literal", "src/github/design-protection.ts"],
    ["move table digest", "table"],
    ["RP row digest", BOOKKEEPING_PATHS[0]],
  ] as const)("CANDIDATE-U-DPROT-058: %s mismatch fails before codemod", async (kind, path) => {
    const fixture = makeMoveFixture({ protectedMove: true });
    const calls: unknown[] = [];
    try {
      const { base, head } = commitBaseMutation(fixture, () => {
        if (kind === "pin literal") {
          const source = baseFile(fixture, path);
          writeRepoFile(
            fixture.root,
            path,
            source.replace(fixture.moveTableSha256, "f".repeat(64)),
          );
        } else if (kind === "move table digest") {
          writeRepoFile(
            fixture.root,
            fixture.moveTablePath,
            `${git(fixture.root, "show", `${fixture.base}:${fixture.moveTablePath}`)}\n`,
          );
        } else {
          const source = baseFile(fixture, path);
          writeRepoFile(
            fixture.root,
            path,
            source.replace(fixture.moveTableSha256, "f".repeat(64)),
          );
        }
      });
      const result = await evaluateMoveFixture(fixture, head, calls, { baseRef: base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: "restructure-digest-mismatch" })]),
      );
      expect(calls).toHaveLength(0);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-058(d): superseded RP rows do not shadow the single current row", async () => {
    const fixture = makeMoveFixture({ protectedMove: true });
    try {
      const { base, head } = commitBaseMutation(fixture, () => {
        const current = baseFile(fixture, BOOKKEEPING_PATHS[0]);
        writeRepoFile(
          fixture.root,
          BOOKKEEPING_PATHS[0],
          `${current}\n| old/issue9999-moves.json | ${"d".repeat(64)} | ${"e".repeat(40)} | superseded | old |\n`,
        );
      });
      const result = await evaluateMoveFixture(fixture, head, [], { baseRef: base });
      expect(result.ok).toBe(true);
      expect(result.restructure?.reasons).toEqual([]);
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails.each([
    "missing",
    "duplicate",
    "missing-pin",
    "null-pin",
    "duplicate-pin",
  ] as const)("CANDIDATE-U-DPROT-059: %s current RP row fails closed", async (variant) => {
    const fixture = makeMoveFixture({ protectedMove: true });
    const calls: unknown[] = [];
    try {
      const { base, head } = commitBaseMutation(fixture, () => {
        if (variant === "missing-pin" || variant === "null-pin" || variant === "duplicate-pin") {
          const path = BOOKKEEPING_PATHS[2];
          const source = baseFile(fixture, path);
          const declaration = source
            .split(/\r?\n/)
            .find((line) => line.includes("export const RESTRUCTURE_MOVE_PIN"));
          if (!declaration) throw new Error("fixture pin declaration missing");
          const next =
            variant === "missing-pin"
              ? source.replace(`${declaration}\n`, "")
              : variant === "null-pin"
                ? source.replace(/(export const RESTRUCTURE_MOVE_PIN[^=]*=\s*).*(;)/, "$1null$2")
                : `${source}\n${declaration}\n`;
          writeRepoFile(fixture.root, path, next);
        } else {
          const source = baseFile(fixture, BOOKKEEPING_PATHS[0]);
          const row = source.split(/\r?\n/).find((line) => line.includes(fixture.moveTablePath));
          if (!row) throw new Error("fixture RP row missing");
          const next =
            variant === "missing"
              ? source
                  .split(/\r?\n/)
                  .filter((line) => line !== row)
                  .join("\n")
              : `${source}\n${row}`;
          writeRepoFile(fixture.root, BOOKKEEPING_PATHS[0], next);
        }
      });
      const result = await evaluateMoveFixture(fixture, head, calls, { baseRef: base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: "restructure-digest-mismatch" })]),
      );
      expect(calls).toHaveLength(0);
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails.each([
    ["RP document", BOOKKEEPING_PATHS[0], "restructure-protected-mismatch"],
    ["pin document", BOOKKEEPING_PATHS[1], "restructure-protected-mismatch"],
    ["pin source", BOOKKEEPING_PATHS[2], "restructure-gate-modified"],
  ] as const)("CANDIDATE-U-DPROT-060: head-side %s changes cannot use the overlay exception", async (_label, path, reason) => {
    const fixture = makeMoveFixture({ protectedMove: true });
    try {
      const source = git(fixture.root, "show", `${fixture.head}:${path}`);
      const head = commitHeadMutation(fixture, path, `${source}\n// head-side change\n`);
      const result = await evaluateMoveFixture(fixture, head, [], { baseRef: fixture.base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: reason, path })]),
      );
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-061(d): gate modules unchanged from TE pass", async () => {
    const fixture = makeMoveFixture({ protectedMove: true });
    try {
      const result = await evaluateMoveFixture(fixture);
      expect(result).toMatchObject({
        ok: true,
        classification: "restructure-move",
        restructure: { expectedTree: fixture.expectedTree, reasons: [] },
      });
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails.each([
    "src/github/design-protection-restructure-move.ts",
    "src/github/design-protection-restructure-codemod.ts",
    "src/github/design-protection-restructure-inputs.ts",
  ] as const)("CANDIDATE-U-DPROT-061: changed gate module %s is blocked", async (path) => {
    const fixture = makeMoveFixture({ protectedMove: true });
    try {
      const source = git(fixture.root, "show", `${fixture.head}:${path}`);
      const head = commitHeadMutation(fixture, path, `${source}\n// changed gate module\n`);
      const result = await evaluateMoveFixture(fixture, head, [], { baseRef: fixture.base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "restructure-gate-modified", path }),
        ]),
      );
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails.each([
    ["protected bookkeeping blob", BOOKKEEPING_PATHS[0], "restructure-protected-mismatch"],
    ["gate module", BOOKKEEPING_PATHS[2], "restructure-gate-modified"],
    ["codemod entry", "scripts/fixture-codemod.mjs", "restructure-gate-modified"],
  ] as const)("CANDIDATE-U-DPROT-062: H-side %s is never used to construct T0′", async (_label, path, reason) => {
    const fixture = makeMoveFixture({ protectedMove: true });
    const requests: unknown[] = [];
    try {
      const source = git(fixture.root, "show", `${fixture.head}:${path}`);
      const head = commitHeadMutation(fixture, path, `${source}\n// H-only poison\n`);
      const result = await evaluateMoveFixture(fixture, head, requests, { baseRef: fixture.base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: reason, path })]),
      );
      const request = requests[0] as {
        codemodCommit?: string;
        effectiveTree?: { path: string; oid: string }[];
      };
      expect(request.codemodCommit).toBe(fixture.base);
      if (BOOKKEEPING_PATHS.includes(path)) {
        const overlay = request.effectiveTree?.find((entry) => entry.path === path);
        expect(overlay?.oid).toBe(git(fixture.root, "rev-parse", `${fixture.base}:${path}`).trim());
        expect(overlay?.oid).not.toBe(git(fixture.root, "rev-parse", `${head}:${path}`).trim());
      }
    } finally {
      removeTestTree(fixture.root);
    }
  });

  it.fails("CANDIDATE-U-DPROT-063: protected and gate-module reasons stay distinct", async () => {
    const protectedFixture = makeMoveFixture({ protectedMove: true });
    const gateFixture = makeMoveFixture({ protectedMove: true });
    try {
      const protectedHead = commitHeadMutation(
        protectedFixture,
        BOOKKEEPING_PATHS[0],
        `${git(protectedFixture.root, "show", `${protectedFixture.head}:${BOOKKEEPING_PATHS[0]}`)}\n// changed\n`,
      );
      const protectedResult = await evaluateMoveFixture(protectedFixture, protectedHead, [], {
        baseRef: protectedFixture.base,
      });
      expect(protectedResult.restructure?.reasons).toEqual([
        expect.objectContaining({
          code: "restructure-protected-mismatch",
          path: BOOKKEEPING_PATHS[0],
        }),
      ]);

      const gateHead = commitHeadMutation(
        gateFixture,
        BOOKKEEPING_PATHS[2],
        `${git(gateFixture.root, "show", `${gateFixture.head}:${BOOKKEEPING_PATHS[2]}`)}\n// changed\n`,
      );
      const gateResult = await evaluateMoveFixture(gateFixture, gateHead, [], {
        baseRef: gateFixture.base,
      });
      expect(gateResult.restructure?.reasons).toEqual([
        expect.objectContaining({ code: "restructure-gate-modified", path: BOOKKEEPING_PATHS[2] }),
      ]);
    } finally {
      removeTestTree(protectedFixture.root);
      removeTestTree(gateFixture.root);
    }
  });

  it.fails.each([
    "suffix",
    "case-only",
    "codemod-path",
    "actual-protected",
  ] as const)("CANDIDATE-U-DPROT-064: %s near-match remains in the closed frozen set", async (variant) => {
    const fixture = makeMoveFixture({
      protectedMove: true,
      ...(variant === "codemod-path" ? { moveExtraCodemodSource: true } : {}),
    });
    try {
      const { base, head } = commitBaseMutation(fixture, () => {
        if (variant === "suffix")
          writeRepoFile(
            fixture.root,
            `${BOOKKEEPING_PATHS[0]}.bak`,
            "near-match protected path advanced on main\n",
          );
        else if (variant === "case-only") {
          const temporary = `${BOOKKEEPING_PATHS[0]}.case-temp`;
          git(fixture.root, "mv", BOOKKEEPING_PATHS[0], temporary);
          git(
            fixture.root,
            "mv",
            temporary,
            "docs/design/harness/L4-basic-design/Repository-Placement.md",
          );
        } else if (variant === "codemod-path")
          writeRepoFile(
            fixture.root,
            "src/github/design-protection.test.ts",
            'export const mainAdvanced = "docs/templates/p";\n',
          );
        else
          writeRepoFile(
            fixture.root,
            "docs/design/harness/L6-function-design/design-protection-diff-gate.md",
            "ordinary protected contract advanced on main\n",
          );
      });
      const result = await evaluateMoveFixture(fixture, head, [], { baseRef: base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: "restructure-base-advanced" })]),
      );
    } finally {
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails("CANDIDATE-U-DPROT-064(b): environment bypass marker does not expand bookkeeping paths", async () => {
    const fixture = makeMoveFixture({ protectedMove: true });
    const previous = process.env.UT_TDD_ALLOW_BOOKKEEPING;
    try {
      const { base, head } = commitBaseMutation(fixture, () => {
        writeRepoFile(
          fixture.root,
          `${BOOKKEEPING_PATHS[0]}.bak`,
          "near-match protected path advanced on main\n",
        );
      });
      process.env.UT_TDD_ALLOW_BOOKKEEPING = "1";
      const result = await evaluateMoveFixture(fixture, head, [], { baseRef: base });
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: "restructure-base-advanced" })]),
      );
    } finally {
      if (previous === undefined) delete process.env.UT_TDD_ALLOW_BOOKKEEPING;
      else process.env.UT_TDD_ALLOW_BOOKKEEPING = previous;
      removeTestTree(fixture.root);
    }
  }, 120_000);

  it.fails.each(
    BOOKKEEPING_PATHS.slice(0, 2),
  )("CANDIDATE-U-DPROT-065: resolution entries for bookkeeping path %s fail before codemod", async (path) => {
    const fixture = makeMoveFixture({
      protectedMove: true,
      includeResolutionTable: true,
      resolutionFile: path,
    });
    const calls: unknown[] = [];
    try {
      const result = await evaluateMoveFixture(fixture, fixture.head, calls);
      expect(result.ok).toBe(false);
      expect(result.restructure?.reasons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "restructure-bookkeeping-invalid", path }),
        ]),
      );
      expect(calls).toHaveLength(0);
    } finally {
      removeTestTree(fixture.root);
    }
  });
});
