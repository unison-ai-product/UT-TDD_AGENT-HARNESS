/**
 * 依存の採否 record の出どころ照合 (issue #871、UTV4-AC-087 (b))。
 * 契約: docs/design/harness/L6-function-design/dependency-registry.md §7
 * 新しい台帳は作らず、既存の V4 決定台帳 (active かつ verified の PO の指示の行) を使う。
 * 行の任意項目 `dependency_decisions` が、対象 (name@version) と revision (entry の digest) を名指しする。
 */
import { sha256Hex } from "../github/policy-guard-provenance.ts";
import type { RegistryEntry } from "./dependency-registry.ts";

interface DependencyDecision {
  name: string;
  version: string;
  target_digest: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** entry の revision。採否・license・対象の版のどれが変わっても別の revision になる。 */
export function dependencyEntryDigest(e: RegistryEntry): string {
  return sha256Hex(`${e.name}@${e.version}|${e.license}|${e.decision}`);
}

function decisionsOf(row: unknown): DependencyDecision[] {
  if (!isRecord(row) || row.status !== "active" || row.verified !== true) return [];
  if (!Array.isArray(row.dependency_decisions)) return [];
  return row.dependency_decisions.filter(
    (d): d is DependencyDecision =>
      isRecord(d) &&
      typeof d.name === "string" &&
      typeof d.version === "string" &&
      typeof d.target_digest === "string",
  );
}

/** name → 出どころが検証できたか。台帳が読めない・壊れているときは全件 false (fail-close)。 */
export function verifyDependencyDecisions(
  ledgerText: string | null,
  entries: readonly RegistryEntry[],
): Record<string, boolean> {
  let rows: unknown[] = [];
  if (ledgerText !== null) {
    try {
      const parsed: unknown = JSON.parse(ledgerText);
      if (Array.isArray(parsed)) rows = parsed;
    } catch {
      rows = [];
    }
  }
  const out: Record<string, boolean> = {};
  for (const e of entries) {
    const digest = dependencyEntryDigest(e);
    out[e.name] = rows.some(
      (r) =>
        isRecord(r) &&
        r.decision_id === e.decision_record &&
        decisionsOf(r).some(
          (d) => d.name === e.name && d.version === e.version && d.target_digest === digest,
        ),
    );
  }
  return out;
}
