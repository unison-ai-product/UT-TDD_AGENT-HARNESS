import { createHash } from "node:crypto";
import { type Workflow, workflow } from "./ci-job-split-fixture.ts";

/**
 * FR-064 / AC-077 (#2072) の Red 用 fixture。凍結済み L6 `ci-unit-selection.md` と L7
 * `L7-ci-unit-selection-test-design.md` の oracle `CANDIDATE-U-CISPLIT-013`〜`023` を判定する。
 *
 * この fixture が固定するもの (L6 が Green の判断に残した形を、Red の判定のために literal にする):
 * - `ImpactGraph` の形 (下記)。実 tracked file から graph を組む処理は Green の別の test で確かめる。
 * - `EquivalenceEvidence` の形 (`current_rule_digest`、`thresholds`、`records`)。
 * - `buildEquivalenceRecord` (L6 §12.1 の記録を書く関数) の名前と入力。L6 は関数を 2 つとしか名指ししていない。
 * 参照実装 (`reference`) と変異 (`mutants`) は、oracle の判定が空振りしないことを通常の test で示すためだけにある。
 * 実装の module は `src/github/ci-unit-selection.ts` に置く。
 */

export const UNITS = [
  "harness-check-pr-discipline",
  "harness-check-static",
  "harness-check-linux",
  "harness-check-windows",
  "node-generation-linux",
  "node-generation-windows",
] as const;
export type Unit = (typeof UNITS)[number];
export const LIGHT: readonly Unit[] = ["harness-check-pr-discipline", "harness-check-static"];
export const HEAVY: readonly Unit[] = [
  "harness-check-linux",
  "harness-check-windows",
  "node-generation-linux",
  "node-generation-windows",
];
export type Purpose = "pr" | "main-push" | "release" | "stable-promotion";
export const SHA = "a".repeat(40);

export interface ImpactGraph {
  built_from: string;
  tests: { path: string; units: Unit[]; reads: string[] }[];
  ats: { id: string; units: Unit[]; reads: string[] }[];
  /** 読めない・解釈できない参照を含む path (L6 §11.3)。 */
  unreadable: string[];
  /** どの単位のテストも読まないと宣言している文書の prefix (配下の `*.md`)。 */
  unread_doc_prefixes: string[];
}
export interface RuleInputs {
  selection_source: string;
  mapping: unknown;
  workflow_jobs: unknown;
}
export interface EvidenceRecord {
  head_sha: string;
  run_id: number;
  run_attempt: number;
  rule_digest: string;
  proposed_units: Unit[];
  results: { unit: Unit; result: string }[];
  denominators: { unit: Unit; test_files: number; test_cases: number }[];
}
export interface Evidence {
  current_rule_digest: string;
  thresholds: { min_runs?: number; min_failed_runs?: number };
  records: EvidenceRecord[];
  [extra: string]: unknown;
}
export interface DeriveInput {
  changedFiles: string[];
  head_tree: string;
  graph: ImpactGraph;
  purpose: Purpose;
  equivalence: Evidence | null;
  enabled: boolean;
}
export interface UnitSelection {
  graph_status: "ok" | "tree_mismatch";
  proposed_units: Unit[];
  impacted_tests: string[];
  impacted_ats: string[];
  not_impacted: { id: string; kind: "test" | "at"; basis: string }[];
  excluded: { unit: Unit; basis: string }[];
  reasons: { unit: Unit; because: string[] }[];
  applied_units: Unit[];
}
export interface ExecutedEntry {
  unit: Unit;
  env: string;
  lane: string;
  files: { path: string; cases: number }[];
}
export interface UnitResult {
  unit: Unit;
  result: string;
  head_sha: string;
  run_id: number;
  run_attempt: number;
}
export interface RunInput {
  head_sha: string;
  run_id: number;
  run_attempt: number;
  event: string;
  purpose: Purpose;
  selection: UnitSelection;
  equivalence: Evidence | null;
  results: UnitResult[];
  executed: ExecutedEntry[];
  executed_ats: string[];
}
export interface ExpectInput {
  head_sha: string;
  run_id: number;
  run_attempt: number;
  expected: ExecutedEntry[];
  expected_ats: string[];
}
export type AdmitResult = { ok: true } | { ok: false; reason: string; affected: string[] };
export interface Impl {
  deriveUnitSelection: (input: DeriveInput) => UnitSelection;
  admitUnitRun: (run: RunInput, expect: ExpectInput) => AdmitResult;
  buildEquivalenceRecord: (input: {
    head_sha: string;
    run_id: number;
    run_attempt: number;
    selection: UnitSelection;
    results: { unit: Unit; result: string }[];
    denominators: EvidenceRecord["denominators"];
    rule_inputs: RuleInputs;
  }) => EvidenceRecord;
}

// ---- fixture の tree (graph) ----
export const HEAD_TREE = "tree-head";
export const DOC_PREFIXES = [
  "docs/archive/",
  "docs/migration/",
  "docs/reference/",
  "docs/research/",
];
export function makeGraph(overrides: Partial<ImpactGraph> = {}): ImpactGraph {
  return {
    built_from: HEAD_TREE,
    tests: [
      {
        path: "tests/change-lane.test.ts",
        units: ["harness-check-linux", "harness-check-windows"],
        reads: ["src/shared/change-lane.ts", "src/github/change-lane.ts"],
      },
      {
        path: "tests/readability.test.ts",
        units: ["harness-check-static", "harness-check-linux", "harness-check-windows"],
        reads: ["src/lint/readability.ts"],
      },
      {
        path: "tests/node-generation.test.ts",
        units: ["node-generation-linux", "node-generation-windows"],
        reads: ["src/runtime/node-generation.ts"],
      },
      {
        path: "tests/pr-guard.test.ts",
        units: ["harness-check-pr-discipline"],
        reads: ["src/github/design-protection.ts"],
      },
    ],
    ats: [
      {
        id: "AT-001",
        units: ["harness-check-linux"],
        reads: ["src/shared/change-lane.ts"],
      },
      {
        id: "AT-002",
        units: ["node-generation-linux"],
        reads: ["src/runtime/node-generation.ts"],
      },
      {
        id: "AT-003",
        units: ["harness-check-pr-discipline"],
        reads: ["src/github/design-protection.ts"],
      },
    ],
    unreadable: ["src/broken/unparsable.ts"],
    unread_doc_prefixes: DOC_PREFIXES,
    ...overrides,
  };
}
export const ALL_TESTS = makeGraph().tests.map((t) => t.path);
export const ALL_ATS = makeGraph().ats.map((a) => a.id);

export function makeEvidence(overrides: Partial<Evidence> = {}): Evidence {
  const record = (id: number, failedUnit?: Unit, proposed: Unit[] = ["harness-check-linux"]) => ({
    head_sha: SHA,
    run_id: id,
    run_attempt: 1,
    rule_digest: "d1",
    proposed_units: proposed,
    results: UNITS.map((unit) => ({ unit, result: unit === failedUnit ? "failure" : "success" })),
    denominators: [],
  });
  return {
    current_rule_digest: "d1",
    thresholds: { min_runs: 3, min_failed_runs: 1 },
    records: [record(1), record(2, "harness-check-linux"), record(3)],
    ...overrides,
  };
}
export function invalidEvidences(): Record<string, Evidence | null> {
  const valid = makeEvidence();
  const staleRecords = valid.records.map((r) => ({ ...r, rule_digest: "d0" }));
  const missRecord = {
    ...valid.records[0],
    run_id: 9,
    // 選択案 (linux だけ) の外の単位が落ちた = 見逃し
    results: UNITS.map((unit) => ({
      unit,
      result: unit === "node-generation-linux" ? "failure" : "success",
    })),
  } as EvidenceRecord;
  return {
    null: null,
    "stale rule_digest": { ...valid, records: staleRecords },
    miss: { ...valid, records: [...valid.records, missRecord] },
    "below min_runs": { ...valid, records: valid.records.slice(0, 2) },
    "green only (min_failed_runs)": {
      ...valid,
      records: [valid.records[0], valid.records[2], { ...valid.records[0], run_id: 4 }],
    },
    "thresholds unset": { ...valid, thresholds: {} },
    "min_failed_runs unset": { ...valid, thresholds: { min_runs: 3 } },
  } as Record<string, Evidence | null>;
}

// ---- 参照実装 ----
function sorted(values: string[]): string[] {
  return [...new Set(values)].sort();
}
const inOrder = (units: Set<Unit>): Unit[] => UNITS.filter((u) => units.has(u));
const FORCE_ALL = [
  /^\.github\//,
  /^src\/github\/ci-unit-selection\.ts$/,
  /^package\.json$/,
  /^package-lock\.json$/,
  /^tsconfig[^/]*\.json$/,
  /^biome\.jsonc?$/,
  /^vitest[^/]*\.(ts|mts|js)$/,
  /^scripts\//,
  /^tests\/fixtures\/ci\//,
];

export function evidenceValid(evidence: Evidence | null): boolean {
  if (!evidence) return false;
  const { min_runs, min_failed_runs } = evidence.thresholds ?? {};
  if (typeof min_runs !== "number" || typeof min_failed_runs !== "number") return false;
  const current = evidence.records.filter((r) => r.rule_digest === evidence.current_rule_digest);
  const failedRuns = current.filter((r) => r.results.some((x) => x.result === "failure"));
  const miss = current.some((r) =>
    r.results.some((x) => x.result === "failure" && !r.proposed_units.includes(x.unit)),
  );
  return !miss && current.length >= min_runs && failedRuns.length >= min_failed_runs;
}

export interface DeriveFlaws {
  noAts?: boolean;
  staleGraph?: boolean;
  emptyBasis?: boolean;
  unknownIsNoImpact?: boolean;
  docDesignUnread?: boolean;
  promotionUsesProposal?: boolean;
}
export function makeDerive(flaws: DeriveFlaws = {}): Impl["deriveUnitSelection"] {
  return (input) => {
    const graph = input.graph;
    const mismatch = !flaws.staleGraph && graph.built_from !== input.head_tree;
    const prefixes = flaws.docDesignUnread
      ? [...graph.unread_doc_prefixes, "docs/design/"]
      : graph.unread_doc_prefixes;
    const files = sorted(input.changedFiles);
    const declared = (f: string) =>
      graph.tests.some((t) => t.path === f || t.reads.includes(f)) ||
      graph.ats.some((a) => a.reads.includes(f));
    const unreadDoc = (f: string) => f.endsWith(".md") && prefixes.some((p) => f.startsWith(p));
    const forceAll =
      mismatch ||
      (input.purpose !== "pr" && !flaws.promotionUsesProposal) ||
      files.length === 0 ||
      files.some(
        (f) =>
          FORCE_ALL.some((re) => re.test(f)) ||
          graph.unreadable.includes(f) ||
          (!flaws.unknownIsNoImpact && !declared(f) && !unreadDoc(f)),
      );
    const hit = (reads: string[], path?: string) =>
      files.some((f) => f === path || reads.includes(f));
    const tests = graph.tests.filter((t) => hit(t.reads, t.path));
    const ats = flaws.noAts ? [] : graph.ats.filter((a) => hit(a.reads));
    const units = new Set<Unit>();
    for (const t of tests) for (const u of t.units) units.add(u);
    for (const a of ats) for (const u of a.units) units.add(u);
    const proposed = forceAll ? [...UNITS] : inOrder(units);
    const impT =
      forceAll && (mismatch || input.purpose !== "pr")
        ? ALL_TESTS
        : tests.map((t) => t.path).sort();
    const impA =
      forceAll && (mismatch || input.purpose !== "pr")
        ? graph.ats.map((a) => a.id)
        : ats.map((a) => a.id).sort();
    const basis = (s: string) => (flaws.emptyBasis ? "" : s);
    const applied =
      input.purpose === "pr" && input.enabled && evidenceValid(input.equivalence)
        ? proposed
        : [...UNITS];
    return {
      graph_status: mismatch ? "tree_mismatch" : "ok",
      proposed_units: proposed,
      impacted_tests: impT,
      impacted_ats: impA,
      not_impacted: [
        ...graph.tests
          .filter((t) => !impT.includes(t.path))
          .map((t) => ({
            id: t.path,
            kind: "test" as const,
            basis: basis("no changed path is read"),
          })),
        ...graph.ats
          .filter((a) => !impA.includes(a.id))
          .map((a) => ({ id: a.id, kind: "at" as const, basis: basis("no changed path is read") })),
      ],
      excluded: UNITS.filter((u) => !proposed.includes(u)).map((unit) => ({
        unit,
        basis: basis("no impacted test or AT runs in this unit"),
      })),
      reasons: proposed.map((unit) => ({ unit, because: files })),
      applied_units: applied,
    };
  };
}

export const HEAVY_SET = new Set<Unit>(HEAVY);
export function admitRef(run: RunInput, expect: ExpectInput): AdmitResult {
  const fail = (reason: string, affected: string[] = []) => ({
    ok: false as const,
    reason,
    affected,
  });
  const full = (u: Unit[]) => UNITS.every((x) => u.includes(x));
  const sha = /^[0-9a-f]{40}$/;
  const bound = (x: { head_sha: string; run_id: number; run_attempt: number }) =>
    sha.test(x.head_sha) &&
    x.head_sha === expect.head_sha &&
    x.run_id === expect.run_id &&
    x.run_attempt === expect.run_attempt;
  const badUnits = run.results.filter((r) => !bound(r)).map((r) => r.unit);
  if (!bound(run) || badUnits.length > 0) return fail("unit_head_mismatch", badUnits);
  const applied = run.selection.applied_units;
  if ((run.event !== "pull_request" || run.purpose !== "pr") && !full(applied))
    return fail(
      "partial_units_on_full_required",
      UNITS.filter((u) => !applied.includes(u)),
    );
  if (!full(applied) && !evidenceValid(run.equivalence)) return fail("omitted_without_equivalence");
  const notRun = run.selection.proposed_units.filter((u) => {
    const r = run.results.find((x) => x.unit === u);
    return !r || r.result === "skipped";
  });
  if (run.purpose === "pr" && !full(applied) && notRun.length > 0)
    return fail("affected_unit_not_run", notRun);
  if (run.purpose !== "pr") {
    const missing = expect.expected_ats.filter((id) => !run.executed_ats.includes(id));
    if (missing.length > 0) return fail("acceptance_not_run", missing);
  }
  const short: string[] = [];
  for (const exp of expect.expected) {
    const got = run.executed.find(
      (e) => e.unit === exp.unit && e.env === exp.env && e.lane === exp.lane,
    );
    for (const file of exp.files) {
      const found = got?.files.find((f) => f.path === file.path);
      if (!found || found.cases < file.cases) short.push(`${exp.unit}:${exp.env}:${file.path}`);
    }
  }
  if (short.length > 0) return fail("denominator_shrunk", short);
  return { ok: true };
}

export function digestOf(inputs: RuleInputs): string {
  return createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
}
export function recordRef(input: Parameters<Impl["buildEquivalenceRecord"]>[0]): EvidenceRecord {
  return {
    head_sha: input.head_sha,
    run_id: input.run_id,
    run_attempt: input.run_attempt,
    rule_digest: digestOf(input.rule_inputs),
    proposed_units: input.selection.proposed_units,
    results: input.results,
    denominators: input.denominators,
  };
}
export const reference: Impl = {
  deriveUnitSelection: makeDerive(),
  admitUnitRun: admitRef,
  buildEquivalenceRecord: recordRef,
};

// ---- 実行の fixture ----
export const FULL_FILES = [
  "tests/a.test.ts",
  "tests/b.test.ts",
  "tests/db-projection-ingestion.test.ts",
  "tests/doctor.test.ts",
  "tests/projection-writer.test.ts",
];
export const WINDOWS_EXCLUDED = [
  "tests/db-projection-ingestion.test.ts",
  "tests/doctor.test.ts",
  "tests/projection-writer.test.ts",
];
export const DOC_FILES = ["tests/readability.test.ts", "tests/rule-drift.test.ts"];
const entry = (
  unit: Unit,
  env: string,
  lane: string,
  paths: string[],
  cases = 3,
): ExecutedEntry => ({
  unit,
  env,
  lane,
  files: paths.map((path) => ({ path, cases })),
});
export function fullExpected(): ExecutedEntry[] {
  return [
    entry("harness-check-linux", "linux", "full", FULL_FILES),
    entry(
      "harness-check-windows",
      "windows",
      "full",
      FULL_FILES.filter((f) => !WINDOWS_EXCLUDED.includes(f)),
    ),
    entry("harness-check-static", "linux", "full", []),
  ];
}
export function docExpected(): ExecutedEntry[] {
  return [
    entry("harness-check-static", "linux", "doc", DOC_FILES),
    entry("harness-check-linux", "linux", "doc", []),
    entry("harness-check-windows", "windows", "doc", []),
  ];
}
export function allUnitsSelection(): UnitSelection {
  return makeDerive()({
    changedFiles: [],
    head_tree: HEAD_TREE,
    graph: makeGraph(),
    purpose: "pr",
    equivalence: null,
    enabled: false,
  });
}
export function expectFor(expected: ExecutedEntry[] = fullExpected()): ExpectInput {
  return { head_sha: SHA, run_id: 100, run_attempt: 2, expected, expected_ats: ALL_ATS };
}
export function makeRun(overrides: Partial<RunInput> = {}, expected = fullExpected()): RunInput {
  return {
    head_sha: SHA,
    run_id: 100,
    run_attempt: 2,
    event: "pull_request",
    purpose: "pr",
    selection: allUnitsSelection(),
    equivalence: null,
    results: UNITS.map((unit) => ({
      unit,
      result: "success",
      head_sha: SHA,
      run_id: 100,
      run_attempt: 2,
    })),
    executed: expected.map((e) => ({ ...e, files: e.files.map((f) => ({ ...f })) })),
    executed_ats: [...ALL_ATS],
    ...overrides,
  };
}
export function withResult(run: RunInput, unit: Unit, patch: Partial<UnitResult>): RunInput {
  return { ...run, results: run.results.map((r) => (r.unit === unit ? { ...r, ...patch } : r)) };
}
export function partialSelection(proposed: Unit[]): UnitSelection {
  return { ...allUnitsSelection(), proposed_units: proposed, applied_units: proposed };
}

// ---- 013: fail-fast の構造 ----
const GATE_JOB_IDS = new Set(["classify", ...UNITS, "harness-check"]);
const ex = (expression: string): string => ["$", "{{ ", expression, " }}"].join("");
const refOf = (unit: string) => `needs.${unit}.result`;
const asArray = (needs: string[] | string | undefined): string[] =>
  Array.isArray(needs) ? needs : needs ? [needs] : [];
const SUMMARY_TEXT = "軽量単位の失敗による cancel";

/** 契約 1〜5 (L6 §10.1) の構造の違反。方式 (needs で待たせる / gate job で cancel) は縛らない。 */
export function failFastViolations(parsed: Workflow): string[] {
  const out: string[] = [];
  const jobs = parsed.jobs;
  const win = jobs["harness-check-windows"] as unknown as {
    strategy?: { "fail-fast"?: unknown; matrix?: { shard?: unknown } };
  };
  if (win?.strategy?.["fail-fast"] !== false) out.push("windows_fail_fast_not_false");
  if (JSON.stringify(win?.strategy?.matrix?.shard) !== JSON.stringify(["1/3", "2/3", "3/3"]))
    out.push("windows_matrix_changed");
  const lightRefs = (text: string) => LIGHT.every((u) => text.includes(refOf(u)));
  const needsMethod = HEAVY.every((h) => {
    const job = jobs[h];
    const cond = String(job?.if ?? "");
    return (
      LIGHT.every((l) => asArray(job?.needs).includes(l)) &&
      cond.includes("always()") &&
      lightRefs(cond) &&
      cond.includes("success") &&
      cond.includes("github.event_name")
    );
  });
  const gateIds = Object.entries(jobs).filter(([id, job]) => {
    if (GATE_JOB_IDS.has(id)) return false;
    return JSON.stringify(job).match(/cancelWorkflowRun|gh run cancel|actions\/cancel/) !== null;
  });
  let gateOk = false;
  const gateProblems: string[] = [];
  for (const [id, job] of gateIds) {
    const problems: string[] = [];
    if (!LIGHT.every((l) => asArray(job.needs).includes(l))) problems.push(`gate_needs:${id}`);
    if (!String(job.if ?? "").includes("always()")) problems.push(`gate_not_always:${id}`);
    const perms = (job as unknown as { permissions?: { actions?: string } }).permissions;
    if (perms?.actions !== "write") problems.push(`gate_permission:${id}`);
    const cancelStep = job.steps?.find((s) =>
      JSON.stringify(s).match(/cancelWorkflowRun|gh run cancel|actions\/cancel/),
    );
    const cond = `${String(job.if ?? "")} ${String(cancelStep?.if ?? "")}`;
    if (!cond.includes("github.event_name") || !cond.includes("pull_request"))
      problems.push(`gate_event_unguarded:${id}`);
    if (!lightRefs(cond) || !cond.includes("failure"))
      problems.push(`gate_failure_condition:${id}`);
    gateProblems.push(...problems);
    if (problems.length === 0) gateOk = true;
  }
  if (!needsMethod && !gateOk) {
    out.push("no_fail_fast_mechanism");
    out.push(...gateProblems);
  }
  if (!JSON.stringify(jobs["harness-check"] ?? {}).includes(SUMMARY_TEXT))
    out.push("summary_missing");
  return out;
}

function clone(parsed: Workflow): Workflow {
  return JSON.parse(JSON.stringify(parsed)) as Workflow;
}
const NEEDS_IF = ex(
  "always() && (github.event_name != 'pull_request' || (needs.harness-check-pr-discipline.result == 'success' && needs.harness-check-static.result == 'success'))",
);
export function installNeedsMethod(parsed: Workflow): Workflow {
  const wf = clone(parsed);
  for (const h of HEAVY) {
    const job = wf.jobs[h];
    if (!job) continue;
    job.needs = [...new Set([...asArray(job.needs), ...LIGHT])];
    job.if = NEEDS_IF;
  }
  wf.jobs["harness-check"]?.steps?.push({ name: "summary", run: `echo "${SUMMARY_TEXT}"` });
  return wf;
}
export function installGateMethod(parsed: Workflow): Workflow {
  const wf = clone(parsed);
  (wf.jobs as Record<string, unknown>)["lightweight-fail-fast-gate"] = {
    needs: [...LIGHT],
    if: ex("always()"),
    permissions: { actions: "write" },
    "runs-on": "ubuntu-latest",
    steps: [
      {
        name: "cancel the run when a lightweight unit failed",
        if: ex(
          "github.event_name == 'pull_request' && (needs.harness-check-pr-discipline.result == 'failure' || needs.harness-check-static.result == 'failure')",
        ),
        run: `gh run cancel ${ex("github.run_id")}`,
      },
    ],
  };
  wf.jobs["harness-check"]?.steps?.push({ name: "summary", run: `echo "${SUMMARY_TEXT}"` });
  return wf;
}
export function failFastMutations(): Record<string, Workflow> {
  const out: Record<string, Workflow> = {};
  const needs = installNeedsMethod(workflow);
  const gate = installGateMethod(workflow);
  const nj = (mut: (jobs: Workflow["jobs"]) => void, base = needs) => {
    const c = clone(base);
    mut(c.jobs);
    return c;
  };
  out["needs: one heavy job is not held"] = nj((j) => {
    const job = j["node-generation-linux"];
    if (job) job.needs = ["classify"];
  });
  out["needs: push also stops heavy jobs"] = nj((j) => {
    const job = j["harness-check-linux"];
    if (job)
      job.if = ex(
        "always() && needs.harness-check-pr-discipline.result == 'success' && needs.harness-check-static.result == 'success'",
      );
  });
  out["needs: no always() so push skips"] = nj((j) => {
    const job = j["harness-check-windows"];
    if (job) job.if = String(job.if).replace("always() && ", "");
  });
  out["needs: held on one light only"] = nj((j) => {
    const job = j["harness-check-linux"];
    if (job)
      job.if = String(job.if).replace(" && needs.harness-check-static.result == 'success'", "");
  });
  out["gate: not always()"] = nj((j) => {
    const job = j["lightweight-fail-fast-gate"];
    if (job) job.if = ex("success()");
  }, gate);
  out["gate: cancels on push too"] = nj((j) => {
    const step = j["lightweight-fail-fast-gate"]?.steps?.[0];
    if (step)
      step.if = ex(
        "needs.harness-check-pr-discipline.result == 'failure' || needs.harness-check-static.result == 'failure'",
      );
  }, gate);
  out["gate: cancels when lightweight units succeed"] = nj((j) => {
    const step = j["lightweight-fail-fast-gate"]?.steps?.[0];
    if (step)
      step.if = ex(
        "github.event_name == 'pull_request' && needs.harness-check-pr-discipline.result == 'success' && needs.harness-check-static.result == 'success'",
      );
  }, gate);
  out["gate: waits for one light unit only"] = nj((j) => {
    const job = j["lightweight-fail-fast-gate"];
    if (job) job.needs = ["harness-check-static"];
  }, gate);
  out["gate: no actions: write"] = nj((j) => {
    const job = j["lightweight-fail-fast-gate"] as unknown as { permissions?: unknown };
    if (job) delete job.permissions;
  }, gate);
  const failFastTrue = clone(needs);
  (
    failFastTrue.jobs["harness-check-windows"] as unknown as { strategy: { "fail-fast": boolean } }
  ).strategy["fail-fast"] = true;
  out["windows strategy fail-fast: true"] = failFastTrue;
  const shard = clone(needs);
  (
    shard.jobs["harness-check-windows"] as unknown as { strategy: { matrix: { shard: string[] } } }
  ).strategy.matrix.shard = ["1/2", "2/2"];
  out["windows matrix.shard changed"] = shard;
  const noSummary = clone(needs);
  const agg = noSummary.jobs["harness-check"];
  if (agg?.steps) agg.steps = agg.steps.filter((s) => s.name !== "summary");
  out["aggregate summary does not say the cancel reason"] = noSummary;
  return out;
}

// ---- 023: shadow mode の workflow の構造 ----
export const SELECTION_REF = /ci-unit-selection/;
export function shadowViolations(parsed: Workflow): string[] {
  const steps = Object.values(parsed.jobs).flatMap((j) => j.steps ?? []);
  const shadow = steps.filter((s) => SELECTION_REF.test(`${s.run ?? ""} ${s.uses ?? ""}`));
  const out: string[] = [];
  if (shadow.length === 0) out.push("no_shadow_step");
  if (shadow.some((s) => /enabled\s*[=:]\s*true|--enabled?(\s|$)/i.test(JSON.stringify(s))))
    out.push("enabled_true");
  return out;
}
export function installShadowStep(parsed: Workflow, runText: string): Workflow {
  const wf = clone(parsed);
  wf.jobs["harness-check"]?.steps?.push({ name: "shadow selection record", run: runText });
  return wf;
}

// ---- 変異 ----
export const mutants = {
  derive: {
    noAts: makeDerive({ noAts: true }),
    staleGraph: makeDerive({ staleGraph: true }),
    emptyBasis: makeDerive({ emptyBasis: true }),
    unknownIsNoImpact: makeDerive({ unknownIsNoImpact: true }),
    docDesignUnread: makeDerive({ docDesignUnread: true }),
    promotionUsesProposal: makeDerive({ promotionUsesProposal: true }),
  },
};
