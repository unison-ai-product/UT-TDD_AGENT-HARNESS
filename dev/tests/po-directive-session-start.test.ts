import { type SpawnSyncReturns, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeDirectiveSnapshot } from "../../src/handover/po-directive-inputs.ts";
import { requireProjectMemoryRoot } from "../../src/memory/project-memory-root.ts";
import { defaultHarnessDbPath } from "../../src/state-db/index.ts";
import { describe, expect, heavyAfterAll, heavyIt } from "./support/hook-bounds.ts";
import { fact, marks, STOP } from "./support/po-directive-fixture.ts";
import { ensureTrackedProjectIdentity } from "./support/project-identity-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: dev/docs/design/harness/L6-function-design/po-directive-tracking.md §7.2 (issue #3039)

const IDENTITY = "fixture/po-directive-session";
const DAY = 24 * 60 * 60_000;
const roots: string[] = [];

heavyAfterAll("teardown", () => {
  for (const root of roots) removeTestTree(root);
});

/** 実 process の `session start`。`git` と `gh` の起動は preload が記録する。 */
function startSession(input: { snapshot: boolean; brokenDb: boolean }): {
  start: SpawnSyncReturns<string>;
  ghCalls: number;
} {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ut-tdd-podir-session-")));
  roots.push(root);
  ensureTrackedProjectIdentity(root, IDENTITY);
  if (input.snapshot) {
    const before = (ms: number) => new Date(Date.now() - ms).toISOString();
    writeDirectiveSnapshot(requireProjectMemoryRoot(root), {
      schema_version: "po-directives.v1",
      repository: IDENTITY,
      fetchedAt: before(60_000),
      facts: [
        fact({ number: 1, createdAt: before(9 * DAY), marks: marks(STOP, before(3 * DAY)) }),
        fact({ number: 2, createdAt: before(9 * DAY) }),
      ],
    });
  }
  // directory を置くと、DB の file として開けない。
  if (input.brokenDb) mkdirSync(defaultHarnessDbPath(root), { recursive: true });
  const start = spawnSync(
    process.execPath,
    [
      "--import",
      pathToFileURL(resolve("dev/tests/support/session-start-identity-preload.mjs")).href,
      resolve("src/cli.ts"),
      "session",
      "start",
      "--session",
      "podir",
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: "",
        UT_TDD_PROJECT_DIR: root,
        UT_TDD_SKIP_UPDATE_CHECK: "1",
        GIT_CONFIG_COUNT: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      timeout: 60_000,
    },
  );
  if (start.error) throw start.error;
  const commands = readFileSync(join(root, "session-start-commands.jsonl"), "utf8");
  const ghCalls = commands.split("\n").filter((line) => line.includes('"file":"gh"')).length;
  return { start, ghCalls };
}

describe("session start の po-directives", () => {
  heavyIt("CANDIDATE-U-PODIR-026: gh を起動せずに一覧を出し、読めないときも続ける", "db", () => {
    for (const brokenDb of [false, true]) {
      const { start, ghCalls } = startSession({ snapshot: true, brokenDb });
      expect(start.stdout).toContain("  停止中 #1 指示 理由=上流の不具合 再開=#12 の合流 (3d)");
      expect(start.stdout).toContain("  要対応 silent-stop #2 指示 (");
      expect(start.stdout).toContain("session-log: start podir");
      expect({ status: start.status, ghCalls }).toEqual({ status: 0, ghCalls: 0 });
    }
    const { start, ghCalls } = startSession({ snapshot: false, brokenDb: false });
    expect(start.stdout).toContain("po-directives: 取得できなかった (snapshot-missing)");
    expect(start.stdout).toContain("session-log: start podir");
    expect({ status: start.status, ghCalls }).toEqual({ status: 0, ghCalls: 0 });
  });
});
