/**
 * FR-082 `ut-tdd roadmap next` の取得の層 (issue #2125、L6 `roadmap-next.md` §8)。
 *
 * GitHub の取得、snapshot (`.ut-tdd/state/roadmap-snapshot.json`) の読み書き、入口の評価の
 * command の実行を port として持つ。選定は `next.ts` の純粋関数に任せる。`loadRoadmapNext` は
 * 例外を投げない (取得の失敗で session の開始を止めず、終了コードを失敗にしない。L6 §7)。
 */
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { POST_MERGE_COMMAND_TIMEOUT_MS } from "../feedback/post-merge-backstop.ts";
import { ghCommandEnv } from "../github/gh-command.ts";
import { formatStallLines } from "../handover/stall-detection.ts";
import { createStallPorts } from "../handover/stall-inputs.ts";
import { loadStalls, type StallLoadPorts } from "../handover/stall-load.ts";
import {
  buildReport,
  type EntryDeps,
  type EntryStatus,
  evaluateStageEntry,
  type IssueSnapshot,
  type PrSnapshot,
  type RoadmapNextInput,
  type RoadmapNextResult,
  referencedIssues,
  type StageMembers,
  type StartStatus,
  selectNext,
  unavailableResult,
} from "./next.ts";
import { deriveStageMembers, type SubIssueSource } from "./remote.ts";
import type { Roadmap } from "./schema.ts";

/** snapshot の形の版 (L6 §8.1)。値が完全一致しない snapshot は無いものとして扱う。 */
export const ROADMAP_SNAPSHOT_SCHEMA_VERSION = "roadmap-snapshot.v1";
export const ROADMAP_SNAPSHOT_RELATIVE_PATH = join(".ut-tdd", "state", "roadmap-snapshot.json");
/** GitHub の取得全体の予算 (L6 §8、`POST_MERGE_COMMAND_TIMEOUT_MS` と同じ 10 秒)。 */
export const ROADMAP_FETCH_TIMEOUT_MS = POST_MERGE_COMMAND_TIMEOUT_MS;
/** FR-005 の検査が未接続の間、選定の結果に添える標準エラーの 1 行 (L6 §8.2 の 4)。 */
export const START_STATUS_UNBOUND_LINE = "warning: start-status unbound (FR-005 未接続)";
/** 予定外の検査の対象外にする既定のラベル (L6 §6)。 */
export const DEFAULT_EXEMPT_LABELS = ["dependencies", "github_actions"];

/** snapshot に保存する入力 (`RoadmapNextInput` から `lane` と `nowMs` を除いたもの)。 */
export type SnapshotInput = Omit<RoadmapNextInput, "lane" | "nowMs">;
export interface RoadmapSnapshot {
  schema_version: typeof ROADMAP_SNAPSHOT_SCHEMA_VERSION;
  fetchedAt: string;
  input: SnapshotInput;
  stalls: string[] | null;
}
export interface FetchedInput {
  input: SnapshotInput;
  stalls: string[] | null;
}

export interface RoadmapNextPorts {
  /** 取得。失敗・途中の失敗・予算の超過は throw する (部分の結果を返さない)。 */
  fetchInput: (timeoutMs: number) => Promise<FetchedInput>;
  /** snapshot の file の中身。無い・読めないときは undefined。 */
  readSnapshot: () => string | undefined;
  /** 原子的に書く (書きかけを読ませない)。 */
  writeSnapshot: (text: string) => void;
  clock: () => number;
}

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : {};
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

function isIssue(value: unknown): value is IssueSnapshot {
  if (!isRecord(value)) return false;
  return (
    Number.isInteger(value.number) &&
    (value.state === "OPEN" || value.state === "CLOSED") &&
    typeof value.createdAt === "string" &&
    isStringArray(value.labels) &&
    (value.parent === null || Number.isInteger(value.parent)) &&
    Number.isInteger(value.subIssueTotal) &&
    Array.isArray(value.blockedBy) &&
    value.blockedBy.every(
      (b) =>
        isRecord(b) && Number.isInteger(b.number) && (b.state === "OPEN" || b.state === "CLOSED"),
    ) &&
    typeof value.blockedByComplete === "boolean"
  );
}

function isPr(value: unknown): value is PrSnapshot {
  if (!isRecord(value)) return false;
  return (
    Number.isInteger(value.number) &&
    typeof value.isDraft === "boolean" &&
    isStringArray(value.labels) &&
    typeof value.body === "string" &&
    Array.isArray(value.closingIssues) &&
    value.closingIssues.every((n) => Number.isInteger(n))
  );
}

function isValueMap(value: unknown, values: readonly string[]): boolean {
  return isRecord(value) && Object.values(value).every((v) => values.includes(v as string));
}

function isInput(value: unknown): value is SnapshotInput {
  if (!isRecord(value)) return false;
  const roadmap = record(value.roadmap);
  return (
    Array.isArray(value.issues) &&
    value.issues.every(isIssue) &&
    roadmap.schema_version === "ut-tdd.roadmap/v1" &&
    Array.isArray(roadmap.stages) &&
    isRecord(value.members) &&
    Object.values(value.members).every(
      (m) => Array.isArray(m) && m.every((n) => Number.isInteger(n)),
    ) &&
    isValueMap(value.entryStatus, ["met", "unmet", "unknown"]) &&
    isValueMap(value.startStatus, ["free", "claimed", "in-progress", "unknown"]) &&
    Array.isArray(value.prs) &&
    value.prs.every(isPr) &&
    (value.unplannedPrFailAfter === null || typeof value.unplannedPrFailAfter === "string") &&
    isStringArray(value.exemptLabels)
  );
}

/** L6 §8.1 の読み込みの検証。形が違えば undefined (cache が無いものとして扱う)。純粋関数。 */
export function parseRoadmapSnapshot(text: string): RoadmapSnapshot | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(raw)) return undefined;
  if (raw.schema_version !== ROADMAP_SNAPSHOT_SCHEMA_VERSION) return undefined;
  if (typeof raw.fetchedAt !== "string" || Number.isNaN(Date.parse(raw.fetchedAt)))
    return undefined;
  if (!(raw.stalls === null || isStringArray(raw.stalls))) return undefined;
  if (!isInput(raw.input)) return undefined;
  return raw as unknown as RoadmapSnapshot;
}

/** snapshot の file の中身 (key の順は型の宣言順)。 */
export function serializeRoadmapSnapshot(snapshot: RoadmapSnapshot): string {
  const i = snapshot.input;
  const input: SnapshotInput = {
    issues: i.issues,
    roadmap: i.roadmap,
    members: i.members,
    entryStatus: i.entryStatus,
    startStatus: i.startStatus,
    prs: i.prs,
    unplannedPrFailAfter: i.unplannedPrFailAfter,
    exemptLabels: i.exemptLabels,
  };
  return `${JSON.stringify({
    schema_version: ROADMAP_SNAPSHOT_SCHEMA_VERSION,
    fetchedAt: snapshot.fetchedAt,
    input,
    stalls: snapshot.stalls,
  })}\n`;
}

/**
 * L6 §8 の取得と再生。正本の読み込みと `checkRoadmap` は呼び出し側 (CLI) が取得の前に済ませる。
 * 取得に成功すれば snapshot を書いて選定する。失敗すれば snapshot だけから (取得時点の `roadmap`
 * と `members` で) 今回の lane と nowMs を与えて再選定し、stale にする。どちらも無ければ unavailable。
 */
export async function loadRoadmapNext(
  ports: RoadmapNextPorts,
  request: { lane: string; nowMs: number },
): Promise<RoadmapNextResult> {
  let fetched: FetchedInput;
  let fetchedAt: string;
  try {
    fetchedAt = new Date(ports.clock()).toISOString();
    fetched = await ports.fetchInput(ROADMAP_FETCH_TIMEOUT_MS);
  } catch {
    return replay(ports, request);
  }
  try {
    ports.writeSnapshot(
      serializeRoadmapSnapshot({
        schema_version: ROADMAP_SNAPSHOT_SCHEMA_VERSION,
        fetchedAt,
        input: fetched.input,
        stalls: fetched.stalls,
      }),
    );
  } catch {
    // snapshot の書き込みの失敗は、今回の結果に影響させない。
  }
  const selection = selectNext({ ...fetched.input, lane: request.lane, nowMs: request.nowMs });
  return buildReport(selection, { fetchedAt, stale: false, stalls: fetched.stalls });
}

function replay(
  ports: RoadmapNextPorts,
  request: { lane: string; nowMs: number },
): RoadmapNextResult {
  let snapshot: RoadmapSnapshot | undefined;
  try {
    const text = ports.readSnapshot();
    snapshot = text === undefined ? undefined : parseRoadmapSnapshot(text);
  } catch {
    snapshot = undefined;
  }
  if (snapshot === undefined || Date.parse(snapshot.fetchedAt) > request.nowMs) {
    return unavailableResult(request.lane);
  }
  try {
    const selection = selectNext({ ...snapshot.input, lane: request.lane, nowMs: request.nowMs });
    return buildReport(selection, {
      fetchedAt: snapshot.fetchedAt,
      stale: true,
      stalls: snapshot.stalls,
    });
  } catch {
    // 形の検証を通っても選定できない snapshot は、無いものとして扱う。
    return unavailableResult(request.lane);
  }
}

// ---- GitHub の取得 (L6 §8.2) ----

/** GraphQL の 1 回の呼び出し。応答 (`{ data, errors }`) を返す。失敗・timeout は throw する。 */
export type GraphqlRunner = (
  query: string,
  variables: Record<string, string>,
  timeoutMs: number,
) => unknown;

const MAX_PAGES = 10;
const BATCH = 50;
const MAX_ANCESTOR_ROUNDS = 10;
const ISSUE_FIELDS =
  "number state createdAt labels(first:50){pageInfo{hasNextPage} nodes{name}} parent{number} subIssuesSummary{total} blockedBy(first:50){pageInfo{hasNextPage} nodes{number state}}";
const ISSUES_QUERY = `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){issues(states:OPEN,first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{${ISSUE_FIELDS}}}}}`;
const PRS_QUERY = `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:50,after:$cursor){pageInfo{hasNextPage endCursor} nodes{number isDraft body labels(first:50){pageInfo{hasNextPage} nodes{name}} closingIssuesReferences(first:50){pageInfo{hasNextPage} nodes{number}}}}}}`;

function byNumbersQuery(numbers: number[]): string {
  const fields = numbers.map((n) => `i${n}: issue(number:${n}){${ISSUE_FIELDS}}`).join(" ");
  return `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${fields}}}`;
}

interface Budget {
  clock: () => number;
  deadline: number;
}

function remaining(budget: Budget): number {
  const left = budget.deadline - budget.clock();
  if (left <= 0) throw new Error("roadmap next: fetch timeout");
  return left;
}

function repositoryOf(response: unknown): Json {
  const repository = record(record(response).data).repository;
  if (!isRecord(repository)) throw new Error("roadmap next: repository is missing");
  return repository;
}

function connection(value: unknown, label: string): Json {
  const c = record(value);
  if (!Array.isArray(c.nodes) || !isRecord(c.pageInfo)) {
    throw new Error(`roadmap next: ${label} response is missing`);
  }
  return c;
}

function names(value: unknown, label: string): string[] {
  const c = connection(value, label);
  if (record(c.pageInfo).hasNextPage === true)
    throw new Error(`roadmap next: ${label} is incomplete`);
  return list(c.nodes).map((n) => String(record(n).name));
}

function toIssue(node: Json): IssueSnapshot {
  const blocked = connection(node.blockedBy, "blockedBy");
  const number = node.number;
  if (!Number.isInteger(number)) throw new Error("roadmap next: issue number is missing");
  return {
    number: number as number,
    state: node.state === "CLOSED" ? "CLOSED" : "OPEN",
    createdAt: typeof node.createdAt === "string" ? node.createdAt : "",
    labels: names(node.labels, "labels"),
    parent: Number.isInteger(record(node.parent).number)
      ? (record(node.parent).number as number)
      : null,
    subIssueTotal: Number(record(node.subIssuesSummary).total ?? 0),
    blockedBy: list(blocked.nodes).map((b) => ({
      number: Number(record(b).number),
      state: record(b).state === "CLOSED" ? "CLOSED" : "OPEN",
    })),
    blockedByComplete: record(blocked.pageInfo).hasNextPage !== true,
  };
}

function toPr(node: Json): PrSnapshot {
  const closing = connection(node.closingIssuesReferences, "closingIssuesReferences");
  if (record(closing.pageInfo).hasNextPage === true) {
    throw new Error("roadmap next: closingIssuesReferences is incomplete");
  }
  return {
    number: Number(node.number),
    isDraft: node.isDraft === true,
    labels: names(node.labels, "labels"),
    body: typeof node.body === "string" ? node.body : "",
    closingIssues: list(closing.nodes).map((n) => Number(record(n).number)),
  };
}

/** ページングする 1 種類の一覧 (query と、応答の repository の下の field)。 */
interface PageSpec {
  query: string;
  field: "issues" | "pullRequests";
}

function collect(graphql: GraphqlRunner, budget: Budget, spec: PageSpec): Json[] {
  const { query, field } = spec;
  const nodes: Json[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const variables: Record<string, string> = cursor === undefined ? {} : { cursor };
    const c = connection(repositoryOf(graphql(query, variables, remaining(budget)))[field], field);
    nodes.push(...list(c.nodes).map(record));
    const pageInfo = record(c.pageInfo);
    if (pageInfo.hasNextPage !== true) return nodes;
    cursor = typeof pageInfo.endCursor === "string" ? pageInfo.endCursor : "";
    if (cursor === "") throw new Error("roadmap next: pagination cursor is missing");
  }
  throw new Error(`roadmap next: ${field} exceeds ${MAX_PAGES} pages`);
}

/** 番号で Issue を取る。存在しない番号 (PR を含む) は応答で null になり、結果に載せない。 */
function fetchByNumbers(
  graphql: GraphqlRunner,
  budget: Budget,
  numbers: number[],
): IssueSnapshot[] {
  const found: IssueSnapshot[] = [];
  for (let i = 0; i < numbers.length; i += BATCH) {
    const chunk = numbers.slice(i, i + BATCH);
    const repository = repositoryOf(graphql(byNumbersQuery(chunk), {}, remaining(budget)));
    for (const n of chunk) {
      const node = repository[`i${n}`];
      if (isRecord(node)) found.push(toIssue(node));
    }
  }
  return found;
}

/** 取得した Issue の集合から、FR-081 の `deriveStageMembers` に渡す sub-issue の source を作る。 */
export function indexedSubIssueSource(issues: IssueSnapshot[]): SubIssueSource {
  const children = new Map<number, number[]>();
  const state = new Map<number, "open" | "closed">();
  for (const issue of issues) {
    state.set(issue.number, issue.state === "CLOSED" ? "closed" : "open");
    if (issue.parent !== null) {
      children.set(issue.parent, [...(children.get(issue.parent) ?? []), issue.number]);
    }
  }
  return {
    children: async (n) => [...(children.get(n) ?? [])].sort((a, b) => a - b),
    state: async (n) => state.get(n) ?? { kind: "unavailable" },
  };
}

export interface FetchOptions {
  graphql: GraphqlRunner;
  roadmap: Roadmap;
  clock: () => number;
  /** FR-005 の二重着手の検査。実装されるまでの既定は全件 unknown (L6 §10 Q2、fail-close)。 */
  startCheck: (issues: IssueSnapshot[]) => Record<number, StartStatus>;
  runCommand: EntryDeps["runCommand"];
  /** FR-083 の `formatStallLines` の出力。取得できなければ null。引数は取得の予算の残り (ms)。 */
  stalls: (remainingMs: number) => string[] | null;
  derive?: typeof deriveStageMembers;
}

/** 滞留は取得の予算の残りの中で取る。残りが無ければ取得できないものとして null。 */
function stallsWithin(options: FetchOptions, budget: Budget): string[] | null {
  const left = budget.deadline - budget.clock();
  return left > 0 ? options.stalls(left) : null;
}

/** L6 §8.2 の取得。途中で 1 つでも失敗すれば throw し、部分の結果を返さない。 */
export async function fetchRoadmapNextInput(
  options: FetchOptions,
  timeoutMs: number,
): Promise<FetchedInput> {
  const budget: Budget = { clock: options.clock, deadline: options.clock() + timeoutMs };
  const { graphql, roadmap } = options;
  const byNumber = new Map<number, IssueSnapshot>();
  for (const node of collect(graphql, budget, { query: ISSUES_QUERY, field: "issues" })) {
    const issue = toIssue(node);
    byNumber.set(issue.number, issue);
  }
  const prs = collect(graphql, budget, { query: PRS_QUERY, field: "pullRequests" }).map(toPr);
  // open の PR が参照する Issue、blockedBy の Issue、工程の parent_issue (state を問わない)。
  const wanted = new Set<number>();
  for (const pr of prs) for (const n of referencedIssues(pr)) wanted.add(n);
  for (const issue of byNumber.values()) for (const b of issue.blockedBy) wanted.add(b.number);
  for (const stage of roadmap.stages) wanted.add(stage.parent_issue);
  const missing = new Set<number>();
  let pending = [...wanted].filter((n) => !byNumber.has(n));
  // 取得集合の祖先 (parent) を、null か取得済みに届くまで足す (工程への所属を導くため)。
  for (let round = 0; pending.length > 0; round += 1) {
    if (round >= MAX_ANCESTOR_ROUNDS) throw new Error("roadmap next: ancestors are too deep");
    const sorted = [...new Set(pending)].sort((a, b) => a - b);
    for (const issue of fetchByNumbers(graphql, budget, sorted)) byNumber.set(issue.number, issue);
    for (const n of sorted) if (!byNumber.has(n)) missing.add(n);
    pending = [...byNumber.values()]
      .map((i) => i.parent)
      .filter((p): p is number => p !== null && !byNumber.has(p) && !missing.has(p));
  }
  const issues = [...byNumber.values()].sort((a, b) => a.number - b.number);
  const derived = await (options.derive ?? deriveStageMembers)(
    roadmap,
    indexedSubIssueSource(issues),
  );
  if (!derived.ok) throw new Error("roadmap next: stage members are unavailable");
  const members: StageMembers = {};
  for (const stage of derived.stages) members[stage.id] = stage.members ?? [];
  const entryStatus: Record<string, EntryStatus> = {};
  const stageById = (id: string) => roadmap.stages.find((s) => s.id === id);
  for (const stage of roadmap.stages) {
    entryStatus[stage.id] = evaluateStageEntry(stage, {
      runCommand: options.runCommand,
      // L6 §4.1 の 5: 証跡の読み方が束縛されるまで、oracle の入口の条件は unknown (fail-close)。
      oracleVerdict: () => "unknown",
      parentIssueState: (n) => byNumber.get(n)?.state ?? "unknown",
      stageById,
      // L6 §4.1: 入口の評価全体の 30 秒は、注入した時計で実際の経過から求める (#2228)。
      nowMs: options.clock,
    });
  }
  const open = issues.filter((i) => i.state === "OPEN");
  return {
    input: {
      issues,
      roadmap,
      members,
      entryStatus,
      startStatus: options.startCheck(open),
      prs,
      unplannedPrFailAfter: null,
      exemptLabels: [...DEFAULT_EXEMPT_LABELS],
    },
    stalls: stallsWithin(options, budget),
  };
}

// ---- 実 port ----

const GH_MAX_BUFFER_BYTES = 64 * 1024 * 1024;

/**
 * `gh api graphql`。repo は `{owner}` / `{repo}` の placeholder で gh に解決させる。
 * `NOT_FOUND` の error (番号指定で存在しない Issue) だけを許し、それ以外の error は throw する。
 */
export function createGhGraphqlRunner(cwd: string): GraphqlRunner {
  return (query, variables, timeoutMs) => {
    const args = ["api", "graphql", "-F", "owner={owner}", "-F", "name={repo}"];
    args.push("-f", `query=${query}`);
    for (const [key, value] of Object.entries(variables)) args.push("-f", `${key}=${value}`);
    let output: string;
    try {
      output = execFileSync("gh", args, {
        cwd,
        encoding: "utf8",
        timeout: timeoutMs,
        env: ghCommandEnv(process.env),
        maxBuffer: GH_MAX_BUFFER_BYTES,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      // GraphQL の部分 error (NOT_FOUND) でも gh は非 0 で終わる。応答が JSON なら下で判定する。
      output = String((error as { stdout?: unknown }).stdout ?? "");
      if (output.trim() === "") throw error;
    }
    const parsed = JSON.parse(output) as unknown;
    const errors = list(record(parsed).errors).map(record);
    if (errors.some((e) => e.type !== "NOT_FOUND")) throw new Error("roadmap next: GraphQL errors");
    return parsed;
  };
}

/**
 * 入口の command を shell を通さずに実行する (L6 §4.1 の 2)。`argv[0] = ut-tdd` は、実行中の CLI の
 * 入口 (`process.execPath` と `cliEntry`。既定は `process.argv[1]`) で起動する。
 */
export function createEntryCommandRunner(
  cwd: string,
  cliEntry: string | undefined = process.argv[1],
): EntryDeps["runCommand"] {
  return (argv, timeoutMs) => {
    const [head, ...rest] = argv;
    if (head === undefined) return "error";
    if (head === "ut-tdd" && cliEntry === undefined) return "error";
    const [file, args] =
      head === "ut-tdd" ? [process.execPath, [cliEntry as string, ...rest]] : [head, rest];
    const run = spawnSync(file, args, {
      cwd,
      timeout: timeoutMs,
      shell: false,
      stdio: "ignore",
      windowsHide: true,
    });
    if ((run.error as { code?: string } | undefined)?.code === "ETIMEDOUT") return "timeout";
    if (run.error !== undefined || run.status === null) return "error";
    return { exit: run.status };
  };
}

/** FR-005 の検査の実 port が無い間の既定。全件 unknown (候補にしない。L6 §10 Q2)。 */
export function unknownStartCheck(issues: IssueSnapshot[]): Record<number, StartStatus> {
  const result: Record<number, StartStatus> = {};
  for (const issue of issues) result[issue.number] = "unknown";
  return result;
}

/**
 * FR-083 の取得と `formatStallLines`。取得の予算 (`remainingMs`) で打ち切る。取得できない、または
 * FR-083 自身のキャッシュの古い結果 (stale) は null (古い滞留を新しい取得時刻で保存しない)。
 */
export function stallLinesFrom(
  ports: StallLoadPorts,
  nowMs: number,
  remainingMs: number,
): string[] | null {
  const clamped: StallLoadPorts = {
    ...ports,
    fetchGithub: (timeoutMs) => ports.fetchGithub(Math.min(timeoutMs, remainingMs)),
  };
  const loaded = loadStalls(clamped, nowMs);
  return "unavailable" in loaded || loaded.stale ? null : formatStallLines(loaded.items);
}

export interface RoadmapNextPortOptions {
  graphql?: GraphqlRunner;
  clock?: () => number;
  startCheck?: FetchOptions["startCheck"];
  runCommand?: EntryDeps["runCommand"];
  stallPorts?: StallLoadPorts;
  derive?: typeof deriveStageMembers;
}

/** `loadRoadmapNext` に渡す実 port。snapshot は `<repoRoot>/.ut-tdd/state/roadmap-snapshot.json`。 */
export function createRoadmapNextPorts(
  repoRoot: string,
  roadmap: Roadmap,
  options: RoadmapNextPortOptions = {},
): RoadmapNextPorts {
  const clock = options.clock ?? Date.now;
  const path = join(repoRoot, ROADMAP_SNAPSHOT_RELATIVE_PATH);
  return {
    clock,
    fetchInput: (timeoutMs) =>
      fetchRoadmapNextInput(
        {
          graphql: options.graphql ?? createGhGraphqlRunner(repoRoot),
          roadmap,
          clock,
          startCheck: options.startCheck ?? unknownStartCheck,
          runCommand: options.runCommand ?? createEntryCommandRunner(repoRoot),
          stalls: (left) =>
            stallLinesFrom(options.stallPorts ?? createStallPorts(repoRoot), clock(), left),
          derive: options.derive,
        },
        timeoutMs,
      ),
    readSnapshot: () => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return undefined;
      }
    },
    writeSnapshot: (text) => {
      mkdirSync(dirname(path), { recursive: true });
      const temporary = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
      writeFileSync(temporary, text, "utf8");
      renameSync(temporary, path);
    },
  };
}
