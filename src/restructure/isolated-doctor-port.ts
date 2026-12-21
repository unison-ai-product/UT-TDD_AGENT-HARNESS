import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";

/**
 * U-RCODEMOD-045 (CANDIDATE): 検査 4 の doctor を、実 repo ではなく隔離した一時 checkout で実行する port。
 * 結果は「生の doctor の行 + checkout の同一性」だけを持つ。HMoveFinding への正規化
 * (basename → full path など) は呼び出し側の adapter が行う。
 */
export interface IsolatedDoctorRunInput {
  repoRoot: string;
  /** 40 桁の exact head。 */
  commit: string;
}

/** runner が受け取る入力。checkoutPath は repoRoot と別の一時 clone。 */
export interface DoctorRunnerRequest {
  checkoutPath: string;
}
export interface DoctorRunnerOutput {
  ok: boolean;
  exitCode: number;
  /** doctor が出した生の行 (`doctor: ...`)。 */
  messages: readonly string[];
}
export type DoctorRunner = (request: DoctorRunnerRequest) => Promise<DoctorRunnerOutput>;

export interface IsolatedDoctorRun {
  /** 検査した checkout の同一性。 */
  checkout: { path: string; commit: string; treeOid: string };
  ok: boolean;
  exitCode: number;
  rawMessages: readonly string[];
}

export type IsolatedDoctorRejectionCode =
  | "invalid_commit"
  | "repo_unreadable"
  | "checkout_not_isolated"
  | "clone_failed"
  | "checkout_failed"
  | "head_mismatch"
  | "runner_failed"
  | "invalid_runner_output";

export type IsolatedDoctorResult =
  | { ok: true; run: IsolatedDoctorRun }
  | { ok: false; code: IsolatedDoctorRejectionCode; detail?: string };

export interface IsolatedDoctorPort {
  run(input: IsolatedDoctorRunInput): Promise<IsolatedDoctorResult>;
}

export interface IsolatedDoctorPortOptions {
  runner: DoctorRunner;
  /** 一時 checkout の親 dir。既定は OS の temp。 */
  tmpRoot?: string;
}

const OID = /^[0-9a-f]{40}$/;

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function within(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function overlaps(a: string, b: string): boolean {
  return within(a, b) || within(b, a);
}

function validOutput(out: DoctorRunnerOutput): boolean {
  return (
    typeof out?.ok === "boolean" &&
    Number.isInteger(out.exitCode) &&
    Array.isArray(out.messages) &&
    out.messages.every((m) => typeof m === "string")
  );
}

export function createIsolatedDoctorPort(options: IsolatedDoctorPortOptions): IsolatedDoctorPort {
  return {
    async run(input) {
      if (!OID.test(input.commit)) return { ok: false, code: "invalid_commit" };
      let repoReal: string;
      try {
        repoReal = realpathSync(input.repoRoot);
        git(repoReal, "cat-file", "-e", `${input.commit}^{commit}`);
      } catch (error) {
        return { ok: false, code: "repo_unreadable", detail: String(error) };
      }
      let parent: string;
      try {
        parent = mkdtempSync(join(options.tmpRoot ?? tmpdir(), "ut-tdd-hmove-"));
      } catch (error) {
        return { ok: false, code: "clone_failed", detail: String(error) };
      }
      const checkoutPath = join(parent, "checkout");
      try {
        if (overlaps(repoReal, realpathSync(parent))) {
          return { ok: false, code: "checkout_not_isolated" };
        }
        try {
          git(parent, "clone", "--shared", "--no-checkout", "--quiet", repoReal, checkoutPath);
        } catch (error) {
          return { ok: false, code: "clone_failed", detail: String(error) };
        }
        try {
          git(checkoutPath, "checkout", "--quiet", "--detach", input.commit);
        } catch (error) {
          return { ok: false, code: "checkout_failed", detail: String(error) };
        }
        const head = git(checkoutPath, "rev-parse", "HEAD");
        if (head !== input.commit) return { ok: false, code: "head_mismatch", detail: head };
        const treeOid = git(checkoutPath, "rev-parse", "HEAD^{tree}");
        let out: DoctorRunnerOutput;
        try {
          out = await options.runner({ checkoutPath });
        } catch (error) {
          return { ok: false, code: "runner_failed", detail: String(error) };
        }
        if (!validOutput(out)) return { ok: false, code: "invalid_runner_output" };
        return {
          ok: true,
          run: {
            checkout: { path: checkoutPath, commit: head, treeOid },
            ok: out.ok,
            exitCode: out.exitCode,
            rawMessages: [...out.messages],
          },
        };
      } finally {
        rmSync(parent, { recursive: true, force: true });
      }
    },
  };
}
