import { join } from "node:path";

const LAUNCHER = ".ut-tdd/bin/ut-tdd.mjs";
const HOOK_SETTINGS_PATHS = new Set([
  join(".claude", "settings.json"),
  join(".codex", "hooks.json"),
]);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * 利用者の hook 設定に harness の hook を追記した全文を返す。追記しないときは null。
 * harness の hook が 1 つでもある設定は、利用者が調整したものとして触らない。
 * 読めない JSON と想定外の形も触らない。
 */
export function mergeHarnessHooks(path: string, existing: string, rendered: string): string | null {
  if (!HOOK_SETTINGS_PATHS.has(path)) return null;
  if (existing.includes("\uFFFD")) return null;
  return mergeValidatedHarnessHooks(path, existing, rendered);
}

/** Merge settings whose source bytes have already passed strict UTF-8 preflight. */
export function mergeValidatedHarnessHooks(
  path: string,
  existing: string,
  rendered: string,
): string | null {
  if (!HOOK_SETTINGS_PATHS.has(path)) return null;
  try {
    const current = record(JSON.parse(existing.replace(/^\uFEFF/, "")));
    const harness = record(record(JSON.parse(rendered))?.hooks);
    if (!current || !harness) return null;
    const hooks = current.hooks === undefined ? {} : record(current.hooks);
    if (!hooks) return null;
    if (JSON.stringify(hooks).includes(LAUNCHER))
      return existing.startsWith("\uFEFF") ? existing.slice(1) : null;
    // Validate every consumer event, including events absent from the generated template.
    if (Object.values(hooks).some((entries) => !Array.isArray(entries))) return null;
    const merged = { ...hooks };
    let added = false;
    for (const [event, entries] of Object.entries(harness)) {
      const own = (hooks[event] as unknown[] | undefined) ?? [];
      if (!Array.isArray(entries)) return null;
      if (entries.length === 0) continue;
      merged[event] = [...own, ...entries];
      added = true;
    }
    return added ? `${JSON.stringify({ ...current, hooks: merged }, null, 2)}\n` : null;
  } catch {
    return null;
  }
}
