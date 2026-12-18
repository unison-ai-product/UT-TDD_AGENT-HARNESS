import type { GitCommandPort } from "../git/system-command.ts";
import { rowsToMoves } from "../restructure/target-placement.ts";
import {
  PRODUCTION_ROW_IDS,
  TARGET_PLACEMENT_ROWS,
  TRANSITIONAL_PLACEMENT_ROWS,
} from "../schema/file-placement-table.ts";
import { dualRootDirs } from "../shared/dual-root-docs.ts";
import { checkPostMoveProtectionReady, derivePostMovePaths } from "./post-move-protection.ts";

interface ReadinessInput {
  git: GitCommandPort;
  paths: { implementation: readonly string[]; protected: readonly string[] };
  moves: readonly { from: string; to: string; kind: "file" | "dir" }[];
  trustedBaseFiles: readonly string[];
  trustedBaseTrees: readonly string[];
  expectedTreeEntries: readonly { path: string; type: string; oid: string }[];
}

function moveSourceKey(move: { from: string; kind: string }): string {
  return JSON.stringify([move.from, move.kind]);
}

export function samePlacementMoveSources(
  actualMoves: readonly { from: string; kind: string }[],
  productionMoves: readonly { from: string; kind: string }[],
): boolean {
  const actual = new Set(actualMoves.map(moveSourceKey));
  const expected = new Set(productionMoves.map(moveSourceKey));
  return actual.size === expected.size && [...expected].every((key) => actual.has(key));
}

export function postMoveReadinessRequired(input: {
  moves: ReadinessInput["moves"];
  trustedBaseFiles: readonly string[];
  trustedBaseTrees: readonly string[];
}): boolean {
  if (
    input.moves.some(
      (move) =>
        (move.from === "docs/test-design" || move.from.startsWith("docs/test-design/")) &&
        move.to !== "docs/test-design" &&
        !move.to.startsWith("docs/test-design/"),
    )
  )
    return true;
  const production = rowsToMoves({
    rows: TARGET_PLACEMENT_ROWS,
    transitional: TRANSITIONAL_PLACEMENT_ROWS,
    selectedIds: PRODUCTION_ROW_IDS,
    trackedFiles: input.trustedBaseFiles,
    trackedTrees: input.trustedBaseTrees,
  });
  // A prepared t0 is already a complete trusted tree. Missing placement sources therefore prove
  // that this is a partial move; other registry/inventory failures remain fail-closed.
  if (!production.ok) return production.code !== "source_missing";
  return samePlacementMoveSources(input.moves, production.moves);
}

export function evaluateTrustedPostMoveReadiness(input: ReadinessInput): {
  findings: { code: string; path?: string; detail?: string }[];
} {
  if (!postMoveReadinessRequired(input)) return { findings: [] };
  const paired = new Set(input.paths.protected);
  const sourceProtected = input.paths.protected.filter(
    (prefix) => !(prefix.startsWith("dev/") && paired.has(prefix.slice(4))),
  );
  const derived = derivePostMovePaths({
    current: { implementation: [...input.paths.implementation], protected: sourceProtected },
    moveTable: { moves: input.moves },
  });
  if (!derived.ok)
    return {
      findings: [
        { code: "restructure-readiness-failed", path: derived.prefix, detail: derived.code },
      ],
    };

  const structurePath = dualRootDirs("docs/governance")
    .map((root) => `${root}/repository-structure.md`)
    .find((path) => input.expectedTreeEntries.some((entry) => entry.path === path));
  if (!structurePath)
    return {
      findings: [
        {
          code: "restructure-readiness-failed",
          path: "repository-structure.md",
          detail: "missing from expected tree",
        },
      ],
    };
  try {
    const entry = input.expectedTreeEntries.find((candidate) => candidate.path === structurePath);
    if (!entry) throw new Error("structure entry missing");
    const structureDoc = new TextDecoder().decode(input.git.run(["cat-file", "blob", entry.oid]));
    const dualRootPaths = {
      implementation: [...input.paths.implementation],
      protected: [
        ...new Set([
          ...input.paths.protected,
          ...sourceProtected.flatMap((prefix) =>
            dualRootDirs(prefix.replace(/\/$/, "")).map((root) => `${root}/`),
          ),
        ]),
      ].sort(),
    };
    const oldPrefixes = [
      ...sourceProtected,
      ...input.paths.implementation.filter((prefix) => prefix !== "src/"),
    ].filter((prefix) =>
      input.moves.some((move) => {
        const from = move.from.replace(/\/$/, "");
        const root = prefix.replace(/\/$/, "");
        return from === root || from.startsWith(`${root}/`) || root.startsWith(`${from}/`);
      }),
    );
    const transitionalRows = TRANSITIONAL_PLACEMENT_ROWS.flatMap((row) =>
      row.path.endsWith("/")
        ? input.trustedBaseFiles
            .filter((path) => path.startsWith(row.path))
            .map((path) => ({ ...row, path }))
        : [row],
    );
    const readiness = checkPostMoveProtectionReady({
      derived,
      dualRootPaths,
      transitionalRows,
      structureDoc,
      trackedFiles: input.expectedTreeEntries
        .filter((candidate) => candidate.type === "blob")
        .map((candidate) => candidate.path),
      oldPrefixes,
    });
    return {
      findings: readiness.failures.map((failure) => ({
        code: `restructure-readiness-${failure.code}`,
        path: failure.prefix,
      })),
    };
  } catch (error) {
    return {
      findings: [
        {
          code: "restructure-readiness-failed",
          detail: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
}
