import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ISOLATED_CODEMOD_DEPENDENCIES = ["marked", "typescript"] as const;

interface PackageLock {
  lockfileVersion?: unknown;
  packages?: Record<
    string,
    { dependencies?: Record<string, unknown>; version?: unknown } | undefined
  >;
}

/** Resolve only the audited dependencies from this process after matching its installed versions to the supplied lock. */
export function writePinnedNodeDependencyBootstrap(input: {
  path: string;
  lockfilePath: string;
}): string[] {
  const lock = readPackageLock(input.lockfilePath);
  const entries = Object.fromEntries(
    ISOLATED_CODEMOD_DEPENDENCIES.map((specifier) => {
      const locked = lock.packages?.[`node_modules/${specifier}`];
      const rootSpecifier = lock.packages?.[""]?.dependencies?.[specifier];
      if (
        typeof locked?.version !== "string" ||
        typeof rootSpecifier !== "string" ||
        rootSpecifier !== locked.version
      ) {
        throw new Error(`pinned dependency lock entry is missing or non-exact: ${specifier}`);
      }

      let resolvedUrl: string;
      try {
        resolvedUrl = import.meta.resolve(specifier);
      } catch (error) {
        throw new Error(
          `pinned dependency is unavailable: ${specifier} (${errorMessage(error)})`,
        );
      }
      if (!resolvedUrl.startsWith("file:"))
        throw new Error(`pinned dependency did not resolve to a local file: ${specifier}`);
      const resolvedPath = fileURLToPath(resolvedUrl);
      if (!existsSync(resolvedPath) || !statSync(resolvedPath).isFile())
        throw new Error(`pinned dependency entry file is unavailable: ${specifier}`);
      const installed = readInstalledPackage(resolvedUrl, specifier);
      if (installed.version !== locked.version) {
        throw new Error(
          `pinned dependency version mismatch: ${specifier} lock=${locked.version} installed=${installed.version}`,
        );
      }
      return [specifier, resolvedUrl];
    }),
  );

  const source = [
    'import { registerHooks } from "node:module";',
    `const pinned = new Map(${JSON.stringify(Object.entries(entries))});`,
    "registerHooks({ resolve(specifier, context, nextResolve) {",
    "  const url = pinned.get(specifier);",
    "  return url ? { url, shortCircuit: true } : nextResolve(specifier, context);",
    "} });",
    "",
  ].join("\n");
  writeFileSync(input.path, source, { encoding: "utf8", flag: "wx" });
  return ["--import", pathToFileURL(input.path).href];
}

function readPackageLock(path: string): PackageLock {
  let lock: unknown;
  try {
    lock = JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch (error) {
    throw new Error(`pinned dependency lock is unreadable: ${path} (${errorMessage(error)})`);
  }
  if (!lock || typeof lock !== "object" || !("packages" in lock))
    throw new Error(`pinned dependency lock has no package table: ${path}`);
  return lock as PackageLock;
}

function readInstalledPackage(url: string, specifier: string): { version: string } {
  if (!url.startsWith("file:"))
    throw new Error(`pinned dependency did not resolve to a local file: ${specifier}`);
  let directory = dirname(fileURLToPath(url));
  while (true) {
    try {
      const metadata = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as {
        name?: unknown;
        version?: unknown;
      };
      if (metadata.name === specifier && typeof metadata.version === "string")
        return { version: metadata.version };
    } catch {
      // Keep walking from an exported entry file to its package root.
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new Error(`pinned dependency package metadata is unavailable: ${specifier}`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
