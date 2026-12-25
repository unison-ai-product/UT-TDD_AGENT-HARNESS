import type { GraphqlRunner } from "../../../src/handover/stall-inputs.ts";
import { ago, DAY, HOUR } from "./po-directive-fixture.ts";

export const REPOSITORY = "fixture/po-directive";

export interface FakeIssue {
  id: string;
  number: number;
  comments: unknown[];
  timeline: unknown[];
  [field: string]: unknown;
}

export const issueNode = (number: number, input: Partial<FakeIssue> = {}): FakeIssue => ({
  id: `issue-${number}`,
  number,
  title: `指示 ${number}`,
  state: "OPEN",
  stateReason: null,
  createdAt: ago(10 * DAY),
  closedAt: null,
  labels: ["po-directive"],
  comments: [],
  timeline: [],
  ...input,
});

/** この Issue を `Refs` する PR からの相互参照。`mergedAt` を与えると merge 済みにする。 */
export function crossReference(
  issue: number,
  input: {
    number?: number;
    body?: string;
    repository?: string;
    mergedAt?: string;
    mergeCommit?: string;
  } = {},
): unknown {
  return {
    __typename: "CrossReferencedEvent",
    source: {
      __typename: "PullRequest",
      number: input.number ?? 90,
      state: input.mergedAt === undefined ? "OPEN" : "MERGED",
      isDraft: false,
      createdAt: ago(5 * HOUR),
      mergedAt: input.mergedAt ?? null,
      mergeCommit: input.mergeCommit === undefined ? null : { oid: input.mergeCommit },
      body: input.body ?? `Refs #${issue}`,
      repository: { nameWithOwner: input.repository ?? REPOSITORY },
      commits: { nodes: [{ commit: { committedDate: ago(5 * HOUR) } }] },
    },
  };
}

/** cursor でページを返す GraphQL の代役。1 ページの件数を `pageSize` に絞る。 */
export function fakeGraphql(
  issues: FakeIssue[],
  options: {
    pageSize?: number;
    failAtCall?: number;
    errors?: unknown[];
    clock?: () => number;
  } = {},
): GraphqlRunner {
  const size = options.pageSize ?? 100;
  let calls = 0;
  const page = (items: unknown[], cursor: string | undefined) => {
    const start = Number(cursor ?? 0);
    const end = start + size;
    return {
      pageInfo: { hasNextPage: end < items.length, endCursor: String(end) },
      nodes: items.slice(start, end),
    };
  };
  const expand = (issue: FakeIssue) => ({
    ...issue,
    repository: { nameWithOwner: REPOSITORY },
    labels: {
      pageInfo: { hasNextPage: false },
      nodes: (issue.labels as string[]).map((name) => ({ name })),
    },
    comments: page(issue.comments, undefined),
    timelineItems: page(issue.timeline, undefined),
  });
  return (query, variables) => {
    calls += 1;
    if (calls === options.failAtCall) throw new Error("offline");
    const errors = options.errors === undefined ? {} : { errors: options.errors };
    if (variables.id === undefined) {
      const found = page(issues, variables.cursor);
      const nodes = (found.nodes as FakeIssue[]).map(expand);
      return { data: { repository: { issues: { ...found, nodes } } }, ...errors };
    }
    const issue = issues.find((candidate) => candidate.id === variables.id);
    if (issue === undefined) throw new Error(`unknown node ${variables.id}`);
    const field = query.includes("timelineItems(") ? "timelineItems" : "comments";
    const items = field === "comments" ? issue.comments : issue.timeline;
    return { data: { node: { [field]: page(items, variables.cursor) } }, ...errors };
  };
}
