/**
 * `merge-hold` commit status の判定・書き込みと、`ut-tdd pr hold` / `release` (#2793)。
 * 契約は docs/design/harness/L6-function-design/merge-readiness-required-check.md §7。
 * gh は port で注入する (実体は merge-hold-status-github.ts)。判定そのものは merge-hold.ts の `evaluateHold`。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateHold, extractIssueRefs, type HoldFacts } from "./merge-hold.ts";

export const MERGE_HOLD_CONTEXT = "merge-hold";
export const HOLD_LABEL = "hold";
const DESCRIPTION_LIMIT = 140;

export interface HoldPrView {
  headRefOid: string;
  state: string;
}

export interface CommitStatusEntry {
  context: string;
  state: string;
  description: string;
}

export interface HoldStatusPorts {
  viewPullRequest: (pr: number) => HoldPrView;
  readHoldFacts: (pr: number) => HoldFacts;
  /** その SHA を head に持つ open な PR の番号 (status は SHA 単位なので、同じ head を共有する PR を全部見る)。 */
  listOpenPullRequestsWithHead: (sha: string) => number[];
  /** 新しい順。 */
  listCommitStatuses: (sha: string) => CommitStatusEntry[];
  createCommitStatus: (input: {
    sha: string;
    context: string;
    state: "success" | "failure";
    description: string;
  }) => void;
}

export interface HoldStatusResult {
  pr: number;
  head: string;
  state: "success" | "failure" | null;
  reason: string;
  written: boolean;
}

function normalizeFacts(facts: HoldFacts): string {
  return JSON.stringify({
    labels: [...facts.prLabels].sort(),
    issues: [...facts.issues]
      .map((issue) => ({ n: issue.number, s: issue.state, l: [...issue.labels].sort() }))
      .sort((a, b) => a.n - b.n),
    unreadable: [...facts.unreadable].sort((a, b) => a - b),
    readable: facts.labelsReadable,
  });
}

function safeReadFacts(ports: HoldStatusPorts, pr: number): HoldFacts {
  try {
    return ports.readHoldFacts(pr);
  } catch {
    return { prLabels: [], issues: [], unreadable: [], labelsReadable: false };
  }
}

function describe(reason: string, at: string): string {
  const suffix = ` at=${at}`;
  return `${reason.slice(0, DESCRIPTION_LIMIT - suffix.length)}${suffix}`;
}

/** description の `at=<t0>` を取り出す。無い・解釈できないときは null。 */
export function parseObservedAt(description: string): number | null {
  const match = /(?:^|\s)at=(\S+)/.exec(description);
  const time = match === null ? Number.NaN : Date.parse(match[1] ?? "");
  return Number.isNaN(time) ? null : time;
}

/** ページ送りで全件を集める。空の page か perPage 未満の page で止まる。 */
export function collectPaged<T>(
  fetchPage: (page: number) => T[],
  perPage: number,
  maxPages = 50,
): T[] {
  const all: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const entries = fetchPage(page);
    all.push(...entries);
    if (entries.length < perPage) break;
  }
  return all;
}

interface Observation {
  head: string;
  /** PR 番号 → 事実。対象は `pr` と、同じ head を共有する open な PR。 */
  facts: Map<number, HoldFacts>;
}

function observe(ports: HoldStatusPorts, pr: number): Observation {
  const head = ports.viewPullRequest(pr).headRefOid;
  const numbers = new Set([pr, ...ports.listOpenPullRequestsWithHead(head)]);
  const facts = new Map<number, HoldFacts>();
  for (const number of [...numbers].sort((a, b) => a - b)) {
    facts.set(number, safeReadFacts(ports, number));
  }
  return { head, facts };
}

function snapshot(observation: Observation): string {
  return JSON.stringify([
    observation.head,
    [...observation.facts].map(([number, facts]) => [number, normalizeFacts(facts)]),
  ]);
}

/** SHA 単位の判定。同じ head の PR のどれか 1 つでも hold なら failure (自分の理由はそのまま、他の PR は `pr#N:` を付ける)。 */
function decideForSha(observation: Observation, pr: number): string[] {
  const reasons: string[] = [];
  for (const [number, facts] of observation.facts) {
    const decision = evaluateHold(facts);
    for (const reason of decision.reasons) {
      reasons.push(number === pr ? reason : `pr#${number}:${reason}`);
    }
  }
  return reasons;
}

/** §7 の処理 1〜4。PR の head の `merge-hold` を書く。status は SHA ごとなので判定も SHA 単位 (同じ head の PR を全部見る)。 */
export function publishHoldStatus(input: {
  pr: number;
  /** resolve 時点で lock を取った head。指定すると、今の head が違うときは何も書かない (その SHA の分はその SHA 用の job がやる)。 */
  sha?: string;
  ports: HoldStatusPorts;
  now?: () => string;
}): HoldStatusResult {
  const { pr, ports } = input;
  const t0 = input.now?.() ?? new Date().toISOString();
  const first = observe(ports, pr);
  const head = first.head;
  if (input.sha !== undefined && head !== input.sha) {
    return { pr, head, state: null, reason: "head_moved_skipped", written: false };
  }
  const denied = decideForSha(first, pr);
  let state: "success" | "failure" = denied.length > 0 ? "failure" : "success";
  let reason = denied.length > 0 ? denied.join(",") : "no hold";
  if (state === "success" && snapshot(observe(ports, pr)) !== snapshot(first)) {
    state = "failure";
    reason = "hold_facts_changed";
  }
  const latest = ports.listCommitStatuses(head).find((s) => s.context === MERGE_HOLD_CONTEXT);
  const existingAt = latest === undefined ? null : parseObservedAt(latest.description);
  if (existingAt !== null && existingAt > Date.parse(t0)) {
    return { pr, head, state, reason: "stale_decision_skipped", written: false };
  }
  ports.createCommitStatus({
    sha: head,
    context: MERGE_HOLD_CONTEXT,
    state,
    description: describe(reason, t0),
  });
  return { pr, head, state, reason, written: true };
}

export interface OpenPrEntry {
  number: number;
  body: string;
}

/** `issues` event の対象 PR。open な PR を全ページ読み、Issue を Closes / Refs するものを選ぶ。 */
export function resolveHoldTargets(input: {
  issue: number;
  listOpenPullRequests: (page: number) => OpenPrEntry[];
}): number[] {
  const targets: number[] = [];
  for (let page = 1; ; page += 1) {
    const entries = input.listOpenPullRequests(page);
    if (entries.length === 0) break;
    for (const entry of entries) {
      if (extractIssueRefs(entry.body ?? "").includes(input.issue)) targets.push(entry.number);
    }
  }
  return targets.sort((a, b) => a - b);
}

export interface HoldActionPorts {
  addLabel: (pr: number, label: string) => void;
  removeLabel: (pr: number, label: string) => void;
  disableAutoMerge: (pr: number) => void;
  commentPullRequest: (pr: number, body: string) => void;
}

function writeHoldReceipt(
  repoRoot: string,
  receipt: { pr: number; action: "hold" | "release"; reason: string; at: string },
): string {
  // `.ut-tdd/review/receipts/` は review dispatch が読む (未知の kind は invalid_receipt_fields) ので別の置き場にする。
  const directory = join(repoRoot, ".ut-tdd", "review", "hold-receipts");
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `pr-${receipt.pr}-${receipt.action}-${Date.parse(receipt.at)}.json`);
  writeFileSync(path, `${JSON.stringify({ receiptKind: "hold", ...receipt })}\n`, "utf8");
  return path;
}

/** hold ラベル、予約の同期解除、comment、receipt。 */
export function holdPullRequest(input: {
  repoRoot: string;
  pr: number;
  reason: string;
  ports: HoldActionPorts;
  now?: () => string;
}): { pr: number; receiptPath: string } {
  const at = input.now?.() ?? new Date().toISOString();
  input.ports.addLabel(input.pr, HOLD_LABEL);
  input.ports.disableAutoMerge(input.pr);
  input.ports.commentPullRequest(input.pr, `merge hold: ${input.reason}`);
  const receiptPath = writeHoldReceipt(input.repoRoot, {
    pr: input.pr,
    action: "hold",
    reason: input.reason,
    at,
  });
  return { pr: input.pr, receiptPath };
}

/** hold ラベルを外す。merge-readiness の再投稿 (L6 §5) は未実装 (PR-C) なので、ここでは行わない。 */
export function releasePullRequest(input: {
  repoRoot: string;
  pr: number;
  ports: HoldActionPorts;
  now?: () => string;
}): { pr: number; receiptPath: string } {
  const at = input.now?.() ?? new Date().toISOString();
  input.ports.removeLabel(input.pr, HOLD_LABEL);
  const receiptPath = writeHoldReceipt(input.repoRoot, {
    pr: input.pr,
    action: "release",
    reason: "",
    at,
  });
  return { pr: input.pr, receiptPath };
}
