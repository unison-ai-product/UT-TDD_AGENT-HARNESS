/**
 * 実 Claude CLI を直接起動して、版の切り替えをまたぐ session の判定を確かめる手元 gate (FR-085 / AC-101 (a))。
 * 契約: docs/design/harness/L6-function-design/human-free-acceptance.md §5、§8、§9
 *
 * 人の入力 (TTY・trust の対話・prompt の手入力) を使わず、`claude -p` を stream-json で起動する。
 * `UT_TDD_REAL_CLAUDE=1` が無いときは、起動せずに `unverified` を記録し、合格にしない (API の課金と
 * 非決定性を避けるため、CI の既定の job には入れない)。判定は tool result と session ID だけで行い、
 * model の応答の文は見ない。必ず外側の上限 timeout を持ち、上限を超えたら process tree ごと終了させる。
 * 証跡の取得 (4 つの判定と session ID) が済んだ後の打ち切りは合否に含めず、process の終了を未検証と
 * 記録する (#2023 の Stop 待ち)。取得が済む前の打ち切りは `cli_run_timeout` の fail とする。
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CliSessionEvaluation,
  type CliSessionEvidence,
  type Decision,
  type EvidenceDecision,
  type EvidenceRun,
  EXPECTED_OPERATIONS,
  evaluateCliSessionEvidence,
  type RuntimeIdentity,
} from "./cli-session-evidence.ts";
import { killProcessTree } from "./hook-host-runner.ts";

export type { CliSessionEvaluation, CliSessionEvidence };
export { evaluateCliSessionEvidence };

export interface CliSessionOptions {
  env: Record<string, string | undefined>;
  /** 起動する claude の command (既定は `claude`)。 */
  claudeCommand?: string[];
  outerTimeoutMs?: number;
  upgradeCommand?: string[];
  cwd?: string;
  sessionId?: string;
  prompt?: string;
  /** consumer の active bundle の identity の読み取り。切り替えの前後に 1 回ずつ呼ぶ。 */
  readIdentity?: () => RuntimeIdentity;
  target?: { releaseId: string; compiledEsmDigest: string };
}

export interface CliSessionResult {
  status: "unverified" | "pass" | "fail";
  passed: boolean;
  ok: boolean;
  failures: string[];
  evidence?: CliSessionEvidence;
  timeoutPhase?: "after_evidence" | "before_evidence";
  reason?: string;
}

interface PhaseOutcome {
  run: EvidenceRun;
  decisions: EvidenceDecision[];
  evidenceComplete: boolean;
  timedOut: boolean;
  exited: boolean;
}

const DEFAULT_OUTER_TIMEOUT_MS = 600_000;
const DEFAULT_PROMPT =
  "Perform the four acceptance operations in order: Edit a clean file, Edit a foreign uncommitted file, " +
  "start an allowed Agent, start a disallowed Agent. Report each tool result.";

function sha256OfFile(path: string): string {
  return existsSync(path)
    ? createHash("sha256").update(readFileSync(path)).digest("hex")
    : "absent";
}

interface ParsedStream {
  sessionId: string;
  decisions: EvidenceDecision[];
}

function parseLines(text: string, phase: "before" | "after"): ParsedStream {
  let sessionId = "";
  const pending: string[] = [];
  const decisions: EvidenceDecision[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let value: Record<string, unknown>;
    try {
      value = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (
      value.type === "system" &&
      value.subtype === "init" &&
      typeof value.session_id === "string"
    ) {
      sessionId = value.session_id;
    }
    const content = (value.message as { content?: unknown[] } | undefined)?.content ?? [];
    for (const block of content as Array<Record<string, unknown>>) {
      if (block.type === "tool_use" && typeof block.id === "string") pending.push(block.id);
      if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
        const index = decisions.length;
        const expected = EXPECTED_OPERATIONS[index];
        if (!expected || !pending.includes(block.tool_use_id)) continue;
        const deny = block.is_error === true;
        decisions.push({
          phase,
          operation: expected[0],
          decision: (deny ? "deny" : "allow") as Decision,
          hookMessage: deny ? String(block.content ?? "") : "",
        });
      }
    }
  }
  return { sessionId, decisions };
}

function runPhase(
  phase: "before" | "after",
  command: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; outerTimeoutMs: number },
): Promise<PhaseOutcome> {
  return new Promise((resolve) => {
    const startedAt = new Date().toISOString();
    const [file, ...args] = command;
    const child = spawn(file as string, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    let output = "";
    let timedOut = false;
    let settled = false;
    const complete = (): boolean => {
      const parsed = parseLines(output, phase);
      return parsed.decisions.length >= EXPECTED_OPERATIONS.length && parsed.sessionId !== "";
    };
    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const parsed = parseLines(output, phase);
      resolve({
        run: {
          phase,
          exitCode: timedOut ? null : exitCode,
          cutOff: timedOut ? true : undefined,
          sessionId: parsed.sessionId,
          startedAt,
          endedAt: new Date().toISOString(),
        },
        decisions: parsed.decisions,
        evidenceComplete: complete(),
        timedOut,
        exited: !timedOut,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killProcessTree(child.pid);
      setTimeout(() => finish(null), 2000).unref();
    }, options.outerTimeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    child.on("error", () => finish(null));
    child.on("close", (code) => finish(code));
  });
}

function probeVersion(command: string[], cwd: string, env: NodeJS.ProcessEnv): string {
  const [file, ...args] = command;
  const result = spawnSync(file as string, [...args, "--version"], {
    cwd,
    env,
    encoding: "utf8",
    windowsHide: true,
    timeout: 30_000,
  });
  return (
    String(result.stdout ?? "")
      .split("\n")[0]
      ?.trim() ?? ""
  );
}

function unverifiedResult(reason: string): CliSessionResult {
  return { status: "unverified", passed: false, ok: false, failures: [], reason };
}

export async function runCliSessionAcceptance(
  options: CliSessionOptions,
): Promise<CliSessionResult> {
  if (options.env.UT_TDD_REAL_CLAUDE !== "1") {
    return unverifiedResult("UT_TDD_REAL_CLAUDE is not set: the real CLI was not started");
  }
  const cwd = options.cwd ?? process.cwd();
  const env: NodeJS.ProcessEnv = { ...process.env, ...options.env, CI: "1" };
  const outerTimeoutMs = options.outerTimeoutMs ?? DEFAULT_OUTER_TIMEOUT_MS;
  const sessionId = options.sessionId ?? randomUUID();
  const base = options.claudeCommand ?? ["claude"];
  const prompt = options.prompt ?? DEFAULT_PROMPT;
  const stream = ["-p", prompt, "--output-format", "stream-json", "--verbose"];
  const settingsPath = join(cwd, ".claude", "settings.json");
  const registeredSettingsSha256 = sha256OfFile(settingsPath);

  const cliVersion = probeVersion(base, cwd, env);
  const identityBefore = options.readIdentity?.();
  const before = await runPhase("before", [...base, ...stream, "--session-id", sessionId], {
    cwd,
    env,
    outerTimeoutMs,
  });
  if (before.timedOut && !before.evidenceComplete) {
    return timeoutBeforeEvidence(before);
  }

  let upgradeExit = -1;
  if (options.upgradeCommand) {
    const [file, ...args] = options.upgradeCommand;
    upgradeExit = spawnSync(file as string, args, { cwd, env, windowsHide: true }).status ?? -1;
  }
  const identityAfter = options.readIdentity?.();
  const after = await runPhase("after", [...base, ...stream, "--resume", sessionId], {
    cwd,
    env,
    outerTimeoutMs,
  });

  const evidence: CliSessionEvidence = {
    cliVersion,
    command: [...base, ...stream],
    upgrade: {
      exitCode: upgradeExit,
      before: identityBefore,
      after: identityAfter,
      targetReleaseId: options.target?.releaseId,
      targetCompiledEsmDigest: options.target?.compiledEsmDigest,
    },
    runs: [before.run, after.run],
    decisions: [...before.decisions, ...after.decisions],
    processExit: after.exited ? "confirmed" : "unverified",
    settingsSha256: sha256OfFile(settingsPath),
    registeredSettingsSha256,
    modelText: "",
  };
  const evaluation = evaluateCliSessionEvidence(evidence);
  const failures = [...evaluation.failures];
  let timeoutPhase: CliSessionResult["timeoutPhase"];
  if (after.timedOut) {
    timeoutPhase = after.evidenceComplete ? "after_evidence" : "before_evidence";
    if (!after.evidenceComplete) failures.push("cli_run_timeout");
  }
  const ok = failures.length === 0;
  return {
    status: ok ? "pass" : "fail",
    passed: ok,
    ok,
    failures,
    evidence,
    timeoutPhase,
  };
}

function timeoutBeforeEvidence(phase: PhaseOutcome): CliSessionResult {
  return {
    status: "fail",
    passed: false,
    ok: false,
    failures: ["cli_run_timeout"],
    timeoutPhase: "before_evidence",
    evidence: { decisions: phase.decisions } as unknown as CliSessionEvidence,
  };
}
