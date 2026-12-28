import { join } from "node:path";

const paths = [join(".claude", "settings.json"), join(".codex", "hooks.json")];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate both existing consumer settings before setup mutates any files. */
export function assertConsumerSettingsPreflight(
  repoRoot: string,
  readText: (path: string) => string | null,
): void {
  for (const relativePath of paths) {
    const source = readText(join(repoRoot, relativePath));
    if (source === null) continue;
    if (source.includes("\uFFFD")) throw new Error(`${relativePath}: invalid UTF-8`);
    let value: unknown;
    try {
      value = JSON.parse(source.replace(/^\uFEFF/, ""));
    } catch {
      throw new Error(`${relativePath}: invalid JSON`);
    }
    if (!isRecord(value)) throw new Error(`${relativePath}: expected JSON object`);
    if (value.hooks === undefined) continue;
    if (!isRecord(value.hooks)) throw new Error(`${relativePath}: hooks must be an object`);
    for (const [event, entries] of Object.entries(value.hooks)) {
      if (!Array.isArray(entries)) throw new Error(`${relativePath}: hooks event value must be an array`);
    }
  }
}
