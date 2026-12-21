import {
  compareHMoveDoctorFindings,
  deriveHMoveNamingD,
  type HMoveFinding,
  type HMoveMapping,
  type HMoveT0File,
  type HMoveTestDesignLayerSets,
} from "./hmove-doctor-check.ts";
import { adaptHMoveDoctorFindings } from "./hmove-finding-adapter.ts";
import type { IsolatedDoctorPort } from "./isolated-doctor-port.ts";
import { createIsolatedDoctorPort } from "./isolated-doctor-port.ts";
import { createIsolatedDoctorRunner } from "./isolated-doctor-runner.ts";

export function createDefaultHMoveDoctorPort(): IsolatedDoctorPort {
  return createIsolatedDoctorPort({ runner: createIsolatedDoctorRunner() });
}

export interface HMoveDoctorCheckInput {
  port: IsolatedDoctorPort;
  repoRoot: string;
  baseCommit: string;
  headCommit: string;
  phase: "H_move" | "H_partial" | "H_final";
  t0Files: readonly HMoveT0File[];
  moves: readonly HMoveMapping[];
  layers: HMoveTestDesignLayerSets;
}
export type HMoveDoctorCheckResult =
  | { ok: true; newFindings: HMoveFinding[] }
  | { ok: false; code: string; detail?: string; newFindings?: HMoveFinding[] };

function parseMessages(lines: readonly string[]) {
  const findings: Array<{ check: string; message: string }> = [];
  if (lines.length === 0) {
    return { ok: false as const, code: "empty_doctor_output", detail: "no doctor messages" };
  }
  for (const line of lines) {
    const checkMessage = line.startsWith("doctor: ") ? line.slice("doctor: ".length) : line;
    if (/^mode=/.test(checkMessage)) continue;
    const okLine = /^[a-z][a-z0-9-]* (?:-|—) OK(?: \(.+\))?$/.test(checkMessage);
    if (okLine || /^doctor: [a-z][a-z0-9-]* — OK(?:\s|$)/.test(line)) continue;
    const checkLine = /^([a-z][a-z0-9-]*) (?:-|—) violation(?::\s*|\s+)(.+)$/.exec(checkMessage);
    if (checkLine) {
      const items = checkLine[2].split("; ");
      if (items.some((message) => message.trim().length === 0)) {
        return { ok: false as const, code: "unparseable_doctor_output", detail: line };
      }
      for (const message of items) {
        findings.push({ check: checkLine[1], message });
      }
      continue;
    }
    const runtimeOk = /^doctor: [a-z][a-z0-9-]* — OK(?:\s|$)/.test(line);
    if (runtimeOk || line.startsWith("doctor:")) {
      findings.push({ check: "doctor-leading", message: line });
      continue;
    }
    return { ok: false as const, code: "unparseable_doctor_output", detail: line };
  }
  return { ok: true as const, findings };
}

async function runHead(port: IsolatedDoctorPort, repoRoot: string, commit: string) {
  const result = await port.run({ repoRoot, commit });
  if (!result.ok) return { ok: false as const, code: result.code, detail: result.detail };
  const parsed = parseMessages(result.run.rawMessages);
  if (!parsed.ok) return parsed;
  if (!result.run.ok && !parsed.findings.some((finding) => finding.check !== "doctor-leading")) {
    return {
      ok: false as const,
      code: "unparseable_doctor_output",
      detail: "nonzero doctor result contains no findings",
    };
  }
  return { ok: true as const, findings: parsed.findings };
}

export async function checkHMoveDoctorNaming(
  input: HMoveDoctorCheckInput,
): Promise<HMoveDoctorCheckResult> {
  const derived = deriveHMoveNamingD({
    t0Files: input.t0Files,
    moves: input.moves,
    layers: input.layers,
  });
  if (!derived.ok) return { ok: false, code: derived.code };
  const base = await runHead(input.port, input.repoRoot, input.baseCommit);
  if (!base.ok) return { ok: false, code: base.code, detail: base.detail };
  const head = await runHead(input.port, input.repoRoot, input.headCommit);
  if (!head.ok) return { ok: false, code: head.code, detail: head.detail };
  const candidates = derived.findings
    .filter((finding) => finding.kind === "test-design-naming")
    .map(({ sourcePath, targetPath }) => ({ sourcePath, targetPath }));
  const baseAdapted = adaptHMoveDoctorFindings(base.findings, candidates);
  if (!baseAdapted.ok) return { ok: false, code: baseAdapted.code, detail: baseAdapted.subject };
  const headAdapted = adaptHMoveDoctorFindings(head.findings, candidates);
  if (!headAdapted.ok) return { ok: false, code: headAdapted.code, detail: headAdapted.subject };
  const comparison = compareHMoveDoctorFindings({
    phase: input.phase,
    expectedD: derived.findings,
    t0Findings: baseAdapted.findings,
    headFindings: headAdapted.findings,
  });
  return comparison.ok
    ? { ok: true, newFindings: comparison.newFindings }
    : {
        ok: false,
        code: comparison.code ?? "doctor_findings_mismatch",
        newFindings: comparison.newFindings,
      };
}
