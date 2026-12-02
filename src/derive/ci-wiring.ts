/**
 * CI の配線の検査 (UTV4-FR-080 / UTV4-AC-096 (a) の「CI が fail する」、L6 §6.1)。
 * workflow の YAML だけから判定する純粋な解析で、集約 job の script を実行する部分だけが注入した
 * `runScript` を呼ぶ。実 repo は読まない。
 */
import { parse } from "yaml";

export interface CiFinding {
  rule: string;
  subject: string;
}
type Json = Record<string, unknown>;
interface CheckStep {
  workflow: string;
  jobId: string;
  job: Json;
  step: Json;
}

const AGGREGATE_JOB = "harness-check";
const REGEN_COMMAND = /(?:ut-tdd|src\/cli\.ts)\s+regenerate\b([^\n]*)/;
const RESULT_REF = /^\$\{\{\s*needs\.([\w-]+)\.result\s*\}\}$/;
const ALWAYS = /^(?:\$\{\{\s*always\(\)\s*\}\}|always\(\))$/;
const SWALLOW = /(?:\|\|\s*(?:true|:|exit\s+0)|;\s*(?:true|:)\s*$|\bset\s+\+e\b)/m;

const asRecord = (value: unknown): Json =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const truthy = (value: unknown): boolean => value === true || value === "true";

function steps(job: Json): Json[] {
  return Array.isArray(job.steps) ? job.steps.map(asRecord) : [];
}

function stringEnv(value: unknown): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) env[key] = String(entry);
  return env;
}

function needsOf(job: Json): string[] {
  if (Array.isArray(job.needs)) return job.needs.map(String);
  return typeof job.needs === "string" ? [job.needs] : [];
}

function regenSteps(workflows: { name: string; text: string }[]): {
  checks: CheckStep[];
  writes: CheckStep[];
} {
  const checks: CheckStep[] = [];
  const writes: CheckStep[] = [];
  for (const workflow of workflows) {
    const jobs = asRecord(asRecord(parse(workflow.text)).jobs);
    for (const [jobId, raw] of Object.entries(jobs)) {
      const job = asRecord(raw);
      for (const step of steps(job)) {
        const match = typeof step.run === "string" ? REGEN_COMMAND.exec(step.run) : null;
        if (!match) continue;
        const target = /(?:^|\s)--check(?![\w-])/.test(match[1] ?? "") ? checks : writes;
        target.push({ workflow: workflow.name, jobId, job, step });
      }
    }
  }
  return { checks, writes };
}

function propagationFindings(check: CheckStep, workflow: { name: string; text: string }[]) {
  const findings: CiFinding[] = [];
  const { jobId, job, step } = check;
  const add = (rule: string) => findings.push({ rule, subject: jobId });
  const run = String(step.run);
  if (/(?:^|\s)--only(?![\w-])/.test(REGEN_COMMAND.exec(run)?.[1] ?? "")) add("derived-ci-partial");
  if (truthy(step["continue-on-error"]) || truthy(job["continue-on-error"]))
    add("derived-ci-continue-on-error");
  const jobIf = typeof job.if === "string" ? job.if.trim() : undefined;
  if (step.if !== undefined || (jobIf !== undefined && !ALWAYS.test(jobIf)))
    add("derived-ci-skippable");
  const document = asRecord(
    parse(workflow.find((item) => item.name === check.workflow)?.text ?? ""),
  );
  const aggregate = asRecord(asRecord(document.jobs)[AGGREGATE_JOB]);
  if (!needsOf(aggregate).includes(jobId)) add("derived-ci-not-required");
  if (SWALLOW.test(run)) add("derived-ci-swallowed");
  return { findings, aggregate, document };
}

function aggregateFindings(parts: {
  check: CheckStep;
  aggregate: Json;
  document: Json;
  runScript: (script: string, env: Record<string, string>) => number;
}): CiFinding[] {
  const { check, aggregate, document, runScript } = parts;
  const aggregateStep = steps(aggregate).find((step) => typeof step.run === "string");
  if (!aggregateStep) return [{ rule: "derived-ci-aggregate-ignores", subject: AGGREGATE_JOB }];
  const env = {
    ...stringEnv(document.env),
    ...stringEnv(aggregate.env),
    ...stringEnv(aggregateStep.env),
  };
  const values = Object.values(env);
  const findings: CiFinding[] = [];
  if (!values.some((value) => RESULT_REF.exec(value)?.[1] === check.jobId))
    findings.push({ rule: "derived-ci-aggregate-ignores", subject: AGGREGATE_JOB });
  if (values.some((value) => value.includes("${{") && !RESULT_REF.test(value)))
    findings.push({ rule: "derived-ci-unsupported-expression", subject: AGGREGATE_JOB });
  if (findings.length > 0) return findings;
  const runEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    const ref = RESULT_REF.exec(value)?.[1];
    runEnv[key] = ref === undefined ? value : ref === check.jobId ? "failure" : "success";
  }
  if (runScript(String(aggregateStep.run), runEnv) === 0)
    findings.push({ rule: "derived-ci-aggregate-passes-on-failure", subject: AGGREGATE_JOB });
  return findings;
}

export function analyzeRegenerateCiWiring(
  workflows: { name: string; text: string }[],
  runScript: (script: string, env: Record<string, string>) => number,
): CiFinding[] {
  const { checks, writes } = regenSteps(workflows);
  const findings: CiFinding[] = writes.map((item) => ({
    rule: "derived-ci-write-mode",
    subject: item.jobId,
  }));
  const [first] = checks;
  if (checks.length === 0)
    findings.push({ rule: "derived-ci-missing", subject: workflows[0]?.name ?? "" });
  if (checks.length > 1)
    findings.push({ rule: "derived-ci-multiple-check", subject: workflows[0]?.name ?? "" });
  if (checks.length !== 1 || first === undefined) return findings;
  const propagation = propagationFindings(first, workflows);
  findings.push(...propagation.findings);
  findings.push(
    ...aggregateFindings({
      check: first,
      aggregate: propagation.aggregate,
      document: propagation.document,
      runScript,
    }),
  );
  return findings;
}
