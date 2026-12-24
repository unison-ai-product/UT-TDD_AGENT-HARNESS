import type { HMoveDoctorInputRequest } from "./hmove-contract-input.ts";
import {
  compareHMoveDoctorFindings,
  deriveHMoveNamingD,
  type HMoveFinding,
  type HMoveMapping,
  type HMoveT0File,
  type HMoveTestDesignLayerSets,
} from "./hmove-doctor-check.ts";
import { adaptHMoveDoctorFindings } from "./hmove-finding-adapter.ts";
import type {
  DoctorCheckLines,
  IsolatedDoctorPort,
  IsolatedDoctorRunInput,
} from "./isolated-doctor-port.ts";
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
  /** H_move のとき必須、H_partial / H_final では渡せない中間入力の材料。 */
  hMoveInput?: HMoveDoctorInputRequest;
}
/** error に数えなかった warning / advisory の行。件数と内容を記録に残す。 */
export interface HMoveNonErrors {
  base: string[];
  head: string[];
}
export type HMoveDoctorCheckResult =
  | { ok: true; newFindings: HMoveFinding[]; nonErrors: HMoveNonErrors }
  | {
      ok: false;
      code: string;
      detail?: string;
      newFindings?: HMoveFinding[];
      nonErrors?: HMoveNonErrors;
    };

const NON_ERROR_LINE = /^doctor: [a-z][a-z0-9-]* (?:-|—) (?:warning|advisory)\b/;
const ERROR_LINE = /(?:^| )(?:-|—) (?:violation|error)\b/;

/**
 * error ではない報告の行。doctor が ok:true と判定し、warning / advisory と明示した行を持ち、violation / error の
 * 行を持たない check の行だけを外す。印の無い check、ok:false の check、check に属さない行は外さない。
 */
function nonErrorLines(lines: readonly string[], checks: readonly DoctorCheckLines[]): Set<number> {
  const result = new Set<number>();
  for (const { ok, start, end } of checks) {
    const own = lines.slice(start, end);
    if (!ok || !own.some((line) => NON_ERROR_LINE.test(line))) continue;
    if (own.some((line) => ERROR_LINE.test(line))) continue;
    for (let index = start; index < end; index += 1) result.add(index);
  }
  return result;
}

interface DoctorLineFinding {
  check: string;
  message: string;
}

/** doctor の 1 行を読む。違反の無い行は空、読めない行は null。 */
function parseLine(line: string): DoctorLineFinding[] | null {
  const checkMessage = line.startsWith("doctor: ") ? line.slice("doctor: ".length) : line;
  if (/^mode=/.test(checkMessage)) return [];
  const okLine = /^[a-z][a-z0-9-]* (?:-|—) OK(?: \(.+\))?$/.test(checkMessage);
  if (okLine || /^doctor: [a-z][a-z0-9-]* — OK(?:\s|$)/.test(line)) return [];
  const checkLine = /^([a-z][a-z0-9-]*) (?:-|—) violation(?::\s*|\s+)(.+)$/.exec(checkMessage);
  if (checkLine) {
    const items = checkLine[2].split("; ");
    if (items.some((message) => message.trim().length === 0)) return null;
    return items.map((message) => ({ check: checkLine[1], message }));
  }
  return line.startsWith("doctor:") ? [{ check: "doctor-leading", message: line }] : null;
}

function parseMessages(lines: readonly string[], checks: readonly DoctorCheckLines[] = []) {
  const byLine: DoctorLineFinding[][] = lines.map(() => []);
  if (lines.length === 0) {
    return { ok: false as const, code: "empty_doctor_output", detail: "no doctor messages" };
  }
  const nonErrors = nonErrorLines(lines, checks);
  for (const [index, line] of lines.entries()) {
    if (nonErrors.has(index)) continue;
    const parsed = parseLine(line);
    if (!parsed) return { ok: false as const, code: "unparseable_doctor_output", detail: line };
    byLine[index] = parsed;
  }
  // 期待した違反が別の check にあっても隠れないように、失敗した check ごとに診断を求める。
  const failed = checks
    .filter(({ ok }) => !ok)
    .map(({ id, start, end }) => ({ id, findings: byLine.slice(start, end).flat() }));
  const silent = failed.find(({ findings }) => findings.length === 0);
  if (silent) {
    return {
      ok: false as const,
      code: "unparseable_doctor_output",
      detail: `failed doctor check contains no findings: ${silent.id}`,
    };
  }
  return {
    ok: true as const,
    findings: byLine.flat(),
    failed,
    nonErrors: lines.filter((_, i) => nonErrors.has(i)),
  };
}

async function runHead(port: IsolatedDoctorPort, request: IsolatedDoctorRunInput) {
  const result = await port.run(request);
  if (!result.ok) return { ok: false as const, code: result.code, detail: result.detail };
  const parsed = parseMessages(result.run.rawMessages, result.run.checks);
  if (!parsed.ok) return parsed;
  if (!result.run.ok && !parsed.findings.some((finding) => finding.check !== "doctor-leading")) {
    return {
      ok: false as const,
      code: "unparseable_doctor_output",
      detail: "nonzero doctor result contains no findings",
    };
  }
  return parsed;
}

interface DoctorFindings {
  findings: readonly DoctorLineFinding[];
  failed: readonly { id: string; findings: readonly DoctorLineFinding[] }[];
}

/**
 * T0 で失敗していないのに head で失敗し、T0 に無い診断を 1 件も出していない check。
 * 診断が T0 と同じ行だけだと、差分を取るときに相殺されて新しい失敗が消えるので、比較の前に見つける。
 */
function hiddenNewFailure(base: DoctorFindings, head: DoctorFindings): string | null {
  const key = ({ check, message }: DoctorLineFinding) => JSON.stringify([check, message]);
  const known = new Set(base.findings.map(key));
  const failedAtBase = new Set(base.failed.map(({ id }) => id));
  const hidden = head.failed.find(
    ({ id, findings }) => !failedAtBase.has(id) && findings.every((own) => known.has(key(own))),
  );
  return hidden?.id ?? null;
}

/** 検査 4 の入力の渡し漏れ・別 head への流用を、doctor を動かす前に拒否する。 */
function hMoveInputError(input: HMoveDoctorCheckInput): string | null {
  const { phase, hMoveInput } = input;
  if (phase !== "H_move") return hMoveInput ? "h_move_input_not_allowed" : null;
  if (!hMoveInput) return "h_move_input_missing";
  return hMoveInput.t0Commit === input.baseCommit && hMoveInput.hMoveCommit === input.headCommit
    ? null
    : "h_move_input_commit_mismatch";
}

export async function checkHMoveDoctorNaming(
  input: HMoveDoctorCheckInput,
): Promise<HMoveDoctorCheckResult> {
  const inputError = hMoveInputError(input);
  if (inputError) return { ok: false, code: inputError };
  const derived = deriveHMoveNamingD({
    t0Files: input.t0Files,
    moves: input.moves,
    layers: input.layers,
  });
  if (!derived.ok) return { ok: false, code: derived.code };
  const base = await runHead(input.port, {
    repoRoot: input.repoRoot,
    commit: input.baseCommit,
  });
  if (!base.ok) return { ok: false, code: base.code, detail: base.detail };
  const head = await runHead(input.port, {
    repoRoot: input.repoRoot,
    commit: input.headCommit,
    ...(input.hMoveInput ? { hMoveInput: input.hMoveInput } : {}),
  });
  if (!head.ok) return { ok: false, code: head.code, detail: head.detail };
  const hidden = hiddenNewFailure(base, head);
  if (hidden) {
    return {
      ok: false,
      code: "unparseable_doctor_output",
      detail: `newly failed doctor check adds no findings: ${hidden}`,
    };
  }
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
  const nonErrors = { base: base.nonErrors, head: head.nonErrors };
  return comparison.ok
    ? { ok: true, newFindings: comparison.newFindings, nonErrors }
    : {
        ok: false,
        code: comparison.code ?? "doctor_findings_mismatch",
        newFindings: comparison.newFindings,
        nonErrors,
      };
}
