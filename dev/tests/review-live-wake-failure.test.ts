import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerLiveReviewCommands } from "../../src/cli/review-live.ts";
import { requireProjectMemoryRoot } from "../../src/runtime/project-memory-root.ts";
import { prepareReviewFixtureRoot, withReviewHome } from "./support/delegation-record-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: dev/docs/design/harness/L6-function-design/gui-review-submit.md §3.5 (#3088 A14)

const HEAD = "a".repeat(40);
const roots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) removeTestTree(root);
});

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "ut-review-wake-"));
  roots.push(prepareReviewFixtureRoot(root, "fixture/review-wake"));
  withReviewHome(root);
  mkdirSync(join(root, ".ut-tdd", "memory"), { recursive: true });
  writeFileSync(
    join(root, ".ut-tdd", "memory", "feedback-wake.md"),
    '---\nmemory_id: memory:wake\nkind: feedback\ntitle: "wake"\ntags: []\nupdated_at: 2026-12-24T00:00:00.000Z\n---\nreview task\n',
  );
  return root;
}

async function dispatch(root: string, ...extra: string[]) {
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  const program = new Command().exitOverride();
  registerLiveReviewCommands(program.command("review"), {
    repoRoot: () => root,
    providerAvailable: () => true,
    validateReviewSubject: () => ({ ok: true }),
  });
  const saved = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync([
      "node",
      "ut-tdd",
      "review",
      "live-dispatch",
      "--memory-id=memory:wake",
      "--memory-path=.ut-tdd/memory/feedback-wake.md",
      "--pr=3088",
      `--head=${HEAD}`,
      "--revision=wake-1",
      "--author-family=codex",
      ...extra,
    ]);
    return { code: process.exitCode ?? 0, stdout, stderr };
  } finally {
    process.exitCode = saved;
    vi.restoreAllMocks();
  }
}

describe("Claude への通知に失敗した依頼", () => {
  it("CANDIDATE-U-GUIRV-018: 失敗のまま、残った依頼に判定を出す command を示す", async () => {
    const root = fixture();
    // 通知の置き場を file で塞ぎ、書き込みを失敗させる。
    const wakeRoot = join(requireProjectMemoryRoot(root).runtimeBusRoot, "claude-memory-wake");
    mkdirSync(wakeRoot, { recursive: true });
    writeFileSync(join(wakeRoot, "inbox"), "blocked");
    const command = `ut-tdd review submit --pr 3088 --head ${HEAD}`;

    const text = await dispatch(root);
    expect(text.code).toBe(1);
    expect(text.stdout).toBe("review live-dispatch: review_wake_publish_failed\n");
    expect(text.stderr).toContain(command);

    const json = await dispatch(root, "--json");
    expect(json.code).toBe(1);
    const output = JSON.parse(json.stdout);
    expect(output).toMatchObject({ ok: false, reason: "review_wake_publish_failed" });
    expect(output.next).toContain(command);
    expect(output.next).toMatch(/ --request [0-9a-f]{64}$/);
    // 出し直しは同じ依頼に収束し、未完了の依頼を増やさない。
    expect(readdirSync(join(root, ".ut-tdd", "review", "requests"))).toHaveLength(1);
  });
});
