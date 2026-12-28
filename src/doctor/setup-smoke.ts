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

interface HookRegistration {
  event: string;
  matcher: unknown;
  type: unknown;
  invocation: HookInvocation | null;
}

interface HookExpectation {
  readonly event: string;
  readonly matcher: string | undefined;
  readonly invocation: { executable: string; args: readonly string[] };
}

function collectHookRegistrations(raw: string | null, codex = false): HookRegistration[] | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as {
      hooks?: Record<string, { matcher?: unknown; hooks?: Record<string, unknown>[] }[]>;
    };
    return Object.entries(parsed.hooks ?? {}).flatMap(([event, entries]) =>
      (entries ?? []).flatMap((entry) =>
        (entry.hooks ?? []).map((hook) => ({
          event,
          matcher: entry.matcher,
          type: hook.type,
          invocation:
            codex && hook.type !== "command"
              ? null
              : codex
                ? parseCodexCommandString(hook.command).invocation
                : parseHookInvocation(hook),
        })),
      ),
    );
  } catch {
    return null;
  }
}

function invocationsOf(registrations: HookRegistration[] | null): HookInvocation[] | null {
  if (registrations === null) return null;
  return registrations.flatMap((entry) => (entry.invocation ? [entry.invocation] : []));
}

function hasWrapperInvocation(
  registrations: HookRegistration[] | null,
  expected: { executable: string; args: readonly string[] },
): boolean {
  return (
    registrations?.some(
      (entry) =>
        entry.invocation?.serialization === "exec_args" &&
        invocationEquals(entry.invocation, expected),
    ) ?? false
  );
}

export function collectHookCommands(raw: string | null): string[] | null {
  return invocationsOf(collectHookRegistrations(raw))?.map((entry) => entry.display) ?? null;
}

function hasRegisteredHook(
  registrations: HookRegistration[] | null,
  expected: HookExpectation,
): boolean {
  return (
    registrations?.some(
      (entry) =>
        entry.type === "command" &&
        entry.event === expected.event &&
        entry.matcher === expected.matcher &&
        entry.invocation?.serialization === "exec_args" &&
        entry.invocation !== null &&
        invocationEquals(entry.invocation, expected.invocation),
    ) ?? false
  );
}

function claudeHookChecks(
  registrations: HookRegistration[] | null,
  sourceCheckout: boolean,
): SetupSmokeCheck[] {
  const required = REQUIRED.filter((entry) => entry.id !== "claude-memory-wake");
  const checks = required.map((duty) => {
    const wrapperArgs =
      duty.id === "agent-guard" || duty.id === "work-guard"
        ? guardBootstrapHookArgs(duty.id)
        : duty.wrapperArgs;
    const wrapper = { executable: "node", args: wrapperArgs };
    const source = {
      event: duty.event,
      matcher: duty.matcher,
      invocation: { executable: "node", args: duty.sourceArgs },
    };
    const expectedWrapper = {
      event: duty.event,
      matcher: duty.matcher,
      invocation: wrapper,
    };
    const display = [wrapper.executable, ...wrapper.args].join(" ");
    return {
      name: `claude-hook:${display}`,
      ok:
        (sourceCheckout
          ? hasRegisteredHook(registrations, expectedWrapper)
          : hasWrapperInvocation(registrations, wrapper)) ||
        (sourceCheckout && hasRegisteredHook(registrations, source)),
      message: display,
    };
  });
  if (sourceCheckout) {
    const duty = REQUIRED.find((entry) => entry.id === "claude-memory-wake");
    if (duty) {
      const source = {
        event: duty.event,
        matcher: duty.matcher,
        invocation: { executable: "node", args: duty.sourceArgs },
      };
      const wrapper = {
        event: duty.event,
        matcher: duty.matcher,
        invocation: { executable: "node", args: duty.wrapperArgs },
      };
      checks.push({
        name: `claude-source-hook:${duty.id}`,
        ok: hasRegisteredHook(registrations, source) || hasRegisteredHook(registrations, wrapper),
        message: duty.id,
      });
    }
  }
  return checks;
}

function codexHookChecks(
  registrations: HookRegistration[] | null,
  sourceCheckout: boolean,
): SetupSmokeCheck[] {
  return CODEX_REQUIRED.map((duty) => {
    const wrapper = { executable: "node", args: duty.wrapperArgs };
    const source = {
      event: duty.event,
      matcher: duty.matcher,
      invocation: { executable: "node", args: duty.sourceArgs },
    };
    const expectedWrapper = {
      event: duty.event,
      matcher: duty.matcher,
      invocation: wrapper,
    };
    const display = [wrapper.executable, ...wrapper.args].join(" ");
    return {
      name: `codex-hook:${display}`,
      ok:
        (sourceCheckout
          ? hasRegisteredHook(registrations, expectedWrapper)
          : hasWrapperInvocation(registrations, wrapper)) ||
        (sourceCheckout && hasRegisteredHook(registrations, source)),
      message: display,
    };
  });
}

function portableHookPathsCheck(
  claude: HookRegistration[] | null,
  codex: HookRegistration[] | null,
  sourceCheckout: boolean,
): SetupSmokeCheck {
  const commands = [...(invocationsOf(claude) ?? []), ...(invocationsOf(codex) ?? [])]
    .map((entry) => entry.display)
    .filter((command) => /\but-tdd\b/i.test(command));
  return {
    name: "portable-hook-paths",
    ok:
      (sourceCheckout || commands.length > 0) &&
      commands.every(
        (command) =>
          command.includes(".ut-tdd/bin/ut-tdd.mjs") &&
          !command.includes("$CLAUDE_PROJECT_DIR") &&
          !/[\\/]\.codex[\\/]/i.test(command),
      ),
    message: "hooks use project-local wrapper and avoid runtime/global paths",
  };
}

export function checkSetupSmoke(deps: SetupSmokeDeps): { ok: boolean; messages: string[] } {
  const sourceCheckout = isHarnessSourceCheckout(deps.repoRoot);
  const checks: SetupSmokeCheck[] = SETUP_SMOKE_REQUIRED_FILES.map((file) => ({
    name: file,
    ok: deps.readText(join(deps.repoRoot, file)) !== null,
    message: file,
  }));
  const wrapper = deps.readText(join(deps.repoRoot, ".ut-tdd/bin/ut-tdd.mjs"));
  checks.push(
    {
      name: "wrapper-placeholder-free",
      ok: wrapper !== null && !/UT_TDD_SOURCE_CLI_JSON|__UT_TDD|placeholder/i.test(wrapper),
      message: "project-local wrapper has no template placeholder residue",
    },
    {
      name: "wrapper-launcher-contract",
      ok: !!wrapper?.includes("spawnSync") && !wrapper.includes("shell: true"),
      message: "project-local wrapper launches without a shell",
    },
  );

  const claude = collectHookRegistrations(
    deps.readText(join(deps.repoRoot, ".claude/settings.json")),
  );
  const codex = collectHookRegistrations(
    deps.readText(join(deps.repoRoot, ".codex/hooks.json")),
    true,
  );
  checks.push(
    {
      name: "claude-hooks-json",
      ok: claude !== null,
      message: "Claude adapter hook JSON parses",
    },
    {
      name: "codex-hooks-json",
      ok: codex !== null,
      message: "Codex adapter hook JSON parses",
    },
    ...claudeHookChecks(claude, sourceCheckout),
    ...codexHookChecks(codex, sourceCheckout),
    portableHookPathsCheck(claude, codex, sourceCheckout),
  );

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
