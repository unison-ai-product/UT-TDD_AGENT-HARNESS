import { accessSync, constants, lstatSync } from "node:fs";
import { join } from "node:path";
import { TextDecoder } from "node:util";

const paths = [join(".claude", "settings.json"), join(".codex", "hooks.json")];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate both existing consumer settings before setup mutates any files. */
export function assertConsumerSettingsPreflight(
  repoRoot: string,
  readText: (path: string) => string | null,
  readBytes?: (path: string) => Uint8Array | null,
  writePaths: readonly string[] = [],
): void {
  for (const relativePath of paths) {
    const path = join(repoRoot, relativePath);
    let source = readText(path);
    const bytes = readBytes?.(path);
    if (writePaths.includes(relativePath) && readBytes) {
      try {
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.isSymbolicLink())
          throw new Error(`${relativePath}: settings target is not a regular file`);
        accessSync(path, constants.W_OK);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          try {
            accessSync(join(repoRoot, join(relativePath, "..")), constants.W_OK);
          } catch {
            throw new Error(`${relativePath}: settings target is not writable`);
          }
        } else if (error instanceof Error && error.message.includes("not a regular file")) {
          throw error;
        } else throw new Error(`${relativePath}: settings target is not writable`);
      }
    }
    if (bytes !== null && bytes !== undefined) {
      try {
        source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new Error(`${relativePath}: invalid UTF-8`);
      }
    }
    if (source === null) continue;
    let value: unknown;
    try {
      value = JSON.parse(source.replace(/^\uFEFF/, ""));
    } catch {
      throw new Error(`${relativePath}: invalid JSON`);
    }
    if (!isRecord(value)) throw new Error(`${relativePath}: expected JSON object`);
    if (value.hooks === undefined) continue;
    if (!isRecord(value.hooks)) throw new Error(`${relativePath}: hooks must be an object`);
    for (const entries of Object.values(value.hooks)) {
      if (!Array.isArray(entries))
        throw new Error(`${relativePath}: hooks event value must be an array`);
    }
  }
}
