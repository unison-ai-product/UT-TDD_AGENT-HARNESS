import { join } from "node:path";
import {
  embeddedSkillAssets,
  ensureRuntimeStateIgnored,
  materializeSkillAssets,
} from "../shared/embedded-skills.ts";
import { preserveConsumerCiPins } from "./consumer-ci-pins.ts";
import {
  assertConsumerSettingsPreflight,
  consumerSettingsWritePaths,
  isConsumerSettingsPath,
  isSourceConsumerSettingsPath,
  mergeExistingConsumerSettings,
} from "./consumer-settings-preflight.ts";

interface ConsumerSettingsEmissionDeps {
  repoRoot: string;
  readText: (path: string) => string | null;
  readBytes?: (path: string) => Uint8Array | null;
  assertWritable?: (path: string) => void;
  writeText: (path: string, content: string) => void;
  confirm: (message: string) => boolean;
  isInteractive: boolean;
}

const MANAGED_START = "<!-- UT-TDD:managed:start -->";
const MANAGED_END = "<!-- UT-TDD:managed:end -->";
const MERGEABLE_ADAPTER_DOCS = new Set(["AGENTS.md", "CLAUDE.md", join(".claude", "CLAUDE.md")]);

function mergeManagedBlock(existing: string | null, rendered: string): string | null {
  if (existing === null) return rendered;
  const start = rendered.indexOf(MANAGED_START);
  const end = rendered.indexOf(MANAGED_END);
  if (start === -1 || end === -1 || end < start) return null;
  const managed = rendered.slice(start, end + MANAGED_END.length);
  const existingStart = existing.indexOf(MANAGED_START);
  const existingEnd = existing.indexOf(MANAGED_END);
  if (existingStart !== -1 && existingEnd !== -1 && existingEnd >= existingStart) {
    const next =
      existing.slice(0, existingStart) + managed + existing.slice(existingEnd + MANAGED_END.length);
    return next.endsWith("\n") ? next : `${next}\n`;
  }
  const prefix = existing.endsWith("\n") ? existing : `${existing}\n`;
  return `${prefix}\n${managed}\n`;
}

export function emitRenderedSetup(
  rendered: readonly { readonly path: string; readonly content: string }[],
  dryRun: boolean,
  deps: ConsumerSettingsEmissionDeps,
): string[] {
  const settingsInput = {
    repoRoot: deps.repoRoot,
    readText: deps.readText,
    readBytes: deps.readBytes,
  };
  const settingsWritePaths = consumerSettingsWritePaths({ ...settingsInput, rendered });
  assertConsumerSettingsPreflight({
    ...settingsInput,
    writePaths: settingsWritePaths,
    assertWritable: deps.assertWritable,
  });
  if (dryRun) return rendered.map((file) => file.path);

  const written: string[] = [];
  for (const file of rendered) {
    const abs = join(deps.repoRoot, file.path);
    const existing = deps.readText(abs);
    if (existing !== null && MERGEABLE_ADAPTER_DOCS.has(file.path)) {
      const merged = mergeManagedBlock(existing, file.content);
      if (merged === null) continue;
      if (merged !== existing) {
        deps.writeText(abs, merged);
        written.push(file.path);
      }
      continue;
    }
    if (
      existing !== null &&
      (isSourceConsumerSettingsPath(deps.repoRoot, file.path) ||
        deps.isInteractive !== true ||
        !deps.confirm(`${file.path} は既存です。上書きしますか？`))
    ) {
      const merged = isConsumerSettingsPath(file.path)
        ? mergeExistingConsumerSettings({
            repoRoot: deps.repoRoot,
            path: file.path,
            existing,
            rendered: file.content,
            readBytes: deps.readBytes,
          })
        : null;
      if (merged !== null) {
        deps.writeText(abs, merged);
        written.push(file.path);
      }
      continue;
    }
    deps.writeText(abs, preserveConsumerCiPins(file.path, existing, file.content));
    written.push(file.path);
  }
  return written;
}

export function writeSkillAssets(
  deps: Pick<ConsumerSettingsEmissionDeps, "repoRoot" | "readText" | "writeText">,
): boolean {
  materializeSkillAssets(deps.repoRoot, embeddedSkillAssets());
  const path = join(deps.repoRoot, ".gitignore");
  const existing = deps.readText(path);
  const next = ensureRuntimeStateIgnored(existing, deps.repoRoot);
  if (next === existing) return false;
  deps.writeText(path, next);
  return true;
}
