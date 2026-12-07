import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// PR で起動する workflow は、同じ ref の古い head の run を取り消して runner の滞留を防ぐ。
// main では取り消さない (main の run を落とすと証跡が欠ける)。
const WORKFLOWS_DIR = join(import.meta.dirname, "..", ".github", "workflows");
const DOLLAR = "$";
const CANCEL_EXPR = `cancel-in-progress: ${DOLLAR}{{ github.ref != 'refs/heads/main' }}`;
const GROUP_EXPR = `${DOLLAR}{{ github.workflow }}-${DOLLAR}{{ github.head_ref || github.ref }}`;

describe("CI workflow concurrency (superseded run の取り消し)", () => {
  const files = readdirSync(WORKFLOWS_DIR).filter((f) => f.endsWith(".yml"));
  const prTriggered = files.filter((f) =>
    /^on:[\s\S]*?\n {2}pull_request:/m.test(readFileSync(join(WORKFLOWS_DIR, f), "utf8")),
  );

  it("pull_request で起動する workflow が少なくとも 1 件ある", () => {
    expect(prTriggered.length).toBeGreaterThan(0);
  });

  it.each(prTriggered)("%s は main を取り消さない concurrency を持つ", (file) => {
    const text = readFileSync(join(WORKFLOWS_DIR, file), "utf8");
    expect(text).toMatch(/^concurrency:/m);
    expect(text).toContain(GROUP_EXPR);
    expect(text).toContain(CANCEL_EXPR);
  });
});
