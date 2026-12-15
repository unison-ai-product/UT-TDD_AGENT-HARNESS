/**
 * Harness Policy Guard の出どころの検査 (UTV4-FR-001 / UTV4-AC-001、issue #2556)。
 * 契約: docs/design/harness/L6-function-design/harness-policy-guard.md §12。
 * oracle: CANDIDATE-U-HPG-001〜004 / 028〜030。
 *
 * 新しい台帳は作らない。既存の PO 決定台帳 (V4D 行) を merge-base 側から読み、
 * 行の `policy_changes` が、この PR・変更する path・変更前の policyPath の sha256 を名指しするかを照合する。
 * 純粋関数。network・LLM・secret・書き込みを使わず、1 つでも欠ければ拒否 (fail-close)。
 */

import { createHash } from "node:crypto";
import type { PoLedgerEvidence, ProvenancePort, ProvenanceVerdict } from "./policy-guard.ts";

export const DECISION_LEDGER_PATH = "docs/governance/candidates/v4-decision-ledger.json";

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

interface PolicyChange {
  path: string;
  pr: number;
  target_digest: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function policyChangesOf(row: unknown): PolicyChange[] {
  if (!isRecord(row) || row.status !== "active" || row.verified !== true) return [];
  if (!Array.isArray(row.policy_changes)) return [];
  return row.policy_changes.filter(
    (c): c is PolicyChange =>
      isRecord(c) &&
      typeof c.path === "string" &&
      Number.isInteger(c.pr) &&
      typeof c.target_digest === "string",
  );
}

const reject = (reason: string): ProvenanceVerdict => ({ ok: false, reason });

type ProvenanceContext = Parameters<ProvenancePort["verify"]>[1];

/** 台帳から、この変更を許す行を 1 つ選ぶ。選べなければ拒否の理由。行の順序に依らない。 */
export function findAdoptedRow(
  evidence: PoLedgerEvidence,
  context: ProvenanceContext,
): { ok: true; row: Record<string, unknown> } | { ok: false; reason: string } {
  if (evidence.ledgerText === null) return { ok: false, reason: "ledger_unreadable" };
  if (evidence.policyHeadDigest === null)
    return { ok: false, reason: "policy_head_digest_missing" };
  let rows: unknown;
  try {
    rows = JSON.parse(evidence.ledgerText);
  } catch {
    return { ok: false, reason: "ledger_not_json" };
  }
  if (!Array.isArray(rows)) return { ok: false, reason: "ledger_not_array" };
  for (const row of rows) {
    const changes = policyChangesOf(row).filter((c) => c.pr === context.prNumber);
    const own = changes.find((c) => c.path === context.policyPath);
    if (!own || own.target_digest !== evidence.policyHeadDigest) continue;
    const named = new Set(changes.map((c) => c.path));
    if (context.paths.every((path) => named.has(path))) return { ok: true, row };
  }
  return { ok: false, reason: "no_matching_ledger_row" };
}

export const ledgerProvenancePort: ProvenancePort = {
  verify(evidence: PoLedgerEvidence, context: ProvenanceContext): ProvenanceVerdict {
    const found = findAdoptedRow(evidence, context);
    return found.ok ? { ok: true } : reject(found.reason);
  },
};

/** 段 B の request に足す節。段 A が採用した台帳の行 (source と summary) を、変更の本文と一緒に reviewer へ渡す。 */
export function buildLedgerRowSection(
  evidence: PoLedgerEvidence,
  context: ProvenanceContext,
): string {
  const found = findAdoptedRow(evidence, context);
  return [
    "### PO の指示の台帳の行 (段 A が採用した行)",
    "source が指す原文と summary_ja (要約) を PO の指示の出どころとして扱う。変更の本文がその指示に対応するかを判定すること。",
    "```json",
    found.ok ? JSON.stringify(found.row, null, 2) : `該当する行なし (${found.reason})`,
    "```",
  ].join("\n");
}
