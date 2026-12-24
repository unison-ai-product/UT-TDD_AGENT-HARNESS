/**
 * PO 指示の Issue の取得と snapshot (issue #3039)。
 * 契約は dev/docs/design/harness/L6-function-design/po-directive-tracking.md §4.1・§6。
 * 取得は途中で失敗すれば throw し、部分の結果を返さない。判定は po-directive.ts の純粋関数が持つ。
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { extractIssueRefs } from "../feedback/merge-hold.ts";
import { GIT_TIMEOUT_MS, isGitTimeout } from "../shared/git-timeout.ts";
import {
  DIRECTIVE_LABEL,
  type DirectiveComment,
  type DirectiveFact,
  type DirectiveMark,
  type DirectivePr,
  type DirectiveResult,
  meaningful,
  parseDirectiveMarks,
  SUCCESSOR_PATTERN,
} from "./po-directive.ts";
import type { GraphqlRunner } from "./stall-inputs.ts";

const FETCH_TIMEOUT_MS = 30_000;
const MAX_PAGES = 10;
const MAIN_REF = "refs/remotes/origin/main";
const SNAPSHOT_VERSION = "po-directives.v1";

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const record = (value: unknown): Json => (isRecord(value) ? value : {});
const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);
const isBooleanOrNull = (value: unknown): boolean => value === null || typeof value === "boolean";

// ---- 取得 (L6 §6.1) ----

const PAGE_INFO = "pageInfo{hasNextPage endCursor}";
const COMMENT_NODES = "nodes{authorAssociation createdAt body}";
const PR_FIELDS =
  "number state isDraft createdAt mergedAt mergeCommit{oid} body repository{nameWithOwner} commits(last:1){nodes{commit{committedDate}}}";
const TIMELINE_ARGS = "itemTypes:[CROSS_REFERENCED_EVENT,REFERENCED_EVENT,REOPENED_EVENT]";
const TIMELINE_NODES = `nodes{__typename ...on CrossReferencedEvent{source{__typename ...on PullRequest{${PR_FIELDS}}}} ...on ReferencedEvent{createdAt isCrossRepository} ...on ReopenedEvent{createdAt}}`;
const ISSUE_FIELDS = `id number title state stateReason createdAt closedAt repository{nameWithOwner} labels(first:50){${PAGE_INFO} nodes{name}} comments(first:100){${PAGE_INFO} ${COMMENT_NODES}} timelineItems(first:100,${TIMELINE_ARGS}){${PAGE_INFO} ${TIMELINE_NODES}}`;
const ISSUES_QUERY = `query($owner:String!,$name:String!,$cursor:String){repository(owner:$owner,name:$name){issues(labels:["${DIRECTIVE_LABEL}"],states:[OPEN,CLOSED],first:25,after:$cursor){${PAGE_INFO} nodes{${ISSUE_FIELDS}}}}}`;
const MORE_QUERIES = {
  comments: `query($id:ID!,$cursor:String){node(id:$id){...on Issue{comments(first:100,after:$cursor){${PAGE_INFO} ${COMMENT_NODES}}}}}`,
  timelineItems: `query($id:ID!,$cursor:String){node(id:$id){...on Issue{timelineItems(first:100,after:$cursor,${TIMELINE_ARGS}){${PAGE_INFO} ${TIMELINE_NODES}}}}}`,
};

/** `ancestor` が `descendant` に含まれるか。確かめられなければ `null`。 */
export type AncestorCheck = (
  ancestor: string,
  descendant: string,
  timeoutMs: number,
) => boolean | null;

/** 残りの予算を渡し済みの `AncestorCheck`。 */
type BudgetedCheck = (ancestor: string, descendant: string) => boolean | null;

export interface DirectiveFetchPorts {
  graphql: GraphqlRunner;
  isAncestor: AncestorCheck;
  clock: () => number;
}

export function createAncestorCheck(repoRoot: string): AncestorCheck {
  return (ancestor, descendant, timeoutMs) => {
    const args = ["-C", repoRoot, "merge-base", "--is-ancestor", ancestor, descendant];
    const { status, error } = spawnSync("git", args, {
      stdio: "ignore",
      timeout: Math.min(timeoutMs, GIT_TIMEOUT_MS.local),
      windowsHide: true,
    });
    // 時間切れは「確かめられない」ではなく取得の失敗とする (L6 §6.1)。
    if (isGitTimeout(error)) throw new Error("po-directives: git timeout");
    return status === 0 ? true : status === 1 ? false : null;
  };
}

function text(value: unknown, label: string): string {
  if (!isText(value)) throw new Error(`po-directives: ${label} is missing`);
  return value;
}

function nodesOf(connection: Json, label: string): Json[] {
  if (!Array.isArray(connection.nodes) || !isRecord(connection.pageInfo))
    throw new Error(`po-directives: ${label} response is missing`);
  return connection.nodes.map(record);
}

/** cursor を最後まで辿る。`first` を与えると、取得済みの 1 ページ目として数える。 */
function collectPages(
  label: string,
  fetchPage: (cursor: Record<string, string>) => unknown,
  first?: unknown,
): Json[] {
  const nodes: Json[] = [];
  let connection = record(first ?? fetchPage({}));
  for (let page = 1; ; page += 1) {
    nodes.push(...nodesOf(connection, label));
    const pageInfo = record(connection.pageInfo);
    if (pageInfo.hasNextPage !== true) return nodes;
    if (page === MAX_PAGES) throw new Error(`po-directives: ${label} exceeds ${MAX_PAGES} pages`);
    connection = record(fetchPage({ cursor: text(pageInfo.endCursor, `${label} cursor`) }));
  }
}

function toPr(source: Json): DirectivePr {
  const [last] = nodesOf({ pageInfo: {}, ...record(source.commits) }, "PR commits");
  const { state } = source;
  if (state !== "OPEN" && state !== "CLOSED" && state !== "MERGED")
    throw new Error("po-directives: PR state is missing");
  return {
    number: Number(source.number),
    state,
    isDraft: source.isDraft === true,
    createdAt: text(source.createdAt, "PR createdAt"),
    mergedAt: isText(source.mergedAt) ? source.mergedAt : null,
    mergeCommit: isRecord(source.mergeCommit) ? text(source.mergeCommit.oid, "merge commit") : null,
    lastCommitAt: last === undefined ? null : text(record(last.commit).committedDate, "PR commit"),
  };
}

/** 同じ repo の PR のうち、本文がこの Issue を参照するもの。同じ PR からの複数の参照は 1 件にする。 */
function referencingPrs(issue: Json, timeline: Json[]): DirectivePr[] {
  const { nameWithOwner } = record(issue.repository);
  const found = new Map<number, DirectivePr>();
  for (const event of timeline) {
    const source = record(event.source);
    if (source.__typename !== "PullRequest") continue;
    if (record(source.repository).nameWithOwner !== nameWithOwner) continue;
    if (!extractIssueRefs(text(source.body, "PR body")).includes(Number(issue.number))) continue;
    const pr = toPr(source);
    found.set(pr.number, pr);
  }
  return [...found.values()];
}

/** L6 §4.1: 証拠のコメントとの前後では外さず、close までに最後に merge された PR を選ぶ。 */
function lastMergedPr(prs: DirectivePr[], closedAt: string | null): DirectivePr | undefined {
  const limit = closedAt === null ? Number.POSITIVE_INFINITY : Date.parse(closedAt);
  const mergedMs = (pr: DirectivePr) => Date.parse(pr.mergedAt ?? "");
  return prs
    .filter((pr) => pr.state === "MERGED" && mergedMs(pr) <= limit)
    .sort((a, b) => mergedMs(b) - mergedMs(a))[0];
}

function checkEvidence(
  mark: DirectiveMark,
  merged: DirectivePr | undefined,
  isAncestor: BudgetedCheck,
): DirectiveMark {
  if (mark.kind !== "evidence") return mark;
  const contains = (commit: string | null) =>
    commit === null ? null : isAncestor(commit, mark.main);
  return {
    ...mark,
    onMain: isAncestor(mark.main, MAIN_REF),
    containsMerged: merged === undefined ? true : contains(merged.mergeCommit),
  };
}

function toComment(node: Json): DirectiveComment {
  return {
    authorAssociation: text(node.authorAssociation, "authorAssociation"),
    createdAt: text(node.createdAt, "comment createdAt"),
    body: text(node.body, "comment body"),
  };
}

function toFact(
  issue: Json,
  connections: { comments: Json[]; timeline: Json[] },
  isAncestor: BudgetedCheck,
): DirectiveFact {
  const { comments, timeline } = connections;
  const { number, state } = issue;
  if (!Number.isInteger(number) || (state !== "OPEN" && state !== "CLOSED"))
    throw new Error("po-directives: issue is incomplete");
  const labels = record(issue.labels);
  if (record(labels.pageInfo).hasNextPage === true)
    throw new Error("po-directives: labels are incomplete");
  const timesOf = (type: string) =>
    timeline
      .filter((event) => event.__typename === type && event.isCrossRepository !== true)
      .map((event) => text(event.createdAt, type));
  const prs = referencingPrs(issue, timeline);
  const closedAt = isText(issue.closedAt) ? issue.closedAt : null;
  const merged = lastMergedPr(prs, closedAt);
  return {
    number: number as number,
    title: text(issue.title, "title"),
    state,
    stateReason: isText(issue.stateReason) ? issue.stateReason : null,
    createdAt: text(issue.createdAt, "createdAt"),
    closedAt,
    // timeline は古い順に返る。
    reopenedAt: timesOf("ReopenedEvent").at(-1) ?? null,
    labels: nodesOf(labels, "labels").map((label) => text(label.name, "label")),
    marks: parseDirectiveMarks(comments.map(toComment)).map((mark) =>
      checkEvidence(mark, merged, isAncestor),
    ),
    prs,
    commitRefs: timesOf("ReferencedEvent"),
  };
}

export function fetchDirectiveFacts(ports: DirectiveFetchPorts): DirectiveFact[] {
  const deadline = ports.clock() + FETCH_TIMEOUT_MS;
  const remaining = (): number => {
    const left = deadline - ports.clock();
    if (left <= 0) throw new Error("po-directives: fetch timeout");
    return left;
  };
  const isAncestor: BudgetedCheck = (ancestor, descendant) =>
    ports.isAncestor(ancestor, descendant, remaining());
  const request = (query: string, variables: Record<string, string>): Json => {
    const response = record(ports.graphql(query, variables, remaining()));
    if (Array.isArray(response.errors) && response.errors.length > 0)
      throw new Error("po-directives: GraphQL errors");
    return record(response.data);
  };
  const issues = collectPages(
    "issues",
    (cursor) => record(request(ISSUES_QUERY, cursor).repository).issues,
  );
  const facts = issues.map((issue) => {
    const all = (field: keyof typeof MORE_QUERIES) =>
      collectPages(
        field,
        (cursor) =>
          record(request(MORE_QUERIES[field], { id: text(issue.id, "id"), ...cursor }).node)[field],
        record(issue[field]),
      );
    const connections = { comments: all("comments"), timeline: all("timelineItems") };
    return toFact(issue, connections, isAncestor);
  });
  // 最後の取得か判定で予算を使い切った結果も返さない。
  remaining();
  return facts;
}

// ---- snapshot (L6 §6.2) ----

export interface DirectiveSnapshot {
  schema_version: typeof SNAPSHOT_VERSION;
  repository: string;
  fetchedAt: string;
  facts: DirectiveFact[];
}

/** snapshot の置き場と repository を決める project (`requireProjectMemoryRoot` の結果)。 */
export interface DirectiveProject {
  readonly canonicalProjectRoot: string;
  readonly projectId: string;
}

export const directiveSnapshotPath = (canonicalProjectRoot: string): string =>
  join(canonicalProjectRoot, ".ut-tdd", "state", "po-directives.json");

/** parseDirectiveMarks が作る値の形。空の決まり文句は空文字に正規化されている。 */
const isNormalized = (value: unknown): value is string =>
  isText(value) && meaningful(value) === value;

function isMark(value: unknown): value is DirectiveMark {
  if (!isRecord(value) || !isText(value.at)) return false;
  if (value.kind === "evidence")
    return (
      isText(value.main) &&
      /^[0-9a-f]{40}$/.test(value.main) &&
      isNormalized(value.result) &&
      value.result !== "" &&
      isBooleanOrNull(value.onMain) &&
      isBooleanOrNull(value.containsMerged)
    );
  if (value.kind === "stop") {
    // missing は、値の空いた項目の名前だけを並べたもの (parseDirectiveMarks の形)。
    const empty = ["reason", "resume"].filter((key) => value[key] === "");
    return (
      isNormalized(value.reason) &&
      isNormalized(value.resume) &&
      JSON.stringify(value.missing) === JSON.stringify(empty)
    );
  }
  return (
    (value.kind === "superseded" && isText(value.by) && SUCCESSOR_PATTERN.test(value.by)) ||
    (value.kind === "malformed" && isText(value.line))
  );
}

function isPr(value: unknown): value is DirectivePr {
  return (
    isRecord(value) &&
    Number.isInteger(value.number) &&
    (value.state === "OPEN" || value.state === "CLOSED" || value.state === "MERGED") &&
    typeof value.isDraft === "boolean" &&
    isText(value.createdAt) &&
    [value.mergedAt, value.mergeCommit, value.lastCommitAt].every(isTextOrNull)
  );
}

function isFact(value: unknown): value is DirectiveFact {
  const every = (items: unknown, check: (item: unknown) => boolean) =>
    Array.isArray(items) && items.every(check);
  return (
    isRecord(value) &&
    Number.isInteger(value.number) &&
    (value.state === "OPEN" || value.state === "CLOSED") &&
    [value.title, value.createdAt].every(isText) &&
    [value.stateReason, value.closedAt, value.reopenedAt].every(isTextOrNull) &&
    every(value.labels, isText) &&
    every(value.commitRefs, isText) &&
    every(value.marks, isMark) &&
    every(value.prs, isPr)
  );
}

/** 読めない理由を区別して返す。throw しない。 */
export function readDirectiveSnapshot(project: DirectiveProject): DirectiveResult {
  let raw: string;
  try {
    raw = readFileSync(directiveSnapshotPath(project.canonicalProjectRoot), "utf8");
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return { ok: false, reason: missing ? "snapshot-missing" : "snapshot-unreadable" };
  }
  let value: Json;
  try {
    value = record(JSON.parse(raw));
  } catch {
    return { ok: false, reason: "snapshot-invalid" };
  }
  if (value.schema_version !== SNAPSHOT_VERSION) return { ok: false, reason: "snapshot-version" };
  if (value.repository !== project.projectId) return { ok: false, reason: "snapshot-repository" };
  const { fetchedAt, facts } = value;
  if (!isText(fetchedAt) || !Array.isArray(facts) || !facts.every(isFact))
    return { ok: false, reason: "snapshot-invalid" };
  return { ok: true, fetchedAt, facts };
}

export function createDirectiveSnapshot(
  project: DirectiveProject,
  fetched: { fetchedAt: string; facts: DirectiveFact[] },
): DirectiveSnapshot {
  return { schema_version: SNAPSHOT_VERSION, repository: project.projectId, ...fetched };
}

/** 一時 file から rename する。既にある snapshot の取得時刻が新しければ書かない。 */
export function writeDirectiveSnapshot(
  project: DirectiveProject,
  snapshot: DirectiveSnapshot,
): void {
  const existing = readDirectiveSnapshot(project);
  if (existing.ok && Date.parse(existing.fetchedAt) > Date.parse(snapshot.fetchedAt)) return;
  const path = directiveSnapshotPath(project.canonicalProjectRoot);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(snapshot)}\n`, "utf8");
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
