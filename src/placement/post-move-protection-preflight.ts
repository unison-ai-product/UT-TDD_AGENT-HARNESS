import type { GitCommandPort } from "../github/git-diff.ts";
import { TRANSITIONAL_PLACEMENT_ROWS } from "../schema/file-placement-table.ts";
import { dualRootDirs } from "../shared/dual-root-docs.ts";
import { checkPostMoveProtectionReady, derivePostMovePaths } from "./post-move-protection.ts";

interface ReadinessInput {
  git: GitCommandPort;
  paths: { implementation: readonly string[]; protected: readonly string[] };
  moves: readonly { from: string; to: string; kind: "file" | "dir" }[];
  trustedBaseFiles: readonly string[];
  expectedTreeEntries: readonly { path: string; type: string; oid: string }[];
}

export function evaluateTrustedPostMoveReadiness(input: ReadinessInput): {
  findings: { code: string; path?: string; detail?: string }[];
} {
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
    const oldPrefixes = sourceProtected.filter((prefix) =>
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
