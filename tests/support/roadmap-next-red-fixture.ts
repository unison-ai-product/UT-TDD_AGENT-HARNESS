import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

/**
 * issue #2111 (FR-082 / AC-098) Red の fixture。凍結済み L6 `roadmap-next.md` の型 (§3、§5) と
 * L7 `L7-roadmap-next-test-design.md` §2 の既定値を、実装 (src/roadmap/*) に依存せず literal で持つ。
 * 期待値は実装の定数から組み立てない。
 */

export const NOW_MS = Date.parse("2026-12-01T00:00:00.000Z");
export const DEFAULT_CREATED = "2026-11-15T00:00:00Z";
export const NONE_LINE = "ready なし → control へ依頼";
export const UNAVAILABLE_LINE = "roadmap: unavailable (GitHub を読めず、取得済みの結果も無い)";
export const INVALID_LINE = "roadmap: invalid (正本を読めない。ut-tdd roadmap check を実行)";
export const STALLS_UNAVAILABLE_LINE = "stalls: unavailable (GitHub を読めない)";

export type Lane = "control" | "claude" | "codex";
export type EntryStatus = "met" | "unmet" | "unknown";
export type StartStatus = "free" | "claimed" | "in-progress" | "unknown";
export type Condition = { kind: "oracle"; id: string } | { kind: "command"; argv: string[] };
export interface Stage {
  id: string;
  title: string;
  parent_issue: number;
  lane: Lane;
  depends_on: string[];
  entry: Condition[];
  exit: Condition[];
}
export interface Roadmap {
  schema_version: "ut-tdd.roadmap/v1";
  stages: Stage[];
}
export interface IssueSnapshot {
  number: number;
  state: "OPEN" | "CLOSED";
  createdAt: string;
  labels: string[];
  parent: number | null;
  subIssueTotal: number;
  blockedBy: { number: number; state: "OPEN" | "CLOSED" }[];
  blockedByComplete: boolean;
}
export interface PrSnapshot {
  number: number;
  isDraft: boolean;
  labels: string[];
  body: string;
  closingIssues: number[];
}
/** L6 §10 Q1: `StageMembers` の形は未固定。工程 id から子孫の Issue 番号を引ける最小の形を使う。 */
export type StageMembers = Record<string, number[]>;
export interface RoadmapNextInput {
  lane: string;
  issues: IssueSnapshot[];
  roadmap: Roadmap;
  members: StageMembers;
  entryStatus: Record<string, EntryStatus>;
  startStatus: Record<number, StartStatus>;
  prs: PrSnapshot[];
  unplannedPrFailAfter: string | null;
  exemptLabels: string[];
  nowMs: number;
}
export interface Envelope {
  fetchedAt: string;
  stale: boolean;
  stalls: string[] | null;
}
export interface Selected {
  number: number;
  stage: string;
  priority: string;
  createdAt: string;
  candidateCount: number;
  decidedBy: string;
  runnerUp: number | null;
}
export interface Selection {
  lane: string;
  outcome: "selected" | "none";
  selected: Selected | null;
  candidates: number[];
  excluded: { number: number; reason: string }[];
  orphans: { number: number; reason: string }[];
  unplannedPrs: number[];
  unplannedFail: boolean;
}
export interface RoadmapNextResult {
  schema_version: "roadmap-next.v1";
  outcome: "selected" | "none" | "unavailable" | "roadmap-invalid";
  lane: string;
  selected: Selected | null;
  candidates: number[];
  excluded: { number: number; reason: string }[];
  orphans: { number: number; reason: string }[];
  unplannedPrs: number[];
  unplannedFail: boolean;
  stalls: string[] | null;
  source: { fetchedAt: string; stale: boolean };
}
export interface EntryDeps {
  runCommand: (argv: string[], timeoutMs: number) => { exit: number } | "timeout" | "error";
  oracleVerdict: (id: string) => "pass" | "fail" | "none" | "unknown";
  parentIssueState: (n: number) => "OPEN" | "CLOSED" | "unknown";
  stageById: (id: string) => Stage | undefined;
}

export const DEFAULT_ENVELOPE: Envelope = {
  fetchedAt: "2026-11-30T23:00:00Z",
  stale: false,
  stalls: [],
};

function stage(id: string, parent: number, lane: Lane, entry: Condition[], exit: string): Stage {
  return {
    id,
    title: `stage ${id}`,
    parent_issue: parent,
    lane,
    depends_on: [],
    entry,
    exit: [{ kind: "oracle", id: exit }],
  };
}

/** L7 §2 の工程 S01 / S02 / S03 (+ 入れ子の検査に使う S04)。 */
export function defaultRoadmap(): Roadmap {
  return {
    schema_version: "ut-tdd.roadmap/v1",
    stages: [
      stage("S01", 900, "claude", [], "UTV4-AC-098"),
      stage("S02", 910, "claude", [{ kind: "command", argv: ["ut-tdd", "status"] }], "UTV4-AC-097"),
      stage("S03", 920, "codex", [], "UTV4-AC-096"),
      stage("S04", 930, "claude", [{ kind: "command", argv: ["ut-tdd", "status"] }], "UTV4-AC-095"),
    ],
  };
}

export interface IssueSpec {
  number: number;
  /** 所属する工程の id。null は members に載せない。既定は S01。 */
  stage?: string | null;
  /** 追加で所属する工程 (入れ子の検査)。 */
  alsoStages?: string[];
  state?: "OPEN" | "CLOSED";
  createdAt?: string;
  labels?: string[];
  parent?: number | null;
  subIssueTotal?: number;
  blockedBy?: { number: number; state: "OPEN" | "CLOSED" }[];
  blockedByComplete?: boolean;
  start?: StartStatus | "absent";
  /** 既定の `lane:claude` (S03 は `lane:codex`) に足す優先度ラベル。 */
  priority?: string | string[];
}

const STAGE_PARENT: Record<string, number> = { S01: 900, S02: 910, S03: 920, S04: 930 };

/** 1 つの Issue の入力を、L7 §2 の既定値で組み立てる。 */
export function issue(spec: IssueSpec): { snapshot: IssueSnapshot; spec: IssueSpec } {
  const stageId = spec.stage === undefined ? "S01" : spec.stage;
  const lane = stageId === "S03" ? "lane:codex" : "lane:claude";
  const priorities =
    spec.priority === undefined
      ? []
      : Array.isArray(spec.priority)
        ? spec.priority
        : [spec.priority];
  return {
    spec,
    snapshot: {
      number: spec.number,
      state: spec.state ?? "OPEN",
      createdAt: spec.createdAt ?? DEFAULT_CREATED,
      labels: spec.labels ?? [lane, ...priorities],
      parent:
        spec.parent === undefined
          ? stageId === null
            ? null
            : (STAGE_PARENT[stageId] ?? null)
          : spec.parent,
      subIssueTotal: spec.subIssueTotal ?? 0,
      blockedBy: spec.blockedBy ?? [],
      blockedByComplete: spec.blockedByComplete ?? true,
    },
  };
}

export function pr(over: Partial<PrSnapshot> & { number: number }): PrSnapshot {
  return { isDraft: false, labels: [], body: "Refs #102", closingIssues: [], ...over };
}

export interface BuildOptions {
  lane?: string;
  prs?: PrSnapshot[];
  entryStatus?: Record<string, EntryStatus>;
  unplannedPrFailAfter?: string | null;
  nowMs?: number;
  exemptLabels?: string[];
  roadmap?: Roadmap;
}

/** `IssueSpec` の列から `RoadmapNextInput` を作る。members と startStatus は spec から導く。 */
export function makeInput(specs: IssueSpec[], options: BuildOptions = {}): RoadmapNextInput {
  const roadmap = options.roadmap ?? defaultRoadmap();
  const members: StageMembers = {};
  for (const s of roadmap.stages) members[s.id] = [];
  const startStatus: Record<number, StartStatus> = {};
  const issues = specs.map((spec) => {
    const built = issue(spec);
    const stageId = spec.stage === undefined ? "S01" : spec.stage;
    for (const id of [...(stageId === null ? [] : [stageId]), ...(spec.alsoStages ?? [])]) {
      members[id] = [...(members[id] ?? []), spec.number];
    }
    if (spec.start !== "absent") startStatus[spec.number] = spec.start ?? "free";
    return built.snapshot;
  });
  return {
    lane: options.lane ?? "claude",
    issues,
    roadmap,
    members,
    entryStatus: options.entryStatus ?? { S01: "met", S02: "unmet", S03: "met", S04: "unmet" },
    startStatus,
    prs: options.prs ?? [],
    unplannedPrFailAfter: options.unplannedPrFailAfter ?? null,
    exemptLabels: options.exemptLabels ?? ["dependencies", "github_actions"],
    nowMs: options.nowMs ?? NOW_MS,
  };
}

/** key の順と配列の順を逆にした deep copy (順序に依存しないことの検査)。 */
export function reorder<T>(value: T): T {
  if (Array.isArray(value)) return [...value].reverse().map((v) => reorder(v)) as unknown as T;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).reverse();
    return Object.fromEntries(entries.map(([k, v]) => [k, reorder(v)])) as T;
  }
  return value;
}

// ---- 黒箱 (実 CLI) ----

const cliPath = resolve("src", "cli.ts");

export interface CliRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** project root = temp dir。PATH から `gh` を外し、GitHub を読めない状態を作る。 */
export function makeProject(): { dir: string; emptyBin: string } {
  const dir = mkdtempSync(join(tmpdir(), "utrmnext-"));
  const emptyBin = mkdtempSync(join(tmpdir(), "utrmnext-bin-"));
  return { dir, emptyBin };
}

export function writeProjectFile(dir: string, path: string, text: string): void {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

export function runCli(dir: string, emptyBin: string, args: string[]): CliRun {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of Object.keys(env)) if (/^path$/i.test(key)) delete env[key];
  env.PATH = emptyBin;
  env.CLAUDE_PROJECT_DIR = dir;
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  const run = spawnSync(process.execPath, [cliPath, "roadmap", "next", ...args], {
    cwd: dir,
    encoding: "utf8",
    env,
    timeout: 60_000,
    windowsHide: true,
  });
  return { status: run.status, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

export const ROADMAP_PATH = "docs/governance/roadmap.json";
export const SNAPSHOT_PATH = ".ut-tdd/state/roadmap-snapshot.json";
/**
 * L6 §8 は snapshot の `schema_version` の値を定めていない。fixture は `roadmap-snapshot.v1` と仮定する
 * (Green で L6 が値を固定したら、ここだけ直す)。
 */
export const SNAPSHOT_SCHEMA = "roadmap-snapshot.v1";

/** 取得に成功したときに保存される snapshot (入力 − lane − nowMs + Envelope の stalls + 取得時刻)。 */
export function snapshotOf(input: RoadmapNextInput, fetchedAt = "2026-11-30T23:00:00Z"): string {
  const { lane: _lane, nowMs: _nowMs, ...rest } = input;
  return JSON.stringify({ schema_version: SNAPSHOT_SCHEMA, fetchedAt, stalls: [], ...rest });
}

/** command の条件だけを使う正本 (acceptance 台帳に依らず checkRoadmap を通る形)。 */
export function roadmapJson(roadmap: Roadmap): string {
  return `${JSON.stringify(roadmap, null, 2)}\n`;
}

/** exit の条件を command に置き換えた正本 (CLI の黒箱用。oracle の台帳を参照しない)。 */
export function commandOnly(roadmap: Roadmap): Roadmap {
  return {
    ...roadmap,
    stages: roadmap.stages.map((s) => ({
      ...s,
      exit: [{ kind: "command", argv: ["ut-tdd", "status"] }],
    })),
  };
}
