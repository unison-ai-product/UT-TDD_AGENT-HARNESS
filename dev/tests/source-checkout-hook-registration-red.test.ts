import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkSetupSmoke } from "../../src/doctor/setup-smoke.ts";
import { CODEX_REQUIRED } from "../../src/lint/codex-hook-adapter-policy.ts";
import {
  guardBootstrapHookArgs,
  REQUIRED,
  type RequiredProjectHookId,
  wrapperHookArgs,
} from "../../src/lint/project-hook.ts";
import { emitSetup, planSetup } from "../../src/setup/index.ts";
import { BUILTIN_GITHUB_TEMPLATES } from "../../src/setup/templates.ts";
import { mockDeps } from "./support/setup-test-helpers.ts";

const roots: string[] = [];
type CodexRequiredHookId = (typeof CODEX_REQUIRED)[number]["id"];
const claudePath = join(".claude", "settings.json");
const codexPath = join(".codex", "hooks.json");
const promptHook = {
  type: "command",
  command: 'node "$(git rev-parse --show-toplevel)/src/runtime/codex-model/prompt-hook.ts"',
  timeout: 60,
  statusMessage: "codex lane: latest model notice (fail-open)",
};

function createFixture(options: {
  readonly source: boolean;
  readonly existing?: Readonly<Record<string, string>>;
  readonly templates?: Readonly<Record<string, string>>;
  readonly interactive?: boolean;
  readonly confirm?: () => boolean;
}) {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-source-hook-red-"));
  roots.push(root);
  if (options.source) {
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ name: "ut-tdd", utTdd: { artifactProfile: "source" } }),
    );
  }
  const deps = mockDeps({
    repoRoot: root,
    templates: options.templates ?? BUILTIN_GITHUB_TEMPLATES,
    isInteractive: options.interactive ?? false,
    confirm: options.confirm ?? (() => false),
  });
  for (const [path, content] of Object.entries(options.existing ?? {}))
    deps.files.set(join(root, path), content);
  const run = () => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps);
  const text = (path: string) => deps.files.get(join(root, path)) ?? "";
  return {
    deps,
    run,
    text,
    smoke: () => checkSetupSmoke(deps),
  };
}

function claudeSourceConfig(exclude: readonly RequiredProjectHookId[] = []) {
  const hooks: Record<string, unknown[]> = {};
  for (const required of REQUIRED) {
    if (exclude.includes(required.id)) continue;
    const entry = {
      ...(required.matcher ? { matcher: required.matcher } : {}),
      hooks: [
        {
          type: "command",
          command: "node",
          args: [...required.sourceArgs],
          timeout: required.timeoutSeconds,
          ...(required.onFailure ? { onFailure: required.onFailure } : {}),
          ...(required.asyncRewake ? { asyncRewake: true } : {}),
        },
      ],
    };
    const eventEntries = hooks[required.event] ?? [];
    eventEntries.push(entry);
    hooks[required.event] = eventEntries;
  }
  return { hooks };
}

function codexCommand(args: readonly string[]) {
  const [entry, ...rest] = args;
  return `node "$(git rev-parse --show-toplevel)/${entry}"${rest.length ? ` ${rest.join(" ")}` : ""}`;
}

function codexSourceConfig(exclude: readonly CodexRequiredHookId[] = []) {
  const hooks: Record<string, unknown[]> = {};
  for (const required of CODEX_REQUIRED) {
    if (exclude.includes(required.id)) continue;
    const entry = {
      ...(required.matcher ? { matcher: required.matcher } : {}),
      hooks: [{ type: "command", command: codexCommand(required.sourceArgs), timeout: 60 }],
    };
    const eventEntries = hooks[required.event] ?? [];
    eventEntries.push(entry);
    hooks[required.event] = eventEntries;
  }
  hooks.UserPromptSubmit = [{ hooks: [promptHook] }];
  return { hooks };
}

function claudeWrapper(id: RequiredProjectHookId) {
  const args =
    id === "agent-guard" || id === "work-guard" ? guardBootstrapHookArgs(id) : wrapperHookArgs(id);
  const required = REQUIRED.find((entry) => entry.id === id);
  if (!required) throw new Error(`missing Claude hook fixture: ${id}`);
  return {
    ...(required.matcher ? { matcher: required.matcher } : {}),
    hooks: [
      { type: "command", command: "node", args: [...args], timeout: required.timeoutSeconds },
    ],
  };
}

function missingSummaryFixture(
  templates: Readonly<Record<string, string>> = BUILTIN_GITHUB_TEMPLATES,
) {
  return createFixture({
    source: true,
    templates,
    existing: {
      [claudePath]: JSON.stringify(claudeSourceConfig(["session-summary"])),
      [codexPath]: JSON.stringify(codexSourceConfig()),
    },
  });
}

function shellSerializedClaudeTemplate(): Readonly<Record<string, string>> {
  const templates = { ...BUILTIN_GITHUB_TEMPLATES };
  const path = "adapter/.claude/settings.json";
  const raw = templates[path];
  if (!raw) throw new Error("expected built-in Claude settings template");
  const parsed = JSON.parse(raw) as {
    hooks: Record<string, { matcher?: string; hooks?: { command?: string; args?: string[] }[] }[]>;
  };
  const duty = REQUIRED.find((entry) => entry.id === "session-summary");
  if (!duty) throw new Error("expected Claude session summary duty");
  const entry = parsed.hooks[duty.event]?.find(
    (candidate) =>
      candidate.matcher === duty.matcher &&
      candidate.hooks?.some((hook) => hook.args?.join("\0") === duty.wrapperArgs.join("\0")),
  );
  const hook = entry?.hooks?.[0];
  if (!entry || !hook?.args) throw new Error("expected generated Claude summary wrapper fixture");
  const { args, ...shellHook } = hook;
  shellHook.command = `node ${args.join(" ")}`;
  entry.hooks = [shellHook];
  templates[path] = JSON.stringify(parsed);
  return templates;
}

function expectShellSerializationBoundaries(): void {
  const shellWrapperFixture = claudeSourceConfig(["session-summary"]);
  const summaryDuty = REQUIRED.find((entry) => entry.id === "session-summary");
  if (!summaryDuty) throw new Error("expected Claude session summary duty");
  const shellWrapperEntry = claudeWrapper("session-summary");
  const shellWrapperHook = shellWrapperEntry.hooks[0];
  const { args: shellWrapperArgs, ...shellSerializedWrapperHook } = shellWrapperHook;
  shellSerializedWrapperHook.command = `node ${shellWrapperArgs.join(" ")}`;
  shellWrapperFixture.hooks[summaryDuty.event]?.push({
    ...shellWrapperEntry,
    hooks: [shellSerializedWrapperHook],
  });
  const shellWrapperRepair = createFixture({
    source: true,
    existing: {
      [claudePath]: JSON.stringify(shellWrapperFixture),
      [codexPath]: JSON.stringify(codexSourceConfig()),
    },
  });
  shellWrapperRepair.run();
  // An existing executable shell wrapper is retained to avoid a duplicate run; smoke rejects it.
  expect(wrapperEntryCount(shellWrapperRepair.text(claudePath))).toBe(1);
  expect(shellWrapperRepair.smoke().ok).toBe(false);

  // These fixtures have the same missing event+matcher duty; only template serialization differs.
  const validCandidate = missingSummaryFixture();
  validCandidate.run();
  expect(wrapperEntryCount(validCandidate.text(claudePath))).toBe(1);
  expect(validCandidate.smoke().ok).toBe(true);

  const invalidCandidate = missingSummaryFixture(shellSerializedClaudeTemplate());
  const beforeInvalidCandidate = invalidCandidate.text(claudePath);
  invalidCandidate.run();
  expect(invalidCandidate.text(claudePath)).toBe(beforeInvalidCandidate);
  expect(wrapperEntryCount(invalidCandidate.text(claudePath))).toBe(0);
  expect(invalidCandidate.smoke().ok).toBe(false);
}

function hookEntries(raw: string) {
  const parsed = JSON.parse(raw) as {
    hooks?: Record<string, { hooks?: { command?: string; args?: string[] }[] }[]>;
  };
  return Object.values(parsed.hooks ?? {}).flatMap((entries) =>
    entries.flatMap((entry) => entry.hooks ?? []),
  );
}

function wrapperEntryCount(raw: string) {
  return hookEntries(raw).filter((hook) =>
    `${hook.command ?? ""} ${(hook.args ?? []).join(" ")}`.includes(".ut-tdd/bin/ut-tdd.mjs"),
  ).length;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("source checkout hook registration", () => {
  it("U-SHOOK-001: preserves complete source registrations without adding consumer wrappers", () => {
    const fixture = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify(claudeSourceConfig()),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    const before = [fixture.text(claudePath), fixture.text(codexPath)];

    fixture.run();

    expect([fixture.text(claudePath), fixture.text(codexPath)]).toEqual(before);
    expect(wrapperEntryCount(fixture.text(claudePath))).toBe(0);
    expect(wrapperEntryCount(fixture.text(codexPath))).toBe(0);
    expect(fixture.smoke().ok).toBe(true);
    expect(JSON.parse(fixture.text(claudePath)).hooks.Stop).toHaveLength(2);
    expect(JSON.parse(fixture.text(codexPath)).hooks.UserPromptSubmit).toEqual([
      { hooks: [promptHook] },
    ]);

    const bom = createFixture({
      source: true,
      existing: {
        [claudePath]: `\uFEFF${JSON.stringify(claudeSourceConfig())}`,
        [codexPath]: `\uFEFF${JSON.stringify(codexSourceConfig())}`,
      },
    });
    bom.run();
    expect(bom.text(claudePath).startsWith("\uFEFF")).toBe(false);
    expect(bom.text(codexPath).startsWith("\uFEFF")).toBe(false);
    expect(bom.smoke().ok).toBe(true);

    const moved = claudeSourceConfig();
    const misplacedGuard = moved.hooks.PreToolUse?.shift();
    if (!misplacedGuard) throw new Error("expected source agent guard fixture");
    moved.hooks.Stop = [...(moved.hooks.Stop ?? []), misplacedGuard];
    const wrongEvent = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify(moved),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    expect(wrongEvent.smoke().ok).toBe(false);

    const wrongMatcher = claudeSourceConfig();
    const guardEntry = wrongMatcher.hooks.PreToolUse?.[0] as { matcher?: string } | undefined;
    if (!guardEntry) throw new Error("expected source agent guard matcher fixture");
    guardEntry.matcher = "NotAgent";
    const mismatched = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify(wrongMatcher),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    expect(mismatched.smoke().ok).toBe(false);

    const wrongType = claudeSourceConfig();
    const hook = (wrongType.hooks.PreToolUse?.[0] as { hooks?: { type?: string }[] } | undefined)
      ?.hooks?.[0];
    if (!hook) throw new Error("expected source agent guard type fixture");
    hook.type = "prompt";
    const promptInstead = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify(wrongType),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    expect(promptInstead.smoke().ok).toBe(false);

    const shellSerialized = claudeSourceConfig();
    const summary = REQUIRED.find((entry) => entry.id === "session-summary");
    if (!summary) throw new Error("expected source session summary fixture");
    const summaryEntry = shellSerialized.hooks[summary.event]?.find(
      (entry) => (entry as { matcher?: string }).matcher === summary.matcher,
    ) as { hooks?: { command?: string; args?: string[] }[] } | undefined;
    const summaryHook = summaryEntry?.hooks?.[0];
    if (!summaryHook) throw new Error("expected source session summary command fixture");
    summaryHook.command = `node ${summary.sourceArgs.join(" ")}`;
    delete summaryHook.args;
    const shellForm = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify(shellSerialized),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    expect(shellForm.smoke().ok).toBe(false);
  });

  it("U-SHOOK-002: adds only missing responsibilities and is byte-stable on replay", () => {
    const claude = claudeSourceConfig(["agent-guard", "session-start", "session-summary"]);
    const codex = codexSourceConfig(["session-start", "session-summary"]);
    const claudePreToolUse = claude.hooks.PreToolUse ?? [];
    claudePreToolUse.unshift(claudeWrapper("agent-guard"));
    claude.hooks.PreToolUse = claudePreToolUse;
    const fixture = createFixture({
      source: true,
      existing: { [claudePath]: JSON.stringify(claude), [codexPath]: JSON.stringify(codex) },
    });

    fixture.run();
    const afterFirst = [fixture.text(claudePath), fixture.text(codexPath)];
    fixture.run();

    expect(wrapperEntryCount(afterFirst[0] ?? "")).toBe(3);
    expect(wrapperEntryCount(afterFirst[1] ?? "")).toBe(2);
    expect([fixture.text(claudePath), fixture.text(codexPath)]).toEqual(afterFirst);
    expect(fixture.smoke().ok).toBe(true);

    const wrongType = claudeSourceConfig();
    const hook = (wrongType.hooks.PreToolUse?.[0] as { hooks?: { type?: string }[] } | undefined)
      ?.hooks?.[0];
    if (!hook) throw new Error("expected source agent guard type fixture");
    hook.type = "prompt";
    const repaired = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify(wrongType),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    repaired.run();
    expect(wrapperEntryCount(repaired.text(claudePath))).toBe(1);
    expect(repaired.smoke().ok).toBe(true);
    const wrongWrapper = JSON.parse(repaired.text(claudePath)) as {
      hooks: Record<
        string,
        { matcher?: string; hooks?: { command?: string; args?: string[] }[] }[]
      >;
    };
    const generatedGuard = wrongWrapper.hooks.PreToolUse?.find((entry) =>
      entry.hooks?.some((registered) =>
        `${registered.command ?? ""} ${(registered.args ?? []).join(" ")}`.includes(
          ".ut-tdd/bin/ut-tdd.mjs",
        ),
      ),
    );
    if (!generatedGuard) throw new Error("expected generated source wrapper fixture");
    generatedGuard.matcher = "NotAgent";
    repaired.deps.files.set(join(repaired.deps.repoRoot, claudePath), JSON.stringify(wrongWrapper));
    expect(repaired.smoke().ok).toBe(false);

    const wrongMatcherSource = claudeSourceConfig();
    const summaryDuty = REQUIRED.find((entry) => entry.id === "session-summary");
    if (!summaryDuty) throw new Error("expected source session summary fixture");
    const summarySourceEntry = wrongMatcherSource.hooks[summaryDuty.event]?.find(
      (entry) => (entry as { matcher?: string }).matcher === summaryDuty.matcher,
    ) as { matcher?: string; hooks?: unknown[] } | undefined;
    if (!summarySourceEntry) throw new Error("expected source summary matcher fixture");
    summarySourceEntry.matcher = "Incorrect";
    const matcherRepair = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify(wrongMatcherSource),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    matcherRepair.run();
    expect(wrapperEntryCount(matcherRepair.text(claudePath))).toBe(1);
    expect(matcherRepair.smoke().ok).toBe(true);
    const retained = JSON.parse(matcherRepair.text(claudePath)) as {
      hooks: Record<string, { matcher?: string; hooks?: unknown[] }[]>;
    };
    expect(retained.hooks[summaryDuty.event]?.some((entry) => entry.matcher === "Incorrect")).toBe(
      true,
    );

    expectShellSerializationBoundaries();
  });

  it("U-SHOOK-003: fills absent source settings and stays stable after the second setup", () => {
    const missing = createFixture({ source: true });
    missing.run();
    const afterFirst = [missing.text(claudePath), missing.text(codexPath)];
    missing.run();
    expect(wrapperEntryCount(afterFirst[0] ?? "")).toBeGreaterThan(0);
    expect(wrapperEntryCount(afterFirst[1] ?? "")).toBeGreaterThan(0);
    expect([missing.text(claudePath), missing.text(codexPath)]).toEqual(afterFirst);

    const emptyHooks = createFixture({
      source: true,
      existing: {
        [claudePath]: JSON.stringify({ hooks: {} }),
        [codexPath]: JSON.stringify({ hooks: {} }),
      },
    });
    emptyHooks.run();
    expect(emptyHooks.smoke().ok).toBe(true);
  });

  it("U-SHOOK-004: keeps source-only hooks outside source checkouts unsupported", () => {
    const ordinary = createFixture({
      source: false,
      existing: {
        [claudePath]: JSON.stringify(claudeSourceConfig()),
        [codexPath]: JSON.stringify(codexSourceConfig()),
      },
    });
    expect(ordinary.smoke().ok).toBe(false);

    const standard = createFixture({ source: false });
    standard.run();
    expect(standard.smoke().ok).toBe(true);

    const partial = createFixture({
      source: false,
      existing: {
        [claudePath]: JSON.stringify({ hooks: { Stop: [claudeWrapper("session-summary")] } }),
      },
    });
    const before = partial.text(claudePath);
    partial.run();
    expect(partial.text(claudePath)).toBe(before);
  });

  it("U-SHOOK-005: preserves source and user hooks when interactive overwrite is accepted", () => {
    const claude = claudeSourceConfig() as { hooks: Record<string, unknown[]> };
    claude.hooks.UserDefined = [{ hooks: [{ type: "command", command: "npm run lint" }] }];
    const codex = codexSourceConfig() as { hooks: Record<string, unknown[]> };
    codex.hooks.UserDefined = [{ hooks: [{ type: "command", command: "npm run lint" }] }];
    const fixture = createFixture({
      source: true,
      existing: { [claudePath]: JSON.stringify(claude), [codexPath]: JSON.stringify(codex) },
      interactive: true,
      confirm: () => true,
    });
    const before = [fixture.text(claudePath), fixture.text(codexPath)];

    fixture.run();

    expect([fixture.text(claudePath), fixture.text(codexPath)]).toEqual(before);
    expect(JSON.parse(fixture.text(claudePath)).hooks.UserDefined).toEqual(
      claude.hooks.UserDefined,
    );
    expect(JSON.parse(fixture.text(codexPath)).hooks.UserPromptSubmit).toEqual([
      { hooks: [promptHook] },
    ]);
  });
});
