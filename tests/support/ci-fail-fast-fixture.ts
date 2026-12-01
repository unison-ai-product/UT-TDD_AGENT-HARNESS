import { conditionHolds } from "./ci-expression.ts";
import { type Workflow, workflow } from "./ci-job-split-fixture.ts";
import { HEAVY, LIGHT, UNITS } from "./ci-unit-selection-fixture.ts";

// ---- 013: fail-fast の構造 ----
const GATE_JOB_IDS = new Set(["classify", ...UNITS, "harness-check"]);
const ex = (expression: string): string => ["$", "{{ ", expression, " }}"].join("");
const asArray = (needs: string[] | string | undefined): string[] =>
  Array.isArray(needs) ? needs : needs ? [needs] : [];
const SUMMARY_TEXT = "軽量単位の失敗による cancel";

type JobLike = {
  needs?: string[] | string;
  if?: unknown;
  steps?: { if?: unknown; run?: string; uses?: string; "continue-on-error"?: unknown }[];
  permissions?: unknown;
};
const CANCEL = /cancelWorkflowRun|gh run cancel|actions[/]cancel/;

function jobRuns(
  job: JobLike | undefined,
  event: string,
  results: Record<string, string>,
): boolean {
  if (!job) return false;
  const needs = asArray(job.needs);
  // needs が全部完了するまで起動しない。未知の needs (classify など) は success とみなす。
  if (needs.some((n) => results[n] === "pending")) return false;
  const known = Object.fromEntries(needs.map((n) => [n, results[n] ?? "success"]));
  return conditionHolds(job.if, { event, needs: known, scope: needs });
}
function cancelRuns(parsed: Workflow, event: string, results: Record<string, string>): boolean {
  return Object.entries(parsed.jobs).some(([id, raw]) => {
    if (GATE_JOB_IDS.has(id)) return false;
    const job = raw as JobLike;
    const steps = (job.steps ?? []).filter((st) => CANCEL.test(`${st.run ?? ""} ${st.uses ?? ""}`));
    if (steps.length === 0 || !jobRuns(job, event, results)) return false;
    const needs = asArray(job.needs);
    const known = Object.fromEntries(needs.map((n) => [n, results[n] ?? "success"]));
    return steps.some((st) => conditionHolds(st.if, { event, needs: known, scope: needs }, "step"));
  });
}
function canCancel(parsed: Workflow): boolean {
  const workflowPermissions = (parsed as unknown as { permissions?: unknown }).permissions;
  return Object.entries(parsed.jobs).every(([id, raw]) => {
    const job = raw as JobLike;
    if (
      GATE_JOB_IDS.has(id) ||
      !(job.steps ?? []).some((st) => CANCEL.test(`${st.run ?? ""} ${st.uses ?? ""}`))
    )
      return true;
    const perms = (job.permissions ?? workflowPermissions) as
      | string
      | { actions?: string }
      | undefined;
    return perms === "write-all" || (typeof perms === "object" && perms?.actions === "write");
  });
}

/** (event, 軽量 2 単位の結果) ごとの期待。契約 1・3・4 と「軽量 2 つがそろうまで止めない」。 */
const SCENARIOS: { event: string; pr: string; st: string; stop: boolean | "wait" }[] = [
  { event: "pull_request", pr: "success", st: "success", stop: false },
  { event: "pull_request", pr: "failure", st: "success", stop: true },
  { event: "pull_request", pr: "success", st: "failure", stop: true },
  { event: "pull_request", pr: "failure", st: "failure", stop: true },
  { event: "pull_request", pr: "failure", st: "pending", stop: "wait" },
  { event: "pull_request", pr: "pending", st: "failure", stop: "wait" },
  { event: "push", pr: "failure", st: "failure", stop: false },
  { event: "push", pr: "success", st: "failure", stop: false },
  { event: "workflow_dispatch", pr: "failure", st: "success", stop: false },
  { event: "schedule", pr: "success", st: "failure", stop: false },
];

/**
 * 契約 1〜5 (L6 §10.1) の違反。方式 (needs で待たせる / gate job で cancel) は縛らず、
 * `if` の式を (event, 軽量 2 単位の結果) の場面ごとに評価して、重い単位が起動するか・cancel が走るかで判定する。
 */
export function failFastViolations(parsed: Workflow): string[] {
  const out: string[] = [];
  const jobs = parsed.jobs;
  const win = jobs["harness-check-windows"] as unknown as {
    strategy?: { "fail-fast"?: unknown; matrix?: { shard?: unknown } };
  };
  if (win?.strategy?.["fail-fast"] !== false) out.push("windows_fail_fast_not_false");
  if (JSON.stringify(win?.strategy?.matrix?.shard) !== JSON.stringify(["1/3", "2/3", "3/3"]))
    out.push("windows_matrix_changed");
  const cancelsAnywhere = Object.entries(jobs).some(
    ([id, job]) => !GATE_JOB_IDS.has(id) && CANCEL.test(JSON.stringify(job)),
  );
  const heavyGuarded = HEAVY.some((h) => LIGHT.some((l) => asArray(jobs[h]?.needs).includes(l)));
  if (!cancelsAnywhere && !heavyGuarded) out.push("no_fail_fast_mechanism");
  if (cancelsAnywhere && !canCancel(parsed)) out.push("gate_permission");
  for (const sc of SCENARIOS) {
    const results = { [LIGHT[0] as string]: sc.pr, [LIGHT[1] as string]: sc.st } as Record<
      string,
      string
    >;
    const cancel = cancelRuns(parsed, sc.event, results);
    const heavyRuns = HEAVY.map((h) => jobRuns(jobs[h], sc.event, results));
    const label = `${sc.event}:${sc.pr}/${sc.st}`;
    if (sc.stop === false) {
      if (cancel) out.push(`cancels_when_it_must_not:${label}`);
      if (heavyRuns.some((r) => !r)) out.push(`heavy_not_run_when_it_must:${label}`);
    } else if (sc.stop === "wait") {
      if (cancel) out.push(`cancels_before_both_lights_finish:${label}`);
    } else if (!cancel && heavyRuns.some((r) => r)) {
      out.push(`heavy_not_stopped:${label}`);
    }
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
/** 同じ挙動を、別の綴りで実現する正常例 (方式を縛らないことの確認)。 */
export function equivalentMethods(): Record<string, Workflow> {
  const needs = installNeedsMethod(workflow);
  for (const h of HEAVY) {
    const job = needs.jobs[h];
    if (job) job.if = String(job.if).replace("always()", "!cancelled()");
  }
  const gate = installGateMethod(workflow);
  const gateJob = gate.jobs["lightweight-fail-fast-gate"] as unknown as { permissions?: unknown };
  delete gateJob.permissions;
  (gate as unknown as { permissions?: unknown }).permissions = {
    contents: "read",
    actions: "write",
  };
  return {
    "needs method with !cancelled()": needs,
    "gate method with workflow-level permissions": gate,
  };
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
  out["needs: heavy jobs still run after a lightweight failure (|| true)"] = nj((j) => {
    for (const h of HEAVY) {
      const job = j[h];
      if (job) job.if = String(job.if).replace(" }}", " || true }}");
    }
  });
  out["gate: never cancels (&& false)"] = nj((j) => {
    const step = j["lightweight-fail-fast-gate"]?.steps?.[0];
    if (step) step.if = String(step.if).replace(" }}", " && false }}");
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

// ---- 022・023: 集約の受け入れ step と shadow の step の構造 ----
const NODE_CALL = /(^|[ {2};&|(])node[ {2}]+[^ {2}]+/;
const SWALLOW = /[|][|][ {2}]*(true|echo|:)|set[ {2}]+[+]e|;[ {2}]*(true|exit[ {2}]+0)[ {2}]*$/m;
export const SELECTION_REF = /ci-unit-selection/;
type StepLike = {
  name?: string;
  run?: string;
  uses?: string;
  "continue-on-error"?: unknown;
  if?: unknown;
};
const stepText = (s: StepLike) => `${s.run ?? ""} ${s.uses ?? ""}`;
function commandProblems(step: StepLike): string[] {
  const out: string[] = [];
  if (!NODE_CALL.test(step.run ?? "")) out.push("not_a_node_command");
  if (step["continue-on-error"] === true || step["continue-on-error"] === "true")
    out.push("continue_on_error");
  if (SWALLOW.test(step.run ?? "")) out.push("failure_swallowed");
  return out;
}
/** 集約 job が、単位の結果の受け入れを呼び、失敗を握り潰さず、期待を分割後の workflow から作らない。 */
export function aggregateAdmissionViolations(parsed: Workflow): string[] {
  const steps = (parsed.jobs["harness-check"]?.steps ?? []) as StepLike[];
  const found = steps.filter((st) => SELECTION_REF.test(stepText(st)));
  if (found.length === 0) return ["no_admission_step"];
  return found.flatMap((st) => [
    ...commandProblems(st),
    ...(/[.]github[/]workflows|harness-check[.]yml/.test(stepText(st))
      ? ["expected_from_workflow"]
      : []),
  ]);
}
export function shadowViolations(parsed: Workflow): string[] {
  const steps = Object.values(parsed.jobs).flatMap((j) => (j.steps ?? []) as StepLike[]);
  const shadow = steps.filter((st) => SELECTION_REF.test(stepText(st)));
  if (shadow.length === 0) return ["no_shadow_step"];
  const out = shadow.flatMap(commandProblems);
  if (shadow.some((st) => /enabled *[=: ] *true|--enabled( |$)/i.test(st.run ?? "")))
    out.push("enabled_true");
  return out;
}
export function installStep(parsed: Workflow, jobId: string, step: StepLike): Workflow {
  const wf = clone(parsed);
  wf.jobs[jobId]?.steps?.push(step as never);
  return wf;
}
export function installShadowStep(parsed: Workflow, runText: string): Workflow {
  return installStep(parsed, "harness-check", { name: "shadow selection record", run: runText });
}
