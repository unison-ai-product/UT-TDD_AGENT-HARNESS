import { spawnSync } from "node:child_process";
import { conditionHolds } from "./ci-expression.ts";
import { bashExecutable } from "./ci-job-split-aggregate.ts";
import type { Workflow } from "./ci-job-split-fixture.ts";
import { HEAVY, LIGHT, UNITS } from "./ci-unit-selection-fixture.ts";

// ---- 013: fail-fast の構造 ----
const GATE_JOB_IDS = new Set(["classify", ...UNITS, "harness-check"]);
export const ex = (expression: string): string => ["$", "{{ ", expression, " }}"].join("");
export const asArray = (needs: string[] | string | undefined): string[] =>
  Array.isArray(needs) ? needs : needs ? [needs] : [];
export const SUMMARY_TEXT = "軽量単位の失敗による cancel";

type JobLike = {
  needs?: string[] | string;
  if?: unknown;
  steps?: { if?: unknown; run?: string; uses?: string; "continue-on-error"?: unknown }[];
  permissions?: unknown;
};
const CANCEL = /cancelWorkflowRun|gh run cancel|actions[/]cancel/;
const FAILING_STEP = /^[ ]*(exit[ ]+[1-9][0-9]*|false)[ ]*$/m;
const REQUIRE_STEP = "require harness and Node generation success";
const cancelCache = new Map<string, boolean>();
const withoutExpressions = (text: string) =>
  text
    .replace(/[$][{][{] *github[.]run_id *[}][}]/g, "12345")
    .replace(/[$][{][{][^}]*[}][}]/g, "x");
/** 実際に、この run を cancel する呼び出しに到達するか (cancel の command / API を stub にして実行する)。 */
function isRealCancel(st: { run?: string; uses?: string; with?: unknown }): boolean {
  const key = JSON.stringify(st);
  const cached = cancelCache.get(key);
  if (cached !== undefined) return cached;
  let real = false;
  if (st.run) {
    const script = `gh() { echo "GH:$*"; }\n${withoutExpressions(st.run)}`;
    const r = spawnSync(bashExecutable, ["--noprofile", "--norc", "-c", script], {
      encoding: "utf8",
    });
    real = (r.stdout ?? "").split(/\r?\n/).some((line) => line.startsWith("GH:run cancel 12345"));
  } else if ((st.uses ?? "").startsWith("actions/github-script")) {
    const script = String((st.with as { script?: unknown } | undefined)?.script ?? "");
    const wrapper = `const calls = [];
const github = { rest: { actions: { cancelWorkflowRun: async (a) => { calls.push(a); } } } };
const context = { runId: 12345, repo: { owner: "o", repo: "r" } };
(async () => {\n${script}\n})().then(() => console.log("CALLS:" + JSON.stringify(calls)));`;
    const r = spawnSync(process.execPath, ["-e", wrapper], { encoding: "utf8" });
    real = (r.stdout ?? "").includes('"run_id":12345');
  }
  cancelCache.set(key, real);
  return real;
}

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
type StepJob = {
  name?: string;
  if?: unknown;
  run?: string;
  uses?: string;
  "continue-on-error"?: unknown;
};
/** 先行の step の結果と各 step の `if` を順に評価して、target の step に到達するか。 */
function stepReached(
  parsed: Workflow,
  jobId: string,
  target: unknown,
  event: string,
  results: Record<string, string>,
): boolean {
  const job = parsed.jobs[jobId] as JobLike | undefined;
  if (!jobRuns(job, event, results)) return false;
  const needs = asArray(job?.needs);
  const known = Object.fromEntries(needs.map((n) => [n, results[n] ?? "success"]));
  let stepOk = true;
  for (const st of (job?.steps ?? []) as StepJob[]) {
    const runs = conditionHolds(st.if, { event, needs: known, scope: needs, stepOk }, "step");
    if (st === target) return runs;
    const failing =
      FAILING_STEP.test(st.run ?? "") ||
      (st.name === REQUIRE_STEP && Object.values(known).some((r) => r !== "success"));
    if (runs && failing && st["continue-on-error"] !== true) stepOk = false;
  }
  return false;
}
function cancelRuns(parsed: Workflow, event: string, results: Record<string, string>): boolean {
  return Object.entries(parsed.jobs).some(([id, raw]) => {
    if (GATE_JOB_IDS.has(id)) return false;
    return ((raw as JobLike).steps ?? []).some(
      (st) => isRealCancel(st) && stepReached(parsed, id, st, event, results),
    );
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
  ...[
    ["failure", "skipped"],
    ["skipped", "failure"],
    ["failure", "cancelled"],
    ["cancelled", "failure"],
  ].map(([pr, st]) => ({
    event: "pull_request",
    pr: pr as string,
    st: st as string,
    stop: true as const,
  })),
  ...[
    ["failure", "pending"],
    ["pending", "failure"],
    ["success", "pending"],
    ["pending", "success"],
    ["pending", "pending"],
  ].map(([pr, st]) => ({
    event: "pull_request",
    pr: pr as string,
    st: st as string,
    stop: "wait" as const,
  })),
  // pull_request 以外の event は、軽量 2 単位の結果の直積のどれでも止めない
  ...["push", "workflow_dispatch", "schedule"].flatMap((event) =>
    ["success", "failure"].flatMap((pr) =>
      ["success", "failure"].map((st) => ({ event, pr, st, stop: false as const })),
    ),
  ),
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
  // cancel を行う job が重い単位の完了を待つと、軽量単位の失敗から遅れて止める
  for (const [id, raw] of Object.entries(jobs)) {
    if (GATE_JOB_IDS.has(id) || !CANCEL.test(JSON.stringify(raw))) continue;
    if (asArray((raw as JobLike).needs).some((n) => (HEAVY as readonly string[]).includes(n)))
      out.push(`gate_waits_for_heavy:${id}`);
  }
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
      // 起動できる (needs が完了した) 重い単位を、軽量 2 つがそろう前に条件で飛ばさない
      const skipped = HEAVY.some((h) => {
        const needs = asArray(jobs[h]?.needs);
        const eligible = needs.every((n) => results[n] !== "pending");
        return eligible && !jobRuns(jobs[h], sc.event, results);
      });
      if (skipped) out.push(`heavy_skipped_before_both_lights_finish:${label}`);
    } else if (!cancel && heavyRuns.some((r) => r)) {
      out.push(`heavy_not_stopped:${label}`);
    }
  }
  // 集約の summary は、軽量単位が失敗し重い単位が cancel された run でも出力に到達する
  const aggregate = jobs["harness-check"] as JobLike | undefined;
  const summaryStep = (aggregate?.steps ?? []).find(
    (st) => (st.run ?? "").includes(SUMMARY_TEXT) && (st.run ?? "").includes("GITHUB_STEP_SUMMARY"),
  );
  const failedRun = Object.fromEntries(
    asArray(aggregate?.needs).map((n) => [
      n,
      (HEAVY as readonly string[]).includes(n) ? "cancelled" : "success",
    ]),
  );
  failedRun[LIGHT[0] as string] = "failure";
  if (!summaryStep || !stepReached(parsed, "harness-check", summaryStep, "pull_request", failedRun))
    out.push("summary_missing");
  return out;
}

export function clone(parsed: Workflow): Workflow {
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
  wf.jobs["harness-check"]?.steps?.push({
    name: "summary",
    if: ex("always()"),
    run: `echo "${SUMMARY_TEXT}" >> "$GITHUB_STEP_SUMMARY"`,
  });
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
  wf.jobs["harness-check"]?.steps?.push({
    name: "summary",
    if: ex("always()"),
    run: `echo "${SUMMARY_TEXT}" >> "$GITHUB_STEP_SUMMARY"`,
  });
  return wf;
}
// ---- 022・023: 集約の受け入れ step と shadow の step の構造 ----
const NODE_CALL = /(^|[ ;&|(])node[ ]+[^ ]+/;
const SWALLOW = /[|][|][ ]*(true|echo|:)|set[ ]+[+]e|;[ ]*(true|exit[ ]+0)[ ]*$/m;
const EXPECT_FROM_WORKFLOW =
  /--expect[a-z-]*[ =][^ \n]*([.]github[/]workflows|harness-check[.]yml)/;
const stripComments = (text: string) => text.replace(/(^|[ ])#.*$/gm, "");
export const SELECTION_REF = /ci-unit-selection/;
type StepLike = {
  name?: string;
  run?: string;
  uses?: string;
  "continue-on-error"?: unknown;
  if?: unknown;
};
const stepText = (s: StepLike) => stripComments(`${s.run ?? ""} ${s.uses ?? ""}`);
function commandProblems(step: StepLike): string[] {
  const out: string[] = [];
  if (!NODE_CALL.test(stripComments(step.run ?? ""))) out.push("not_a_node_command");
  if (step["continue-on-error"] === true || step["continue-on-error"] === "true")
    out.push("continue_on_error");
  if (SWALLOW.test(stripComments(step.run ?? ""))) out.push("failure_swallowed");
  return out;
}
/** 集約 job が、単位の結果の受け入れを呼び、失敗を握り潰さず、期待を分割後の workflow から作らない。 */
export function aggregateAdmissionViolations(parsed: Workflow): string[] {
  const steps = (parsed.jobs["harness-check"]?.steps ?? []) as StepLike[];
  const found = steps.filter((st) => SELECTION_REF.test(stepText(st)));
  if (found.length === 0) return ["no_admission_step"];
  const aggregateNeeds = asArray(parsed.jobs["harness-check"]?.needs);
  const allSuccess = Object.fromEntries(aggregateNeeds.map((n) => [n, "success"]));
  return found.flatMap((st) => [
    ...commandProblems(st),
    // 全単位が success の run で、受け入れの step に到達する (job の条件と先行 step の結果を評価する)
    ...(stepReached(parsed, "harness-check", st, "pull_request", allSuccess)
      ? []
      : ["admission_step_not_run"]),
    // 期待 (--expected*) を分割後の workflow から作らない。rule_digest 用の workflow の参照は許す。
    ...(EXPECT_FROM_WORKFLOW.test(stepText(st)) ? ["expected_from_workflow"] : []),
  ]);
}
export function shadowViolations(parsed: Workflow): string[] {
  const located = Object.entries(parsed.jobs).flatMap(([id, j]) =>
    ((j.steps ?? []) as StepLike[]).map((st) => ({ id, st })),
  );
  const shadow = located.filter(({ st }) => SELECTION_REF.test(stepText(st)));
  if (shadow.length === 0) return ["no_shadow_step"];
  const everyUnit = Object.fromEntries(["classify", ...UNITS].map((u) => [u, "success"]));
  const out = shadow.flatMap(({ st }) => commandProblems(st));
  for (const { id, st } of shadow)
    if (!stepReached(parsed, id, st, "pull_request", everyUnit)) out.push("shadow_step_not_run");
  if (
    shadow.some(({ st }) =>
      /enabled *[=: ] *true|--enabled( |$)/i.test(stripComments(st.run ?? "")),
    )
  )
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
