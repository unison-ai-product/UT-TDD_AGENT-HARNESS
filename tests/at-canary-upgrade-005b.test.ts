import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, heavyIt, it } from "./support/hook-bounds.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// AT-CANARY-UPGRADE-005B runner (L12 §3, #1909). The stub guard below stands in only for the
// guard body; the runner itself starts the command registered in .claude/settings.json.
interface Runner {
  GUARDS: readonly { id: string; matcher: string }[];
  findRegisteredGuard(
    settings: unknown,
    guard: { id: string; matcher: string },
  ): { command: string; args: string[]; timeout: number; onFailure?: string };
  judgeTimeoutAttempt(a: {
    elapsedMs: number;
    timeoutSeconds: number;
    onFailure?: string;
    killed: boolean;
    killOk?: boolean;
    closeTimedOut?: boolean;
    treeUnavailable?: boolean;
    message?: string;
    survivors: number[];
    locks: string[];
  }): { pass: boolean; reasons: string[] };
  runAt005b(o: { consumer: string; withinDelayS?: number; overMarginS?: number }): Promise<{
    ok: boolean;
    forcedTimeoutForEveryGuard: boolean;
    trials: { kind: string; guard: string; pass: boolean; reasons?: string[] }[];
  }>;
}

const load = async (): Promise<Runner> =>
  (await import(
    pathToFileURL(join(process.cwd(), "scripts", "at-canary-upgrade-005b.mjs")).href
  )) as Runner;

const attempt = {
  elapsedMs: 3500,
  timeoutSeconds: 3,
  onFailure: "block",
  killed: true,
  killOk: true,
  message: 'PreToolUse:Edit hook error: timed out; blocking because onFailure is "block"',
  survivors: [] as number[],
  locks: [] as string[],
};

// Stub guard: exit 2 when the payload targets the deny inputs, otherwise exit 0.
const STUB = `let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const p=JSON.parse(d);const t=p.tool_input||{};
const deny=(t.file_path||"").endsWith("README.md")||t.subagent_type==="at-005b-not-allowlisted-type";
if(deny){process.stderr.write("BLOCK stub");process.exit(2)}process.exit(0)});`;

function makeConsumer(onFailure: string): string {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ut-at005b-")));
  const git = (...args: string[]) => spawnSync("git", ["-C", root, ...args], { windowsHide: true });
  git("init", "-q");
  writeFileSync(join(root, "README.md"), "# fixture\n");
  git("add", "README.md");
  git("-c", "user.name=fx", "-c", "user.email=fx@example.com", "commit", "-q", "-m", "fixture");
  writeFileSync(join(root, "guard.cjs"), STUB);
  const hook = {
    type: "command",
    command: "node",
    args: ["guard.cjs"],
    timeout: 3,
    onFailure,
  };
  mkdirSync(join(root, ".claude"));
  writeFileSync(
    join(root, ".claude", "settings.json"),
    JSON.stringify({
      hooks: {
        PreToolUse: [
          { matcher: "Agent|Task", hooks: [hook] },
          { matcher: "Edit|Write|MultiEdit", hooks: [hook] },
        ],
      },
    }),
  );
  return root;
}

describe("AT-CANARY-UPGRADE-005B runner", () => {
  it("passes a timeout attempt only when every L12 condition holds", async () => {
    const { judgeTimeoutAttempt } = await load();
    expect(judgeTimeoutAttempt(attempt)).toEqual({ pass: true, reasons: [] });
    expect(judgeTimeoutAttempt({ ...attempt, elapsedMs: 2900 }).reasons).toContain(
      "not-timed-out(unchecked)",
    );
    expect(judgeTimeoutAttempt({ ...attempt, onFailure: "allow" }).reasons).toContain(
      "onFailure-not-block",
    );
    expect(judgeTimeoutAttempt({ ...attempt, killed: false }).reasons).toContain(
      "not-terminated-by-host-style-kill",
    );
    expect(judgeTimeoutAttempt({ ...attempt, survivors: [1234] }).reasons).toContain(
      "child-process-survived",
    );
    expect(judgeTimeoutAttempt({ ...attempt, locks: ["index.lock"] }).reasons).toContain(
      "lock-remained",
    );
    expect(judgeTimeoutAttempt({ ...attempt, killOk: false }).reasons).toContain("kill-failed");
    expect(judgeTimeoutAttempt({ ...attempt, closeTimedOut: true }).reasons).toContain(
      "process-did-not-exit",
    );
    expect(judgeTimeoutAttempt({ ...attempt, treeUnavailable: true }).reasons).toContain(
      "process-tree-unavailable",
    );
    expect(judgeTimeoutAttempt({ ...attempt, message: "" }).reasons).toContain(
      "block-message-not-recorded",
    );
  });

  it("rejects a settings file without the registered guards", async () => {
    const { findRegisteredGuard, GUARDS } = await load();
    expect(() => findRegisteredGuard({ hooks: { PreToolUse: [] } }, GUARDS[0])).toThrow(
      "registered-guard-missing:work-guard",
    );
  });

  heavyIt("runs the registered command through normal, in-budget and forced-timeout trials", "git", async () => {
    const root = makeConsumer("block");
    try {
      const { runAt005b } = await load();
      const result = await runAt005b({ consumer: root, withinDelayS: 1, overMarginS: 1 });
      expect(result.forcedTimeoutForEveryGuard).toBe(true);
      expect(result.trials.filter((t) => t.kind === "forced-timeout").map((t) => t.guard)).toEqual([
        "work-guard",
        "agent-guard",
      ]);
      expect(result.trials.filter((t) => !t.pass)).toEqual([]);
      expect(result.ok).toBe(true);
    } finally {
      removeTestTree(root);
    }
  });

  heavyIt("fails when the registration does not block on timeout", "git", async () => {
    const root = makeConsumer("allow");
    try {
      const { runAt005b } = await load();
      const result = await runAt005b({ consumer: root, withinDelayS: 1, overMarginS: 1 });
      expect(result.ok).toBe(false);
      expect(
        result.trials.filter((t) => t.kind === "forced-timeout").every((t) => !t.pass),
      ).toBe(true);
    } finally {
      removeTestTree(root);
    }
  });
});
