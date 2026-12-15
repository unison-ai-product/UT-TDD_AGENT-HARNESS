/**
 * Harness Policy Guard 段 B の merge gate が読む事実 (issue #2556)。
 * 契約: docs/design/harness/L6-function-design/harness-policy-guard.md §7。
 * 判定は `evaluatePolicyGate` (純粋関数)。ここは custody 記録と GitHub の status / 変更 path を集めるだけ。
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { GH_COMMAND_TIMEOUT_MS, ghCommandEnv } from "../github/gh-command.ts";
import type { PolicyGuardConfig } from "../github/policy-guard.ts";
import { DEFAULT_POLICY_GUARD_CONFIG } from "../github/policy-guard-cli.ts";
import {
  evaluatePolicyGate,
  isTargetedChange,
  type PolicyCustodyRecord,
  type PolicyGateDecision,
  type PolicyStatusFact,
  parsePolicyIds,
} from "../github/policy-guard-review.ts";
import { isAttemptCompletedEvent, readReviewCustodyAudit } from "./review-verdict-custody.ts";

/** gh から読む事実。変更 path は rename の旧 path を含む。 */
export interface PolicyPrFacts {
  changedPaths: string[];
  statuses: PolicyStatusFact[];
}

function envelopeValue(text: string, key: string): string | null {
  for (const line of text.split(/\r?\n/u)) {
    if (line.trim() === "" || /^VERDICT:/u.test(line)) break;
    const match = new RegExp(`^${key}:[ \\t]*(.*)$`, "u").exec(line);
    if (match) return (match[1] ?? "").trim();
  }
  return null;
}

/**
 * exact head に束縛された、完了済み (attempt_completed) の verdict の本文。
 * verdict file の sha256 が audit event の verdictDigest と一致し、envelope の pr / head / request digest が
 * event と一致するものだけを返す (status だけを根拠にしない)。
 */
export function readPolicyCustody(
  repoRoot: string,
  pr: number,
  headSha: string,
): PolicyCustodyRecord[] {
  const records: PolicyCustodyRecord[] = [];
  for (const event of readReviewCustodyAudit(repoRoot)) {
    if (!isAttemptCompletedEvent(event) || event.exactHead !== headSha) continue;
    let bytes: Buffer;
    try {
      bytes = readFileSync(event.verdictPath);
    } catch {
      continue;
    }
    if (createHash("sha256").update(bytes).digest("hex") !== event.verdictDigest) continue;
    const text = bytes.toString("utf8");
    if (
      envelopeValue(text, "pr") !== String(pr) ||
      envelopeValue(text, "exact_head") !== headSha ||
      envelopeValue(text, "request_digest") !== event.requestDigest
    )
      continue;
    // attempt_completed は beginReviewAttempt の入場 (reviewerAdmissionDenial の family 分離) を経た記録だけが残る。
    records.push({
      exactHead: headSha,
      verdictText: text,
      requestDigest: event.requestDigest,
      attempt: event.attempt,
      receiptFileDigest: event.receiptFileDigest,
      independent: true,
    });
  }
  return records;
}

/** merge gate 用。policy 文書は local checkout (merge を実行する repo) の版を読む。 */
export function evaluatePolicyGateForPr(input: {
  repoRoot: string;
  pr: number;
  headSha: string;
  facts: PolicyPrFacts;
  readPolicyText: () => string;
  config?: PolicyGuardConfig;
}): PolicyGateDecision {
  const config = input.config ?? DEFAULT_POLICY_GUARD_CONFIG;
  const targeted = isTargetedChange(input.facts.changedPaths, config);
  if (!targeted) return { ok: true, reasons: [] };
  return evaluatePolicyGate({
    config,
    policyIds: parsePolicyIds(input.readPolicyText(), config),
    headSha: input.headSha,
    targeted,
    statuses: input.facts.statuses,
    custody: readPolicyCustody(input.repoRoot, input.pr, input.headSha),
  });
}

/** `execFileSync` と互換の最小の形。hook の import closure に node:child_process を持ち込まないため型を局所に置く。 */
type ExecFileSync = (file: string, args: string[], options: object) => string | Buffer;

/** PR の変更 path と、merge する head の commit status を gh から読む。 */
export function readGhPolicyFacts(pr: number, headSha: string, runGh: ExecFileSync): PolicyPrFacts {
  const options = {
    encoding: "utf8" as const,
    timeout: GH_COMMAND_TIMEOUT_MS,
    env: ghCommandEnv(process.env),
  };
  const files = String(
    runGh(
      "gh",
      [
        "api",
        "--paginate",
        `repos/{owner}/{repo}/pulls/${pr}/files`,
        "--jq",
        ".[] | .filename, (.previous_filename // empty)",
      ],
      options,
    ),
  )
    .split(/\r?\n/u)
    .filter(Boolean);
  const statuses = JSON.parse(
    String(
      runGh(
        "gh",
        [
          "api",
          `repos/{owner}/{repo}/commits/${headSha}/status`,
          "--jq",
          "[.statuses[] | {context, state}]",
        ],
        options,
      ),
    ),
  ) as Array<{ context?: unknown; state?: unknown }>;
  return {
    changedPaths: files,
    statuses: statuses.map((status) => ({
      sha: headSha,
      context: String(status.context),
      state: String(status.state),
    })),
  };
}
