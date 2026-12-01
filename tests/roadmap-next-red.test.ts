/**
 * issue #2111 (UTV4-FR-082 / UTV4-AC-098) Red tests。
 * 契約: docs/design/harness/L6-function-design/roadmap-next.md
 * test-design: docs/test-design/harness/L7-roadmap-next-test-design.md の
 * CANDIDATE-U-RMNEXT-001〜031 (002b / 002c / 004b を含む 34 件)。
 *
 * `ut-tdd roadmap next` と `src/roadmap/*` は未実装なので、oracle は全件 `it.fails` (期待 Red)。
 * Green の PR で `it.fails` を `it` に戻す。Red の理由は「実装が無い」ことに固定する。
 * - 純粋関数の oracle は、最初の assert で 5 つの公開関数が存在することを確かめる。module が無い間は
 *   `loadIfPresent` が空の namespace を返し、その assert で赤になる。module があるのに読めない
 *   (syntax error など) ときは例外が伝わり、通常テストの `moduleLoadState` が `it.fails` の偶然の成功を防ぐ。
 * - 黒箱の oracle (005 / 016 / 030) は temp の project に対して `node src/cli.ts roadmap next` を呼び、
 *   PATH から `gh` を外して GitHub を読めない状態を作る。最初の assert は契約の固定の 1 行
 *   (`roadmap: invalid ...` など) か使い方の文で、未実装の「unknown command」では通らない。
 * - 取得の層 (`src/roadmap/next-inputs.ts`) の入口名は L6 が定めていない。それを要する 024 / 026 / 027 /
 *   028 / 031 は、Green で入口が決まるまで body を具体化できないため、adapter が存在することを最初に確かめ、
 *   その後は常に fail する形で登録する (`pendingAdapter`)。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { loadIfPresent, moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";
import {
  cleanupFakeGh,
  commandOnly,
  DEFAULT_ENVELOPE,
  defaultRoadmap,
  type EntryDeps,
  type Envelope,
  INVALID_LINE,
  type IssueSpec,
  makeInput,
  makeProject,
  NONE_LINE,
  NOW_MS,
  pr,
  ROADMAP_PATH,
  type RoadmapNextInput,
  type RoadmapNextResult,
  reorder,
  roadmapJson,
  runCli,
  runCliHelp,
  type Selection,
  SNAPSHOT_PATH,
  STALLS_UNAVAILABLE_LINE,
  type Stage,
  UNAVAILABLE_LINE,
  writeProjectFile,
} from "./support/roadmap-next-red-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

type Rendered = { stdout: string; stderr: string[] };
type NextApi = {
  selectNext?: (input: RoadmapNextInput) => Selection;
  buildReport?: (selection: Selection, envelope: Envelope) => RoadmapNextResult;
  renderRoadmapNext?: (result: RoadmapNextResult, format: "text" | "json") => Rendered;
  exitCodeOf?: (result: RoadmapNextResult) => number;
  evaluateStageEntry?: (stage: Stage, deps: EntryDeps) => "met" | "unmet" | "unknown";
};

const NEXT_PATH = "src/roadmap/next.ts";
const NEXT_SPEC = ["..", "src", "roadmap", "next.ts"].join("/");
const INPUTS_PATH = "src/roadmap/next-inputs.ts";
const INPUTS_SPEC = ["..", "src", "roadmap", "next-inputs.ts"].join("/");
const CLI_PATH = "src/cli/roadmap.ts";
const CLI_SPEC = ["..", "src", "cli", "roadmap.ts"].join("/");
const loadNext = () => import(/* @vite-ignore */ NEXT_SPEC);
const loadInputs = () => import(/* @vite-ignore */ INPUTS_SPEC);
const loadCli = () => import(/* @vite-ignore */ CLI_SPEC);

async function api(): Promise<Required<NextApi>> {
  const m = await loadIfPresent<NextApi>(NEXT_PATH, loadNext);
  expect(m.selectNext).toBeTypeOf("function");
  expect(m.buildReport).toBeTypeOf("function");
  expect(m.renderRoadmapNext).toBeTypeOf("function");
  expect(m.exitCodeOf).toBeTypeOf("function");
  expect(m.evaluateStageEntry).toBeTypeOf("function");
  return m as Required<NextApi>;
}

interface Run {
  selection: Selection;
  result: RoadmapNextResult;
  text: Rendered;
  json: Rendered;
  exit: number;
}

async function run(input: RoadmapNextInput, envelope: Envelope = DEFAULT_ENVELOPE): Promise<Run> {
  const m = await api();
  const selection = m.selectNext(input);
  const result = m.buildReport(selection, envelope);
  return {
    selection,
    result,
    text: m.renderRoadmapNext(result, "text"),
    json: m.renderRoadmapNext(result, "json"),
    exit: m.exitCodeOf(result),
  };
}

const lines = (stdout: string): string[] =>
  (stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout).split("\n");
const spec = (number: number, over: Partial<IssueSpec> = {}): IssueSpec => ({ number, ...over });
const reasonOf = (r: Run, n: number): string | undefined =>
  r.result.excluded.find((e) => e.number === n)?.reason;

/** 001 の基準の入力: #101 P2 2026-11-01、#102 P0 2026-11-20。 */
function baseSpecs(): IssueSpec[] {
  return [
    spec(101, { priority: "priority:P2", createdAt: "2026-11-01T00:00:00Z" }),
    spec(102, { priority: "priority:P0", createdAt: "2026-11-20T00:00:00Z" }),
  ];
}

/** 010 の入力 (すべて除外に当たる)。 */
function emptyQueueSpecs(): IssueSpec[] {
  return [
    spec(101, { state: "CLOSED" }),
    spec(102, { blockedBy: [{ number: 190, state: "OPEN" }] }),
    spec(110, { start: "claimed" }),
    spec(105, { start: "in-progress" }),
    spec(103, { subIssueTotal: 1 }),
    spec(120, { start: "claimed" }),
    spec(121, { stage: "S02" }),
    spec(130, { start: "claimed" }),
    spec(131, { state: "CLOSED" }),
    spec(132, { start: "in-progress" }),
    spec(140, { stage: "S02" }),
    spec(141, { blockedBy: [{ number: 191, state: "OPEN" }] }),
    spec(190, { stage: "S03" }),
    spec(191, { stage: "S03" }),
  ];
}

afterAll(() => cleanupFakeGh());

describe("issue #2111 precondition: fixture と未実装の理由", () => {
  it("module は未実装 (absent)、または読み込める (loaded)。読めない状態の Red を許さない", async () => {
    expect(["absent", "loaded"]).toContain(await moduleLoadState(NEXT_PATH, loadNext));
    expect(["absent", "loaded"]).toContain(await moduleLoadState(INPUTS_PATH, loadInputs));
    expect(["absent", "loaded"]).toContain(await moduleLoadState(CLI_PATH, loadCli));
  });

  it("既定の fixture は L7 §2 の形 (S01 / S02 / S03、members、startStatus、entryStatus)", () => {
    const input = makeInput([spec(102, { priority: "priority:P0" }), spec(211, { stage: "S03" })]);
    expect(input.lane).toBe("claude");
    expect(input.nowMs).toBe(Date.parse("2026-12-01T00:00:00.000Z"));
    expect(input.roadmap.stages.map((s) => [s.id, s.parent_issue, s.lane])).toEqual([
      ["S01", 900, "claude"],
      ["S02", 910, "claude"],
      ["S03", 920, "codex"],
      ["S04", 930, "claude"],
    ]);
    expect(input.members).toEqual({ S01: [102], S02: [], S03: [211], S04: [] });
    expect(input.entryStatus).toEqual({ S01: "met", S02: "unmet", S03: "met", S04: "unmet" });
    expect(input.startStatus).toEqual({ 102: "free", 211: "free" });
    expect(input.issues[0]).toEqual({
      number: 102,
      state: "OPEN",
      createdAt: "2026-11-15T00:00:00Z",
      labels: ["lane:claude", "priority:P0"],
      parent: 900,
      subIssueTotal: 0,
      blockedBy: [],
      blockedByComplete: true,
    });
    expect(input.issues[1]?.labels).toEqual(["lane:codex"]);
    expect(pr({ number: 1 })).toEqual({
      number: 1,
      isDraft: false,
      labels: [],
      body: "Refs #102",
      closingIssues: [],
    });
  });

  it("reorder は key と配列の順だけを変える", () => {
    const input = makeInput(baseSpecs());
    const shuffled = reorder(input);
    expect(shuffled.issues.map((i) => i.number)).toEqual([102, 101]);
    expect(Object.keys(shuffled)).toEqual([...Object.keys(input)].reverse());
    expect(reorder(shuffled)).toEqual(input);
  });

  it("CLI は起動でき (依存の欠落・timeout ではない)、黒箱の project は fake の gh だけを PATH に持つ", () => {
    const help = runCliHelp();
    expect(help.error).toBeUndefined();
    expect(help.status).not.toBeNull();
    expect(help.stderr).not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot find (module|package)/);
    const { dir, ghLog } = makeProject();
    try {
      const out = runCli(dir, ghLog, ["--lane", "claude"]);
      expect(out.stdout).not.toContain("next:");
      expect(out.stdout).not.toBe(`${NONE_LINE}\n`);
      expect(out.stderr).not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot find (module|package)/);
    } finally {
      removeTestTree(dir);
    }
  });
});

describe("issue #2111 Red: roadmap next 純粋関数 (FR-082 / AC-098 a〜j)", () => {
  it.fails("CANDIDATE-U-RMNEXT-001 (AC-098 a): same input gives the same result and the same bytes", async () => {
    const input = makeInput(baseSpecs());
    const first = await run(input);
    const second = await run(input);
    const shuffled = await run(reorder(input));
    expect(lines(first.text.stdout)).toEqual([
      "next: #102 lane=claude stage=S01 priority=P0 created=2026-11-20T00:00:00Z candidates=2 decided-by=priority runner-up=#101",
    ]);
    expect(second.text).toEqual(first.text);
    expect(shuffled.text).toEqual(first.text);
    expect(second.json.stdout).toBe(first.json.stdout);
    expect(shuffled.json.stdout).toBe(first.json.stdout);
    expect(first.result).toEqual(second.result);
    expect(shuffled.result).toEqual(first.result);
    expect(JSON.parse(first.json.stdout).schema_version).toBe("roadmap-next.v1");
  });

  it.fails("CANDIDATE-U-RMNEXT-002 (AC-098 b): an issue blocked by an open issue is not selected", async () => {
    const r = await run(
      makeInput([
        spec(160, {
          priority: "priority:P0",
          createdAt: "2026-11-01T00:00:00Z",
          blockedBy: [{ number: 161, state: "OPEN" }],
        }),
        spec(161, { stage: "S03" }),
        spec(162, { priority: "priority:P2", createdAt: "2026-11-10T00:00:00Z" }),
      ]),
    );
    expect(r.result.selected?.number).toBe(162);
    expect(r.result.excluded).toContainEqual({ number: 160, reason: "dependency-unresolved" });
    expect(r.result.candidates).toEqual([162]);
  });

  it.fails("CANDIDATE-U-RMNEXT-002b (AC-098 b): a resolved dependency is not excluded; one open of many still excludes", async () => {
    const closed = await run(
      makeInput([
        spec(160, {
          priority: "priority:P0",
          createdAt: "2026-11-01T00:00:00Z",
          blockedBy: [{ number: 161, state: "CLOSED" }],
        }),
        spec(161, { stage: "S03", state: "CLOSED" }),
        spec(162, { priority: "priority:P2", createdAt: "2026-11-10T00:00:00Z" }),
      ]),
    );
    expect(closed.result.selected?.number).toBe(160);
    expect(reasonOf(closed, 160)).toBeUndefined();
    const mixed = await run(
      makeInput([
        spec(160, {
          priority: "priority:P0",
          blockedBy: [
            { number: 161, state: "CLOSED" },
            { number: 163, state: "OPEN" },
          ],
        }),
        spec(161, { stage: "S03", state: "CLOSED" }),
        spec(163, { stage: "S03" }),
        spec(162, { priority: "priority:P2" }),
      ]),
    );
    expect(reasonOf(mixed, 160)).toBe("dependency-unresolved");
    expect(mixed.result.selected?.number).toBe(162);
  });

  it.fails("CANDIDATE-U-RMNEXT-002c (AC-098 b): an incomplete blockedBy page is treated as unresolved", async () => {
    const build = (complete: boolean) =>
      makeInput([
        spec(160, {
          priority: "priority:P0",
          createdAt: "2026-11-01T00:00:00Z",
          blockedBy: [{ number: 161, state: "CLOSED" }],
          blockedByComplete: complete,
        }),
        spec(161, { stage: "S03", state: "CLOSED" }),
        spec(162, { priority: "priority:P2", createdAt: "2026-11-10T00:00:00Z" }),
      ]);
    const incomplete = await run(build(false));
    expect(incomplete.result.selected?.number).toBe(162);
    expect(incomplete.result.excluded).toContainEqual({
      number: 160,
      reason: "dependency-unresolved",
    });
    expect((await run(build(true))).result.selected?.number).toBe(160);
  });

  it.fails("CANDIDATE-U-RMNEXT-003 (AC-098 c): no ready work prints one fixed line and exits 0", async () => {
    const r = await run(makeInput([spec(170, { start: "claimed" })]));
    expect(r.result.outcome).toBe("none");
    expect(lines(r.text.stdout)).toEqual([NONE_LINE]);
    expect(r.exit).toBe(0);
    expect(r.result.selected).toBeNull();
  });

  it.fails("CANDIDATE-U-RMNEXT-004 (AC-098 d): a PR without a stage-linked issue warns, then fails after the period", async () => {
    const prs = [pr({ number: 301, body: "Refs #999" }), pr({ number: 302, body: "Refs #102" })];
    const cases: Array<[string | null, number, "warning" | "fail", number]> = [
      ["2026-12-15T00:00:00Z", NOW_MS, "warning", 0],
      ["2026-12-15T00:00:00Z", Date.parse("2026-12-15T00:00:00.000Z"), "fail", 1],
      ["2026-12-15T00:00:00Z", Date.parse("2026-12-14T23:59:59.999Z"), "warning", 0],
      [null, Date.parse("2027-01-01T00:00:00Z"), "warning", 0],
    ];
    for (const [failAfter, nowMs, kind, exit] of cases) {
      const r = await run(
        makeInput([spec(102, { priority: "priority:P0" })], {
          prs,
          unplannedPrFailAfter: failAfter,
          nowMs,
        }),
      );
      expect(r.result.unplannedPrs).toEqual([301]);
      expect(r.text.stderr).toContain(`${kind}: unplanned-pr #301`);
      expect(r.text.stderr.join("\n")).not.toContain("#302");
      expect(r.exit).toBe(exit);
    }
  });

  it.fails("CANDIDATE-U-RMNEXT-004b (AC-098 d): body parsing, exempt labels, draft, closed and missing references", async () => {
    const specs = [
      spec(102, { priority: "priority:P0" }),
      spec(103, { subIssueTotal: 1 }),
      spec(104, { state: "CLOSED" }),
    ];
    const table: Array<[string, Parameters<typeof pr>[0], boolean]> = [
      ["a Closes", { number: 400, body: "Closes #102" }, false],
      ["b closingIssues", { number: 401, body: "", closingIssues: [102] }, false],
      ["c multiple", { number: 402, body: "Refs #999 #102" }, false],
      ["d quote and fence", { number: 403, body: "> Refs #102\n```\nRefs #102\n```" }, true],
      ["e exempt label", { number: 404, body: "", labels: ["dependencies"] }, false],
      ["f draft", { number: 405, body: "", isDraft: true }, true],
      ["g container", { number: 406, body: "Refs #103" }, false],
      ["h closed", { number: 407, body: "Refs #104" }, false],
      ["i missing", { number: 408, body: "Refs #999" }, true],
    ];
    for (const [name, prSpec, unplanned] of table) {
      const r = await run(makeInput(specs, { prs: [pr(prSpec)] }));
      expect(r.result.unplannedPrs, name).toEqual(unplanned ? [prSpec.number] : []);
      expect(
        r.text.stderr.some((l) => l.startsWith("warning: unplanned-pr")),
        name,
      ).toBe(unplanned);
    }
  });

  it.fails("CANDIDATE-U-RMNEXT-006 (AC-098 f): priority is the first key", async () => {
    const r = await run(makeInput(baseSpecs()));
    expect(r.result.selected?.number).toBe(102);
    expect(r.result.selected?.decidedBy).toBe("priority");
    expect(r.result.candidates).toEqual([102, 101]);
  });

  it.fails("CANDIDATE-U-RMNEXT-007 (AC-098 g): oldest first, number last, createdAt compared as time", async () => {
    const one = await run(
      makeInput([
        spec(103, { priority: "priority:P1", createdAt: "2026-11-20T00:00:00Z" }),
        spec(105, { priority: "priority:P1", createdAt: "2026-11-10T00:00:00Z" }),
        spec(110, { priority: "priority:P1", createdAt: "2026-11-01T00:00:00Z" }),
      ]),
    );
    expect(one.result.selected?.number).toBe(110);
    expect(one.result.selected?.decidedBy).toBe("createdAt");
    expect(one.result.candidates).toEqual([110, 105, 103]);
    const tie = await run(
      makeInput([
        spec(121, { priority: "priority:P1", createdAt: "2026-11-05T00:00:00Z" }),
        spec(120, { priority: "priority:P1", createdAt: "2026-11-05T00:00:00Z" }),
      ]),
    );
    expect(tie.result.selected?.number).toBe(120);
    expect(tie.result.selected?.decidedBy).toBe("number");
    expect(tie.result.selected?.runnerUp).toBe(121);
    const offset = await run(
      makeInput([
        spec(151, { priority: "priority:P1", createdAt: "2026-11-05T00:30:00Z" }),
        spec(150, { priority: "priority:P1", createdAt: "2026-11-05T09:00:00+09:00" }),
      ]),
    );
    expect(offset.result.selected?.number).toBe(150);
    expect(offset.result.selected?.decidedBy).toBe("createdAt");
  });

  it.fails("CANDIDATE-U-RMNEXT-008 (AC-098 h): claimed, in-progress and unknown starts are excluded", async () => {
    const base = (start131: IssueSpec["start"]): IssueSpec[] => [
      spec(130, { priority: "priority:P0", createdAt: "2026-11-01T00:00:00Z", start: "claimed" }),
      spec(132, {
        priority: "priority:P0",
        createdAt: "2026-11-02T00:00:00Z",
        start: "in-progress",
      }),
      spec(131, { priority: "priority:P1", createdAt: "2026-11-05T00:00:00Z", start: start131 }),
    ];
    const free = await run(makeInput(base("free")));
    expect(free.result.selected?.number).toBe(131);
    expect(free.result.candidates).toEqual([131]);
    expect(free.result.excluded).toContainEqual({ number: 130, reason: "claimed" });
    expect(free.result.excluded).toContainEqual({ number: 132, reason: "in-progress" });
    for (const start of ["absent", "unknown"] as const) {
      const r = await run(makeInput(base(start)));
      expect(r.result.outcome).toBe("none");
      expect(reasonOf(r, 131)).toBe("start-unknown");
    }
  });

  it.fails("CANDIDATE-U-RMNEXT-009 (AC-098 i): an unmet or unknown entry condition excludes the issue", async () => {
    const specs = [
      spec(140, { stage: "S02", priority: "priority:P0", createdAt: "2026-11-01T00:00:00Z" }),
      spec(141, { priority: "priority:P2", createdAt: "2026-11-10T00:00:00Z" }),
    ];
    const unmet = await run(makeInput(specs));
    expect(unmet.result.selected?.number).toBe(141);
    expect(unmet.result.excluded).toContainEqual({ number: 140, reason: "entry-unmet" });
    const unknown = await run(
      makeInput(specs, { entryStatus: { S01: "met", S02: "unknown", S03: "met" } }),
    );
    expect(reasonOf(unknown, 140)).toBe("entry-unknown");
    const missing = await run(makeInput(specs, { entryStatus: { S01: "met", S03: "met" } }));
    expect(reasonOf(missing, 140)).toBe("entry-unknown");
    const met = await run(
      makeInput(specs, { entryStatus: { S01: "met", S02: "met", S03: "met" } }),
    );
    expect(met.result.selected?.number).toBe(140);
  });

  it.fails("CANDIDATE-U-RMNEXT-010 (AC-098 j): an empty queue prints one line without numbers", async () => {
    const r = await run(makeInput(emptyQueueSpecs()));
    expect(r.result.outcome).toBe("none");
    expect(lines(r.text.stdout)).toEqual([NONE_LINE]);
    expect(r.text.stdout).not.toMatch(/[#0-9]/);
    expect(r.text.stderr).toEqual([]);
    expect(r.exit).toBe(0);
    expect(r.result.candidates).toEqual([]);
    const reasons = Object.fromEntries(r.result.excluded.map((e) => [e.number, e.reason]));
    expect(reasons).toMatchObject({
      102: "dependency-unresolved",
      110: "claimed",
      105: "in-progress",
      103: "container",
      120: "claimed",
      121: "entry-unmet",
      130: "claimed",
      132: "in-progress",
      140: "entry-unmet",
      141: "dependency-unresolved",
    });
    expect(reasons[101]).toBeUndefined();
    expect(reasons[131]).toBeUndefined();
  });

  it.fails("CANDIDATE-U-RMNEXT-011: orphans are listed with a reason and never selected", async () => {
    const specs: IssueSpec[] = [
      spec(201, { stage: null, parent: null, priority: "priority:P0" }),
      spec(202, { stage: null, parent: 888, priority: "priority:P0" }),
      spec(203, { labels: [] }),
      spec(204, { labels: ["lane:claude", "lane:codex"] }),
      spec(205, { labels: ["lane:pack"] }),
      spec(207, { stage: null, parent: null, subIssueTotal: 1 }),
      spec(299, { priority: "priority:P3" }),
    ];
    const expected: Array<[number, string]> = [
      [201, "orphan:no-parent"],
      [202, "orphan:stage-unresolved"],
      [203, "orphan:no-lane"],
      [204, "orphan:lane-ambiguous"],
      [205, "orphan:no-lane"],
      [207, "orphan:no-parent"],
    ];
    for (const lane of ["claude", "codex"]) {
      const r = await run(makeInput(specs, { lane }));
      expect(r.result.orphans).toEqual(expected.map(([number, reason]) => ({ number, reason })));
      for (const [number, reason] of expected) {
        expect(r.result.candidates).not.toContain(number);
        expect(r.text.stderr).toContain(`warning: orphan #${number} ${reason}`);
        if (number !== 207) expect(reasonOf(r, number)).toBe(reason);
      }
      expect(reasonOf(r, 207)).toBe("container");
    }
    expect((await run(makeInput(specs))).result.selected?.number).toBe(299);
  });

  it.fails("CANDIDATE-U-RMNEXT-012: containers are never candidates; their leaf descendants are", async () => {
    const r = await run(
      makeInput([
        spec(900, { subIssueTotal: 2 }),
        spec(204, { priority: "priority:P1" }),
        spec(205, { subIssueTotal: 1 }),
        spec(206, { priority: "priority:P2", parent: 205 }),
      ]),
    );
    expect(reasonOf(r, 900)).toBe("container");
    expect(reasonOf(r, 205)).toBe("container");
    expect(r.result.selected?.number).toBe(204);
    expect(r.result.candidates).toEqual([204, 206]);
  });

  it.fails("CANDIDATE-U-RMNEXT-013: lane comes from the issue label, not the stage lane", async () => {
    const specs = [
      spec(210, { priority: "priority:P1" }),
      spec(211, { stage: "S03", priority: "priority:P0" }),
      spec(212, { labels: ["lane:codex"], priority: undefined }),
    ];
    const claude = await run(makeInput(specs, { lane: "claude" }));
    expect(claude.result.selected?.number).toBe(210);
    expect(claude.result.excluded).toContainEqual({ number: 211, reason: "other-lane" });
    expect(claude.result.excluded).toContainEqual({ number: 212, reason: "other-lane" });
    const codex = await run(makeInput(specs, { lane: "codex" }));
    expect(codex.result.selected?.number).toBe(211);
    expect(codex.result.candidates).toContain(212);
    expect(codex.result.excluded).toContainEqual({ number: 210, reason: "other-lane" });
  });

  it.fails("CANDIDATE-U-RMNEXT-014: priority labels are exact; none sorts last", async () => {
    const r = await run(
      makeInput([
        spec(1, { createdAt: "2026-11-01T00:00:00Z" }),
        spec(2, { createdAt: "2026-11-09T00:00:00Z", priority: ["priority:P0", "priority:P2"] }),
        spec(3, { createdAt: "2026-11-02T00:00:00Z", priority: "priority:P9" }),
        spec(4, { createdAt: "2026-11-03T00:00:00Z", priority: "Priority:P0" }),
        spec(5, { createdAt: "2026-11-08T00:00:00Z", priority: "priority:P3" }),
      ]),
    );
    expect(r.result.candidates).toEqual([2, 5, 1, 3, 4]);
    expect(r.result.selected?.priority).toBe("P0");
    const alone = await run(makeInput([spec(1)]));
    expect(alone.result.selected?.number).toBe(1);
    expect(alone.result.selected?.priority).toBe("none");
    const single: Array<[string | string[], string]> = [
      ["priority:P3", "P3"],
      [["priority:P0", "priority:P2"], "P0"],
      ["priority:P9", "none"],
      ["Priority:P0", "none"],
      ["priority:P1", "P1"],
    ];
    for (const [labels, priority] of single) {
      const one = await run(makeInput([spec(1, { priority: labels })]));
      expect(one.result.selected?.priority, JSON.stringify(labels)).toBe(priority);
    }
  });

  it.fails("CANDIDATE-U-RMNEXT-015: an unreadable createdAt is excluded, a date-only value is a candidate", async () => {
    const r = await run(
      makeInput([
        spec(1, { createdAt: "" }),
        spec(2, { createdAt: "2026-13-45" }),
        spec(3, { createdAt: "2026-11-01" }),
        spec(4, { createdAt: "2026-11-20T00:00:00Z" }),
      ]),
    );
    expect(reasonOf(r, 1)).toBe("created-invalid");
    expect(reasonOf(r, 2)).toBe("created-invalid");
    expect(r.result.candidates).toEqual([3, 4]);
  });

  it.fails("CANDIDATE-U-RMNEXT-017: stdout carries only the selection; warnings go to stderr", async () => {
    const r = await run(
      makeInput(
        [spec(102, { priority: "priority:P0" }), spec(201, { stage: null, parent: null })],
        {
          prs: [pr({ number: 301, body: "Refs #999" })],
        },
      ),
      {
        fetchedAt: "2026-11-30T23:00:00Z",
        stale: false,
        stalls: ["stall: #50 12d", "stall: #51 9d"],
      },
    );
    expect(r.text.stdout.startsWith("next: #102 ")).toBe(true);
    expect(r.text.stderr).toContain("warning: orphan #201 orphan:no-parent");
    expect(r.text.stderr).toContain("warning: unplanned-pr #301");
    expect(r.text.stderr).toContain("stall: #50 12d");
    expect(r.text.stderr).toContain("stall: #51 9d");
    const parsed = JSON.parse(r.json.stdout);
    expect(Object.keys(parsed)).toContain("orphans");
    expect(parsed.orphans).toEqual([{ number: 201, reason: "orphan:no-parent" }]);
    expect(parsed.unplannedPrs).toEqual([301]);
    expect(parsed.stalls).toEqual(["stall: #50 12d", "stall: #51 9d"]);
  });

  it.fails("CANDIDATE-U-RMNEXT-018: decidedBy is the first key that differs between the top two", async () => {
    const only = await run(makeInput([spec(1)]));
    expect(only.result.selected?.decidedBy).toBe("only-candidate");
    expect(only.result.selected?.runnerUp).toBeNull();
    const byPriority = await run(
      makeInput([spec(1, { priority: "priority:P1" }), spec(2, { priority: "priority:P2" })]),
    );
    expect(byPriority.result.selected?.decidedBy).toBe("priority");
    const byCreated = await run(
      makeInput([
        spec(2, { priority: "priority:P1", createdAt: "2026-11-02T00:00:00Z" }),
        spec(1, { priority: "priority:P1", createdAt: "2026-11-01T00:00:00Z" }),
      ]),
    );
    expect(byCreated.result.selected?.decidedBy).toBe("createdAt");
    const byNumber = await run(
      makeInput([spec(2, { priority: "priority:P1" }), spec(1, { priority: "priority:P1" })]),
    );
    expect(byNumber.result.selected?.decidedBy).toBe("number");
    expect(byNumber.result.selected?.number).toBe(1);
    const three = await run(
      makeInput([
        spec(1, { priority: "priority:P1", createdAt: "2026-11-01T00:00:00Z" }),
        spec(2, { priority: "priority:P1", createdAt: "2026-11-02T00:00:00Z" }),
        spec(3, { priority: "priority:P2", createdAt: "2026-10-01T00:00:00Z" }),
      ]),
    );
    expect(three.result.selected?.decidedBy).toBe("createdAt");
    expect(three.result.selected?.runnerUp).toBe(2);
    expect(three.result.candidates).toEqual([1, 2, 3]);
  });

  it.fails("CANDIDATE-U-RMNEXT-019: every open issue is exactly one of candidate or excluded, over all fixtures", async () => {
    const orphanSpecs: IssueSpec[] = [
      spec(201, { stage: null, parent: null }),
      spec(202, { stage: null, parent: 888 }),
      spec(203, { labels: [] }),
      spec(204, { labels: ["lane:claude", "lane:codex"] }),
      spec(205, { labels: ["lane:pack"] }),
      spec(207, { stage: null, parent: null, subIssueTotal: 1 }),
      spec(299, { priority: "priority:P3" }),
    ];
    const inputs: RoadmapNextInput[] = [
      makeInput(baseSpecs()),
      makeInput([
        spec(160, { blockedBy: [{ number: 161, state: "OPEN" }] }),
        spec(161, { stage: "S03" }),
        spec(162),
      ]),
      makeInput([
        spec(160, { blockedBy: [{ number: 161, state: "CLOSED" }], blockedByComplete: false }),
        spec(161, { stage: "S03", state: "CLOSED" }),
      ]),
      makeInput([spec(170, { start: "claimed" })]),
      makeInput([
        spec(130, { start: "claimed" }),
        spec(132, { start: "in-progress" }),
        spec(131, { start: "absent" }),
        spec(133, { start: "unknown" }),
      ]),
      makeInput([spec(140, { stage: "S02" }), spec(141)]),
      makeInput(emptyQueueSpecs()),
      makeInput(orphanSpecs),
      makeInput(orphanSpecs, { lane: "codex" }),
      makeInput([
        spec(900, { subIssueTotal: 2 }),
        spec(204),
        spec(205, { subIssueTotal: 1 }),
        spec(206),
      ]),
      makeInput([spec(210), spec(211, { stage: "S03" }), spec(212, { labels: ["lane:codex"] })]),
      makeInput([
        spec(1, { createdAt: "" }),
        spec(2, { createdAt: "2026-13-45" }),
        spec(3, { createdAt: "2026-11-01" }),
      ]),
      makeInput([spec(206, { state: "CLOSED" }), spec(207)]),
    ];
    for (const input of inputs) {
      const r = await run(input);
      const open = new Set(input.issues.filter((i) => i.state === "OPEN").map((i) => i.number));
      const closed = new Set(input.issues.filter((i) => i.state === "CLOSED").map((i) => i.number));
      const cands = r.result.candidates;
      const excluded = r.result.excluded.map((e) => e.number);
      const counts = new Map<number, number>();
      for (const n of [...cands, ...excluded]) counts.set(n, (counts.get(n) ?? 0) + 1);
      for (const n of open) expect(counts.get(n), `#${n} appears exactly once`).toBe(1);
      for (const n of counts.keys()) {
        expect(open.has(n), `#${n} is an open issue of the input`).toBe(true);
        expect(closed.has(n)).toBe(false);
      }
      expect(excluded).toEqual([...excluded].sort((a, b) => a - b));
      expect(new Set(excluded).size).toBe(excluded.length);
    }
  });
  it.fails("CANDIDATE-U-RMNEXT-020: next.ts is pure and does not rebuild the start check", async () => {
    const text = readIfPresent(NEXT_PATH);
    expect(text).toBeTypeOf("string");
    const file = ts.createSourceFile(NEXT_PATH, text as string, ts.ScriptTarget.ES2022, true);
    const forbiddenModule =
      /^(node:)?(fs|fs\/promises|child_process|os|net|http|https|worker_threads)$/;
    const forbiddenImportPath = /(^|\/)(runtime|advisor)(\/|$)|advisor/;
    const forbiddenIdentifiers = new Set(["fetch", "XMLHttpRequest"]);
    const startFields = new Set(["assignee", "assignees", "closingIssues", "body"]);
    const offenders: string[] = [];
    const inSelect: string[] = [];
    let selectBody = false;
    const visit = (node: ts.Node, inside: boolean): void => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const spec = (node as ts.ImportDeclaration).moduleSpecifier;
        if (spec && ts.isStringLiteral(spec)) {
          if (forbiddenModule.test(spec.text) || forbiddenImportPath.test(spec.text))
            offenders.push(`import ${spec.text}`);
        }
      }
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require"
      ) {
        const a = node.arguments[0];
        if (
          a &&
          ts.isStringLiteral(a) &&
          (forbiddenModule.test(a.text) || forbiddenImportPath.test(a.text))
        )
          offenders.push(`require ${a.text}`);
      }
      if (ts.isIdentifier(node) && forbiddenIdentifiers.has(node.text)) offenders.push(node.text);
      if (ts.isPropertyAccessExpression(node)) {
        const target = node.expression.getText(file);
        const name = node.name.text;
        if ((target === "Date" && name === "now") || (target === "Math" && name === "random"))
          offenders.push(`${target}.${name}`);
        if (target === "process" && (name === "env" || name === "cwd"))
          offenders.push(`process.${name}`);
      }
      if (
        ts.isNewExpression(node) &&
        node.expression.getText(file) === "Date" &&
        (node.arguments?.length ?? 0) === 0
      )
        offenders.push("new Date()");
      const named =
        (ts.isFunctionDeclaration(node) && node.name?.text === "selectNext") ||
        (ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === "selectNext");
      const here = inside || named;
      if (named) selectBody = true;
      if (here && ts.isIdentifier(node) && startFields.has(node.text)) inSelect.push(node.text);
      if (here && ts.isStringLiteral(node) && startFields.has(node.text)) inSelect.push(node.text);
      ts.forEachChild(node, (child) => visit(child, here));
    };
    visit(file, false);
    expect(selectBody, "selectNext is declared (function or const)").toBe(true);
    expect(offenders).toEqual([]);
    expect(inSelect).toEqual([]);
  });
  it.fails("CANDIDATE-U-RMNEXT-021: exit code priority and the nowMs flip", async () => {
    const prs = [pr({ number: 301, body: "Refs #999" })];
    const specs = [spec(102, { priority: "priority:P0" })];
    const before = await run(
      makeInput(specs, { prs, unplannedPrFailAfter: "2026-12-15T00:00:00Z", nowMs: NOW_MS }),
    );
    const after = await run(
      makeInput(specs, {
        prs,
        unplannedPrFailAfter: "2026-12-15T00:00:00Z",
        nowMs: Date.parse("2026-12-16T00:00:00Z"),
      }),
    );
    expect(before.result.unplannedFail).toBe(false);
    expect(after.result.unplannedFail).toBe(true);
    expect(before.text.stderr).toContain("warning: unplanned-pr #301");
    expect(after.text.stderr).toContain("fail: unplanned-pr #301");
    expect([before.exit, after.exit]).toEqual([0, 1]);
    const stale = await run(
      makeInput(specs, {
        prs,
        unplannedPrFailAfter: "2026-12-15T00:00:00Z",
        nowMs: Date.parse("2026-12-16T00:00:00Z"),
      }),
      { fetchedAt: "2026-11-30T23:00:00Z", stale: true, stalls: [] },
    );
    expect(stale.result.unplannedFail).toBe(true);
    expect(stale.text.stderr).toContain("warning: unplanned-pr #301");
    expect(stale.exit).toBe(0);
    const none = await run(makeInput([spec(170, { start: "claimed" })]));
    const selected = await run(makeInput(specs));
    expect([none.exit, selected.exit]).toEqual([0, 0]);
    const m = await api();
    const unavailable: RoadmapNextResult = {
      schema_version: "roadmap-next.v1",
      outcome: "unavailable",
      lane: "claude",
      selected: null,
      candidates: [],
      excluded: [],
      orphans: [],
      unplannedPrs: [],
      unplannedFail: false,
      stalls: null,
      source: { fetchedAt: "", stale: true },
    };
    expect(m.exitCodeOf(unavailable)).toBe(0);
    const { dir, ghLog } = makeProject();
    try {
      const usage = runCli(dir, ghLog, []);
      expect(usage.status).toBe(2);
      expect(usage.ghCalls).toEqual([]);
      writeProjectFile(dir, SNAPSHOT_PATH, "not json");
      const both = runCli(dir, ghLog, ["--lane", "ghost"]);
      expect(both.status).toBe(2);
      expect(both.stdout).toBe("");
      expect(both.ghCalls).toEqual([]);
    } finally {
      removeTestTree(dir);
    }
    expect(lines(m.renderRoadmapNext(unavailable, "text").stdout)).toEqual([UNAVAILABLE_LINE]);
  });

  it.fails("CANDIDATE-U-RMNEXT-022: stalls are printed as given, or one fixed line when unavailable", async () => {
    const specs = [spec(102, { priority: "priority:P0" })];
    const given = await run(makeInput(specs), {
      fetchedAt: "2026-11-30T23:00:00Z",
      stale: false,
      stalls: ["stall: #50 12d", "stall: #51 9d"],
    });
    expect(given.text.stderr).toEqual(["stall: #50 12d", "stall: #51 9d"]);
    const missing = await run(makeInput(specs), {
      fetchedAt: "2026-11-30T23:00:00Z",
      stale: false,
      stalls: null,
    });
    expect(missing.text.stderr).toEqual([STALLS_UNAVAILABLE_LINE]);
    expect(missing.result.stalls).toBeNull();
    expect(given.exit).toBe(0);
    expect(missing.exit).toBe(0);
    expect(missing.text.stdout).toBe(given.text.stdout);
  });

  it.fails("CANDIDATE-U-RMNEXT-023: stage membership comes from members and parent_issue, with the lexicographically first stage winning", async () => {
    const own = await run(
      makeInput([spec(910, { stage: null, parent: null })], {
        entryStatus: { S01: "met", S02: "met", S03: "met", S04: "unmet" },
      }),
    );
    expect(own.result.orphans).toEqual([]);
    expect(own.result.selected?.number).toBe(910);
    expect(own.result.selected?.stage).toBe("S02");
    const grandchild = await run(makeInput([spec(931, { parent: 930 })]));
    expect(grandchild.result.orphans).toEqual([]);
    expect(grandchild.result.selected?.stage).toBe("S01");
    const both = makeInput([spec(950, { alsoStages: ["S04"] })]);
    const reversedStages = {
      ...both,
      roadmap: { ...both.roadmap, stages: [...both.roadmap.stages].reverse() },
      members: reorder(both.members),
    };
    for (const input of [both, reversedStages]) {
      const r = await run(input);
      expect(r.result.selected?.stage).toBe("S01");
    }
    expect((await run(both)).result).toEqual((await run(reversedStages)).result);
  });
  it.fails("CANDIDATE-U-RMNEXT-025: --json schema and key order per outcome", async () => {
    const keys = [
      "schema_version",
      "outcome",
      "lane",
      "selected",
      "candidates",
      "excluded",
      "orphans",
      "unplannedPrs",
      "unplannedFail",
      "stalls",
      "source",
    ];
    const selected = await run(makeInput(baseSpecs()));
    expect(Object.keys(JSON.parse(selected.json.stdout))).toEqual(keys);
    expect(Object.keys(JSON.parse(selected.json.stdout).selected)).toEqual([
      "number",
      "stage",
      "priority",
      "createdAt",
      "candidateCount",
      "decidedBy",
      "runnerUp",
    ]);
    const none = await run(makeInput([spec(170, { start: "claimed" })]));
    const noneJson = JSON.parse(none.json.stdout);
    expect(Object.keys(noneJson)).toEqual(keys);
    expect(noneJson.outcome).toBe("none");
    expect(noneJson.selected).toBeNull();
    const m = await api();
    const unavailable: RoadmapNextResult = {
      schema_version: "roadmap-next.v1",
      outcome: "unavailable",
      lane: "claude",
      selected: null,
      candidates: [],
      excluded: [],
      orphans: [],
      unplannedPrs: [],
      unplannedFail: false,
      stalls: null,
      source: { fetchedAt: "", stale: true },
    };
    const parsed = JSON.parse(m.renderRoadmapNext(unavailable, "json").stdout);
    expect(Object.keys(parsed)).toEqual(keys);
    expect(parsed.selected).toBeNull();
    expect(parsed.candidates).toEqual([]);
    expect(parsed.stalls).toBeNull();
  });

  it.fails("CANDIDATE-U-RMNEXT-029: evaluateStageEntry follows L6 4.1", async () => {
    const m = await api();
    const calls: Array<{ argv: string[]; timeoutMs: number }> = [];
    const mk = (over: Partial<EntryDeps> = {}): EntryDeps => ({
      runCommand: (argv, timeoutMs) => {
        calls.push({ argv, timeoutMs });
        return { exit: 0 };
      },
      oracleVerdict: () => "pass",
      parentIssueState: () => "CLOSED",
      stageById: (id) => defaultRoadmap().stages.find((s) => s.id === id),
      ...over,
    });
    const stage = (over: Partial<Stage>): Stage =>
      ({ ...defaultRoadmap().stages[0], ...over }) as Stage;
    const cmd = (...argv: string[]) => ({ kind: "command" as const, argv });
    const ora = (id: string) => ({ kind: "oracle" as const, id });
    expect(m.evaluateStageEntry(stage({ entry: [], depends_on: [] }), mk())).toBe("met");
    const dep = stage({ depends_on: ["S02"] });
    expect(m.evaluateStageEntry(dep, mk({ parentIssueState: () => "CLOSED" }))).toBe("met");
    expect(m.evaluateStageEntry(dep, mk({ parentIssueState: () => "OPEN" }))).toBe("unmet");
    expect(m.evaluateStageEntry(dep, mk({ parentIssueState: () => "unknown" }))).toBe("unknown");
    const withCmd = stage({ entry: [cmd("ut-tdd", "status")] });
    expect(m.evaluateStageEntry(withCmd, mk({ runCommand: () => ({ exit: 0 }) }))).toBe("met");
    expect(m.evaluateStageEntry(withCmd, mk({ runCommand: () => ({ exit: 1 }) }))).toBe("unmet");
    expect(m.evaluateStageEntry(withCmd, mk({ runCommand: () => "timeout" }))).toBe("unknown");
    expect(m.evaluateStageEntry(withCmd, mk({ runCommand: () => "error" }))).toBe("unknown");
    const withOracle = stage({ entry: [ora("UTV4-AC-097")] });
    for (const [verdict, expected] of [
      ["pass", "met"],
      ["fail", "unmet"],
      ["none", "unmet"],
      ["unknown", "unknown"],
    ] as const) {
      expect(m.evaluateStageEntry(withOracle, mk({ oracleVerdict: () => verdict }))).toBe(expected);
    }
    const results = ["error", { exit: 1 }, { exit: 0 }] as const;
    let i = 0;
    const mixed = stage({ entry: [cmd("a"), cmd("b"), cmd("c")] });
    expect(m.evaluateStageEntry(mixed, mk({ runCommand: () => results[i++] as never }))).toBe(
      "unmet",
    );
    calls.length = 0;
    expect(m.evaluateStageEntry(withCmd, mk())).toBe("met");
    expect(calls).toEqual([{ argv: ["ut-tdd", "status"], timeoutMs: expect.any(Number) }]);
    expect(calls[0]?.timeoutMs).toBeLessThanOrEqual(10_000);
    const slow = stage({ entry: [cmd("a"), cmd("b"), cmd("c"), cmd("d")] });
    calls.length = 0;
    expect(m.evaluateStageEntry(slow, mk({ runCommand: () => "timeout" }))).toBe("unknown");
    const budget = calls.reduce((sum, c) => sum + c.timeoutMs, 0);
    expect(calls.every((c) => c.timeoutMs <= 10_000)).toBe(true);
    expect(budget).toBeLessThanOrEqual(30_000);
    const seen: number[] = [];
    const verdicts: string[] = [];
    const roadmap = defaultRoadmap();
    const chain = roadmap.stages.map((st) =>
      st.id === "S01"
        ? { ...st, depends_on: ["S02"] }
        : st.id === "S02"
          ? { ...st, depends_on: ["S03"] }
          : st,
    );
    const top = chain[0] as Stage;
    expect(
      m.evaluateStageEntry(
        top,
        mk({
          stageById: (id) => chain.find((st) => st.id === id),
          parentIssueState: (n) => {
            seen.push(n);
            return n === 920 ? "OPEN" : "CLOSED";
          },
          oracleVerdict: (id) => {
            verdicts.push(id);
            return "pass";
          },
        }),
      ),
    ).toBe("met");
    expect(seen).toEqual([910]);
    expect(verdicts).toEqual([]);
  });
});

function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(join(headSnapshotRoot(), path), "utf8");
  } catch {
    return undefined;
  }
}

describe("issue #2111 Red: roadmap next 黒箱 (実 CLI、fake の gh は常に失敗し呼び出しを記録する)", () => {
  function withProject(
    files: Record<string, string>,
    body: (ctx: { dir: string; ghLog: string }) => void,
  ): void {
    const ctx = makeProject();
    try {
      for (const [path, text] of Object.entries(files)) writeProjectFile(ctx.dir, path, text);
      body(ctx);
    } finally {
      removeTestTree(ctx.dir);
    }
  }

  const cliRoadmap = () => commandOnly(defaultRoadmap());

  it.fails("CANDIDATE-U-RMNEXT-005 (AC-098 e): GitHub unreachable without a usable cache is unavailable (not an empty result), exit 0", () => {
    const base = roadmapJson(cliRoadmap());
    for (const cache of [undefined, "not json"]) {
      const files: Record<string, string> = { [ROADMAP_PATH]: base };
      if (cache !== undefined) files[SNAPSHOT_PATH] = cache;
      withProject(files, ({ dir, ghLog }) => {
        const out = runCli(dir, ghLog, ["--lane", "claude"]);
        expect(lines(out.stdout)).toEqual([UNAVAILABLE_LINE]);
        expect(out.stdout).not.toContain(NONE_LINE);
        expect(out.status).toBe(0);
        expect(out.ghCalls.length).toBeGreaterThan(0);
      });
    }
    // (9) roadmap unreadable: invalid, exit 3, no fetch attempted
    withProject({ [SNAPSHOT_PATH]: "not json" }, ({ dir, ghLog }) => {
      const out = runCli(dir, ghLog, ["--lane", "claude"]);
      expect(lines(out.stdout)).toEqual([INVALID_LINE]);
      expect(out.status).toBe(3);
      expect(out.ghCalls).toEqual([]);
    });
  });

  it.fails("CANDIDATE-U-RMNEXT-016: a bad --lane is a usage error (exit 2) before any fetch", () => {
    const bad = [
      ["--lane", "Claude"],
      ["--lane", "ghost"],
      [],
      ["--lane", "claude", "--lane", "codex"],
    ];
    withProject({}, ({ dir, ghLog }) => {
      for (const args of bad) {
        const out = runCli(dir, ghLog, args);
        expect(out.status, args.join(" ")).toBe(2);
        expect(out.stdout, args.join(" ")).toBe("");
        expect(out.stderr).toContain("--lane");
        for (const lane of ["control", "claude", "codex"]) expect(out.stderr).toContain(lane);
        expect(out.stderr).not.toMatch(/unknown command/i);
        expect(out.ghCalls, args.join(" ")).toEqual([]);
      }
      // a valid lane proceeds to loading the roadmap (absent here): invalid, still no fetch
      const ok = runCli(dir, ghLog, ["--lane", "control"]);
      expect(lines(ok.stdout)).toEqual([INVALID_LINE]);
      expect(ok.status).toBe(3);
      expect(ok.ghCalls).toEqual([]);
    });
  });

  it.fails("CANDIDATE-U-RMNEXT-030: a defective roadmap is roadmap-invalid (exit 3) without fetching or using the cache", () => {
    const dupParent = cliRoadmap();
    if (dupParent.stages[1]) dupParent.stages[1].parent_issue = 900;
    const cycle = cliRoadmap();
    if (cycle.stages[0] && cycle.stages[1]) {
      cycle.stages[0].depends_on = ["S02"];
      cycle.stages[1].depends_on = ["S01"];
    }
    const unknownKey = `${JSON.stringify({ ...cliRoadmap(), extra: 1 })}\n`;
    const variants: Array<[string, string | undefined]> = [
      ["missing file", undefined],
      ["violations (unknown key)", unknownKey],
      ["RM-PARENT-DUP", roadmapJson(dupParent)],
      ["RM-CYCLE", roadmapJson(cycle)],
    ];
    for (const [name, text] of variants) {
      const files: Record<string, string> = { [SNAPSHOT_PATH]: "not json" };
      if (text !== undefined) files[ROADMAP_PATH] = text;
      withProject(files, ({ dir, ghLog }) => {
        const out = runCli(dir, ghLog, ["--lane", "claude"]);
        expect(lines(out.stdout), name).toEqual([INVALID_LINE]);
        expect(out.status, name).toBe(3);
        expect(out.ghCalls, name).toEqual([]);
      });
    }
  });
});

describe("issue #2111 Red: 取得の層・実ポート・session 配線 (入口名は Green で決まる)", () => {
  async function pendingAdapter(): Promise<never> {
    const inputs = await loadIfPresent<Record<string, unknown>>(INPUTS_PATH, loadInputs);
    expect(Object.keys(inputs).length).toBeGreaterThan(0);
    throw new Error(
      "取得の層の入口名と fake gh の注入方法を L6 が定めていない。Green で入口が決まったらこの body を具体化する",
    );
  }

  it.fails("CANDIDATE-U-RMNEXT-005 (cache replay): a cached input is re-selected with the current lane, marked stale, exit 0", async () => {
    // L7 005 の (1)(2)(4)(5)(6)(8): 有効な cache の形 (schema_version と保存構造) は L6 §8 が定めていないため、
    // cache は実装の保存経路が作ったものを使う必要がある。Green で入口が決まったら具体化する。
    await pendingAdapter();
  });

  it.fails("CANDIDATE-U-RMNEXT-024: snapshot is written atomically from the input, blockedBy paging, 10 second budget", async () => {
    await pendingAdapter();
  });
  it.fails("CANDIDATE-U-RMNEXT-026: session start continues when roadmap next exits 1 / 2 or exceeds 10 seconds", async () => {
    await pendingAdapter();
  });
  it.fails("CANDIDATE-U-RMNEXT-027: real FR-005 / FR-081 ports feed startStatus and members", async () => {
    await pendingAdapter();
  });
  it.fails("CANDIDATE-U-RMNEXT-028: the real formatStallLines output reaches stderr unmodified", async () => {
    await pendingAdapter();
  });
  it.fails("CANDIDATE-U-RMNEXT-031: orphans come from all open issues; members come from deriveStageMembers", async () => {
    await pendingAdapter();
  });
});
