import { join } from "node:path";
import { TextDecoder } from "node:util";

const paths = [join(".claude", "settings.json"), join(".codex", "hooks.json")];
const targetPaths = new Set(paths);

export function consumerSettingsWritePaths(
  repoRoot: string,
  rendered: readonly { readonly path: string; readonly content: string }[],
  readText: (path: string) => string | null,
): string[] {
  return rendered
    .filter((file) => targetPaths.has(file.path))
    .filter((file) => {
      const existing = readText(join(repoRoot, file.path));
      if (existing === null) return true;
      // A BOM-only cleanup counts as a write, including when hooks already exist.
      return mergeSettingsWouldWrite(file.path, existing, file.content);
    })
    .map((file) => file.path);
}

import { mergeHarnessHooks } from "./consumer-hook-merge.ts";

function mergeSettingsWouldWrite(path: string, existing: string, rendered: string): boolean {
  return mergeHarnessHooks(path, existing, rendered) !== null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate both existing consumer settings before setup mutates any files. */
export function assertConsumerSettingsPreflight(
  repoRoot: string,
  readText: (path: string) => string | null,
  readBytes?: (path: string) => Uint8Array | null,
  options: {
    readonly writePaths?: readonly string[];
    readonly assertWritable?: (path: string) => void;
  } = {},
): void {
  for (const relativePath of paths) {
    const path = join(repoRoot, relativePath);
    let source = readText(path);
    const bytes = readBytes?.(path);
    if (options.writePaths?.includes(relativePath)) options.assertWritable?.(path);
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
