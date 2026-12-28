import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";
import { accessSync, constants, existsSync, lstatSync } from "node:fs";
import { mergeHarnessHooks } from "./consumer-hook-merge.ts";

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
      let existing: string | null;
      try {
        existing = readText(join(repoRoot, file.path));
      } catch {
        throw new Error(`${file.path}: settings unreadable`);
      }
      if (existing === null) return true;
      // A BOM-only cleanup counts as a write, including when hooks already exist.
      return mergeSettingsWouldWrite(file.path, existing, file.content);
    })
    .map((file) => file.path);
}

export function assertRenderedConsumerSettingsPreflight(
  repoRoot: string,
  rendered: readonly { readonly path: string; readonly content: string }[],
  readText: (path: string) => string | null,
  readBytes?: (path: string) => Uint8Array | null,
  assertWritable?: (path: string) => void,
): void {
  assertConsumerSettingsPreflight(repoRoot, readText, readBytes, {
    writePaths: consumerSettingsWritePaths(repoRoot, rendered, readText),
    assertWritable,
  });
}

function mergeSettingsWouldWrite(path: string, existing: string, rendered: string): boolean {
  return mergeHarnessHooks(path, existing, rendered) !== null;
}

export function assertConsumerSettingsTargetWritable(repoRoot: string, path: string): void {
  const relativePath = relative(repoRoot, path);
  let parent = dirname(path);
  while (!existsSync(parent)) {
    const next = dirname(parent);
    const parentRelative = relative(resolve(repoRoot), resolve(parent));
    if (
      next === parent ||
      isAbsolute(parentRelative) ||
      parentRelative === ".." ||
      parentRelative.startsWith(`..${sep}`)
    )
      throw new Error(`${relativePath}: settings parent not writable`);
    parent = next;
  }
  if (!lstatSync(parent).isDirectory())
    throw new Error(`${relativePath}: settings parent not writable`);
  if (existsSync(path)) {
    const target = lstatSync(path);
    if (!target.isFile() || target.isSymbolicLink())
      throw new Error(`${relativePath}: settings target not writable`);
  }
  try {
    accessSync(parent, constants.W_OK);
    if (existsSync(path)) accessSync(path, constants.W_OK);
  } catch {
    throw new Error(`${relativePath}: settings not writable`);
  }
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
    const write = options.writePaths?.includes(relativePath) === true;
    if (write) options.assertWritable?.(path);
    if (write && options.assertWritable === undefined)
      assertConsumerSettingsTargetWritable(repoRoot, path);
    let source: string | null;
    try {
      source = readText(path);
    } catch {
      throw new Error(`${relativePath}: settings unreadable`);
    }
    let bytes: Uint8Array | null | undefined;
    try {
      bytes = readBytes?.(path);
    } catch {
      throw new Error(`${relativePath}: settings unreadable`);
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
