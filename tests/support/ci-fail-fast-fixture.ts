import { type Workflow, workflow } from "./ci-job-split-fixture.ts";
import { HEAVY, LIGHT, UNITS } from "./ci-unit-selection-fixture.ts";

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
  if (shadow.some((s) => /enabled\s*[=:]\s*true|--enabled?(\s|$)/i.test(`${s.run ?? ""}`)))
    out.push("enabled_true");
  return out;
}
export function installShadowStep(parsed: Workflow, runText: string): Workflow {
  const wf = clone(parsed);
  wf.jobs["harness-check"]?.steps?.push({ name: "shadow selection record", run: runText });
  return wf;
}
