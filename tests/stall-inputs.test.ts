/**
 * Issue #2108: GitHub 応答の変換と取得 (UTV4-FR-083、L6 §8.2)。
 * `CANDIDATE-U-STALL-022` (toGithubSnapshot と fetchGithubSnapshot) と、`CANDIDATE-U-STALL-018` の
 * ファイルに載る port (キャッシュ、repo の記録)。`gh` は呼ばない (GraphqlRunner のフェイクを使う)。
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createStallPorts,
  fetchGithubSnapshot,
  type GraphqlRunner,
  toGithubSnapshot,
} from "../src/handover/stall-inputs.ts";
import { ago } from "./support/stall-detection-fixture.ts";

type Json = Record<string, unknown>;

const SLUG = { owner: "unison", name: "harness" };
const nodes = (items: unknown[]) => ({ nodes: items });

interface CheckSpec {
  type?: "CheckRun" | "StatusContext";
  required?: boolean;
  success?: boolean;
  at?: string | null;
}

function check(spec: CheckSpec): Json {
  const type = spec.type ?? "CheckRun";
  const ok = spec.success ?? true;
  return type === "CheckRun"
    ? {
        __typename: type,
        isRequired: spec.required ?? true,
        conclusion: ok ? "SUCCESS" : "FAILURE",
        completedAt: spec.at === undefined ? ago(30) : spec.at,
      }
    : {
        __typename: type,
        isRequired: spec.required ?? true,
        state: ok ? "SUCCESS" : "FAILURE",
        createdAt: spec.at === undefined ? ago(30) : spec.at,
      };
}

interface PrNodeSpec {
  number?: number;
  state?: string;
  headRefOid?: string;
  commitOid?: string;
  ready?: string[];
  forcePushed?: string[];
  suites?: string[];
  checks?: Json[];
  comments?: Json[];
}

function prNode(spec: PrNodeSpec = {}): Json {
  const timeline = [
    ...(spec.forcePushed ?? []).map((createdAt) => ({
      __typename: "HeadRefForcePushedEvent",
      createdAt,
    })),
    ...(spec.ready ?? []).map((createdAt) => ({ __typename: "ReadyForReviewEvent", createdAt })),
  ];
  return {
    number: spec.number ?? 301,
    state: spec.state ?? "OPEN",
    isDraft: false,
    createdAt: ago(60 * 48),
    mergeable: "MERGEABLE",
    headRefOid: spec.headRefOid ?? "H1",
    labels: nodes([{ name: "lane:codex" }, { name: "docs" }]),
    comments: nodes(spec.comments ?? []),
    timelineItems: nodes(timeline),
    commits: nodes([
      {
        commit: {
          oid: spec.commitOid ?? spec.headRefOid ?? "H1",
          checkSuites: nodes((spec.suites ?? []).map((createdAt) => ({ createdAt }))),
          statusCheckRollup: { contexts: nodes(spec.checks ?? []) },
        },
      },
    ]),
  };
}

const convert = (pullRequests: Json[], issues: Json[] = []) =>
  toGithubSnapshot({ pullRequests, issues });

describe("Issue #2108: toGithubSnapshot (FR-083, L6 §8.2)", () => {
  it("CANDIDATE-U-STALL-022: readyAt is the latest ready event, else createdAt", () => {
    const [withEvents, without] = convert([
      prNode({ ready: [ago(100), ago(50)] }),
      prNode({ number: 302 }),
    ]).prs;
    expect(withEvents?.readyAt).toBe(ago(50));
    expect(without?.readyAt).toBe(without?.createdAt);
  });

  it("CANDIDATE-U-STALL-022: headChangedAt is the later of the force push and the check suite", () => {
    const changed = (spec: PrNodeSpec) => convert([prNode(spec)]).prs[0]?.headChangedAt;
    expect(changed({ forcePushed: [ago(30)], suites: [ago(10), ago(5)] })).toBe(ago(10));
    expect(changed({ forcePushed: [ago(40), ago(10)], suites: [ago(30)] })).toBe(ago(10));
    expect(changed({})).toBeNull();
    expect(changed({ suites: [ago(20)] })).toBe(ago(20));
    expect(changed({ forcePushed: [ago(20)] })).toBe(ago(20));
  });

  it("CANDIDATE-U-STALL-022: requiredChecks looks at required checks only", () => {
    const required = (checks: Json[], extra: PrNodeSpec = {}) =>
      convert([prNode({ checks, ...extra })]).prs[0]?.requiredChecks;
    expect(
      required([
        check({ at: ago(40) }),
        check({ type: "StatusContext", at: ago(30) }),
        check({ required: false, success: false, at: ago(5) }),
      ]),
    ).toEqual({ headSha: "H1", allSuccess: true, completedAt: ago(30) });
    expect(required([check({}), check({ success: false })])?.allSuccess).toBe(false);
    expect(required([check({ required: false })])).toEqual({
      headSha: "H1",
      allSuccess: false,
      completedAt: null,
    });
    expect(required([])?.allSuccess).toBe(false);
    expect(required([check({ at: ago(40) }), check({ at: null })])?.completedAt).toBeNull();
    // 現在の head と別の commit の check は、別の headSha として残る (merge-waiting の根拠にならない)。
    const old = convert([prNode({ headRefOid: "H1", commitOid: "H0", checks: [check({})] })])
      .prs[0];
    expect(old?.headSha).toBe("H1");
    expect(old?.requiredChecks.headSha).toBe("H0");
  });

  it("CANDIDATE-U-STALL-022: only the newest 100 comments are kept, with the author login", () => {
    const comments = Array.from({ length: 150 }, (_, index) => ({
      author: { login: `u${index}` },
      createdAt: ago(300 - index),
      body: `c${index}`,
    }));
    const kept = convert([prNode({ comments })]).prs[0]?.comments ?? [];
    expect(kept).toHaveLength(100);
    expect(kept[0]).toEqual({ author: "u50", createdAt: ago(250), body: "c50" });
    expect(kept.at(-1)?.body).toBe("c149");
    const anonymous = convert([
      prNode({ comments: [{ author: null, createdAt: ago(1), body: "x" }] }),
    ]);
    expect(anonymous.prs[0]?.comments[0]?.author).toBe("");
  });

  it("CANDIDATE-U-STALL-022: only OPEN pull requests and issues are kept", () => {
    const snapshot = convert(
      [prNode({ number: 301 }), prNode({ number: 302, state: "MERGED" })],
      [
        { number: 50, state: "OPEN", comments: nodes([]) },
        { number: 51, state: "CLOSED", comments: nodes([]) },
      ],
    );
    expect(snapshot.prs.map((value) => value.number)).toEqual([301]);
    expect(snapshot.issues.map((value) => value.number)).toEqual([50]);
  });
});

interface RunnerOptions {
  pages?: number[][];
  alwaysNext?: boolean;
  failOnCall?: number;
  incomplete?: number;
}

/** PR の番号一覧 (ページ分割)、PR の詳細 (alias)、Issue の一覧を返すフェイク。 */
function fakeRunner(options: RunnerOptions = {}) {
  const calls: Array<{ query: string; variables: Record<string, string> }> = [];
  const pages = options.pages ?? [[301]];
  const run: GraphqlRunner = (query, variables) => {
    calls.push({ query, variables });
    if (options.failOnCall === calls.length) throw new Error("gh: failed");
    if (query.includes("pullRequests(states:OPEN")) {
      const index = variables.cursor === undefined ? 0 : Number(variables.cursor.slice(1));
      const hasNextPage = options.alwaysNext === true || index + 1 < pages.length;
      const numbers = pages[Math.min(index, pages.length - 1)] ?? [];
      return {
        data: {
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage, endCursor: `c${index + 1}` },
              nodes: numbers.map((number) => ({ number })),
            },
          },
        },
      };
    }
    if (query.includes("search(query")) {
      return {
        data: {
          search: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [{ number: 50, state: "OPEN", comments: nodes([]) }],
          },
        },
      };
    }
    const repository: Json = {};
    for (const match of query.matchAll(/p(\d+):pullRequest/g)) {
      const number = Number(match[1]);
      repository[`p${number}`] = number === options.incomplete ? {} : prNode({ number });
    }
    return { data: { repository } };
  };
  return { run, calls };
}

const timing = (clock: () => number = () => 0) => ({ timeoutMs: 10_000, clock });

describe("Issue #2108: fetchGithubSnapshot (FR-083, L6 §8.2)", () => {
  it("CANDIDATE-U-STALL-022: pages are followed to the end and joined", () => {
    const { run, calls } = fakeRunner({ pages: [[1, 2], [3]] });
    const snapshot = fetchGithubSnapshot(run, SLUG, timing());
    expect(snapshot.prs.map((value) => value.number)).toEqual([1, 2, 3]);
    expect(snapshot.issues.map((value) => value.number)).toEqual([50]);
    const listing = calls.filter((call) => call.query.includes("pullRequests(states:OPEN"));
    expect(listing.map((call) => call.variables.cursor)).toEqual([undefined, "c1"]);
    const repositoryCalls = calls.filter((call) => !call.query.includes("search(query"));
    expect(repositoryCalls.every((call) => call.variables.owner === "unison")).toBe(true);
    // Issue は lane-request を含む OPEN のものだけを search で取る (全件のコメントは取らない)。
    const search = calls.filter((call) => call.query.includes("search(query"));
    expect(search.map((call) => call.variables.q)).toEqual([
      'repo:unison/harness is:issue is:open "lane-request"',
    ]);
  });

  it("CANDIDATE-U-STALL-022: more than 5 pages throws instead of returning part of the data", () => {
    const { run } = fakeRunner({ alwaysNext: true });
    expect(() => fetchGithubSnapshot(run, SLUG, timing())).toThrow(/exceeds 5 pages/);
  });

  it("CANDIDATE-U-STALL-022: a failed page, an incomplete PR and an exhausted budget throw", () => {
    expect(() =>
      fetchGithubSnapshot(fakeRunner({ pages: [[1], [2]], failOnCall: 2 }).run, SLUG, timing()),
    ).toThrow(/failed/);
    expect(() =>
      fetchGithubSnapshot(fakeRunner({ pages: [[1, 2]], incomplete: 2 }).run, SLUG, timing()),
    ).toThrow(/PR #2 is incomplete/);
    let now = 0;
    const clock = () => {
      now += 4_000;
      return now;
    };
    expect(() => fetchGithubSnapshot(fakeRunner().run, SLUG, timing(clock))).toThrow(/timeout/);
  });
});

describe("Issue #2108: stall ports on files (FR-083, L6 §8.1)", () => {
  function root(): string {
    return mkdtempSync(join(tmpdir(), "ut-stall-ports-"));
  }

  it("CANDIDATE-U-STALL-018: the cache round-trips and rejects another repository or schema", () => {
    const dir = root();
    const ports = createStallPorts(dir, { slug: SLUG, run: fakeRunner().run });
    expect(ports.readCache()).toBeUndefined();
    const cache = { fetchedAt: ago(5), github: { prs: [], issues: [] } };
    ports.writeCache(cache);
    expect(ports.readCache()).toEqual(cache);
    const other = createStallPorts(dir, { slug: { owner: "x", name: "y" } });
    expect(other.readCache()).toBeUndefined();
    const path = join(dir, ".ut-tdd", "state", "stall-input-cache.json");
    const stored = JSON.parse(readFileSync(path, "utf8")) as Json;
    writeFileSync(path, JSON.stringify({ ...stored, schemaVersion: 99 }));
    expect(ports.readCache()).toBeUndefined();
    writeFileSync(path, "{not json");
    expect(ports.readCache()).toBeUndefined();
  });

  it("CANDIDATE-U-STALL-018: review records come from the repo files and malformed JSON throws", () => {
    const dir = root();
    const ports = createStallPorts(dir, { slug: SLUG });
    expect(ports.readReviewRecords()).toEqual({ reviewRequests: [], reviewReceipts: [] });
    const requests = join(dir, ".ut-tdd", "review", "requests");
    mkdirSync(requests, { recursive: true });
    writeFileSync(join(requests, "a.json"), JSON.stringify({ memoryId: "m1", pr: 301 }));
    writeFileSync(join(requests, "ignored.txt"), "not json");
    expect(ports.readReviewRecords().reviewRequests).toEqual([{ memoryId: "m1", pr: 301 }]);
    writeFileSync(join(requests, "b.json"), "{broken");
    expect(() => ports.readReviewRecords()).toThrow();
  });

  it("CANDIDATE-U-STALL-018: fetchGithub goes through the injected runner with the given timeout", () => {
    const seen: number[] = [];
    const { run } = fakeRunner();
    const ports = createStallPorts(root(), {
      slug: SLUG,
      run: (query, variables, timeoutMs) => {
        seen.push(timeoutMs);
        return run(query, variables, timeoutMs);
      },
    });
    expect(ports.fetchGithub(10_000).prs.map((value) => value.number)).toEqual([301]);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((value) => value > 0 && value <= 10_000)).toBe(true);
  });
});
