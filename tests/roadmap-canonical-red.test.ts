/**
 * issue #2084 Red: ロードマップの正本 (FR-081 / AC-097)。
 * 契約: docs/design/harness/L6-function-design/roadmap-canonical.md
 * test-design: docs/test-design/harness/L7-roadmap-canonical-test-design.md の
 * CANDIDATE-U-RMAP-001〜016。
 *
 * 実装 (Green) の PR で `it.fails` を `it` に戻す。実装 module が無い間は、各 oracle の最初の
 * assertion (関数が存在すること、または実装が置く file / 配線が在ること) で赤になる。fixture の
 * 健全性は、実装に依存しない通常テストで先に確かめる。
 * 期待値は literal で持ち、実装の定数から組み立てない。
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { loadIfPresent, moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

type Json = Record<string, unknown>;
type Violation = { code: string; stage: string | null; path: string; detail: string };
type Io = { readText: (path: string) => string };
type Catalog = {
  oracleIds: Set<string>;
  cliCommands: Set<string>;
  fileExists: (path: string) => boolean;
  npmScripts: Set<string>;
};
type Ref = {
  kind: "issue" | "pull_request" | "not_found" | "unavailable";
  state?: "open" | "closed";
};
type Resolver = { lookup: (n: number) => Promise<Ref> };
type Source = {
  children: (n: number) => Promise<number[] | { kind: "unavailable" }>;
  state: (n: number) => Promise<"open" | "closed" | { kind: "unavailable" }>;
};
type Load =
  | { kind: "ok"; roadmap: Json }
  | { kind: "violations"; violations: Violation[] }
  | { kind: "unreadable"; reason: string };
type Check = { exitCode: number; violations: Violation[] };
type StatusOut = {
  exitCode: number;
  output: {
    fetchedAt?: string;
    stale: boolean;
    snapshot?: string;
    stages: { id: string; members: number[] | null; open?: number; closed?: number }[];
  };
};
type Parents =
  | { kind: "checked"; violations: Violation[] }
  | { kind: "unavailable"; unresolved: number[] };
// 本 Red が固定する形 (L6 は 4 つの関数の名前と引数・戻り値の概形までを定める)。Green は、変える場合は L6 に反映する。
type Mod = {
  loadRoadmap?: (path: string, io: Io) => Load;
  checkRoadmap?: (roadmap: Json, catalog: Catalog) => Violation[];
  verifyParents?: (roadmap: Json, resolver: Resolver) => Promise<Parents>;
  deriveStageMembers?: (roadmap: Json, source: Source) => Promise<unknown>;
  collectDeclaredCheckIds?: (docs: { path: string; text: string }[]) => Set<string>;
  runRoadmapCheck?: (input: {
    path: string;
    io: Io;
    catalog: Catalog;
    resolver: Resolver;
    offline?: boolean;
    cwd?: string;
  }) => Promise<Check>;
  runRoadmapStatus?: (input: {
    path: string;
    io: Io;
    catalog: Catalog;
    source: Source;
    cachePath: string;
    now: () => Date;
    cwd?: string;
  }) => Promise<StatusOut>;
};

const MODULE_PATH = "src/roadmap/canonical.ts";
const MODULE_SPEC = ["..", "src", "roadmap", "canonical.ts"].join("/");
const loadModule = () => import(/* @vite-ignore */ MODULE_SPEC);
const snapshotRoot = headSnapshotRoot();
const ROADMAP_PATH = "docs/governance/roadmap.json";
const ACCEPTANCE_LEDGER = "docs/governance/candidates/ut-tdd-concept-v4-acceptance.md";
const tempRoots: string[] = [];

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true });
});

async function fn<K extends keyof Mod>(name: K): Promise<NonNullable<Mod[K]>> {
  const m = await loadIfPresent<Mod>(MODULE_PATH, loadModule);
  expect(m[name]).toBeTypeOf("function");
  return m[name] as NonNullable<Mod[K]>;
}

// ---- fixture (L7 §3) ----

const BASE: Json = {
  schema_version: "ut-tdd.roadmap/v1",
  stages: [
    {
      id: "S01",
      title: "基準 1",
      parent_issue: 3101,
      lane: "control",
      depends_on: [],
      entry: [],
      exit: [{ kind: "oracle", id: "UTV4-AC-097" }],
    },
    {
      id: "S02",
      title: "基準 2",
      parent_issue: 3102,
      lane: "claude",
      depends_on: ["S01"],
      entry: [{ kind: "command", argv: ["npm", "run", "typecheck"] }],
      exit: [
        { kind: "oracle", id: "AT-FIXTURE-001" },
        { kind: "command", argv: ["node", "scripts/fixture-check.mjs"] },
      ],
    },
    {
      id: "S03",
      title: "基準 3",
      parent_issue: 2084,
      lane: "codex",
      depends_on: ["S02"],
      entry: [],
      exit: [{ kind: "oracle", id: "UTV4-AC-084" }],
    },
  ],
};

const base = (): Json => structuredClone(BASE);
const stages = (r: Json) => r.stages as Json[];

function with_(edit: (r: Json) => void): Json {
  const r = base();
  edit(r);
  return r;
}

const catalog = (): Catalog => ({
  oracleIds: new Set(["UTV4-AC-097", "UTV4-AC-084", "AT-FIXTURE-001"]),
  cliCommands: new Set(["roadmap", "status"]),
  fileExists: (p) => p === "scripts/fixture-check.mjs" || p === "scripts/fixture-marker.mjs",
  npmScripts: new Set(["typecheck"]),
});

const RESOLVED: Record<number, Ref> = {
  3101: { kind: "issue", state: "closed" },
  3102: { kind: "issue", state: "open" },
  2084: { kind: "issue", state: "open" },
  2069: { kind: "pull_request" },
  9999: { kind: "not_found" },
  7777: { kind: "unavailable" },
};

function resolver(): Resolver & { calls: number[] } {
  const calls: number[] = [];
  return {
    calls,
    lookup: async (n) => {
      calls.push(n);
      return RESOLVED[n] ?? { kind: "not_found" };
    },
  };
}

const TREE: Record<number, number[]> = { 2084: [3001, 3002], 3001: [3003] };
const STATES: Record<number, "open" | "closed"> = { 3001: "open", 3002: "closed", 3003: "open" };
const source = (): Source => ({
  children: async (n) => TREE[n] ?? [],
  state: async (n) => STATES[n] ?? "open",
});
const downSource = (): Source => ({
  children: async () => ({ kind: "unavailable" }),
  state: async () => ({ kind: "unavailable" }),
});

const ioOf = (r: Json | string, path = ROADMAP_PATH): Io => ({
  readText: (p) => {
    if (p !== path) throw new Error(`ENOENT: ${p}`);
    return typeof r === "string" ? r : JSON.stringify(r, null, 2);
  },
});

/** 静的な検査 (load → check)。load が violations なら check には進まない (L6 §4)。 */
async function staticCodes(r: Json): Promise<{ phase: "load" | "check"; codes: string[] }> {
  const loaded = (await fn("loadRoadmap"))(ROADMAP_PATH, ioOf(r));
  if (loaded.kind === "violations")
    return { phase: "load", codes: loaded.violations.map((v) => v.code) };
  expect(loaded.kind).toBe("ok");
  const violations = (await fn("checkRoadmap"))((loaded as { roadmap: Json }).roadmap, catalog());
  return { phase: "check", codes: violations.map((v) => v.code) };
}

async function exitOf(
  r: Json | string,
  extra: { offline?: boolean; io?: Io; res?: Resolver } = {},
): Promise<Check> {
  const run = await fn("runRoadmapCheck");
  return await run({
    path: ROADMAP_PATH,
    io: extra.io ?? ioOf(r),
    catalog: catalog(),
    resolver: extra.res ?? resolver(),
    offline: extra.offline,
  });
}

function tmpRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

function listFiles(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(root, join(dir, entry.name))
      : [join(dir, entry.name).replaceAll("\\", "/")],
  );
}

function snapshotFile(rel: string): string {
  return readFileSync(join(snapshotRoot, rel), "utf8");
}

function walkMd(rel: string): string[] {
  return readdirSync(join(snapshotRoot, rel), { withFileTypes: true }).flatMap((entry) => {
    const sub = `${rel}/${entry.name}`;
    if (entry.isDirectory()) return walkMd(sub);
    return entry.name.endsWith(".md") ? [sub] : [];
  });
}

function declarationDocs(): { path: string; text: string }[] {
  return [...walkMd("docs/test-design"), ACCEPTANCE_LEDGER].map((path) => ({
    path,
    text: snapshotFile(path),
  }));
}

type Workflow = {
  permissions?: Json;
  jobs: Record<
    string,
    { needs?: string[]; permissions?: Json; "continue-on-error"?: unknown; steps: Json[] }
  >;
};
const workflow = (): Workflow =>
  parseYaml(snapshotFile(".github/workflows/harness-check.yml")) as Workflow;
const rmapStep = (job: Workflow["jobs"][string]) =>
  job.steps.find((s) => /roadmap check/.test(String(s.run ?? "")));

const CODE_ORDER = [
  "RM-SHAPE",
  "RM-COND-COMMAND-INVALID",
  "RM-ID-DUP",
  "RM-DEP-UNKNOWN",
  "RM-CYCLE",
  "RM-EXIT-EMPTY",
  "RM-COND-UNKNOWN-ORACLE",
  "RM-PARENT-DUP",
  "RM-PARENT-MISSING",
  "RM-ASSIGN-KEY",
  "RM-ASSIGN-EMBEDDED",
];

const cycle = (r: Json) => {
  stages(r)[0].depends_on = ["S02"];
  stages(r)[1].depends_on = ["S03"];
  stages(r)[2].depends_on = ["S01"];
};
const FIX = "scripts/fixture-check.mjs";
const setTitle = (title: string) => (r: Json) => {
  stages(r)[1].title = title;
};
const setExit = (exit: unknown) => (r: Json) => {
  stages(r)[1].exit = exit;
};
const cmd = (...argv: string[]) => [{ kind: "command", argv }];
const setParent = (idx: number, parent: number) => (r: Json) => {
  stages(r)[idx].parent_issue = parent;
};
const uniq = (codes: string[]) => [...new Set(codes)];

const CASES_002: [string, Json, string][] = [
  ["i", with_(setExit(["テストが通ること"])), "RM-SHAPE"],
  ["ii", with_(setExit([])), "RM-EXIT-EMPTY"],
  [
    "iii",
    with_((r) => {
      delete stages(r)[1].exit;
    }),
    "RM-SHAPE",
  ],
  ["iv", with_(setExit(cmd())), "RM-SHAPE"],
  ["v", with_(setExit([{ kind: "other" }])), "RM-SHAPE"],
  ["vi", with_(setExit(cmd("テストが通ること"))), "RM-COND-COMMAND-INVALID"],
  ["vii", with_(setExit(cmd("tests", "pass"))), "RM-COND-COMMAND-INVALID"],
  ["viii", with_(setExit(cmd("node", "no-such.mjs"))), "RM-COND-COMMAND-INVALID"],
  ["ix", with_(setExit(cmd("npx", "foo"))), "RM-COND-COMMAND-INVALID"],
  ["x", with_(setExit(cmd("npm", "run", "no-such-script"))), "RM-COND-COMMAND-INVALID"],
];

const EMBEDDED_005: [string, Json][] = [
  ["iii", with_(setTitle("S02 (#3001 を含む)"))],
  ["iv", with_(setTitle("https://github.com/o/r/issues/3001"))],
  ["v", with_(setExit(cmd("node", FIX, "#3001")))],
  ["vii", with_(setTitle("工程の対象 Issue は 3001"))],
  ["viii", with_(setExit(cmd("node", FIX, "--issue=3001")))],
  ["ix", with_(setExit(cmd("node", FIX, "--issue", "3001")))],
  ["x", with_(setTitle("S02 3001"))],
  ["xiii", with_(setExit(cmd("node", FIX, "工程の対象 Issue は 3001")))],
];

const KEYED_005: [string, Json][] = [
  [
    "i",
    with_((r) => {
      stages(r)[1].issues = [3001, 3002];
    }),
  ],
  [
    "ii",
    with_((r) => {
      stages(r)[1].children = [3001];
    }),
  ],
  [
    "vi",
    with_((r) => {
      stages(r)[1].note = "x";
    }),
  ],
  [
    "xii",
    with_((r) => {
      stages(r)[1].issues = [3001];
      stages(r)[1].title = "S02 (#3001)";
    }),
  ],
];
const OTHER_VIOLATING: Json[] = [
  with_(cycle),
  with_((r) => {
    stages(r)[1].depends_on = ["S02"];
  }),
  with_(setExit([{ kind: "oracle", id: "UTV4-AC-999" }])),
  with_(setParent(0, 3102)),
  with_((r) => {
    stages(r).push(structuredClone(stages(r)[1]));
  }),
  with_((r) => {
    stages(r)[2].depends_on = ["S99"];
  }),
];
/** 001〜005 と 012 の違反の fixture のうち、リゾルバに依らず静的に違反になるもの全て。 */
const STATIC_VIOLATING: Json[] = [
  ...OTHER_VIOLATING,
  ...CASES_002.map(([, input]) => input),
  ...EMBEDDED_005.map(([, input]) => input),
  ...KEYED_005.map(([, input]) => input),
];

const CACHE_REL = ".ut-tdd/cache/roadmap-status.json";
const TRACKED_RELS = [
  ROADMAP_PATH,
  "README.md",
  "docs/governance/candidates/v4-roadmap/README.md",
  "package.json",
];

/** 実 repo の代表的な tracked file (正本・README・package.json) を持つ隔離 root を作る。 */
function seedTracked(root: string, roadmapText: string): void {
  for (const rel of TRACKED_RELS) {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(
      join(root, rel),
      rel === ROADMAP_PATH
        ? roadmapText
        : `seed ${rel}
`,
    );
  }
}

function contentsOf(root: string): Map<string, string> {
  return new Map(listFiles(root).map((rel) => [rel, readFileSync(join(root, rel), "utf8")]));
}

/** 追加された file は cache だけで、既存の file の内容は 1 byte も変わらない (git status の不変)。 */
function expectOnlyCacheAdded(root: string, before: Map<string, string>): void {
  const after = contentsOf(root);
  for (const [rel, text] of before) expect([rel, after.get(rel)]).toEqual([rel, text]);
  expect(
    [...after.keys()].filter((rel) => !before.has(rel)).every((rel) => rel === CACHE_REL),
  ).toBe(true);
}

describe("Issue #2084 Red: ロードマップの正本 (AC-097)", () => {
  it("precondition: 基準の fixture は L7 §3 の想定どおり", () => {
    const r = base();
    expect(stages(r).map((s) => [s.id, s.parent_issue, s.lane])).toEqual([
      ["S01", 3101, "control"],
      ["S02", 3102, "claude"],
      ["S03", 2084, "codex"],
    ]);
    for (const s of stages(r)) expect((s.exit as unknown[]).length).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toMatch(/#\d|issues\/\d/);
    expect([2069, 9999, 7777].map((n) => RESOLVED[n].kind)).toEqual([
      "pull_request",
      "not_found",
      "unavailable",
    ]);
    expect(catalog().fileExists("scripts/fixture-marker.mjs")).toBe(true);
    expect(catalog().fileExists("no-such.mjs")).toBe(false);
  });

  it("precondition: L7 に oracle 001〜016 が全て宣言されている", () => {
    const l7 = snapshotFile("docs/test-design/harness/L7-roadmap-canonical-test-design.md");
    for (let n = 1; n <= 16; n++) {
      const id = `CANDIDATE-U-RMAP-${String(n).padStart(3, "0")}`;
      expect(l7).toContain(`| \`${id}\` |`);
    }
  });

  it("precondition: 親 Issue の解決表は open / closed を区別する", async () => {
    const res = resolver();
    expect(await res.lookup(3101)).toEqual({ kind: "issue", state: "closed" });
    expect(await res.lookup(3102)).toEqual({ kind: "issue", state: "open" });
    expect(await res.lookup(2084)).toEqual({ kind: "issue", state: "open" });
  });

  it("precondition: 違反の fixture は 28 件で、全て基準と異なり互いに異なる", () => {
    expect(STATIC_VIOLATING).toHaveLength(28);
    const keys = STATIC_VIOLATING.map((r) => JSON.stringify(r));
    expect(new Set(keys).size).toBe(28);
    expect(keys).not.toContain(JSON.stringify(base()));
  });

  it("precondition: 実装の module は、在るなら読み込める", async () => {
    expect(["absent", "loaded"]).toContain(await moduleLoadState(MODULE_PATH, loadModule));
  });

  it.fails("CANDIDATE-U-RMAP-001: 依存の循環と自己参照は RM-CYCLE", async () => {
    const check = await fn("checkRoadmap");
    const cyclic = with_(cycle);
    const found = check(cyclic, catalog()).filter((v) => v.code === "RM-CYCLE");
    expect(found).toHaveLength(1);
    expect(found[0].detail).toContain("S01, S02, S03, S01");
    expect(found[0].detail.split("S01, S02, S03, S01")).toHaveLength(2);
    const selfRef = with_((r) => {
      stages(r)[1].depends_on = ["S02"];
    });
    expect(check(selfRef, catalog()).map((v) => v.code)).toContain("RM-CYCLE");
    expect((await exitOf(cyclic)).exitCode).toBe(1);
    expect((await exitOf(selfRef)).exitCode).toBe(1);
  });

  it.fails("CANDIDATE-U-RMAP-002: 出口が文章だけ・空・文章を包んだだけは違反", async () => {
    expect((await staticCodes(base())).codes).toEqual([]);
    for (const [label, input, code] of CASES_002) {
      expect([label, uniq((await staticCodes(input)).codes)]).toEqual([label, [code]]);
      expect([label, (await exitOf(input)).exitCode]).toEqual([label, 1]);
    }
  });

  it.fails("CANDIDATE-U-RMAP-003: 存在しない検査 ID は違反、台帳外でも宣言された ID は通る", async () => {
    const unknown = with_(setExit([{ kind: "oracle", id: "UTV4-AC-999" }]));
    expect((await staticCodes(unknown)).codes).toEqual(["RM-COND-UNKNOWN-ORACLE"]);
    expect((await exitOf(unknown)).exitCode).toBe(1);
    expect((await staticCodes(base())).codes).toEqual([]);
  });

  it.fails("CANDIDATE-U-RMAP-004: 存在しない・PR・重複する親 Issue は違反", async () => {
    const verify = await fn("verifyParents");
    for (const parent of [9999, 2069]) {
      const r = with_(setParent(1, parent));
      const got = await verify(r, resolver());
      expect(got.kind).toBe("checked");
      expect((got as { violations: Violation[] }).violations.map((v) => v.code)).toEqual([
        "RM-PARENT-MISSING",
      ]);
      expect((await exitOf(r)).exitCode).toBe(1);
    }
    const dup = with_(setParent(0, 3102));
    const dups = (await fn("checkRoadmap"))(dup, catalog());
    expect(dups).toHaveLength(1);
    expect(dups[0]).toMatchObject({
      code: "RM-PARENT-DUP",
      stage: "S02",
      path: "stages[1].parent_issue",
    });
    expect(dups[0].detail).toContain("S01");
    expect((await exitOf(dup)).exitCode).toBe(1);
    expect(await verify(base(), resolver())).toEqual({ kind: "checked", violations: [] });
  });

  it.fails("CANDIDATE-U-RMAP-005: Issue の割り当ての混入は違反、版の番号は許す", async () => {
    for (const [label, input] of EMBEDDED_005) {
      const got = await staticCodes(input);
      expect([label, got.phase, uniq(got.codes)]).toEqual([label, "check", ["RM-ASSIGN-EMBEDDED"]]);
    }
    for (const [label, key, value] of [
      ["i", "issues", [3001, 3002]],
      ["ii", "children", [3001]],
    ] as const) {
      const got = await staticCodes(
        with_((r) => {
          stages(r)[1][key] = value;
        }),
      );
      expect([label, got.phase, uniq(got.codes)]).toEqual([label, "load", ["RM-ASSIGN-KEY"]]);
    }
    const note = await staticCodes(
      with_((r) => {
        stages(r)[1].note = "x";
      }),
    );
    expect([note.phase, uniq(note.codes)]).toEqual(["load", ["RM-SHAPE"]]);
    expect((await staticCodes(with_(setTitle("canary.14 の工程")))).codes).toEqual([]);
    const both = await staticCodes(
      with_((r) => {
        stages(r)[1].issues = [3001];
        stages(r)[1].title = "S02 (#3001)";
      }),
    );
    expect([both.phase, both.codes]).toEqual(["load", ["RM-ASSIGN-KEY"]]);
    for (const [label, input] of [...EMBEDDED_005, ...KEYED_005])
      expect([label, (await exitOf(input)).exitCode]).toEqual([label, 1]);
  });

  it.fails("CANDIDATE-U-RMAP-006: 正しい正本は pass する", async () => {
    const loaded = (await fn("loadRoadmap"))(ROADMAP_PATH, ioOf(base()));
    expect(loaded.kind).toBe("ok");
    const roadmap = (loaded as { roadmap: Json }).roadmap;
    expect((await fn("checkRoadmap"))(roadmap, catalog())).toEqual([]);
    expect(await (await fn("verifyParents"))(base(), resolver())).toEqual({
      kind: "checked",
      violations: [],
    });
    expect((await exitOf(base())).exitCode).toBe(0);
  });

  it.fails("CANDIDATE-U-RMAP-007: 親 Issue を確認できないときは違反と区別して非 0", async () => {
    const down = with_(setParent(1, 7777));
    expect(await (await fn("verifyParents"))(down, resolver())).toEqual({
      kind: "unavailable",
      unresolved: [7777],
    });
    expect((await exitOf(down)).exitCode).toBe(3);
    const res = resolver();
    expect((await exitOf(down, { offline: true, res })).exitCode).toBe(4);
    expect(res.calls).toEqual([]);
    const missing = ioOf(base(), "elsewhere.json");
    expect((await fn("loadRoadmap"))(ROADMAP_PATH, missing).kind).toBe("unreadable");
    expect((await exitOf(base(), { io: missing })).exitCode).toBe(3);
  });

  it.fails("CANDIDATE-U-RMAP-008: 同じ入力は同じ順序で同じ違反を返す", async () => {
    const multi = with_((r) => {
      cycle(r);
      stages(r)[1].exit = [];
      stages(r)[0].parent_issue = 3102;
    });
    const check = await fn("checkRoadmap");
    const first = check(multi, catalog());
    expect(JSON.stringify(check(multi, catalog()))).toBe(JSON.stringify(first));
    expect(new Set(first.map((v) => v.code))).toEqual(
      new Set(["RM-CYCLE", "RM-EXIT-EMPTY", "RM-PARENT-DUP"]),
    );
    const rank = (v: Violation) => [
      v.stage === null ? -1 : ["S01", "S02", "S03"].indexOf(v.stage),
      CODE_ORDER.indexOf(v.code),
    ];
    for (let i = 1; i < first.length; i++) {
      const [a, b] = [rank(first[i - 1]), rank(first[i])];
      expect(a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])).toBe(true);
    }
  });

  it.fails("CANDIDATE-U-RMAP-009: 検査も現在地も command を実行しない", async () => {
    const root = tmpRoot("rmap-009-");
    mkdirSync(join(root, "scripts"));
    writeFileSync(
      join(root, "scripts/fixture-marker.mjs"),
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(join(root, "marker.txt"))}, "ran");\n`,
    );
    const r = with_(setExit(cmd("node", "scripts/fixture-marker.mjs")));
    const checked = await (await fn("runRoadmapCheck"))({
      path: ROADMAP_PATH,
      io: ioOf(r),
      catalog: catalog(),
      resolver: resolver(),
      cwd: root,
    });
    expect(checked.exitCode).toBe(0);
    const status = await (await fn("runRoadmapStatus"))({
      path: ROADMAP_PATH,
      io: ioOf(r),
      catalog: catalog(),
      source: source(),
      cachePath: join(root, ".ut-tdd/cache/roadmap-status.json"),
      now: () => new Date("2026-12-01T00:00:00Z"),
      cwd: root,
    });
    expect(status.exitCode).toBe(0);
    expect(status.output.stale).toBe(false);
    expect(existsSync(join(root, "marker.txt"))).toBe(false);
  });

  it.fails("CANDIDATE-U-RMAP-010: 現在地は sub-issue から導き、書くのは cache だけ", async () => {
    const root = tmpRoot("rmap-010-");
    const text = JSON.stringify(base(), null, 2);
    expect(text).not.toContain("3001");
    seedTracked(root, text);
    const before = contentsOf(root);
    const out = await (await fn("runRoadmapStatus"))({
      path: ROADMAP_PATH,
      io: { readText: (p) => readFileSync(join(root, p), "utf8") },
      catalog: catalog(),
      source: source(),
      cachePath: join(root, ".ut-tdd/cache/roadmap-status.json"),
      now: () => new Date("2026-12-01T00:00:00Z"),
      cwd: root,
    });
    expect(out.exitCode).toBe(0);
    const s03 = out.output.stages.find((s) => s.id === "S03");
    expect(s03?.members).toEqual([3001, 3002, 3003]);
    expect([s03?.open, s03?.closed]).toEqual([2, 1]);
    expect(typeof out.output.fetchedAt).toBe("string");
    expectOnlyCacheAdded(root, before);
  });

  it.fails("CANDIDATE-U-RMAP-011: CI の static job が roadmap check を --offline なしで呼ぶ", () => {
    const job = workflow().jobs["harness-check-static"];
    const runs = job.steps
      .map((s) => String(s.run ?? ""))
      .filter((run) => /roadmap check/.test(run));
    expect(runs).toHaveLength(1);
    expect(runs[0]).not.toContain("--offline");
    expect(job.permissions).toEqual({ contents: "read", issues: "read" });
  });

  it.fails("CANDIDATE-U-RMAP-012: 工程 id の重複と未定義の依存は違反", async () => {
    const dupId = with_((r) => {
      stages(r).push(structuredClone(stages(r)[1]));
    });
    expect((await staticCodes(dupId)).codes).toContain("RM-ID-DUP");
    const unknown = with_((r) => {
      stages(r)[2].depends_on = ["S99"];
    });
    expect((await staticCodes(unknown)).codes).toEqual(["RM-DEP-UNKNOWN"]);
    expect((await exitOf(dupId)).exitCode).toBe(1);
    expect((await exitOf(unknown)).exitCode).toBe(1);
  });

  it.fails("CANDIDATE-U-RMAP-013: 実 file が検査を通り、README の現在地は参照に置き換わる", async () => {
    expect(existsSync(join(snapshotRoot, ROADMAP_PATH))).toBe(true);
    const io: Io = { readText: (p) => readFileSync(join(snapshotRoot, p), "utf8") };
    const loaded = (await fn("loadRoadmap"))(ROADMAP_PATH, io);
    expect(loaded.kind).toBe("ok");
    const ids = (await fn("collectDeclaredCheckIds"))(declarationDocs());
    const pkg = JSON.parse(snapshotFile("package.json")) as { scripts: Record<string, string> };
    const real: Catalog = {
      oracleIds: ids,
      cliCommands: new Set(
        [...snapshotFile("src/cli.ts").matchAll(/\.command\("([a-z-]+)/g)].map((m) => m[1]),
      ),
      fileExists: (p) => existsSync(join(snapshotRoot, p)),
      npmScripts: new Set(Object.keys(pkg.scripts)),
    };
    const roadmap = (loaded as { roadmap: Json }).roadmap;
    expect((await fn("checkRoadmap"))(roadmap, real)).toEqual([]);
    expect(stages(roadmap)).toHaveLength(11);
    for (const s of stages(roadmap)) {
      const exits = s.exit as { kind: string; id?: string }[];
      const acs = exits.filter((c) => c.kind === "oracle" && /^UTV4-AC-[0-9]{3}$/.test(c.id ?? ""));
      expect([s.id, acs.length > 0]).toEqual([s.id, true]);
      for (const c of acs) expect(ids.has(c.id as string)).toBe(true);
    }
    const readme = snapshotFile("docs/governance/candidates/v4-roadmap/README.md");
    expect(readme).not.toMatch(/^#+ .*現在地/m);
    expect(readme).toContain("roadmap status");
  });

  it.fails("CANDIDATE-U-RMAP-014: CI での失敗が握りつぶされず、終了符号が非 0 になる", async () => {
    const wf = workflow();
    const job = wf.jobs["harness-check-static"];
    expect(job["continue-on-error"]).toBeUndefined();
    const step = rmapStep(job);
    expect(step).toBeDefined();
    expect(step?.["continue-on-error"]).toBeUndefined();
    expect(step?.if).toBeUndefined();
    expect(String(step?.run)).not.toMatch(/set \+e|\|\|\s*true|;\s*true\s*$/m);
    expect(wf.jobs["harness-check"].needs).toContain("harness-check-static");
    expect(STATIC_VIOLATING).toHaveLength(28);
    for (const [index, input] of STATIC_VIOLATING.entries())
      expect([index, (await exitOf(input)).exitCode]).toEqual([index, 1]);
    for (const parent of [9999, 2069])
      expect((await exitOf(with_(setParent(1, parent)))).exitCode).toBe(1);
    expect((await exitOf(with_(setParent(1, 7777)))).exitCode).toBe(3);
    expect((await exitOf(base(), { offline: true })).exitCode).toBe(4);
  });

  it.fails("CANDIDATE-U-RMAP-015: GitHub を読めない status は保存結果を stale で出す", async () => {
    const root = tmpRoot("rmap-015-");
    seedTracked(root, JSON.stringify(base(), null, 2));
    const before = contentsOf(root);
    const run = await fn("runRoadmapStatus");
    const input = (src: Source, now: string) => ({
      path: ROADMAP_PATH,
      io: ioOf(base()),
      catalog: catalog(),
      source: src,
      cachePath: join(root, ".ut-tdd/cache/roadmap-status.json"),
      now: () => new Date(now),
      cwd: root,
    });
    const first = await run(input(downSource(), "2026-12-01T00:00:00Z"));
    expect(first.exitCode).toBe(0);
    expect(first.output.stale).toBe(true);
    expect(first.output.snapshot).toBe("none");
    for (const s of first.output.stages) expect(s.members).toBeNull();
    expectOnlyCacheAdded(root, before);
    const fresh = await run(input(source(), "2026-12-01T01:00:00Z"));
    expect(fresh.output.stale).toBe(false);
    const stale = await run(input(downSource(), "2026-12-01T02:00:00Z"));
    expect(stale.exitCode).toBe(0);
    expect(stale.output.stale).toBe(true);
    expect(stale.output.fetchedAt).toBe(fresh.output.fetchedAt);
    expect(stale.output.stages.find((s) => s.id === "S03")?.members).toEqual([3001, 3002, 3003]);
    expectOnlyCacheAdded(root, before);
  });

  it.fails("CANDIDATE-U-RMAP-016: 宣言された検査 ID を repo の文書から集める", async () => {
    const docs = declarationDocs();
    const ids = (await fn("collectDeclaredCheckIds"))(docs);
    for (const id of [
      "UTV4-AC-097",
      "AT-CANARY-UPGRADE-001",
      "U-RTUPD-001",
      "CANDIDATE-U-RMAP-001",
    ])
      expect(ids.has(id)).toBe(true);
    // oracle-test-trace.ts の ORACLE_ID と同じ規則 (literal のコピー。二重定義は実装側で解消する)。
    const oracle = "(?<![A-Z0-9-])(?:U|IT|ST|P|M)-[A-Z0-9]+(?:-[A-Z0-9]+)*-[0-9]{2,3}(?![A-Z0-9-])";
    const expected = new Set(docs.flatMap((d) => d.text.match(new RegExp(oracle, "g")) ?? []));
    expect(expected.size).toBeGreaterThan(0);
    const got = new Set([...ids].filter((id) => new RegExp(`^${oracle}$`).test(id)));
    expect([...got].sort()).toEqual([...expected].sort());
  });
});
