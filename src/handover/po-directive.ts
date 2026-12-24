/**
 * PO 指示の Issue (label `po-directive`) の完了と停止の検出 (issue #3039)。
 * 契約は dev/docs/design/harness/L6-function-design/po-directive-tracking.md §3・§4・§7.2。
 * 純粋関数だけを持つ。fs / network / 時計を読まない。取得と snapshot は po-directive-inputs.ts。
 */
import { parseZonedTimestamp } from "../feedback/review-receipt-match.ts";
import { authoredLines } from "../shared/comment-lines.ts";

/** L6 §4.3: 仮の値。1 日に 1 回の開店で、止まった次の開店に見えることを根拠にする。 */
export const DIRECTIVE_SILENT_STOP_MIN = 1_440;
export const DIRECTIVE_LABEL = "po-directive";

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const SILENT_STOP_MS = DIRECTIVE_SILENT_STOP_MIN * 60_000;
const STALE_SNAPSHOT_MS = MS_PER_DAY;
const TEXT_LIMIT = 120;
const HOLD_LABEL = "hold";
const REFRESH_COMMAND = "ut-tdd github po-directives";

export interface DirectiveComment {
  authorAssociation: string;
  createdAt: string;
  body: string;
}

export type DirectiveMark =
  | {
      kind: "evidence";
      at: string;
      main: string;
      result: string;
      /** `main` の commit が origin/main に含まれるか。`null` は確かめられない。 */
      onMain: boolean | null;
      /** close までに最後に merge された PR を `main` の commit が含むか。`null` は確かめられない。 */
      containsMerged: boolean | null;
    }
  | {
      kind: "stop";
      at: string;
      reason: string;
      resume: string;
      missing: Array<"reason" | "resume">;
    }
  | { kind: "superseded"; at: string; by: string }
  | { kind: "malformed"; at: string; line: string };

export interface DirectivePr {
  number: number;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  createdAt: string;
  mergedAt: string | null;
  mergeCommit: string | null;
  lastCommitAt: string | null;
}

export interface DirectiveFact {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
  createdAt: string;
  closedAt: string | null;
  reopenedAt: string | null;
  labels: string[];
  marks: DirectiveMark[];
  prs: DirectivePr[];
  commitRefs: string[];
}

// 並びは L6 §4.2 → §4.3 → §4.4 の表記の順。
const FINDING_KINDS = [
  "closed-without-evidence",
  "closed-without-successor",
  "stop-incomplete",
  "silent-stop",
  "mark-malformed",
  "data-incomplete",
  "no-targets",
] as const;
export type DirectiveFindingKind = (typeof FINDING_KINDS)[number];

export interface DirectiveFinding {
  kind: DirectiveFindingKind;
  /** 対象が 0 件の `no-targets` だけ `null`。 */
  number: number | null;
  title: string;
  detail: string;
}

export interface DirectiveStop {
  number: number;
  title: string;
  reason: string;
  resume: string;
  days: number;
}

export interface DirectiveReport {
  findings: DirectiveFinding[];
  stopped: DirectiveStop[];
  moving: Array<{ number: number; title: string }>;
}

export type DirectiveResult =
  | { ok: true; fetchedAt: string; facts: DirectiveFact[] }
  | { ok: false; reason: string };

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const EMPTY_VALUES = new Set(["", "未定", "なし", "不明", "tbd", "n/a", "-", "?"]);
/** 0 で始まる Issue 番号は受けない。`#010` が #10 自身を指すのに、別の Issue に見えるため。 */
export const SUCCESSOR_PATTERN = /^(?:#[1-9]\d*|V4D-\d+)$/;

/** 前後の空白を除いた値。空と、内容の無い決まり文句は空文字にする。 */
export function meaningful(value: string | undefined): string {
  const text = (value ?? "").trim();
  return EMPTY_VALUES.has(text.toLowerCase()) ? "" : text;
}

function parseStop(rest: string, at: string): DirectiveMark {
  const match = /^\s*(?:reason=(.*?))?(?:(?:^|\s+)resume=(.*))?$/.exec(rest);
  const reason = meaningful(match?.[1]);
  const resume = meaningful(match?.[2]);
  const missing: Array<"reason" | "resume"> = [];
  if (reason === "") missing.push("reason");
  if (resume === "") missing.push("resume");
  return { kind: "stop", at, reason, resume, missing };
}

function parseLine(line: string, at: string): DirectiveMark | undefined {
  if (!line.startsWith("po-directive-")) return undefined;
  const [, kind, rest = ""] = /^po-directive-([a-z]+):(.*)$/.exec(line) ?? [];
  if (kind === "stop") return parseStop(rest, at);
  if (kind === "evidence") {
    const match = /^\s*main=([0-9a-f]{40})\s+result=(.*)$/.exec(rest);
    const result = meaningful(match?.[2]);
    if (match?.[1] && result !== "")
      return { kind, at, main: match[1], result, onMain: null, containsMerged: null };
  }
  if (kind === "superseded") {
    const by = /^\s*by=(.*)$/.exec(rest)?.[1]?.trim() ?? "";
    if (SUCCESSOR_PATTERN.test(by)) return { kind, at, by };
  }
  return { kind: "malformed", at, line };
}

/** L6 §3。証拠の `onMain` と `containsMerged` は、git で確かめるまで `null` にする。 */
export function parseDirectiveMarks(comments: readonly DirectiveComment[]): DirectiveMark[] {
  return comments
    .filter((comment) => TRUSTED_ASSOCIATIONS.has(comment.authorAssociation))
    .flatMap((comment) =>
      authoredLines(comment.body)
        .map((line) => parseLine(line, comment.createdAt))
        .filter((mark) => mark !== undefined),
    );
}

type MarkOf<K extends DirectiveMark["kind"]> = Extract<DirectiveMark, { kind: K }>;

const time = (value: string): number => parseZonedTimestamp(value) ?? Number.NaN;

/** 時刻が最も遅い印。同じ時刻なら後に書かれた方。 */
function latest<K extends DirectiveMark["kind"]>(
  marks: readonly DirectiveMark[],
  kind: K,
): MarkOf<K> | undefined {
  let found: MarkOf<K> | undefined;
  for (const mark of marks) {
    if (mark.kind !== kind) continue;
    if (found === undefined || time(mark.at) >= time(found.at)) found = mark as MarkOf<K>;
  }
  return found;
}

/** 欠けている・解釈できない・未来の時刻を持つ最初の項目名。無ければ `undefined`。 */
function unreadableTime(fact: DirectiveFact, nowMs: number): string | undefined {
  const entries: Array<[string, string | null]> = [["createdAt", fact.createdAt]];
  if (fact.state === "CLOSED") entries.push(["closedAt", fact.closedAt]);
  if (fact.reopenedAt !== null) entries.push(["reopenedAt", fact.reopenedAt]);
  for (const mark of fact.marks) entries.push(["mark", mark.at]);
  for (const at of fact.commitRefs) entries.push(["commit", at]);
  for (const pr of fact.prs) {
    entries.push([`PR #${pr.number}`, pr.createdAt]);
    if (pr.state === "MERGED") entries.push([`PR #${pr.number}`, pr.mergedAt]);
    if (pr.isDraft) entries.push([`PR #${pr.number}`, pr.lastCommitAt]);
  }
  // NaN との比較は false になるので、読めない時刻もここで拾う。
  return entries.find(([, value]) => !(value !== null && time(value) <= nowMs))?.[0];
}

type Verdict =
  | { kind: DirectiveFindingKind; detail: string }
  | { kind: "stopped"; stop: MarkOf<"stop"> }
  | { kind: "moving" }
  | undefined;

function judgeClosed(fact: DirectiveFact, marks: readonly DirectiveMark[]): Verdict {
  if (fact.stateReason !== null && fact.stateReason !== "COMPLETED") {
    return latest(marks, "superseded") === undefined
      ? { kind: "closed-without-successor", detail: "missing" }
      : undefined;
  }
  const failed = (detail: string): Verdict => ({ kind: "closed-without-evidence", detail });
  const evidence = latest(marks, "evidence");
  if (evidence === undefined) return failed("missing");
  if (evidence.onMain === false) return failed("not-on-main");
  if (evidence.containsMerged === false) return failed("older-than-merge");
  if (evidence.onMain === null || evidence.containsMerged === null) return failed("unverifiable");
  return undefined;
}

/** 最新の停止の印。後に PR の作成・merge か証拠の印があれば、再開したとみなして返さない。 */
function activeStop(
  fact: DirectiveFact,
  marks: readonly DirectiveMark[],
): MarkOf<"stop"> | undefined {
  const stop = latest(marks, "stop");
  if (stop === undefined) return undefined;
  const after = (at: string | null) => at !== null && time(at) > time(stop.at);
  const resumed =
    fact.prs.some((pr) => after(pr.createdAt) || after(pr.mergedAt)) ||
    marks.some((mark) => mark.kind === "evidence" && after(mark.at));
  return resumed ? undefined : stop;
}

function lastMovement(fact: DirectiveFact, marks: readonly DirectiveMark[]): number {
  const moves = [fact.createdAt, fact.reopenedAt, ...fact.commitRefs];
  for (const mark of marks) if (mark.kind !== "malformed") moves.push(mark.at);
  for (const pr of fact.prs) {
    moves.push(pr.mergedAt);
    if (pr.state === "OPEN" && pr.isDraft) moves.push(pr.lastCommitAt);
  }
  return Math.max(...moves.filter((at) => at !== null).map(time));
}

function judgeOpen(fact: DirectiveFact, marks: readonly DirectiveMark[], nowMs: number): Verdict {
  const stop = activeStop(fact, marks);
  if (stop !== undefined) {
    return stop.missing.length === 0
      ? { kind: "stopped", stop }
      : { kind: "stop-incomplete", detail: stop.missing.join(",") };
  }
  if (fact.labels.includes(HOLD_LABEL))
    return { kind: "stop-incomplete", detail: "hold-label-without-mark" };
  if (fact.prs.some((pr) => pr.state === "OPEN" && !pr.isDraft)) return { kind: "moving" };
  const idleMs = nowMs - lastMovement(fact, marks);
  if (idleMs >= SILENT_STOP_MS)
    return { kind: "silent-stop", detail: `${Math.floor(idleMs / MS_PER_HOUR)}h` };
  return { kind: "moving" };
}

/** 自分の Issue を後継に指す取り下げの印は、形の違う印として扱う (L6 §3)。 */
function rejectSelfSuccessor(mark: DirectiveMark, number: number): DirectiveMark {
  return mark.kind === "superseded" && mark.by === `#${number}`
    ? { kind: "malformed", at: mark.at, line: `po-directive-superseded: by=${mark.by}` }
    : mark;
}

function judge(fact: DirectiveFact, marks: readonly DirectiveMark[], nowMs: number): Verdict {
  const unreadable = unreadableTime(fact, nowMs);
  if (unreadable !== undefined) return { kind: "data-incomplete", detail: unreadable };
  const reopened = fact.reopenedAt === null ? Number.NEGATIVE_INFINITY : time(fact.reopenedAt);
  const current = marks.filter((mark) => time(mark.at) >= reopened);
  if (fact.state !== "CLOSED") return judgeOpen(fact, current, nowMs);
  // 証拠と後継は閉じる前に書く (L6 §1)。閉じた後に書いた印で、その close を正常にしない。
  const closed = time(fact.closedAt ?? "");
  return judgeClosed(
    fact,
    current.filter((mark) => time(mark.at) <= closed),
  );
}

const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/** L6 §4。入力の順に依存しない一覧を返す。 */
export function classifyDirectives(
  facts: readonly DirectiveFact[],
  nowMs: number,
): DirectiveReport {
  const report: DirectiveReport = { findings: [], stopped: [], moving: [] };
  if (facts.length === 0) {
    const detail = `label ${DIRECTIVE_LABEL} の Issue が 0 件`;
    report.findings.push({ kind: "no-targets", number: null, title: "", detail });
  }
  for (const fact of facts) {
    const { number, title } = fact;
    const marks = fact.marks.map((mark) => rejectSelfSuccessor(mark, number));
    for (const mark of marks) {
      if (mark.kind === "malformed")
        report.findings.push({ kind: "mark-malformed", number, title, detail: mark.line });
    }
    const verdict = judge(fact, marks, nowMs);
    if (verdict === undefined) continue;
    if (verdict.kind === "moving") report.moving.push({ number, title });
    else if (verdict.kind === "stopped") {
      const { at, reason, resume } = verdict.stop;
      const days = Math.floor((nowMs - time(at)) / MS_PER_DAY);
      report.stopped.push({ number, title, reason, resume, days });
    } else report.findings.push({ kind: verdict.kind, number, title, detail: verdict.detail });
  }
  report.findings.sort(
    (a, b) =>
      FINDING_KINDS.indexOf(a.kind) - FINDING_KINDS.indexOf(b.kind) ||
      (a.number ?? 0) - (b.number ?? 0) ||
      compareText(a.detail, b.detail),
  );
  report.stopped.sort((a, b) => a.number - b.number);
  report.moving.sort((a, b) => a.number - b.number);
  return report;
}

/** 制御文字と改行を空白に替え、1 項目を 120 文字で切る。 */
function oneLine(text: string): string {
  return [...text.replace(/\p{Cc}/gu, " ")].slice(0, TEXT_LIMIT).join("");
}

/** L6 §7.2。finding と停止は件数で切らない。 */
export function formatDirectiveSection(result: DirectiveResult, nowMs: number): string[] {
  const ageMs = result.ok ? nowMs - time(result.fetchedAt) : Number.NaN;
  if (!result.ok || !(ageMs >= 0)) {
    const reason = result.ok ? "fetched-at-invalid" : oneLine(result.reason);
    return [`po-directives: 取得できなかった (${reason})。${REFRESH_COMMAND} で取得する`];
  }
  const { findings, stopped, moving } = classifyDirectives(result.facts, nowMs);
  const counts = `要対応 ${findings.length} / 停止中 ${stopped.length} / 進行中 ${moving.length}`;
  const lines = [`po-directives: ${counts} (取得 ${result.fetchedAt})`];
  if (ageMs >= STALE_SNAPSHOT_MS) {
    const hours = Math.floor(ageMs / MS_PER_HOUR);
    lines.push(`po-directives: 一覧が古い (${hours}h)。${REFRESH_COMMAND} で取り直す`);
  }
  for (const { kind, number, title, detail } of findings) {
    const target = number === null ? "" : ` #${number} ${oneLine(title)}`;
    lines.push(`  要対応 ${kind}${target} (${oneLine(detail)})`);
  }
  for (const { number, title, reason, resume, days } of stopped) {
    const why = `理由=${oneLine(reason)} 再開=${oneLine(resume)}`;
    lines.push(`  停止中 #${number} ${oneLine(title)} ${why} (${days}d)`);
  }
  return lines;
}
