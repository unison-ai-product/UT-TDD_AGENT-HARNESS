import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import type {
  DoctorRunner,
  DoctorRunnerOutput,
  DoctorRunnerRequest,
} from "./isolated-doctor-port.ts";

interface ProcessResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
  signal: NodeJS.Signals | null;
}
export interface IsolatedDoctorProcessRequest {
  command: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}
export type IsolatedDoctorProcess = (request: IsolatedDoctorProcessRequest) => ProcessResult;

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(?:GIT_|NODE_OPTIONS$|NODE_PATH$|UT_TDD_|NPM_CONFIG_)/i.test(key)) continue;
    if (value !== undefined) env[key] = value;
  }
  return env;
}

const realProcess: IsolatedDoctorProcess = ({ command, args, cwd, env }) => {
  const result = spawnSync(command, [...args], {
    cwd,
    env,
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    ...(result.error ? { error: result.error } : {}),
    signal: result.signal,
  };
};

function commandOutput(result: ProcessResult, label: string): string {
  if (result.error || result.signal !== null || result.status !== 0) {
    throw new Error(
      `${label} failed to start or was interrupted: ${result.error ?? result.signal ?? "unknown"}`,
    );
  }
  return result.stdout;
}

export function createIsolatedDoctorRunner(
  runProcess: IsolatedDoctorProcess = realProcess,
): DoctorRunner {
  return async ({ checkoutPath }: DoctorRunnerRequest): Promise<DoctorRunnerOutput> => {
    const root = realpathSync(checkoutPath);
    const env = cleanEnv();
    const gitRootText = commandOutput(
      runProcess({ command: "git", args: ["rev-parse", "--show-toplevel"], cwd: root, env }),
      "git root check",
    ).trim();
    const commonText = commandOutput(
      runProcess({ command: "git", args: ["rev-parse", "--git-common-dir"], cwd: root, env }),
      "git common-dir check",
    ).trim();
    const canonicalRoot = realpathSync(gitRootText);
    const commonDir = realpathSync(resolve(root, commonText));
    if (canonicalRoot !== root || commonDir !== resolve(root, ".git")) {
      throw new Error("checkout is not a canonical isolated Git root");
    }
    const npmArgs = ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"];
    const npmCommand =
      process.platform === "win32"
        ? (env.ComSpec ?? join(env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"))
        : "npm";
    const npmInvocation =
      process.platform === "win32" ? ["/d", "/s", "/c", `npm ${npmArgs.join(" ")}`] : npmArgs;
    const install = runProcess({ command: npmCommand, args: npmInvocation, cwd: root, env });
    if (install.error || install.signal !== null || install.status !== 0) {
      throw new Error(
        `isolated npm ci failed: ${install.error ?? install.signal ?? install.stderr}`,
      );
    }
    const doctor = runProcess({
      command: process.execPath,
      args: [join(root, "src", "cli.ts"), "doctor"],
      cwd: root,
      env,
    });
    if (doctor.error || doctor.signal !== null || doctor.status === null) {
      throw new Error(
        `isolated doctor failed to start: ${doctor.error ?? doctor.signal ?? "unknown"}`,
      );
    }
    const stdoutMessages = doctor.stdout.split(/\r?\n/).filter(Boolean);
    const stderrMessages = doctor.stderr.split(/\r?\n/).filter(Boolean);
    const hasDoctorDiagnostic = [...stdoutMessages, ...stderrMessages].some((message) =>
      /^(?:doctor: )?[a-z][a-z0-9-]* (?:-|—) violation(?::\s*|\s+)\S.+$/.test(message),
    );
    if (doctor.status !== 0 && !hasDoctorDiagnostic) {
      throw new Error(`isolated doctor exited ${doctor.status} without doctor diagnostics`);
    }
    const messages = [...stdoutMessages, ...stderrMessages];
    return { ok: doctor.status === 0, exitCode: doctor.status, messages };
  };
}
