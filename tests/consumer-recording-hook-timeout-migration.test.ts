/**
 * issue #2266 Red: 版上げでの canary.7 の記録 hook の timeout の移行 (`migrateCanary7RecordingHooks`)。
 * 契約: docs/design/harness/L6-function-design/recording-hook-timeout-upgrade-migration.md
 * test-design: docs/test-design/harness/L7-recording-hook-timeout-upgrade-migration-test-design.md の
 * CANDIDATE-U-RECHOOKMIG-001〜010 (単体。011〜013 は update / replay の経路を使うため別 file)。
 *
 * 実装 (Green) の PR で `it.fails` を `it` に戻す。実装が無い間は、各 oracle の最初の assertion
 * (関数が存在すること) で赤になる。fixture の健全性は、実装に依存しない通常テストで先に確かめる。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { codexCommandString } from "../src/lint/hook-invocation.ts";
import {
  guardBootstrapHookArgs,
  hookTimeoutSeconds,
  wrapperHookArgs,
} from "../src/lint/project-hook.ts";
import { canary7SettingsRaw } from "./support/canary7-claude-settings.ts";

type Migrate = (repoRoot: string) => string[];

const MODULE_SPEC = ["..", "src", "setup", "consumer-claude-guard-migration.ts"].join("/");
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function loadMigrate(): Promise<Migrate> {
  const mod = (await import(/* @vite-ignore */ MODULE_SPEC)) as {
    migrateCanary7RecordingHooks?: Migrate;
  };
  expect(typeof mod.migrateCanary7RecordingHooks).toBe("function");
  return mod.migrateCanary7RecordingHooks as Migrate;
}

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-recording-timeout-"));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

type Hook = {
  type: string;
  command: string;
  timeout: number;
  statusMessage: string;
  [k: string]: unknown;
};
type Matcher = { matcher?: string; hooks: Hook[] };
type Settings = { hooks: Record<string, Matcher[]> };

function at(s: Settings, event: string): Hook {
  const hook = s.hooks[event]?.[0]?.hooks[0];
  if (!hook) throw new Error(`missing hook: ${event}`);
  return hook;
}

const claudeFixture = (): Settings => JSON.parse(canary7SettingsRaw) as Settings;

// canary.7 の .codex/hooks.json の形 (`src/setup/templates.ts` の Codex 側の標準 entry と同じ command 文字列)。
function codexFixture(recordingTimeout = 5): Settings {
  const hook = (id: string, statusMessage: string, timeout: number): Hook => ({
    type: "command",
    command: codexCommandString(wrapperHookArgs(id as Parameters<typeof wrapperHookArgs>[0])),
    timeout,
    statusMessage,
  });
  return {
    hooks: {
      PreToolUse: [
        {
          matcher: "spawn_agent|spawn_agents_on_csv",
          hooks: [
            hook("agent-guard", "agent-guard: Codex subagent allowlist/model enforcement", 5),
          ],
        },
        {
          matcher: "apply_patch|write_file",
          hooks: [hook("work-guard", "work-guard: foreign edit protection", 5)],
        },
      ],
      SessionStart: [
        {
          hooks: [
            hook("session-start", "session-log: session start (fail-open)", recordingTimeout),
          ],
        },
      ],
      PostToolUse: [
        {
          matcher: "apply_patch|write_file|exec_command|local_shell|Bash",
          hooks: [
            hook("post-tool-use", "session-log: post tool use (fail-open)", recordingTimeout),
          ],
        },
      ],
      Stop: [
        {
          hooks: [
            hook(
              "session-summary",
              "session-log: PLAN digest summary (fail-open)",
              recordingTimeout,
            ),
          ],
        },
      ],
    },
  };
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const read = (root: string, rel: string) => readFileSync(join(root, rel), "utf8");

it("fixture: canary.7 の Claude 設定の記録 hook は 5、guard は 5 である (前提の健全性)", () => {
  const s = claudeFixture();
  expect(s.hooks.PostToolUse?.[0]?.hooks[0]?.timeout).toBe(5);
  expect(s.hooks.Stop?.[0]?.hooks[0]?.timeout).toBe(5);
  expect(s.hooks.PreToolUse?.every((m) => m.hooks[0]?.timeout === 5)).toBe(true);
});

it("fixture: 移行先の予算は記録 hook 60 である (本 Red の期待値の前提)", () => {
  expect(hookTimeoutSeconds("post-tool-use")).toBe(60);
  expect(hookTimeoutSeconds("session-summary")).toBe(60);
  expect(guardBootstrapHookArgs("agent-guard")).toBeDefined();
});

it.fails("CANDIDATE-U-RECHOOKMIG-001: Claude の PostToolUse と Stop の session summary だけが 60 に移る", async () => {
  const migrate = await loadMigrate();
  const root = repo({ ".claude/settings.json": canary7SettingsRaw });
  expect(migrate(root)).toEqual([".claude/settings.json"]);
  const expected = claudeFixture();
  at(expected, "PostToolUse").timeout = hookTimeoutSeconds("post-tool-use");
  at(expected, "Stop").timeout = hookTimeoutSeconds("session-summary");
  expect(JSON.parse(read(root, ".claude/settings.json"))).toEqual(expected);
});

it.fails("CANDIDATE-U-RECHOOKMIG-002: Codex の SessionStart・PostToolUse・Stop が 60 に移り、guard は 5 のまま", async () => {
  const migrate = await loadMigrate();
  const root = repo({ ".codex/hooks.json": json(codexFixture()) });
  expect(migrate(root)).toEqual([".codex/hooks.json"]);
  const expected = codexFixture(hookTimeoutSeconds("post-tool-use"));
  expect(JSON.parse(read(root, ".codex/hooks.json"))).toEqual(expected);
});

it.fails("CANDIDATE-U-RECHOOKMIG-003: 両 file を 2 回続けて呼ぶと、1 回目は両方、2 回目は空 (冪等)", async () => {
  const migrate = await loadMigrate();
  const root = repo({
    ".claude/settings.json": canary7SettingsRaw,
    ".codex/hooks.json": json(codexFixture()),
  });
  expect(migrate(root)).toEqual([".claude/settings.json", ".codex/hooks.json"]);
  const after1 = [read(root, ".claude/settings.json"), read(root, ".codex/hooks.json")];
  expect(migrate(root)).toEqual([]);
  expect([read(root, ".claude/settings.json"), read(root, ".codex/hooks.json")]).toEqual(after1);
});

it.fails("CANDIDATE-U-RECHOOKMIG-004: CRLF の file では移行した entry も \\r\\n で描画される", async () => {
  const migrate = await loadMigrate();
  const crlf = canary7SettingsRaw.replace(/\r?\n/g, "\r\n");
  const root = repo({ ".claude/settings.json": crlf });
  expect(migrate(root)).toEqual([".claude/settings.json"]);
  const text = read(root, ".claude/settings.json");
  expect(text.replace(/\r\n/g, "")).not.toContain("\n");
});

it.fails("CANDIDATE-U-RECHOOKMIG-005: PostToolUse が 30 (利用者の値) なら動かず、Stop の session summary だけが移る", async () => {
  const migrate = await loadMigrate();
  const s = claudeFixture();
  at(s, "PostToolUse").timeout = 30;
  const root = repo({ ".claude/settings.json": json(s) });
  expect(migrate(root)).toEqual([".claude/settings.json"]);
  const expected = claudeFixture();
  at(expected, "PostToolUse").timeout = 30;
  at(expected, "Stop").timeout = hookTimeoutSeconds("session-summary");
  expect(JSON.parse(read(root, ".claude/settings.json"))).toEqual(expected);
});

it.fails("CANDIDATE-U-RECHOOKMIG-006: canary.8〜10 が書いた 30 (3 本とも) は移行せず、戻り値は空で file は不変", async () => {
  const migrate = await loadMigrate();
  const raw = json(codexFixture(30));
  const root = repo({ ".codex/hooks.json": raw });
  expect(migrate(root)).toEqual([]);
  expect(read(root, ".codex/hooks.json")).toBe(raw);
});

it.fails("CANDIDATE-U-RECHOOKMIG-007: 公開していない statusMessage (現行の文言) の Stop は動かず、PostToolUse だけが移る", async () => {
  const migrate = await loadMigrate();
  const s = claudeFixture();
  at(s, "Stop").statusMessage = "session-log: work digest summary (fail-open)";
  const root = repo({ ".claude/settings.json": json(s) });
  expect(migrate(root)).toEqual([".claude/settings.json"]);
  const expected = structuredClone(s);
  at(expected, "PostToolUse").timeout = hookTimeoutSeconds("post-tool-use");
  expect(JSON.parse(read(root, ".claude/settings.json"))).toEqual(expected);
});

it.fails("CANDIDATE-U-RECHOOKMIG-008: 利用者が足したフィールド (async) を持つ PostToolUse は動かない", async () => {
  const migrate = await loadMigrate();
  const s = claudeFixture();
  at(s, "PostToolUse").async = false;
  const root = repo({ ".claude/settings.json": json(s) });
  expect(migrate(root)).toEqual([".claude/settings.json"]);
  const expected = structuredClone(s);
  at(expected, "Stop").timeout = hookTimeoutSeconds("session-summary");
  expect(JSON.parse(read(root, ".claude/settings.json"))).toEqual(expected);
});

it.fails("CANDIDATE-U-RECHOOKMIG-010: 読めない Claude 設定 (不正な JSON) は例外にせず、Codex だけを移す", async () => {
  const migrate = await loadMigrate();
  const bad = "{ not json";
  const root = repo({ ".claude/settings.json": bad, ".codex/hooks.json": json(codexFixture()) });
  expect(migrate(root)).toEqual([".codex/hooks.json"]);
  expect(read(root, ".claude/settings.json")).toBe(bad);
});
