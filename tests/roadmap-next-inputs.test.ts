/**
 * issue #2125 Green: roadmap next の取得の層 (`src/roadmap/next-inputs.ts`、L6 `roadmap-next.md` §8)。
 *
 * L7 `L7-roadmap-next-test-design.md` の 005 (cache の再生)、024、028、029 (実 command)、031 を、
 * L6 §8.1 の snapshot の形と §8.2 の入口 (`loadRoadmapNext` / `createRoadmapNextPorts`、fake の gh は
 * `options.graphql`) で判定する。snapshot の期待は実装の定数から組み立てず literal で書く。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { detectStalls, formatStallLines } from "../src/handover/stall-detection.ts";
import type { StallLoadPorts } from "../src/handover/stall-load.ts";
import { evaluateStageEntry, renderRoadmapNext } from "../src/roadmap/next.ts";
import {
  createEntryCommandRunner,
  createRoadmapNextPorts,
  type GraphqlRunner,
  loadRoadmapNext,
} from "../src/roadmap/next-inputs.ts";
import { deriveStageMembers } from "../src/roadmap/remote.ts";
import type { Roadmap as SchemaRoadmap } from "../src/roadmap/schema.ts";
import {
  cleanupFakeGh,
  commandOnly,
  defaultRoadmap,
  type IssueSpec,
  makeInput,
  makeProject,
  NONE_LINE,
  pr,
  ROADMAP_PATH,
  type RoadmapNextInput,
  roadmapJson,
  runCli,
  SNAPSHOT_PATH,
  UNAVAILABLE_LINE,
  writeProjectFile,
} from "./support/roadmap-next-red-fixture.ts";
import { lines, spec } from "./support/roadmap-next-red-harness.ts";
import { NOW as STALL_NOW } from "./support/stall-detection-fixture.ts";
import { allKinds } from "./support/stall-detection-scenarios.ts";
import { removeTestTree } from "./support/temp-tree.ts";

afterAll(() => cleanupFakeGh());

const FETCHED_AT = "2026-11-30T23:00:00Z";
const SELECTED_102 =
  "next: #102 lane=claude stage=S01 priority=P0 created=2026-11-20T00:00:00Z candidates=2 decided-by=priority runner-up=#101";
const STALE_LINE = `stale: fetchedAt=${FETCHED_AT}`;
const START_UNBOUND = "warning: start-status unbound (FR-005 未接続)";
const cliRoadmap = () => commandOnly(defaultRoadmap());

/** L6 §8.1 の snapshot (literal の形)。input は `lane` と `nowMs` を除いた入力。 */
function snapshotText(
  input: RoadmapNextInput,
  over: { schema_version?: string; fetchedAt?: string; stalls?: string[] | null } = {},
): string {
  const { lane: _lane, nowMs: _nowMs, ...rest } = input;
  return `${JSON.stringify({
    schema_version: over.schema_version ?? "roadmap-snapshot.v1",
    fetchedAt: over.fetchedAt ?? FETCHED_AT,
    input: rest,
    stalls: over.stalls === undefined ? [] : over.stalls,
  })}\n`;
}

const baseSpecs = (): IssueSpec[] => [
  spec(101, { priority: "priority:P2", createdAt: "2026-11-01T00:00:00Z" }),
  spec(102, { priority: "priority:P0", createdAt: "2026-11-20T00:00:00Z" }),
];

function withProject(
  files: Record<string, string>,
  body: (ctx: { dir: string; ghLog: string }) => void,
): void {
  const ctx = makeProject();
  try {
    // catalog (checkRoadmap) は package.json を読む。正本の欠陥と区別するため置く。
    writeProjectFile(ctx.dir, "package.json", "{}\n");
    for (const [path, text] of Object.entries(files)) writeProjectFile(ctx.dir, path, text);
    body(ctx);
  } finally {
    removeTestTree(ctx.dir);
  }
}

// ---- fake の GraphQL (repo の状態を持ち、呼び出しを記録する) ----

interface FakeIssue {
  number: number;
  state?: "OPEN" | "CLOSED";
  createdAt?: string;
  labels?: string[];
  parent?: number | null;
  subIssueTotal?: number;
  blockedBy?: { number: number; state: "OPEN" | "CLOSED" }[];
  blockedByMore?: boolean;
}
interface FakeRepo {
  issues: FakeIssue[];
  prs?: {
    number: number;
    body: string;
    isDraft?: boolean;
    labels?: string[];
    closing?: number[];
  }[];
  /** open の Issue の 1 ページの件数 (ページングの検査)。 */
  pageSize?: number;
  /** n 回目の呼び出し (1 始まり) で throw する。 */
  failAt?: number;
}

function issueNode(i: FakeIssue) {
  return {
    number: i.number,
    state: i.state ?? "OPEN",
    createdAt: i.createdAt ?? "2026-11-15T00:00:00Z",
    labels: { pageInfo: { hasNextPage: false }, nodes: (i.labels ?? []).map((name) => ({ name })) },
    parent: i.parent === undefined || i.parent === null ? null : { number: i.parent },
    subIssuesSummary: { total: i.subIssueTotal ?? 0 },
    blockedBy: {
      pageInfo: { hasNextPage: i.blockedByMore === true },
      nodes: i.blockedBy ?? [],
    },
  };
}

function fakeGraphql(repo: FakeRepo, calls: { query: string; timeoutMs: number }[]): GraphqlRunner {
  return (query, variables, timeoutMs) => {
    calls.push({ query, timeoutMs });
    if (repo.failAt !== undefined && calls.length === repo.failAt) throw new Error("fake gh fails");
    if (query.includes("issues(states:OPEN")) {
      const open = repo.issues.filter((i) => (i.state ?? "OPEN") === "OPEN");
      const size = repo.pageSize ?? 100;
      const start = variables.cursor === undefined ? 0 : Number(variables.cursor);
      const page = open.slice(start, start + size);
      const next = start + size < open.length;
      return {
        data: {
          repository: {
            issues: {
              pageInfo: { hasNextPage: next, endCursor: next ? String(start + size) : null },
              nodes: page.map(issueNode),
            },
          },
        },
      };
    }
    if (query.includes("pullRequests(states:OPEN")) {
      return {
        data: {
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: (repo.prs ?? []).map((p) => ({
                number: p.number,
                isDraft: p.isDraft ?? false,
                body: p.body,
                labels: {
                  pageInfo: { hasNextPage: false },
                  nodes: (p.labels ?? []).map((name) => ({ name })),
                },
                closingIssuesReferences: {
                  pageInfo: { hasNextPage: false },
                  nodes: (p.closing ?? []).map((number) => ({ number })),
                },
              })),
            },
          },
        },
      };
    }
    const repository: Record<string, unknown> = {};
    for (const m of query.matchAll(/i(\d+): issue\(number:(\d+)\)/g)) {
      const found = repo.issues.find((i) => i.number === Number(m[2]));
      repository[`i${m[1]}`] = found === undefined ? null : issueNode(found);
    }
    return { data: { repository } };
  };
}

const STAGE_PARENTS: FakeIssue[] = [
  { number: 900, subIssueTotal: 1, labels: ["lane:claude"] },
  { number: 910, subIssueTotal: 0, labels: ["lane:claude"] },
  { number: 920, subIssueTotal: 0, labels: ["lane:codex"] },
  { number: 930, subIssueTotal: 0, labels: ["lane:claude"] },
];

const freeAll = (issues: { number: number }[]) =>
  Object.fromEntries(issues.map((i) => [i.number, "free" as const]));
const noStalls: StallLoadPorts = {
  fetchGithub: () => ({ prs: [], issues: [] }),
  readReviewRecords: () => ({ reviewRequests: [], reviewReceipts: [] }),
  readCache: () => undefined,
  writeCache: () => undefined,
};
const NOW = Date.parse("2026-12-01T00:00:00.000Z");

function ports(
  dir: string,
  repo: FakeRepo,
  calls: { query: string; timeoutMs: number }[],
  extra: Parameters<typeof createRoadmapNextPorts>[2] = {},
) {
  return createRoadmapNextPorts(dir, cliRoadmap() as unknown as SchemaRoadmap, {
    graphql: fakeGraphql(repo, calls),
    clock: () => NOW,
    startCheck: freeAll,
    runCommand: () => ({ exit: 1 }),
    stallPorts: noStalls,
    ...extra,
  });
}

describe("issue #2125 Green: roadmap next 黒箱 (実 CLI、fake の gh は常に失敗する)", () => {
  it("CANDIDATE-U-RMNEXT-005 (AC-098 e、cache の再生): a valid snapshot is re-selected with the current lane, stale, exit 0", () => {
    const base = roadmapJson(cliRoadmap());
    const cached = makeInput(baseSpecs(), { roadmap: cliRoadmap() });
    // (1) cache あり、取得は失敗 → cache の入力で #102、stale の行、exit 0
    withProject({ [ROADMAP_PATH]: base, [SNAPSHOT_PATH]: snapshotText(cached) }, (ctx) => {
      const out = runCli(ctx.dir, ctx.ghLog, ["--lane", "claude"]);
      expect(lines(out.stdout)).toEqual([SELECTED_102, STALE_LINE]);
      expect(out.status).toBe(0);
      expect(out.ghCalls.length).toBeGreaterThan(0);
      expect(out.stderr).toContain(START_UNBOUND);
    });
    // (5) 期間の後の予定外の PR があっても stale なので警告だけ、exit 0
    const unplanned = makeInput(baseSpecs(), {
      roadmap: cliRoadmap(),
      prs: [pr({ number: 301, body: "Refs #999" })],
      unplannedPrFailAfter: "2026-11-01T00:00:00Z",
    });
    withProject({ [ROADMAP_PATH]: base, [SNAPSHOT_PATH]: snapshotText(unplanned) }, (ctx) => {
      const out = runCli(ctx.dir, ctx.ghLog, ["--lane", "claude"]);
      expect(lines(out.stdout)).toEqual([SELECTED_102, STALE_LINE]);
      expect(out.stderr).toContain("warning: unplanned-pr #301");
      expect(out.stderr).not.toContain("fail: unplanned-pr");
      expect(out.status).toBe(0);
    });
    // (6) 現行の正本で S01 の parent_issue が 905 に変わっても、cache 内の roadmap と members で #102
    const moved = cliRoadmap();
    if (moved.stages[0]) moved.stages[0].parent_issue = 905;
    withProject(
      { [ROADMAP_PATH]: roadmapJson(moved), [SNAPSHOT_PATH]: snapshotText(cached) },
      (ctx) => {
        const out = runCli(ctx.dir, ctx.ghLog, ["--lane", "claude"]);
        expect(lines(out.stdout)).toEqual([SELECTED_102, STALE_LINE]);
        expect(out.status).toBe(0);
      },
    );
    // (7) schema_version の不一致は cache なし → unavailable、exit 0
    withProject(
      {
        [ROADMAP_PATH]: base,
        [SNAPSHOT_PATH]: snapshotText(cached, { schema_version: "roadmap-snapshot.v0" }),
      },
      (ctx) => {
        const out = runCli(ctx.dir, ctx.ghLog, ["--lane", "claude"]);
        expect(lines(out.stdout)).toEqual([UNAVAILABLE_LINE]);
        expect(out.stdout).not.toContain(NONE_LINE);
        expect(out.status).toBe(0);
      },
    );
    // (8) 1 つの cache を lane = codex で再生 → S03 の #211 (claude の候補を出さない)
    const withCodex = makeInput(
      [...baseSpecs(), spec(211, { stage: "S03", priority: "priority:P0" })],
      {
        roadmap: cliRoadmap(),
      },
    );
    withProject({ [ROADMAP_PATH]: base, [SNAPSHOT_PATH]: snapshotText(withCodex) }, (ctx) => {
      const out = runCli(ctx.dir, ctx.ghLog, ["--lane", "codex"]);
      expect(lines(out.stdout)[0]).toMatch(/^next: #211 lane=codex stage=S03 priority=P0 /);
      expect(lines(out.stdout)[1]).toBe(STALE_LINE);
      expect(out.status).toBe(0);
    });
    // 実 CLI を 5 回起動する (1 回あたり数秒)。既定の 30 秒では足りない。
  }, 180_000);
});

describe("issue #2125 Green: 取得の層 (fake の GraphQL を options.graphql で注入)", () => {
  it("CANDIDATE-U-RMNEXT-005 (2)(4): a timeout or a failure mid-paging uses the cache, not the partial result", async () => {
    const cached = makeInput(baseSpecs(), { roadmap: cliRoadmap() });
    const repo: FakeRepo = {
      issues: [
        ...STAGE_PARENTS,
        { number: 150, parent: 900, labels: ["lane:claude", "priority:P0"] },
      ],
      pageSize: 2,
      failAt: 2,
    };
    const ctx = makeProject();
    try {
      writeProjectFile(ctx.dir, SNAPSHOT_PATH, snapshotText(cached));
      // (4) 2 ページ目で失敗: 1 ページ目の結果を使わず、cache の #102
      const r4 = await loadRoadmapNext(ports(ctx.dir, repo, []), { lane: "claude", nowMs: NOW });
      expect(r4.selected?.number).toBe(102);
      expect(r4.source).toEqual({ fetchedAt: FETCHED_AT, stale: true });
      // (2) 10 秒の予算を使い切る (呼び出しごとに 6 秒進む時計)
      let t = NOW;
      const calls: { query: string; timeoutMs: number }[] = [];
      const slow = ports(ctx.dir, { issues: repo.issues, pageSize: 2 }, calls, {
        clock: () => {
          const now = t;
          t += 6_000;
          return now;
        },
      });
      const r2 = await loadRoadmapNext(slow, { lane: "claude", nowMs: NOW });
      expect(r2.selected?.number).toBe(102);
      expect(r2.source.stale).toBe(true);
      for (const call of calls) expect(call.timeoutMs).toBeLessThanOrEqual(10_000);
      // cache が無ければ unavailable (空の結果にしない)
      removeTestTree(join(ctx.dir, ".ut-tdd"));
      const r3 = await loadRoadmapNext(ports(ctx.dir, repo, []), { lane: "claude", nowMs: NOW });
      expect(r3.outcome).toBe("unavailable");
      expect(lines(renderRoadmapNext(r3, "text").stdout)).toEqual([UNAVAILABLE_LINE]);
      // 未来の fetchedAt の cache は無いものとして扱う
      writeProjectFile(
        ctx.dir,
        SNAPSHOT_PATH,
        snapshotText(cached, { fetchedAt: "2026-12-02T00:00:00Z" }),
      );
      const future = await loadRoadmapNext(ports(ctx.dir, repo, []), {
        lane: "claude",
        nowMs: NOW,
      });
      expect(future.outcome).toBe("unavailable");
    } finally {
      removeTestTree(ctx.dir);
    }
  });

  it("CANDIDATE-U-RMNEXT-024: snapshot is written atomically from the input, blockedBy paging, 10 second budget", async () => {
    const repo: FakeRepo = {
      issues: [
        ...STAGE_PARENTS,
        {
          number: 160,
          parent: 900,
          labels: ["lane:claude", "priority:P0"],
          createdAt: "2026-11-01T00:00:00Z",
          blockedBy: Array.from({ length: 50 }, (_, k) => ({
            number: 1000 + k,
            state: "CLOSED" as const,
          })),
          blockedByMore: true,
        },
        {
          number: 162,
          parent: 900,
          labels: ["lane:claude", "priority:P2"],
          createdAt: "2026-11-10T00:00:00Z",
        },
      ],
    };
    const ctx = makeProject();
    try {
      writeProjectFile(ctx.dir, SNAPSHOT_PATH, "old content that must be replaced whole\n");
      const result = await loadRoadmapNext(ports(ctx.dir, repo, []), {
        lane: "claude",
        nowMs: NOW,
      });
      // (2) 51 件目以降が未取得の依存は未解消
      expect(result.selected?.number).toBe(162);
      expect(result.excluded).toContainEqual({ number: 160, reason: "dependency-unresolved" });
      expect(result.source).toEqual({ fetchedAt: "2026-12-01T00:00:00.000Z", stale: false });
      // (1) 保存は入力 (出力ではない) と fetchedAt。書きかけの一時 file を残さない
      const stateDir = join(ctx.dir, ".ut-tdd", "state");
      expect(readdirSync(stateDir)).toEqual(["roadmap-snapshot.json"]);
      const saved = JSON.parse(readFileSync(join(stateDir, "roadmap-snapshot.json"), "utf8"));
      expect(Object.keys(saved)).toEqual(["schema_version", "fetchedAt", "input", "stalls"]);
      expect(saved.schema_version).toBe("roadmap-snapshot.v1");
      expect(saved.fetchedAt).toBe("2026-12-01T00:00:00.000Z");
      expect(Object.keys(saved.input)).toEqual([
        "issues",
        "roadmap",
        "members",
        "entryStatus",
        "startStatus",
        "prs",
        "unplannedPrFailAfter",
        "exemptLabels",
      ]);
      expect(saved).not.toHaveProperty("candidates");
      expect(saved.input).not.toHaveProperty("lane");
      expect(saved.input).not.toHaveProperty("nowMs");
      const i160 = saved.input.issues.find((i: { number: number }) => i.number === 160);
      expect(i160.blockedByComplete).toBe(false);
      // 保存した snapshot だけで、同じ選定が再生される
      const replay = await loadRoadmapNext(ports(ctx.dir, { issues: [], failAt: 1 }, []), {
        lane: "claude",
        nowMs: NOW,
      });
      expect(replay.selected?.number).toBe(162);
      expect(replay.source).toEqual({ fetchedAt: "2026-12-01T00:00:00.000Z", stale: true });
      // (3) 10 秒を超えたら失敗 (cache の経路)。各呼び出しの timeout は残りの予算
      let t = NOW;
      const calls: { query: string; timeoutMs: number }[] = [];
      const slow = await loadRoadmapNext(
        ports(ctx.dir, repo, calls, {
          clock: () => {
            const now = t;
            t += 4_000;
            return now;
          },
        }),
        { lane: "claude", nowMs: NOW },
      );
      expect(slow.source.stale).toBe(true);
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) expect(call.timeoutMs).toBeLessThanOrEqual(10_000);
      expect(existsSync(join(stateDir, "roadmap-snapshot.json"))).toBe(true);
    } finally {
      removeTestTree(ctx.dir);
    }
  });

  it("CANDIDATE-U-RMNEXT-031: orphans come from all open issues; members come from deriveStageMembers", async () => {
    const repo: FakeRepo = {
      issues: [
        ...STAGE_PARENTS,
        { number: 301, parent: 900, labels: ["lane:claude"] },
        { number: 302, parent: null, labels: ["lane:claude"] },
        { number: 303, parent: 888, labels: ["lane:claude"] },
      ],
    };
    const calls: { query: string; timeoutMs: number }[] = [];
    const derived: unknown[] = [];
    const ctx = makeProject();
    try {
      const result = await loadRoadmapNext(
        ports(ctx.dir, repo, calls, {
          derive: async (roadmap, source) => {
            const out = await deriveStageMembers(roadmap, source);
            derived.push(out);
            return out;
          },
        }),
        { lane: "claude", nowMs: NOW },
      );
      expect(derived).toHaveLength(1);
      const saved = JSON.parse(readFileSync(join(ctx.dir, SNAPSHOT_PATH), "utf8"));
      const s01 = (derived[0] as { stages: { id: string; members: number[] }[] }).stages.find(
        (s) => s.id === "S01",
      );
      expect(s01?.members).toEqual([301]);
      expect(saved.input.members.S01).toEqual([301]);
      expect(result.orphans).toEqual([
        { number: 302, reason: "orphan:no-parent" },
        { number: 303, reason: "orphan:stage-unresolved" },
      ]);
      expect(result.selected?.number).toBe(301);
      // sub-issue を取得の層で独自にたどらない
      for (const call of calls) expect(call.query).not.toMatch(/subIssues\s*\(/);
    } finally {
      removeTestTree(ctx.dir);
    }
  });

  it("CANDIDATE-U-RMNEXT-028: the real formatStallLines output reaches stderr unmodified", async () => {
    const { prs, issues, reviewRequests, reviewReceipts } = allKinds();
    const stallPorts: StallLoadPorts = {
      fetchGithub: () => ({ prs, issues }),
      readReviewRecords: () => ({ reviewRequests, reviewReceipts }),
      readCache: () => undefined,
      writeCache: () => undefined,
    };
    const expected = formatStallLines(
      detectStalls({ prs, issues, reviewRequests, reviewReceipts }, STALL_NOW),
    );
    expect(expected.length).toBeGreaterThan(0);
    const ctx = makeProject();
    try {
      const result = await loadRoadmapNext(
        ports(
          ctx.dir,
          { issues: [...STAGE_PARENTS, { number: 301, parent: 900, labels: ["lane:claude"] }] },
          [],
          {
            clock: () => STALL_NOW,
            stallPorts,
          },
        ),
        { lane: "claude", nowMs: STALL_NOW },
      );
      expect(result.stalls).toEqual(expected);
      const stderr = renderRoadmapNext(result, "text").stderr;
      expect(stderr.slice(stderr.length - expected.length)).toEqual(expected);
      // 滞留を取得できないときは null (unavailable の 1 行)
      const failing = await loadRoadmapNext(
        ports(ctx.dir, { issues: STAGE_PARENTS }, [], {
          clock: () => STALL_NOW,
          stallPorts: {
            ...stallPorts,
            fetchGithub: () => {
              throw new Error("down");
            },
          },
        }),
        { lane: "claude", nowMs: STALL_NOW },
      );
      expect(failing.stalls).toBeNull();
      expect(renderRoadmapNext(failing, "text").stderr).toContain(
        "stalls: unavailable (GitHub を読めない)",
      );
    } finally {
      removeTestTree(ctx.dir);
    }
  });

  it("CANDIDATE-U-RMNEXT-029 (実 command): entry commands run without a shell and map to met / unmet / unknown", () => {
    const ctx = makeProject();
    try {
      const run = createEntryCommandRunner(ctx.dir);
      const node = process.execPath;
      expect(run([node, "-e", "process.exit(0)"], 10_000)).toEqual({ exit: 0 });
      expect(run([node, "-e", "process.exit(3)"], 10_000)).toEqual({ exit: 3 });
      expect(run([node, "-e", "setTimeout(() => {}, 20000)"], 300)).toBe("timeout");
      expect(run(["ut-tdd-no-such-binary-2125"], 10_000)).toBe("error");
      // shell を通さない: shell の構文は引数のまま渡る
      expect(
        run(
          [node, "-e", "process.exit(process.argv[1] === '$(exit 7)' ? 0 : 1)", "$(exit 7)"],
          10_000,
        ),
      ).toEqual({ exit: 0 });
      const stage = (argv: string[]) => ({
        id: "S02",
        title: "s",
        parent_issue: 910,
        lane: "claude" as const,
        depends_on: [],
        entry: [{ kind: "command" as const, argv }],
        exit: [],
      });
      const deps = {
        runCommand: run,
        oracleVerdict: () => "unknown" as const,
        parentIssueState: () => "unknown" as const,
        stageById: () => undefined,
        nowMs: () => Date.now(),
      };
      expect(evaluateStageEntry(stage([node, "-e", "process.exit(0)"]), deps)).toBe("met");
      expect(evaluateStageEntry(stage([node, "-e", "process.exit(1)"]), deps)).toBe("unmet");
      expect(evaluateStageEntry(stage(["ut-tdd-no-such-binary-2125"]), deps)).toBe("unknown");
    } finally {
      removeTestTree(ctx.dir);
    }
  });
});
