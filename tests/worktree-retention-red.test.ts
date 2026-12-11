import { describe, expect, it } from "vitest";

type ReapFacts = {
  targetPath: string;
  primary: boolean;
  registered: boolean;
  canonicalRoot: string;
  callerCwd: string;
  now: string;
  lease:
    | { state: "absent" }
    | { state: "valid"; pidAlive: boolean; startTimeMatches: boolean; updatedAt: string }
    | { state: "invalid" | "unreadable" };
  worktreeFiles: Array<{ path: string; mtime: string | "unreadable" }>;
};

type EvaluateReap = (
  facts: ReapFacts,
  record: undefined,
  state: "stale" | "merged",
  context: { now: string },
) => { allow: true; mergedClean: boolean } | { allow: false; reason: string };

async function evaluator(): Promise<EvaluateReap> {
  const path = "../src/runtime/worktree-retention/domain/index.ts";
  const mod = (await import(/* @vite-ignore */ path)) as { evaluateReap?: EvaluateReap };
  if (typeof mod.evaluateReap !== "function") {
    throw new Error("worktree-retention evaluateReap export is not implemented");
  }
  return mod.evaluateReap;
}

const now = "2026-12-11T12:00:00.000Z";
function facts(overrides: Partial<ReapFacts> = {}): ReapFacts {
  return {
    targetPath: "C:/dev/worker-384",
    primary: false,
    registered: true,
    canonicalRoot: "C:/dev",
    callerCwd: "C:/dev/UT-TDD-agent-harness",
    now,
    lease: { state: "absent" },
    worktreeFiles: [{ path: "C:/dev/worker-384/src/change.ts", mtime: "2026-12-11T05:59:59.000Z" }],
    ...overrides,
  };
}

describe("issue #384 first Red: worktree reap safety preconditions", () => {
  it.fails("CANDIDATE-U-WTLIFE-004: exactly 360 minutes remains blocked; 360m+1s is eligible", async () => {
    const evaluateReap = await evaluator();
    const exact = evaluateReap(
      facts({ worktreeFiles: [{ path: "C:/dev/worker-384/a", mtime: "2026-12-11T06:00:00.000Z" }] }),
      undefined,
      "stale",
      { now },
    );
    expect(exact).toEqual({ allow: false, reason: "active_recently" });

    const older = evaluateReap(
      facts({ worktreeFiles: [{ path: "C:/dev/worker-384/a", mtime: "2026-12-11T05:59:59.000Z" }] }),
      undefined,
      "stale",
      { now },
    );
    expect(older).toMatchObject({ allow: true });
  });

  it.fails("CANDIDATE-U-WTLIFE-013: a live matching lease denies reap regardless of old mtime", async () => {
    const evaluateReap = await evaluator();
    const result = evaluateReap(
      facts({
        lease: { state: "valid", pidAlive: true, startTimeMatches: true, updatedAt: "2026-12-10T00:00:00.000Z" },
        worktreeFiles: [{ path: "C:/dev/worker-384/a", mtime: "2026-12-10T00:00:00.000Z" }],
      }),
      undefined,
      "stale",
      { now },
    );
    expect(result).toEqual({ allow: false, reason: "lease_alive" });
  });

  it.fails("CANDIDATE-U-WTLIFE-013: absent lease is not proof of inactivity when mtime is recent", async () => {
    const evaluateReap = await evaluator();
    const result = evaluateReap(
      facts({ worktreeFiles: [{ path: "C:/dev/worker-384/a", mtime: "2026-12-11T11:59:59.000Z" }] }),
      undefined,
      "stale",
      { now },
    );
    expect(result).toEqual({ allow: false, reason: "active_recently" });
  });

  it.fails("CANDIDATE-U-WTLIFE-013: malformed or unreadable lease fails closed as activity_unknown", async () => {
    const evaluateReap = await evaluator();
    const result = evaluateReap(
      facts({ lease: { state: "unreadable" } }),
      undefined,
      "stale",
      { now },
    );
    expect(result).toEqual({ allow: false, reason: "activity_unknown" });
  });

  it.fails("CANDIDATE-U-WTLIFE-014: primary, unregistered, and external roots are typed denials", async () => {
    const evaluateReap = await evaluator();
    const cases: Array<[ReapFacts, string]> = [
      [facts({ primary: true }), "protected_target"],
      [facts({ registered: false }), "protected_target"],
      [facts({ targetPath: "D:/outside/worker-384" }), "protected_target"],
    ];
    for (const [input, reason] of cases) {
      expect(evaluateReap(input, undefined, "stale", { now })).toEqual({ allow: false, reason });
    }
  });

  it.fails("CANDIDATE-U-WTLIFE-045: unreadable file mtime denies as activity_unknown", async () => {
    const evaluateReap = await evaluator();
    const result = evaluateReap(
      facts({ worktreeFiles: [{ path: "C:/dev/worker-384/a", mtime: "unreadable" }] }),
      undefined,
      "stale",
      { now },
    );
    expect(result).toEqual({ allow: false, reason: "activity_unknown" });
  });
});
