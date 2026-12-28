import { join } from "node:path";
import { isHarnessSourceCheckout } from "../git/hooks-path.ts";
import { CODEX_REQUIRED } from "../lint/codex-hook-adapter-policy.ts";
import {
  invocationEquals,
  parseCodexCommandString,
  parseHookInvocation,
} from "../lint/hook-invocation.ts";
import {
  isProjectHookSourceForm,
  isProjectHookWrapperForm,
  type ProjectHookCommand,
  REQUIRED,
  type RequiredProjectHook,
} from "../lint/project-hook.ts";

const HOOK_SETTINGS_PATHS = new Set([
  join(".claude", "settings.json"),
  join(".codex", "hooks.json"),
]);

interface HookEntry {
  matcher?: unknown;
  hooks?: unknown[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function entryMatches(entry: unknown, matcher: string | undefined): entry is HookEntry {
  const value = record(entry);
  return !!value && value.matcher === matcher && Array.isArray(value.hooks);
}

function commandMatches(
  hook: unknown,
  sourceArgs: readonly string[],
  wrapperArgs: readonly string[],
): boolean {
  const value = record(hook);
  if (!value || value.type !== "command") return false;
  const invocation = parseCodexCommandString(value.command).invocation;
  if (!invocation) return false;
  const matches = (args: readonly string[]) =>
    invocationEquals(invocation, { executable: "node", args });
  return matches(sourceArgs) || matches(wrapperArgs);
}

function responsibilityPresent(
  path: string,
  hooks: Record<string, unknown>,
  required: RequiredProjectHook | (typeof CODEX_REQUIRED)[number],
): boolean {
  const entries = hooks[required.event];
  return (
    Array.isArray(entries) &&
    entries.some(
      (entry) =>
        entryMatches(entry, required.matcher) &&
        entry.hooks?.some((hook) => {
          if (path === join(".claude", "settings.json")) {
            const value = record(hook);
            // Suppress a duplicate invocation even when serialized as shell text; smoke reports
            // that noncanonical form separately, since appending the same command would run twice.
            return (
              value !== null &&
              value.type === "command" &&
              (isProjectHookSourceForm(
                value as ProjectHookCommand,
                required as RequiredProjectHook,
              ) ||
                isProjectHookWrapperForm(
                  value as ProjectHookCommand,
                  required as RequiredProjectHook,
                ))
            );
          }
          return commandMatches(hook, required.sourceArgs, required.wrapperArgs);
        }),
    )
  );
}

function mergeSourceCheckoutHooks(path: string, existing: string, rendered: string): string | null {
  try {
    const current = record(JSON.parse(existing.replace(/^\uFEFF/, "")));
    const template = record(JSON.parse(rendered));
    const hooks = current?.hooks === undefined ? {} : record(current.hooks);
    const generated = record(template?.hooks);
    if (!current || !hooks || !generated) return null;
    if (Object.values(hooks).some((entries) => !Array.isArray(entries))) return null;
    const required = path === join(".claude", "settings.json") ? REQUIRED : CODEX_REQUIRED;
    const merged: Record<string, unknown[]> = { ...hooks } as Record<string, unknown[]>;
    let added = false;
    for (const duty of required) {
      if (responsibilityPresent(path, hooks, duty)) continue;
      const entries = generated[duty.event];
      if (!Array.isArray(entries)) continue;
      const match = entries.find(
        (entry) =>
          entryMatches(entry, duty.matcher) &&
          entry.hooks?.some((hook) => {
            const value = record(hook);
            if (path === join(".claude", "settings.json")) {
              if (value?.type !== "command") return false;
              const projectDuty = REQUIRED.find((required) => required.id === duty.id);
              if (!projectDuty) return false;
              const command: ProjectHookCommand = {
                ...value,
                type: "command",
                asyncRewake: typeof value.asyncRewake === "boolean" ? value.asyncRewake : undefined,
              };
              return (
                // Only adopt a canonical generated hook; shell text can be executable but is not
                // the registration format that smoke accepts.
                parseHookInvocation(command)?.serialization === "exec_args" &&
                isProjectHookWrapperForm(command, projectDuty)
              );
            }
            if (value?.type !== "command") return false;
            const invocation = parseCodexCommandString(value?.command).invocation;
            return (
              invocation !== null &&
              invocationEquals(invocation, { executable: "node", args: duty.wrapperArgs })
            );
          }),
      );
      if (match) {
        merged[duty.event] = [...(merged[duty.event] ?? []), match];
        added = true;
      }
    }
    return added
      ? `${JSON.stringify({ ...current, hooks: merged }, null, 2)}\n`
      : existing.startsWith("\uFEFF")
        ? existing.slice(1)
        : null;
  } catch {
    return null;
  }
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
    if (JSON.stringify(hooks).includes(".ut-tdd/bin/ut-tdd.mjs"))
      return existing.startsWith("\uFEFF") ? existing.slice(1) : null;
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

/** Existing consumer behavior stays wrapper-only; source mode is selected by repo marker. */
export function mergeHarnessHooks(path: string, existing: string, rendered: string): string | null {
  if (!HOOK_SETTINGS_PATHS.has(path) || existing.includes("\uFFFD")) return null;
  return mergeValidatedHarnessHooks(path, existing, rendered);
}

export interface RepoHarnessHookMergeInput {
  readonly repoRoot: string;
  readonly path: string;
  readonly existing: string;
  readonly rendered: string;
  readonly validated?: boolean;
}

export function mergeRepoHarnessHooks(input: RepoHarnessHookMergeInput): string | null {
  const { repoRoot, path, existing, rendered, validated = false } = input;
  if (!HOOK_SETTINGS_PATHS.has(path)) return null;
  if (isHarnessSourceCheckout(repoRoot))
    return existing.includes("\uFFFD") && !validated
      ? null
      : mergeSourceCheckoutHooks(path, existing, rendered);
  return validated
    ? mergeValidatedHarnessHooks(path, existing, rendered)
    : mergeHarnessHooks(path, existing, rendered);
}
