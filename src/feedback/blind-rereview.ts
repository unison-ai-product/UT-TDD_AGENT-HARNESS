/**
 * blind の再検対象を custody から導く (L6 self-review-denial §4.1.2)。
 * 呼び出し元からは受け取らず、同じ PR の前回の完了 review の記録だけを根拠にする。
 */
import type { GitCommandPort } from "../github/git-diff.ts";
import { extractRoleVerdict } from "./review-verdict-contract.ts";
import {
  isAttemptCompletedEvent,
  type ReviewCustodyAuditEvent,
  readReviewCustodyAudit,
} from "./review-verdict-custody.ts";

export type RereviewTarget =
  | { readonly kind: "initial" }
  | {
      readonly kind: "rereview";
      readonly previousHead: string;
      readonly findings: readonly string[];
    }
  | { readonly kind: "unavailable" };

function isExcluded(
  event: ReviewCustodyAuditEvent,
  events: readonly ReviewCustodyAuditEvent[],
): boolean {
  return events.some(
    (other) =>
      other.requestDigest === event.requestDigest &&
      ((other.kind === "superseded_attempt" && other.supersededAttempt === event.attempt) ||
        (other.kind === "attempt_outcome_conflict" && other.attempt === event.attempt)),
  );
}

/**
 * 同じ PR で head が違う completed のうち、追記順で最後の 1 件を前回とする。
 * audit が読めない、または指摘があるのに前回の head が手元に無いときは unavailable。
 */
export function deriveRereviewTarget(input: {
  repoRoot: string;
  git: GitCommandPort;
  pr: number;
  exactHead: string;
}): RereviewTarget {
  try {
    const events = readReviewCustodyAudit(input.repoRoot);
    const previous = events
      .filter(
        (event) =>
          isAttemptCompletedEvent(event) &&
          event.pr === input.pr &&
          event.exactHead !== input.exactHead &&
          !isExcluded(event, events),
      )
      .at(-1);
    const findings: unknown = previous?.blockingFindings ?? [];
    if (!Array.isArray(findings) || findings.some((finding) => typeof finding !== "string"))
      return { kind: "unavailable" };
    if (!previous || findings.length === 0) return { kind: "initial" };
    input.git.run(["cat-file", "-e", `${previous.exactHead}^{commit}`]);
    return { kind: "rereview", previousHead: previous.exactHead, findings };
  } catch {
    return { kind: "unavailable" };
  }
}

/** packet の外に足す節。前回の verdict、`ATTACK:` 行、散文、著者の claim は入れない。 */
export function buildRereviewSection(input: {
  previousHead: string;
  findings: readonly string[];
  diff: string;
}): string {
  return [
    "## 再検対象",
    "",
    "この review は是正の再検です。前回の指摘と、前回の head から今回の head までの差分を示します。",
    "`FINDING[correctness]:` にできるのは、未是正の前回指摘 (本文の先頭を `prev-N:` にする) と、是正差分が起こした回帰 (本文の先頭を `regression:` にする) だけです。",
    "新しく見つけた無関係な指摘は `FINDING[preference]:` (non-blocking) で書き、別 Issue へ回してください。",
    "",
    "### 前回の head",
    input.previousHead,
    "",
    "### 前回の指摘",
    ...input.findings.map((finding, index) => `prev-${index + 1}: ${finding}`),
    "",
    "### 前回の head から今回の head までの差分",
    input.diff,
  ].join("\n");
}

/** 実 verdict の抽出に再検の指摘範囲の検査を重ねる。reason が 1 件の拒否として返す。 */
export function extractScopedVerdict(
  verdictText: string,
  role: string,
  findingCount: number | undefined,
): ReturnType<typeof extractRoleVerdict> {
  const extracted = extractRoleVerdict(verdictText, role);
  if (!extracted.ok) return extracted;
  const unscoped = rereviewScopeDenial({
    verdictText,
    findingCount,
    blockingFindings: extracted.value.blockingFindings,
  });
  return unscoped ? { ok: false, reasons: [unscoped] } : extracted;
}

/** 再検の blocking 指摘が前回の番号か回帰に限られるか。policy の早期終了は対象外。 */
function rereviewScopeDenial(input: {
  blockingFindings: readonly string[];
  findingCount: number | undefined;
  verdictText: string;
}): "rereview_finding_unscoped" | undefined {
  const count = input.findingCount;
  if (!count || /^POLICY:[ \t]*VIOLATION(?:[ \t\r]|$)/m.test(input.verdictText)) return undefined;
  const scoped = (finding: string): boolean => {
    if (finding.startsWith("regression:")) return true;
    const numbered = /^prev-([1-9][0-9]*):/.exec(finding);
    return numbered !== null && Number(numbered[1]) <= count;
  };
  return input.blockingFindings.every(scoped) ? undefined : "rereview_finding_unscoped";
}
