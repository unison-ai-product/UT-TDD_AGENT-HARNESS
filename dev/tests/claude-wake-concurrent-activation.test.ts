import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MemoryEntry } from "../../src/memory/index.ts";
import {
  buildClaudeProviderInboxEntry,
  claudeWorkspaceId,
  publishClaudeInboxEntry,
  waitForClaudeMemory,
} from "../../src/runtime/claude-memory-wake.ts";
import { registerClaudeWakeGenerationForSessionStart } from "../../src/runtime/claude-wake-session-start.ts";
import { resolveProjectMemoryRoot } from "../../src/runtime/project-memory-root.ts";
import { seedFixtureTemplate } from "./support/claude-memory-wake-fixture.ts";

const CHILD = join(import.meta.dirname, "support", "claude-wake-activation-child.mjs");
const wakeFixture = seedFixtureTemplate(
  "fixture/claude-wake-concurrent-activation",
  "ut-tdd-claude-wake-concurrent",
);
const memory: MemoryEntry = {
  memory_id: "memory:project:concurrent-activation",
  kind: "project",
  title: "concurrent activation",
  body: "同時に始まった登録の後の通知。",
  tags: ["claude"],
  source_path: ".ut-tdd/memory/project-concurrent-activation.md",
  updated_at: "2026-12-24T09:00:00.000Z",
  content_hash: "a".repeat(64),
};

function setup() {
  const repoRoot = wakeFixture.copy();
  const project = resolveProjectMemoryRoot(repoRoot);
  if (!project.ok) throw new Error(project.reason);
  const root = join(project.runtimeBusRoot, "claude-memory-wake");
  mkdirSync(root, { recursive: true });
  return { repoRoot, root, project };
}

/** 登録を `step` で止めた別 process を返す。止まったことを確かめてから返る。 */
async function holdActivation(input: {
  readonly root: string;
  readonly workspaceId: string;
  readonly step: string;
  readonly holdMs: number;
}): Promise<{ readonly child: ChildProcess; readonly output: () => string }> {
  const child = spawn(
    process.execPath,
    [CHILD, input.root, input.workspaceId, "window-a", input.step, String(input.holdMs)],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let output = "";
  await new Promise<void>((resolve, reject) => {
    child.once("exit", () => reject(new Error(`child exited before holding: ${output}`)));
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.includes('"held"')) resolve();
    });
  });
  return { child, output: () => output };
}

const markers = (root: string): string[] =>
  readdirSync(root).filter((name) => name.endsWith(".generation"));

describe("Claude HARNESS memory wake concurrent activation", () => {
  it.fails.each([
    { step: "journal_planned", previous: false },
    { step: "previous_superseded", previous: true },
  ])("CANDIDATE-MEMWAKE-LIVENESS-020: registration during $step leaves one marker", async ({
    step,
    previous,
  }) => {
    const { repoRoot, root, project } = setup();
    try {
      if (previous)
        expect(
          registerClaudeWakeGenerationForSessionStart({ repoRoot, sessionId: "window-0" }),
        ).toEqual({ ok: true });
      const held = await holdActivation({
        root,
        workspaceId: project.projectNamespace,
        step,
        holdMs: 500,
      });
      const closed = once(held.child, "close");
      const second = registerClaudeWakeGenerationForSessionStart({
        repoRoot,
        sessionId: "window-b",
        source: "startup",
      });
      await closed;
      expect(second).toEqual({ ok: true });
      expect(held.output()).toContain('{"kind":"done","ok":true}');
      expect(markers(root)).toEqual(["window-b.generation"]);

      publishClaudeInboxEntry(
        repoRoot,
        buildClaudeProviderInboxEntry({
          memory,
          projectId: project.projectId,
          operationId: "concurrent-activation",
          workspaceId: claudeWorkspaceId(repoRoot),
          producer: { provider: "codex", sessionId: "producer" },
          target: { scope: "lane", provider: "claude" },
        }),
      );
      const stop = () =>
        waitForClaudeMemory({
          repoRoot,
          sessionId: "window-b",
          pollIntervalMs: 10,
          maxWaitMs: 200,
        });
      await expect(stop()).resolves.toMatchObject({ kind: "delivered" });
      await expect(stop()).resolves.toEqual({ kind: "timeout" });
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("CANDIDATE-MEMWAKE-LIVENESS-020: a killed registration is taken over", async () => {
    const { repoRoot, root, project } = setup();
    try {
      const held = await holdActivation({
        root,
        workspaceId: project.projectNamespace,
        step: "marker_written",
        holdMs: 30_000,
      });
      const closed = once(held.child, "close");
      held.child.kill("SIGKILL");
      await closed;
      expect(
        registerClaudeWakeGenerationForSessionStart({ repoRoot, sessionId: "window-b" }),
      ).toEqual({ ok: true });
      expect(markers(root)).toEqual(["window-b.generation"]);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });
});
