type GuardEntry = { hooks: Array<Record<string, unknown>>; [key: string]: unknown };
export type GuardSettings = {
  hooks: { PreToolUse: GuardEntry[]; [key: string]: unknown };
  [key: string]: unknown;
};

export function changeFirstGuard<T extends GuardSettings>(
  settings: T,
  field: string,
  value: unknown,
): T {
  return {
    ...settings,
    hooks: {
      ...settings.hooks,
      PreToolUse: settings.hooks.PreToolUse.map((entry, index) =>
        index === 0 ? { ...entry, hooks: [{ ...entry.hooks[0], [field]: value }] } : entry,
      ),
    },
  } as T;
}
