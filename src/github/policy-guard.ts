/**
 * Harness Policy Guard 段 A: PR 入口の決定的検査 (issue #2556)。
 * 契約: docs/design/harness/L6-function-design/harness-policy-guard.md §4 / §5 / §8。
 * oracle: CANDIDATE-U-HPG-001〜010。
 *
 * 純粋関数。LLM・secret・network・PR 本文を使わず、同じ入力は同じ結果を返す。
 * ポリシー文書の path と id の接頭辞は `PolicyGuardConfig` で受け取り、この本体には埋め込まない
 * (既定値は呼び出し側 policy-guard-cli.ts が持つ)。
 * 人間の操作 (承認・ack・ラベル操作・専用アカウント・PR 本文の宣言) を表す入力は持たない (HP-001)。
 */

import type { GitChange } from "./git-diff.ts";
import { detectBaselineRaise } from "./policy-guard-baseline.ts";

export interface PolicyGuardConfig {
  policyPath: string;
  idPrefix: string;
}

/** PO の指示 record。出どころが発注者の言葉の引用であり、対象 PR と head を名指しする。 */
export interface PoInstructionRecord {
  origin: "orderer_quote" | "agent_interpretation";
  quote: string;
  target: { pr: number; headSha: string };
}

export type ProvenanceVerdict = { ok: true } | { ok: false; reason: string };

/** 出どころの検査 (UTV4-FR-001) の port。実装が main に入るまで呼び出し側は null を渡す。 */
export interface ProvenancePort {
  verify(
    record: PoInstructionRecord,
    context: { prNumber: number; headSha: string; policyPath: string },
  ): ProvenanceVerdict;
}

/** baseline file の merge-base 時点と head 時点の内容。無い・削除は null。 */
export interface BaselineSnapshot {
  path: string;
  base: string | null;
  head: string | null;
}

export interface PolicyStageAInput {
  config: PolicyGuardConfig;
  /** merge-base 基点の変更一覧。 */
  changes: readonly GitChange[];
  prNumber: number;
  headSha: string;
  poRecord: PoInstructionRecord | null;
  provenance: ProvenancePort | null;
  baselines: readonly BaselineSnapshot[];
}

export interface PolicyFinding {
  /** `<idPrefix>-008` (ポリシー文書の改変) または `<idPrefix>-002` (baseline の引き上げ)。 */
  id: string;
  code: string;
  detail: string;
  path?: string;
}

export interface PolicyStageAResult {
  targeted: boolean;
  state: "success" | "failure" | "pending";
  description: string;
  findings: PolicyFinding[];
}

/**
 * 対象 path の定義 (L6 §4)。段 A・request の生成・merge gate が同じ定数を読む。
 * 通常の設計文書 (docs/design/**) は対象外 (PO 判断 2026-12-15: ポリシー違反は harness 自身の規則の変更でだけ生じる)。
 */
export const POLICY_TARGET_PREFIXES = ["docs/governance/candidates/"] as const;
export const POLICY_TARGET_EXACT = [
  "CLAUDE.md",
  ".claude/CLAUDE.md",
  "AGENTS.md",
  "docs/design/harness/L6-function-design/harness-policy-guard.md",
] as const;

/**
 * 許容量ではなく網羅の台帳である baseline。増やすことが正当なので引き上げ検査から外す。
 * 追加する変更はそれ自体が HP-002 の判定対象 (docs/governance は対象 path)。
 */
export const BASELINE_RATCHET_EXEMPT = ["docs/governance/redteam-baseline.json"] as const;

export const BASELINE_PATH = /^docs\/governance\/[^/]+-baseline\.json$/u;
const GOVERNANCE_JSON = /^docs\/governance\/[^/]+\.json$/u;

export function isPolicyTargetPath(path: string, config: PolicyGuardConfig): boolean {
  if (path === config.policyPath) return true;
  if ((POLICY_TARGET_EXACT as readonly string[]).includes(path)) return true;
  if (POLICY_TARGET_PREFIXES.some((prefix) => path.startsWith(prefix))) return true;
  if (path.startsWith("docs/governance/") && path.endsWith(".md")) return true;
  return GOVERNANCE_JSON.test(path);
}

function changedPaths(changes: readonly GitChange[]): string[] {
  return changes.flatMap((change) =>
    change.kind === "renamed" ? [change.from, change.path] : [change.path],
  );
}

function configProblem(config: PolicyGuardConfig): string | null {
  if (typeof config.idPrefix !== "string" || !/^[A-Z][A-Z0-9]*$/u.test(config.idPrefix))
    return "idPrefix が不正";
  const path = config.policyPath;
  if (typeof path !== "string" || path === "" || path.startsWith("/") || path.includes(".."))
    return "policyPath が不正";
  if (path.includes("\\") || path.includes("\0")) return "policyPath が不正";
  return null;
}

function provenanceFindings(input: PolicyStageAInput): PolicyFinding[] {
  const id = `${input.config.idPrefix}-008`;
  const path = input.config.policyPath;
  const fail = (code: string, detail: string): PolicyFinding[] => [{ id, code, detail, path }];
  const record = input.poRecord;
  if (!record) return fail("po_record_missing", "PO の指示 record が無い (ポリシー文書は不変)");
  if (record.origin !== "orderer_quote")
    return fail("po_record_origin_not_orderer", "出どころが発注者の言葉の引用ではない");
  if (record.target?.pr !== input.prNumber || record.target?.headSha !== input.headSha)
    return fail("po_record_target_mismatch", "record がこの PR と head を名指ししていない");
  if (!input.provenance) return fail("provenance_port_unavailable", "出どころの検査が使えない");
  let verdict: ProvenanceVerdict | undefined;
  try {
    verdict = input.provenance.verify(record, {
      prNumber: input.prNumber,
      headSha: input.headSha,
      policyPath: path,
    });
  } catch {
    return fail("provenance_port_error", "出どころの検査が例外で失敗した");
  }
  return verdict?.ok === true
    ? []
    : fail("provenance_rejected", "出どころの検査が record を受理しなかった");
}

function baselineFindings(input: PolicyStageAInput, paths: readonly string[]): PolicyFinding[] {
  const id = `${input.config.idPrefix}-002`;
  const findings: PolicyFinding[] = [];
  const changed = [
    ...new Set(
      paths.filter(
        (path) =>
          BASELINE_PATH.test(path) &&
          !(BASELINE_RATCHET_EXEMPT as readonly string[]).includes(path),
      ),
    ),
  ].sort();
  for (const path of changed) {
    const snapshot = input.baselines.find((item) => item.path === path);
    if (!snapshot) {
      findings.push({ id, code: "baseline_snapshot_missing", detail: "内容を読めない", path });
      continue;
    }
    const result = detectBaselineRaise(snapshot.base, snapshot.head);
    if (!result.ok) findings.push({ id, code: result.reason, detail: "JSON として読めない", path });
    else
      for (const raise of result.raises)
        findings.push({ id, code: "baseline_raised", detail: raise, path });
  }
  return findings;
}

export function checkPolicyStageA(input: PolicyStageAInput): PolicyStageAResult {
  const problem = configProblem(input.config);
  if (problem) {
    return {
      targeted: true,
      state: "failure",
      description: `policy guard の設定が不正: ${problem}`,
      findings: [
        { id: "POLICY", code: "config_invalid", detail: problem, path: input.config.policyPath },
      ],
    };
  }
  const paths = changedPaths(input.changes);
  if (!paths.some((path) => isPolicyTargetPath(path, input.config)))
    return { targeted: false, state: "success", description: "対象外", findings: [] };
  const findings: PolicyFinding[] = [];
  if (paths.includes(input.config.policyPath)) findings.push(...provenanceFindings(input));
  findings.push(...baselineFindings(input, paths));
  if (findings.length === 0)
    return { targeted: true, state: "pending", description: "review の判定待ち", findings };
  const ids = [...new Set(findings.map((finding) => finding.id))].join(",");
  return { targeted: true, state: "failure", description: `${ids} に違反`, findings };
}
