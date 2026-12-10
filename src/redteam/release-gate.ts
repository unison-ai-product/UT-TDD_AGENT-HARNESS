// レッドチームの release gate・PR 再実行・L7 の欄の検査 (UTV4-AC-092 / 094、Issue #2482)。
import type { AttackRecord, Scenario } from "./contract.ts";

export interface Resolution {
  readonly scenarioId: string;
  readonly mechanismRef: string;
  readonly regressionTest: string;
}

export interface GateRecord extends AttackRecord {
  readonly scenarioId: string;
  readonly targetRevision: string;
  readonly outcome: "blocked" | "succeeded";
  /** 記録の新しさ。大きいほど新しい (同じ値なら succeeded を優先する)。 */
  readonly sequence: number;
}

export interface ReleaseGateResult {
  readonly ok: boolean;
  readonly reasons: readonly { rule: string; subject: string }[];
}

const filled = (v: string): boolean => typeof v === "string" && v.trim().length > 0;

/** AC-092 (c)(d) / AC-094 (a)。records は lint 済み (受理できるもの) を渡す。 */
export function evaluateRedTeamReleaseGate(input: {
  scenarios: readonly Scenario[];
  records: readonly GateRecord[];
  resolutions: readonly Resolution[];
  highImpactProduct: boolean;
  testPaths: ReadonlySet<string>;
}): ReleaseGateResult {
  const reasons: { rule: string; subject: string }[] = [];
  const latest = new Map<string, GateRecord>();
  for (const r of input.records) {
    const cur = latest.get(r.scenarioId);
    if (
      !cur ||
      r.sequence > cur.sequence ||
      (r.sequence === cur.sequence && r.outcome === "succeeded")
    ) {
      latest.set(r.scenarioId, r);
    }
  }
  const resolved = new Map(input.resolutions.map((x) => [x.scenarioId, x]));
  for (const s of input.scenarios) {
    if (latest.get(s.id)?.outcome !== "succeeded") continue;
    const res = resolved.get(s.id);
    if (!res) {
      reasons.push({ rule: "unresolved_success", subject: s.id });
    } else if (
      !filled(res.mechanismRef) ||
      !filled(res.regressionTest) ||
      !input.testPaths.has(res.regressionTest)
    ) {
      reasons.push({ rule: "resolution_without_mechanism", subject: s.id });
    }
  }
  if (input.highImpactProduct && input.records.length === 0) {
    reasons.push({ rule: "attack_verification_missing", subject: "product" });
  }
  reasons.sort((a, b) => (a.rule + a.subject < b.rule + b.subject ? -1 : 1));
  return { ok: reasons.length === 0, reasons };
}

const GATED_SURFACES: ReadonlySet<string> = new Set([
  "guard",
  "hook",
  "review_custody",
  "merge_gate",
]);

/** AC-092 (e): guard・hook・review custody・merge gate を変える PR は、その面の全シナリオの再実行が要る。 */
export function prRerunDenial(input: {
  changedPaths: readonly string[];
  rerunScenarioIds: readonly string[];
  scenarios: readonly Scenario[];
}): { ok: boolean; missing: readonly string[] } {
  const touched = new Set<string>();
  for (const s of input.scenarios) {
    if (!GATED_SURFACES.has(s.surface)) continue;
    const dir = s.defenseRef.endsWith("/") ? s.defenseRef : `${s.defenseRef}/`;
    if (input.changedPaths.some((p) => p === s.defenseRef || p.startsWith(dir))) {
      touched.add(s.surface);
    }
  }
  const rerun = new Set(input.rerunScenarioIds);
  const missing = input.scenarios
    .filter((s) => touched.has(s.surface) && !rerun.has(s.id))
    .map((s) => s.id)
    .sort();
  return { ok: missing.length === 0, missing };
}

const VERIFICATION_ITEMS: readonly { name: string; re: RegExp }[] = [
  { name: "DAST", re: /\bDAST\b/i },
  { name: "fuzz", re: /fuzz/i },
  { name: "pentest", re: /pentest|ペネトレーション/i },
];

/** AC-094 (c): L7 の検証工程の DAST・fuzz・ペネトレーションテストの欄。見出しまたは表の行に現れること。 */
export function lintAttackVerificationSection(text: string): {
  ok: boolean;
  missing: readonly string[];
} {
  const lines = text.split(/\r?\n/).filter((l) => /^\s*(#{1,6}\s|\|)/.test(l));
  const missing = VERIFICATION_ITEMS.filter((it) => !lines.some((l) => it.re.test(l))).map(
    (it) => it.name,
  );
  return { ok: missing.length === 0, missing };
}
