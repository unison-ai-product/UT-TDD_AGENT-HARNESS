/**
 * 滞留の検出の入力の取得 (UTV4-FR-083、L6 stall-detection.md §8.2)。
 * `gh api graphql` の応答を `StallGithubSnapshot` に変換する純粋関数 `toGithubSnapshot`、ページ分割を
 * 辿る `fetchGithubSnapshot`、`loadStalls` に渡す実 port の `createStallPorts` を持つ。
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseZonedTimestamp } from "../feedback/review-receipt-match.ts";
import { ghCommandEnv } from "../github/gh-command.ts";
import type { StallComment, StallIssue, StallPr } from "./stall-detection.ts";
import type { StallCache, StallGithubSnapshot, StallLoadPorts } from "./stall-load.ts";

const MAX_PAGES = 5;
const MAX_COMMENTS = 100;
const CACHE_SCHEMA_VERSION = 1;
const CACHE_RELATIVE_PATH = join(".ut-tdd", "state", "stall-input-cache.json");
const GH_MAX_BUFFER_BYTES = 64 * 1024 * 1024;
const PR_BATCH_SIZE = 20;

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function nodesOf(connection: unknown): Json[] {
  return list(record(connection).nodes).map(record);
}

function toComments(connection: unknown): StallComment[] {
  return nodesOf(connection)
    .slice(-MAX_COMMENTS)
    .map((node) => ({
      author: text(record(node.author).login),
      createdAt: text(node.createdAt),
      body: text(node.body),
    }));
}

/** 時刻の文字列のうち、最も遅い / 早いものを返す。不正な時刻は無視する。 */
function pickTime(values: unknown[], pick: "latest" | "earliest"): string | undefined {
  let best: { at: number; value: string } | undefined;
  for (const value of values) {
    const at = parseZonedTimestamp(value);
    if (at === undefined || typeof value !== "string") continue;
    const better = best === undefined || (pick === "latest" ? at > best.at : at < best.at);
    if (better) best = { at, value };
  }
  return best?.value;
}

/** 現在の head の commit の check suite の最も早い作成時刻と、最新の force push の遅い方。 */
function headChangedAt(node: Json, commit: Json): string | null {
  const forcePushed = nodesOf(node.timelineItems)
    .filter((item) => item.__typename === "HeadRefForcePushedEvent")
    .map((item) => item.createdAt);
  const suiteCreated = pickTime(
    nodesOf(commit.checkSuites).map((suite) => suite.createdAt),
    "earliest",
  );
  const latestPush = pickTime(forcePushed, "latest");
  return pickTime([latestPush, suiteCreated], "latest") ?? null;
}

function requiredChecks(headSha: string, commit: Json): StallPr["requiredChecks"] {
  const contexts = nodesOf(record(record(commit.statusCheckRollup).contexts));
  const required = contexts.filter((context) => context.isRequired === true);
  const succeeded = (context: Json) =>
    context.__typename === "CheckRun"
      ? context.conclusion === "SUCCESS"
      : context.state === "SUCCESS";
  const times = required.map((context) =>
    context.__typename === "CheckRun" ? context.completedAt : context.createdAt,
  );
  const parsed = times.map((value) => parseZonedTimestamp(value));
  const complete = required.length > 0 && parsed.every((value) => value !== undefined);
  return {
    headSha,
    allSuccess: required.length > 0 && required.every(succeeded),
    completedAt: complete ? (pickTime(times, "latest") ?? null) : null,
  };
}

function toPr(node: Json): StallPr {
  const headRefOid = text(node.headRefOid);
  const commit = record(record(nodesOf(node.commits)[0]).commit);
  const headSha = text(commit.oid) || headRefOid;
  const createdAt = text(node.createdAt);
  const readyEvents = nodesOf(node.timelineItems)
    .filter((item) => item.__typename === "ReadyForReviewEvent")
    .map((item) => item.createdAt);
  return {
    number: Number(node.number),
    state: node.state as StallPr["state"],
    isDraft: node.isDraft === true,
    headSha: headRefOid || headSha,
    headChangedAt: headChangedAt(node, commit),
    createdAt,
    readyAt: pickTime(readyEvents, "latest") ?? createdAt,
    mergeable: node.mergeable as StallPr["mergeable"],
    labels: nodesOf(node.labels).map((label) => text(label.name)),
    requiredChecks: requiredChecks(headSha, commit),
    comments: toComments(node.comments),
  };
}

/** L6 §8.2: GraphQL の応答 (PR と Issue の node) を StallInput の GitHub の部分に変換する。 */
export function toGithubSnapshot(raw: {
  pullRequests: unknown[];
  issues: unknown[];
}): StallGithubSnapshot {
  return {
    prs: raw.pullRequests
      .map(record)
      .filter((node) => node.state === "OPEN")
      .map(toPr),
    issues: raw.issues
      .map(record)
      .filter((node) => node.state === "OPEN")
      .map(
        (node): StallIssue => ({
          number: Number(node.number),
          state: "OPEN",
          comments: toComments(node.comments),
        }),
      ),
  };
}

export type GraphqlRunner = (
  query: string,
  variables: Record<string, string>,
  timeoutMs: number,
) => unknown;

export interface RepositorySlug {
  owner: string;
  name: string;
}

interface Budget {
  clock: () => number;
  deadline: number;
}

function remaining(budget: Budget): number {
  const left = budget.deadline - budget.clock();
  if (left <= 0) throw new Error("stall fetch timeout");
  return left;
}

function connectionOf(response: unknown, field: string): Json {
  const data = record(record(response).data);
  return record(field === "search" ? data.search : record(data.repository)[field]);
}

/** cursor を最後まで辿る。上限のページ数を超える、または 1 ページでも失敗したら throw する。 */
function collectPages(
  run: GraphqlRunner,
  budget: Budget,
  spec: { query: string; variables: Record<string, string>; field: string },
): Json[] {
  const nodes: Json[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const variables: Record<string, string> = { ...spec.variables };
    if (cursor !== undefined) variables.cursor = cursor;
    const connection = connectionOf(run(spec.query, variables, remaining(budget)), spec.field);
    nodes.push(...nodesOf(connection));
    const pageInfo = record(connection.pageInfo);
    if (pageInfo.hasNextPage !== true) return nodes;
    cursor = text(pageInfo.endCursor);
    if (!cursor) throw new Error("stall fetch: pagination cursor is missing");
  }
  throw new Error(`stall fetch: ${spec.field} exceeds ${MAX_PAGES} pages`);
}

const PR_NUMBERS_QUERY = `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{number}}}}`;
const ISSUES_QUERY = `query($q:String!,$cursor:String){search(query:$q,type:ISSUE,first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{...on Issue{number state comments(last:${MAX_COMMENTS}){nodes{author{login} createdAt body}}}}}}`;

function prFragment(number: number): string {
  return `p${number}:pullRequest(number:${number}){number state isDraft createdAt mergeable headRefOid labels(first:50){pageInfo{hasNextPage} nodes{name}} comments(last:${MAX_COMMENTS}){nodes{author{login} createdAt body}} timelineItems(last:100,itemTypes:[HEAD_REF_FORCE_PUSHED_EVENT,READY_FOR_REVIEW_EVENT]){nodes{__typename ...on HeadRefForcePushedEvent{createdAt} ...on ReadyForReviewEvent{createdAt}}} commits(last:1){nodes{commit{oid checkSuites(first:100){pageInfo{hasNextPage} nodes{createdAt}} statusCheckRollup{contexts(first:100){pageInfo{hasNextPage} nodes{__typename ...on CheckRun{isRequired(pullRequestNumber:${number}) conclusion completedAt} ...on StatusContext{isRequired(pullRequestNumber:${number}) state createdAt}}}}}}}}`;
}

function incompleteConnections(node: Json): boolean {
  const commit = record(record(nodesOf(node.commits)[0]).commit);
  const contexts = record(record(commit.statusCheckRollup).contexts);
  return [node.labels, commit.checkSuites, contexts].some(
    (connection) => record(record(connection).pageInfo).hasNextPage === true,
  );
}

function fetchPullRequests(run: GraphqlRunner, budget: Budget, slug: RepositorySlug): Json[] {
  const numbers = collectPages(run, budget, {
    query: PR_NUMBERS_QUERY,
    variables: { owner: slug.owner, name: slug.name },
    field: "pullRequests",
  })
    .map((node) => Number(node.number))
    .filter((number) => Number.isInteger(number) && number > 0);
  const found: Json[] = [];
  for (let start = 0; start < numbers.length; start += PR_BATCH_SIZE) {
    const batch = numbers.slice(start, start + PR_BATCH_SIZE);
    const query = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${batch.map(prFragment).join(" ")}}}`;
    const response = run(query, { owner: slug.owner, name: slug.name }, remaining(budget));
    const repository = record(record(record(response).data).repository);
    for (const number of batch) {
      const node = record(repository[`p${number}`]);
      if (node.number === undefined || incompleteConnections(node)) {
        throw new Error(`stall fetch: PR #${number} is incomplete`);
      }
      found.push(node);
    }
  }
  return found;
}

/** L6 §8.2: OPEN の PR と Issue を全件取る。途中までのデータは返さず、不完全なら throw する。 */
export function fetchGithubSnapshot(
  run: GraphqlRunner,
  slug: RepositorySlug,
  timing: { timeoutMs: number; clock: () => number },
): StallGithubSnapshot {
  const budget: Budget = { clock: timing.clock, deadline: timing.clock() + timing.timeoutMs };
  const pullRequests = fetchPullRequests(run, budget, slug);
  const issues = collectPages(run, budget, {
    query: ISSUES_QUERY,
    variables: { q: `repo:${slug.owner}/${slug.name} is:issue is:open "lane-request"` },
    field: "search",
  });
  return toGithubSnapshot({ pullRequests, issues });
}

function runGhGraphql(
  query: string,
  variables: Record<string, string>,
  timeoutMs: number,
): unknown {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [key, value] of Object.entries(variables)) args.push("-f", `${key}=${value}`);
  const output = execFileSync("gh", args, {
    encoding: "utf8",
    timeout: timeoutMs,
    env: ghCommandEnv(process.env),
    maxBuffer: GH_MAX_BUFFER_BYTES,
    windowsHide: true,
  });
  const parsed = JSON.parse(String(output)) as unknown;
  if (list(record(parsed).errors).length > 0) throw new Error("stall fetch: GraphQL errors");
  return parsed;
}

function repositorySlug(repoRoot: string): RepositorySlug {
  const remote = String(
    execFileSync("git", ["-C", repoRoot, "remote", "get-url", "origin"], {
      encoding: "utf8",
      timeout: 10_000,
      windowsHide: true,
    }),
  ).trim();
  const match = remote.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/i);
  if (!match?.[1] || !match[2]) throw new Error("origin remote is not a GitHub repository");
  return { owner: match[1], name: match[2] };
}

function readJsonFiles<T>(repoRoot: string, category: "requests" | "receipts"): T[] {
  const directory = join(repoRoot, ".ut-tdd", "review", category);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")) as T);
}

export interface StallPortOptions {
  run?: GraphqlRunner;
  clock?: () => number;
  slug?: RepositorySlug;
}

/** `loadStalls` に渡す実 port。キャッシュは `.ut-tdd/state/stall-input-cache.json` (入力だけ)。 */
export function createStallPorts(repoRoot: string, options: StallPortOptions = {}): StallLoadPorts {
  const run = options.run ?? runGhGraphql;
  const clock = options.clock ?? Date.now;
  const slugOf = () => options.slug ?? repositorySlug(repoRoot);
  const cachePath = join(repoRoot, CACHE_RELATIVE_PATH);
  const label = () => {
    const slug = slugOf();
    return `${slug.owner}/${slug.name}`;
  };
  return {
    fetchGithub: (timeoutMs) => fetchGithubSnapshot(run, slugOf(), { timeoutMs, clock }),
    readReviewRecords: () => ({
      reviewRequests: readJsonFiles(repoRoot, "requests"),
      reviewReceipts: readJsonFiles(repoRoot, "receipts"),
    }),
    readCache: (): StallCache | undefined => {
      try {
        const raw = record(JSON.parse(readFileSync(cachePath, "utf8")) as unknown);
        if (raw.schemaVersion !== CACHE_SCHEMA_VERSION || raw.repository !== label())
          return undefined;
        const github = record(raw.github);
        if (!Array.isArray(github.prs) || !Array.isArray(github.issues)) return undefined;
        return { fetchedAt: text(raw.fetchedAt), github: github as unknown as StallGithubSnapshot };
      } catch {
        return undefined;
      }
    },
    writeCache: (cache) => {
      mkdirSync(join(repoRoot, ".ut-tdd", "state"), { recursive: true });
      const body = { schemaVersion: CACHE_SCHEMA_VERSION, repository: label(), ...cache };
      const temporary = `${cachePath}.tmp`;
      writeFileSync(temporary, `${JSON.stringify(body)}\n`, "utf8");
      renameSync(temporary, cachePath);
    },
  };
}
