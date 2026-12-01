/**
 * issue #2117 (UTV4-FR-071 / UTV4-AC-084) Red の fixture。実装に依存しない。
 * 契約: docs/test-design/harness/L7-release-harness-development-test-design.md §3
 *
 * 使い捨て consumer は、setup が実際に生成する hook 設定 (BUILTIN_GITHUB_TEMPLATES) と実際の
 * launcher (renderConsumerNodeWrapper) を使う。判定の偽装はしない。release harness の実 bundle
 * (PR head から `distribution package` で作る 5 asset の導入) は Green の fixture が足す
 * (L6 §8 未決 2 の実測の後)。
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { guardBootstrapHookArgs, WRAPPER_CLI } from "../../src/lint/project-hook.ts";
import { renderConsumerNodeWrapper } from "../../src/setup/consumer-node-runtime.ts";
import { BUILTIN_GITHUB_TEMPLATES } from "../../src/setup/templates.ts";

export const MARKER = ".sentinel-marker";
export const LAUNCHER_REL = WRAPPER_CLI;

/** 読み込まれたら marker を追記して throw する (throw だけにしない。fail-open は例外を握りつぶす)。 */
export const SENTINEL_SOURCE = [
  'import { appendFileSync } from "node:fs";',
  'import { join } from "node:path";',
  `appendFileSync(join(process.env.CLAUDE_PROJECT_DIR ?? process.cwd(), ${JSON.stringify(MARKER)}), "loaded " + import.meta.url + "\n");`,
  'throw new Error("sentinel: development code was loaded");',
  "",
].join("\n");

export const SENTINEL_PATHS = [
  "src/cli.ts",
  ".claude/hooks/agent-guard.ts",
  ".claude/hooks/work-guard.ts",
] as const;

export type HookConfig = { path: string; text: string };

/** setup が生成する Claude / Codex の hook 設定 (実際の template)。 */
export function generatedHookConfigs(): HookConfig[] {
  return [
    {
      path: ".claude/settings.json",
      text: BUILTIN_GITHUB_TEMPLATES["adapter/.claude/settings.json"],
    },
    { path: ".codex/hooks.json", text: BUILTIN_GITHUB_TEMPLATES["adapter/.codex/hooks.json"] },
  ];
}

type HookEntry = { command?: string; args?: string[]; statusMessage?: string };
type HooksFile = { hooks: Record<string, { hooks: HookEntry[] }[]> };

export function allHookEntries(config: HookConfig): HookEntry[] {
  const parsed = JSON.parse(config.text) as HooksFile;
  return Object.values(parsed.hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));
}

/** statusMessage の先頭語で選んだ 1 hook だけを書き換える (他は生成のまま)。 */
export function mutateHook(
  config: HookConfig,
  statusPrefix: string,
  mutate: (entry: HookEntry) => void,
): HookConfig {
  const parsed = JSON.parse(config.text) as HooksFile;
  let hit = 0;
  for (const groups of Object.values(parsed.hooks))
    for (const group of groups)
      for (const entry of group.hooks)
        if (entry.statusMessage?.startsWith(statusPrefix)) {
          mutate(entry);
          hit += 1;
        }
  if (hit !== 1)
    throw new Error(`fixture: expected exactly one hook for ${statusPrefix}, got ${hit}`);
  return { path: config.path, text: JSON.stringify(parsed, null, 2) };
}

export function writeFile(root: string, rel: string, text: string): void {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

export function readText(root: string, rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

export type SentinelConsumer = {
  root: string;
  /** 保護対象の操作の対象 file (guard が拒否する Edit の対象)。 */
  target: string;
  targetBytes: string;
};

export function makeSentinelConsumer(): SentinelConsumer {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd reldev "));
  spawnSync("git", ["init", "-q", root], { windowsHide: true });
  for (const rel of SENTINEL_PATHS) writeFile(root, rel, SENTINEL_SOURCE);
  writeFile(root, LAUNCHER_REL, renderConsumerNodeWrapper());
  for (const config of generatedHookConfigs()) writeFile(root, config.path, config.text);
  const target = "docs/protected.md";
  const targetBytes = "protected\n";
  writeFile(root, target, targetBytes);
  return { root, target, targetBytes };
}

export function writeActivePointer(root: string, text: string): void {
  writeFile(root, ".ut-tdd/runtime/activation/active.json", text);
}

export type GuardId = "agent-guard" | "work-guard";

/** setup が生成した Claude の guard 登録 (bootstrap) をそのまま起動する。 */
export function runClaudeGuard(root: string, id: GuardId) {
  return spawnSync(process.execPath, [...guardBootstrapHookArgs(id)], {
    cwd: root,
    encoding: "utf8",
    input: "{}\n",
    timeout: 15_000,
    windowsHide: true,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, UT_TDD_SKIP_UPDATE_CHECK: "1" },
  });
}

/** bootstrap を介さず launcher を直接起動する (launcher 自身の符号の測定)。 */
export function runLauncher(root: string, argv: readonly string[]) {
  return spawnSync(process.execPath, [join(root, LAUNCHER_REL), ...argv], {
    cwd: root,
    encoding: "utf8",
    input: "{}\n",
    timeout: 15_000,
    windowsHide: true,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, UT_TDD_SKIP_UPDATE_CHECK: "1" },
  });
}
