import { join } from "node:path";
import { isHarnessSourceCheckout } from "../git/hooks-path.ts";
import { CODEX_REQUIRED } from "../lint/codex-hook-adapter-policy.ts";
import {
  type HookInvocation,
  invocationEquals,
  parseCodexCommandString,
  parseHookInvocation,
} from "../lint/hook-invocation.ts";
import { guardBootstrapHookArgs, REQUIRED } from "../lint/project-hook.ts";
import { SETUP_SMOKE_REQUIRED_FILES } from "../setup/consumer-removed-files.ts";

export interface SetupSmokeDeps {
  repoRoot: string;
  readText: (path: string) => string | null;
}

interface SetupSmokeCheck {
  name: string;
  ok: boolean;
  message: string;
}

function collectHookInvocations(raw: string | null): HookInvocation[] | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as {
      hooks?: Record<string, { hooks?: { command?: unknown; args?: unknown }[] }[]>;
    };
    return Object.values(parsed.hooks ?? {}).flatMap((entries) =>
      (entries ?? []).flatMap((entry) =>
        (entry.hooks ?? [])
          .map(parseHookInvocation)
          .filter((hook): hook is HookInvocation => !!hook),
      ),
    );
  } catch {
    return null;
  }
}

export function collectHookCommands(raw: string | null): string[] | null {
  return collectHookInvocations(raw)?.map((invocation) => invocation.display) ?? null;
}

/**
 * PLAN-L7-668 §3: Codex の hooks.json は command+args ではなく、固定前置部分 (git root 解決) を
 * 持つ 1 文字列 command である。`type==="command"` の hook だけを `parseCodexCommandString` で
 * 正規化する (旧 exec_args 形式や git root 未解決の command は無効として除外される)。
 */
function collectCodexHookInvocations(raw: string | null): HookInvocation[] | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as {
      hooks?: Record<string, { hooks?: { type?: unknown; command?: unknown }[] }[]>;
    };
    return Object.values(parsed.hooks ?? {}).flatMap((entries) =>
      (entries ?? []).flatMap((entry) =>
        (entry.hooks ?? [])
          .filter((hook) => hook.type === "command")
          .map((hook) => parseCodexCommandString(hook.command).invocation)
          .filter((invocation): invocation is HookInvocation => !!invocation),
      ),
    );
  } catch {
    return null;
  }
}

export function checkSetupSmoke(deps: SetupSmokeDeps): { ok: boolean; messages: string[] } {
  const sourceCheckout = isHarnessSourceCheckout(deps.repoRoot);
  const checks: SetupSmokeCheck[] = [];
  for (const file of SETUP_SMOKE_REQUIRED_FILES) {
    checks.push({
      name: file,
      ok: deps.readText(join(deps.repoRoot, file)) !== null,
      message: file,
    });
  }

  const wrapper = deps.readText(join(deps.repoRoot, ".ut-tdd/bin/ut-tdd.mjs"));
  checks.push({
    name: "wrapper-placeholder-free",
    ok: wrapper !== null && !/UT_TDD_SOURCE_CLI_JSON|__UT_TDD|placeholder/i.test(wrapper),
    message: "project-local wrapper has no template placeholder residue",
  });
  // PLAN-L7-522 §2.1 (S1-b): run-bun.ts is retired. The wrapper CLI is the
  // direct Node entrypoint and must remain shell-free.
  checks.push({
    name: "wrapper-launcher-contract",
    ok: !!wrapper?.includes("spawnSync") && !wrapper.includes("shell: true"),
    message: "project-local wrapper launches without a shell",
  });

  const claudeInvocations = collectHookInvocations(
    deps.readText(join(deps.repoRoot, ".claude/settings.json")),
  );
  const codexInvocations = collectCodexHookInvocations(
    deps.readText(join(deps.repoRoot, ".codex/hooks.json")),
  );
  checks.push({
    name: "claude-hooks-json",
    ok: claudeInvocations !== null,
    message: "Claude adapter hook JSON parses",
  });
  checks.push({
    name: "codex-hooks-json",
    ok: codexInvocations !== null,
    message: "Codex adapter hook JSON parses",
  });

  for (const required of REQUIRED) {
    const source = { executable: "node", args: required.sourceArgs };
    const wrapper = {
      executable: "node",
      args:
        required.id === "agent-guard" || required.id === "work-guard"
          ? guardBootstrapHookArgs(required.id)
          : required.wrapperArgs,
    };
    const display = [wrapper.executable, ...wrapper.args].join(" ");
    checks.push({
      name: `claude-hook:${display}`,
      ok: (claudeInvocations ?? []).some(
        (actual) =>
          actual.serialization === "exec_args" &&
          (invocationEquals(actual, wrapper) ||
            (sourceCheckout && invocationEquals(actual, source))),
      ),
      message: display,
    });
  }
  for (const required of CODEX_REQUIRED) {
    const source = { executable: "node", args: required.sourceArgs };
    const wrapper = { executable: "node", args: required.wrapperArgs };
    const display = [wrapper.executable, ...wrapper.args].join(" ");
    checks.push({
      name: `codex-hook:${display}`,
      ok: (codexInvocations ?? []).some(
        (actual) =>
          actual.serialization === "exec_args" &&
          (invocationEquals(actual, wrapper) ||
            (sourceCheckout && invocationEquals(actual, source))),
      ),
      message: display,
    });
  }
  // CodexにはSubagentStop surfaceがないため、このcommandはClaude側のnative launcher契約にのみ存在する。
  // 利用者が足した hook は対象にしない。harness を呼ぶ hook だけが launcher 経由であることを見る。
  const harnessCommands = [...(claudeInvocations ?? []), ...(codexInvocations ?? [])]
    .map((invocation) => invocation.display)
    .filter((command) => /\but-tdd\b/i.test(command));
  checks.push({
    name: "portable-hook-paths",
    ok:
      (sourceCheckout || harnessCommands.length > 0) &&
      harnessCommands.every(
        (command) =>
          command.includes(".ut-tdd/bin/ut-tdd.mjs") &&
          !command.includes("$CLAUDE_PROJECT_DIR") &&
          !/[\\/]\\.codex[\\/]/i.test(command),
      ),
    message: "hooks use project-local wrapper and avoid runtime/global paths",
  });

  const failed = checks.filter((check) => !check.ok);
  return {
    ok: failed.length === 0,
    messages: [
      `doctor: setup-smoke - ${failed.length === 0 ? "OK" : "violation"} (checked=${checks.length}, failed=${failed.length})`,
      ...failed
        .slice(0, 12)
        .map((check) => `doctor: setup-smoke - missing ${check.name}: ${check.message}`),
    ],
  };
}
