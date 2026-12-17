/**
 * The filesystem part of `distribution sync-pack` / `stage`: copy of Pack artifacts and of the
 * tagged-source build inputs (docs/design/harness/L6-function-design/pack-build-inputs.md §5).
 * `distribution.ts` only calls into this module.
 */
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cleanDistributionSourceResolver } from "../setup/distribution.ts";
import {
  type CleanDistributionPlan,
  type PackAuthoringSmokeResult,
  runPackAuthoringSmoke,
  transformCleanDistributionArtifact,
} from "../setup/index.ts";
import type { PackBuildInputMapping } from "../setup/pack-build-inputs.ts";
import { ensureDir } from "../shared/fs.ts";

export function copyCleanDistributionArtifact(input: {
  sourceRoot: string;
  sourcePath: string;
  targetRoot: string;
  artifactPath: string;
}): void {
  const from = join(input.sourceRoot, ...input.sourcePath.split("/"));
  const to = join(input.targetRoot, ...input.artifactPath.split("/"));
  ensureDir(dirname(to), { recursive: true });
  if (input.artifactPath === "package.json") {
    writeFileSync(
      to,
      transformCleanDistributionArtifact(input.artifactPath, readFileSync(from, "utf8")),
      "utf8",
    );
    return;
  }
  cpSync(from, to, { recursive: true });
}

/**
 * When `run`, prune (optional) then copy the artifacts and build inputs into `repoDir`. Build inputs
 * keep their C1 names and source bytes (pack-build-inputs.md §5.2).
 */
export function applyPackSync(input: {
  run: boolean;
  repoRoot: string;
  repoDir: string;
  exportPlan: CleanDistributionPlan;
  sourcePaths: readonly string[];
  buildInputMappings: readonly PackBuildInputMapping[];
  prunePaths: readonly string[];
}): {
  prunedPaths: string[];
  pruneError: string | null;
  copyError: string | null;
  authoringSmoke: PackAuthoringSmokeResult;
} {
  const prunedPaths: string[] = [];
  let pruneError: string | null = null;
  let copyError: string | null = null;
  let authoringSmoke: PackAuthoringSmokeResult = { ok: false, checked: [], errors: ["not-run"] };
  if (!input.run) return { prunedPaths, pruneError, copyError, authoringSmoke };
  try {
    for (const rel of input.prunePaths) {
      rmSync(join(input.repoDir, ...rel.split("/")), { force: true });
      prunedPaths.push(rel);
    }
  } catch (error) {
    pruneError = error instanceof Error ? error.message : String(error);
  }
  if (pruneError !== null) return { prunedPaths, pruneError, copyError, authoringSmoke };
  try {
    const sourcePathOf = cleanDistributionSourceResolver(input.sourcePaths);
    for (const rel of input.exportPlan.artifactPaths) {
      const sourcePath = sourcePathOf(rel);
      copyCleanDistributionArtifact({
        sourceRoot: input.repoRoot,
        sourcePath,
        targetRoot: input.repoDir,
        artifactPath: rel,
      });
    }
    for (const { sourcePath, c1Name } of input.buildInputMappings) {
      copyCleanDistributionArtifact({
        sourceRoot: input.repoRoot,
        sourcePath,
        targetRoot: input.repoDir,
        artifactPath: c1Name,
      });
    }
  } catch (error) {
    copyError = error instanceof Error ? error.message : String(error);
  }
  if (copyError === null) authoringSmoke = runPackAuthoringSmoke(input.repoDir);
  return { prunedPaths, pruneError, copyError, authoringSmoke };
}
