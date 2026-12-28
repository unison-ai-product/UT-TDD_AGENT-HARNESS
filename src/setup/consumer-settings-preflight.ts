import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";
import { isHarnessSourceCheckout } from "../git/hooks-path.ts";
import { mergeRepoHarnessHooks } from "./consumer-hook-merge.ts";

const paths = [join(".claude", "settings.json"), join(".codex", "hooks.json")];
const targetPaths = new Set(paths);

export function isConsumerSettingsPath(path: string): boolean {
  return targetPaths.has(path);
}

export function isSourceConsumerSettingsPath(repoRoot: string, path: string): boolean {
  return isConsumerSettingsPath(path) && isHarnessSourceCheckout(repoRoot);
}

export function mergeExistingConsumerSettings(input: {
  readonly repoRoot: string;
  readonly path: string;
  readonly existing: string;
  readonly rendered: string;
  readonly readBytes?: (path: string) => Uint8Array | null;
}): string | null {
  let bytes: Uint8Array | null | undefined;
  try {
    bytes = input.readBytes?.(join(input.repoRoot, input.path));
  } catch {
    throw new Error(`${input.path}: settings unreadable`);
  }
  return mergeRepoHarnessHooks({
    ...input,
    validated: bytes !== undefined && bytes !== null,
  });
}

interface ConsumerSettingsReadInput {
  readonly repoRoot: string;
  readonly readText: (path: string) => string | null;
  readonly readBytes?: (path: string) => Uint8Array | null;
}

interface ConsumerSettingsPreflightInput extends ConsumerSettingsReadInput {
  readonly writePaths?: readonly string[];
  readonly assertWritable?: (path: string) => void;
}

interface ConsumerSettingsWritePathsInput extends ConsumerSettingsReadInput {
  readonly rendered: readonly { readonly path: string; readonly content: string }[];
}

interface ConsumerSettingsPreparationInput {
  readonly repoRoot: string;
  readonly readText?: (path: string) => string | null;
  readonly readBytes?: (path: string) => Uint8Array | null;
  readonly rendered?: readonly { readonly path: string; readonly content: string }[];
  readonly writePaths?: readonly string[];
  readonly assertWritable?: (path: string) => void;
}

function settingsTargetExists(repoRoot: string, relativePath: string): boolean {
  let target: ReturnType<typeof lstatSync>;
  try {
    target = lstatSync(join(repoRoot, relativePath));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new Error(`${relativePath}: settings unreadable`);
  }
  if (target.isSymbolicLink() || !target.isFile())
    throw new Error(`${relativePath}: settings target not writable`);
  return true;
}

function readSettingsSource(
  relativePath: string,
  path: string,
  input: ConsumerSettingsReadInput,
): { readonly text: string | null; readonly bytesValidated: boolean } {
  let bytes: Uint8Array | null | undefined;
  try {
    bytes = input.readBytes?.(path);
  } catch {
    throw new Error(`${relativePath}: settings unreadable`);
  }
  let text: string | null;
  if (bytes !== undefined && bytes !== null) {
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new Error(`${relativePath}: invalid UTF-8`);
    }
  } else {
    try {
      text = input.readText(path);
    } catch {
      throw new Error(`${relativePath}: settings unreadable`);
    }
  }
  if (text?.includes("\0")) throw new Error(`${relativePath}: NUL byte is not allowed`);
  return { text, bytesValidated: bytes !== undefined && bytes !== null };
}

export function consumerSettingsWritePaths(input: ConsumerSettingsWritePathsInput): string[] {
  return input.rendered
    .filter((file) => targetPaths.has(file.path))
    .filter((file) => {
      settingsTargetExists(input.repoRoot, file.path);
      const { text: existing, bytesValidated } = readSettingsSource(
        file.path,
        join(input.repoRoot, file.path),
        input,
      );
      if (existing === null) return true;
      // A BOM-only cleanup counts as a write, including when hooks already exist.
      return (
        mergeRepoHarnessHooks({
          repoRoot: input.repoRoot,
          path: file.path,
          existing,
          rendered: file.content,
          validated: bytesValidated,
        }) !== null
      );
    })
    .map((file) => file.path);
}

/**
 * Canonical form of `path`: the longest existing prefix is resolved with realpath
 * (expands Windows 8.3 short names and symlinks); the missing tail is kept as-is.
 * Root and parent are compared in this form, so a short and a long spelling of
 * the same directory are treated as one location.
 */
function canonicalExistingPath(path: string): string {
  let existing = resolve(path);
  const tail: string[] = [];
  while (!existsSync(existing)) {
    const next = dirname(existing);
    if (next === existing) break;
    tail.unshift(basename(existing));
    existing = next;
  }
  return join(realpathSync.native(existing), ...tail);
}

export function assertConsumerSettingsTargetWritable(repoRoot: string, path: string): void {
  const relativePath = relative(repoRoot, path);
  const canonicalRoot = canonicalExistingPath(repoRoot);
  let parent = dirname(path);
  while (!existsSync(parent)) {
    const next = dirname(parent);
    const parentRelative = relative(canonicalRoot, canonicalExistingPath(parent));
    if (
      next === parent ||
      isAbsolute(parentRelative) ||
      parentRelative === ".." ||
      parentRelative.startsWith(`..${sep}`)
    )
      throw new Error(`${relativePath}: settings parent not writable`);
    parent = next;
  }
  if (!statSync(parent).isDirectory())
    throw new Error(`${relativePath}: settings parent not writable`);
  let target: ReturnType<typeof lstatSync> | undefined;
  try {
    target = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new Error(`${relativePath}: settings target not writable`);
  }
  if (target) {
    if (!target.isFile() || target.isSymbolicLink())
      throw new Error(`${relativePath}: settings target not writable`);
  }
  try {
    accessSync(parent, constants.W_OK);
    if (target) accessSync(path, constants.W_OK);
  } catch {
    throw new Error(`${relativePath}: settings not writable`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate both existing consumer settings before setup mutates any files. */
export function assertConsumerSettingsPreflight(input: ConsumerSettingsPreflightInput): void {
  for (const relativePath of paths) {
    const path = join(input.repoRoot, relativePath);
    const exists = settingsTargetExists(input.repoRoot, relativePath);
    const write = input.writePaths?.includes(relativePath) === true;
    if (write) input.assertWritable?.(path);
    if (write && input.assertWritable === undefined)
      assertConsumerSettingsTargetWritable(input.repoRoot, path);
    const { text: source } = readSettingsSource(relativePath, path, input);
    if (exists && source === null) throw new Error(`${relativePath}: settings unreadable`);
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

export function preflightConsumerSettings(input: ConsumerSettingsPreparationInput): void {
  const readSettings = {
    repoRoot: input.repoRoot,
    readText:
      input.readText ?? ((path: string) => (existsSync(path) ? readFileSync(path, "utf8") : null)),
    readBytes:
      input.readBytes ?? ((path: string) => (existsSync(path) ? readFileSync(path) : null)),
  };
  const generated = input.rendered
    ? consumerSettingsWritePaths({ ...readSettings, rendered: input.rendered })
    : [];
  assertConsumerSettingsPreflight({
    ...readSettings,
    writePaths: [...new Set([...generated, ...(input.writePaths ?? [])])],
    assertWritable: input.assertWritable,
  });
}
