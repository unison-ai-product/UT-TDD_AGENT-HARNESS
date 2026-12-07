import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

// PR で起動する workflow は、同じ ref の古い head の run を取り消して runner の滞留を防ぐ。
// main では取り消さない (main の run を落とすと証跡が欠ける)。
const WORKFLOWS_DIR = join(import.meta.dirname, "..", ".github", "workflows");
const DOLLAR = "$";
const CANCEL_EXPR = `${DOLLAR}{{ github.ref != 'refs/heads/main' }}`;
const GROUP_EXPR = `${DOLLAR}{{ github.workflow }}-${DOLLAR}{{ github.head_ref || github.ref }}`;
const PR_EVENTS = ["pull_request", "pull_request_target"];

type Workflow = { on?: unknown; concurrency?: { group?: unknown; "cancel-in-progress"?: unknown } };

function isPrTriggered(on: unknown): boolean {
  if (typeof on === "string") return PR_EVENTS.includes(on);
  if (Array.isArray(on)) return on.some((e) => typeof e === "string" && PR_EVENTS.includes(e));
  if (on !== null && typeof on === "object") return PR_EVENTS.some((e) => e in on);
  return false;
}

function hasSafeConcurrency(wf: Workflow): boolean {
  const c = wf.concurrency;
  return (
    typeof c?.group === "string" &&
    c.group.includes(GROUP_EXPR) &&
    c["cancel-in-progress"] === CANCEL_EXPR
  );
}

describe("CI workflow concurrency (superseded run の取り消し)", () => {
  it("isPrTriggered は string / array / mapping の 3 形式を検出する", () => {
    expect(isPrTriggered("pull_request")).toBe(true);
    expect(isPrTriggered(["push", "pull_request"])).toBe(true);
    expect(isPrTriggered({ push: null, pull_request: null })).toBe(true);
    expect(isPrTriggered(parseYaml("on: pull_request\n").on)).toBe(true);
    expect(isPrTriggered(parseYaml("on: [pull_request]\n").on)).toBe(true);
    expect(isPrTriggered(parseYaml("on:\n  pull_request:\n").on)).toBe(true);
    expect(isPrTriggered("push")).toBe(false);
    expect(isPrTriggered(["push"])).toBe(false);
    expect(isPrTriggered({ schedule: [] })).toBe(false);
    expect(isPrTriggered(undefined)).toBe(false);
  });

  it("hasSafeConcurrency は無し・cancel 固定・main 取り消しを拒否する", () => {
    const good = parseYaml(
      `concurrency:\n  group: x-${GROUP_EXPR}\n  cancel-in-progress: ${CANCEL_EXPR}\n`,
    );
    expect(hasSafeConcurrency(good)).toBe(true);
    expect(hasSafeConcurrency({})).toBe(false);
    expect(
      hasSafeConcurrency({ concurrency: { group: GROUP_EXPR, "cancel-in-progress": true } }),
    ).toBe(false);
  });

  const files = readdirSync(WORKFLOWS_DIR).filter((f) => /\.ya?ml$/.test(f));
  const prTriggered = files.filter((f) =>
    isPrTriggered((parseYaml(readFileSync(join(WORKFLOWS_DIR, f), "utf8")) as Workflow).on),
  );

  it("pull_request で起動する workflow が少なくとも 1 件ある", () => {
    expect(prTriggered.length).toBeGreaterThan(0);
  });

  it.each(prTriggered)("%s は main を取り消さない concurrency を持つ", (file) => {
    const wf = parseYaml(readFileSync(join(WORKFLOWS_DIR, file), "utf8")) as Workflow;
    expect(hasSafeConcurrency(wf)).toBe(true);
  });
});
