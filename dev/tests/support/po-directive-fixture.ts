import type {
  DirectiveComment,
  DirectiveFact,
  DirectiveMark,
  DirectivePr,
} from "../../../src/handover/po-directive.ts";
import { parseDirectiveMarks } from "../../../src/handover/po-directive.ts";

// L7-po-directive-tracking-test-design.md §2。基準の時刻は固定し、時計を読まない。
export const T = Date.parse("2026-12-23T00:00:00Z");
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const SHA = "a".repeat(40);

/** 基準の時刻から `ms` だけ前の時刻。 */
export const ago = (ms: number): string => new Date(T - ms).toISOString();

export const comment = (
  body: string,
  createdAt: string = ago(HOUR),
  authorAssociation = "OWNER",
): DirectiveComment => ({ body, createdAt, authorAssociation });

/** 印の行を 1 件のコメントとして読む。証拠の印には git の確認の結果を付ける。 */
export function marks(
  line: string,
  at: string,
  checks: { onMain: boolean | null; containsMerged: boolean | null } = {
    onMain: true,
    containsMerged: true,
  },
): DirectiveMark[] {
  return parseDirectiveMarks([comment(line, at)]).map((mark) =>
    mark.kind === "evidence" ? { ...mark, ...checks } : mark,
  );
}

export const EVIDENCE = `po-directive-evidence: main=${SHA} result=一覧に 3 件が出た`;
export const STOP = "po-directive-stop: reason=上流の不具合 resume=#12 の合流";

export const pr = (input: Partial<DirectivePr> = {}): DirectivePr => ({
  number: 90,
  state: "OPEN",
  isDraft: false,
  createdAt: ago(5 * DAY),
  mergedAt: null,
  mergeCommit: null,
  lastCommitAt: ago(5 * DAY),
  ...input,
});

export const fact = (input: Partial<DirectiveFact> = {}): DirectiveFact => ({
  number: 10,
  title: "指示",
  state: "OPEN",
  stateReason: null,
  createdAt: ago(10 * DAY),
  closedAt: null,
  reopenedAt: null,
  labels: ["po-directive"],
  marks: [],
  prs: [],
  commitRefs: [],
  ...input,
});

export const closedFact = (input: Partial<DirectiveFact> = {}): DirectiveFact =>
  fact({ state: "CLOSED", stateReason: "COMPLETED", closedAt: ago(HOUR / 2), ...input });
