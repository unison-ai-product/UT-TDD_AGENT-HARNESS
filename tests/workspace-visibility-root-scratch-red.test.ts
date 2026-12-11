import { describe, expect, it } from "vitest";
import { loadIfPresent, moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";

const MODULE_PATH = "src/runtime/workspace-visibility-root-scratch.ts";
const MODULE_SPEC = "../src/runtime/workspace-visibility-root-scratch.ts";
const loadModule = () => import(/* @vite-ignore */ MODULE_SPEC);

interface Entry {
  relativePath: string;
  ignoreState: "ignored" | "not_ignored" | "unknown";
  mtimeMs?: number;
}

interface Classifier {
  classifyWorkspaceRootScratch(input: {
    entries: readonly Entry[];
    now: Date;
    policy: {
      rootAllowlist: ReadonlySet<string>;
      isKnownScratchPath: (relativePath: string) => boolean;
      maxPathSamples: number;
    };
  }): {
    root_stray: {
      status: string;
      count: number;
      sample: { relativePath: string; ageMs: number | null }[];
    };
    scratch_residue: {
      status: string;
      count: number;
      sample: { relativePath: string; ageMs: number | null }[];
    };
    local_only: { status: string; count: number };
  };
}

const now = new Date("2026-12-11T12:00:00.000Z");
const oldMtime = Date.parse("2026-12-11T11:00:00.000Z");
const policy = {
  rootAllowlist: new Set(["src", "tests"]),
  isKnownScratchPath: (relativePath: string) =>
    relativePath.startsWith(".tmp-") || relativePath.includes("/.tmp-"),
  maxPathSamples: 10,
};

async function loadClassifier(): Promise<Classifier> {
  const module = await loadIfPresent<Classifier>(MODULE_PATH, loadModule);
  expect(typeof module.classifyWorkspaceRootScratch).toBe("function");
  return module as Classifier;
}

describe("Issue #236 root-stray and scratch Red", () => {
  it("module health: absence is distinct from a broken present module", async () => {
    const state = await moduleLoadState(MODULE_PATH, loadModule);
    expect(["absent", "loaded"]).toContain(state);
    if (state === "loaded") {
      const module = await loadIfPresent<Classifier>(MODULE_PATH, loadModule);
      expect(typeof module.classifyWorkspaceRootScratch).toBe("function");
    }
  });

  it.fails("CANDIDATE-U-WSVIS-007: root-stray uses direct non-ignored children only", async () => {
    const { classifyWorkspaceRootScratch } = await loadClassifier();
    const result = classifyWorkspaceRootScratch({
      now,
      policy,
      entries: [
        { relativePath: "loose.txt", ignoreState: "not_ignored", mtimeMs: oldMtime },
        { relativePath: "nested/loose.txt", ignoreState: "not_ignored", mtimeMs: oldMtime },
        { relativePath: "ignored.txt", ignoreState: "ignored", mtimeMs: oldMtime },
        { relativePath: "src", ignoreState: "not_ignored", mtimeMs: oldMtime },
      ],
    });

    expect(result.root_stray).toMatchObject({
      status: "observed",
      count: 1,
      sample: [{ relativePath: "loose.txt", ageMs: 60 * 60 * 1000 }],
    });
    expect(result.local_only).toMatchObject({ status: "observed", count: 1 });
    expect(JSON.stringify(result)).not.toContain("ignored.txt");
  });

  it.fails("CANDIDATE-U-WSVIS-008: known scratch wins over root-stray and unknown names stay stray", async () => {
    const { classifyWorkspaceRootScratch } = await loadClassifier();
    const result = classifyWorkspaceRootScratch({
      now,
      policy,
      entries: [
        { relativePath: ".tmp-pr-review", ignoreState: "not_ignored", mtimeMs: oldMtime },
        { relativePath: "nested/.tmp-review", ignoreState: "not_ignored", mtimeMs: oldMtime },
        { relativePath: "tmp-unknown", ignoreState: "not_ignored", mtimeMs: oldMtime },
      ],
    });

    expect(result.scratch_residue).toMatchObject({
      status: "observed",
      count: 2,
      sample: [
        { relativePath: ".tmp-pr-review", ageMs: 60 * 60 * 1000 },
        { relativePath: "nested/.tmp-review", ageMs: 60 * 60 * 1000 },
      ],
    });
    expect(result.root_stray).toMatchObject({
      status: "observed",
      count: 1,
      sample: [{ relativePath: "tmp-unknown", ageMs: 60 * 60 * 1000 }],
    });
  });

  it.fails("CANDIDATE-U-WSVIS-016: unallowlisted root scratch is counted only as scratch", async () => {
    const { classifyWorkspaceRootScratch } = await loadClassifier();
    const result = classifyWorkspaceRootScratch({
      now,
      policy,
      entries: [{ relativePath: ".tmp-root", ignoreState: "not_ignored", mtimeMs: oldMtime }],
    });

    expect(result.scratch_residue).toMatchObject({
      status: "observed",
      count: 1,
      sample: [{ relativePath: ".tmp-root", ageMs: 60 * 60 * 1000 }],
    });
    expect(result.root_stray).toMatchObject({ status: "observed", count: 0, sample: [] });
  });
});
