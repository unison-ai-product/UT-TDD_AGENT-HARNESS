import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDoctorResult } from "../src/doctor/result.ts";
import { checkHMoveDoctorNaming } from "../src/restructure/hmove-doctor-check-runner.ts";
import type {
  DoctorCheckLines,
  IsolatedDoctorPort,
} from "../src/restructure/isolated-doctor-port.ts";
import { createIsolatedDoctorPort } from "../src/restructure/isolated-doctor-port.ts";
import {
  createIsolatedDoctorRunner,
  type IsolatedDoctorProcess,
} from "../src/restructure/isolated-doctor-runner.ts";

const file = {
  path: "docs/test-design/harness/L9-old/L10-system-test-design.md",
  content: "---\nexecuted_at_layer: L9\n---\n",
};
const move = {
  from: "docs/test-design/harness/L9-old",
  to: "dev/docs/test-design/harness/L10-system",
  kind: "dir" as const,
};
const hMoveInputFor = (t0Commit: string, hMoveCommit: string) => ({
  t0Commit,
  codemodCommit: "d".repeat(40),
  moveTablePath: "docs/move-table.json",
  moveTableDigest: `sha256:${"0".repeat(64)}`,
  hMoveCommit,
  hMoveTreeDigest: "b".repeat(40),
  contractPath: "dev/docs/process/vmodel-contract.yaml",
});
const hMoveInput = hMoveInputFor("a".repeat(40), "c".repeat(40));
const layers = { target: new Set(["L10"]), targetCoverage: new Set(["L10"]) };
const formatDoctor = (checkMessages: string[]) =>
  buildDoctorResult({
    leadingMessages: ["doctor: mode=fixture", "doctor: handover — OK"],
    checks: [
      {
        ok: checkMessages.every((message) => message.includes(" - OK")),
        messages: checkMessages,
      },
    ],
  }).messages;
const baselineOk = formatDoctor(["test-design-naming - OK (checked=1, 右腕層命名標準 準拠)"]);
const namingAndUncovered = formatDoctor([
  "test-design-naming - violation: L10-system-test-design.md: layer mismatch; tdn.layer_uncovered:L10",
]);

function fakePort(
  base: readonly string[],
  head: readonly string[],
  headExitCode?: number,
): IsolatedDoctorPort {
  let call = 0;
  return {
    async run({ commit }) {
      const messages = commit === "a".repeat(40) ? base : head;
      call += 1;
      const exitCode =
        commit === "a".repeat(40)
          ? 0
          : (headExitCode ?? (messages.some((m) => m.includes(" - violation:")) ? 1 : 0));
      return {
        ok: true,
        run: {
          checkout: { path: `C:/tmp/checkout-${call}`, commit, treeOid: "b".repeat(40) },
          ok: exitCode === 0,
          exitCode,
          rawMessages: messages,
        },
      };
    },
  };
}

describe("H_move doctor check runner wiring", () => {
  it("derives D independently and compares base/head adapted doctor output", async () => {
    const result = await checkHMoveDoctorNaming({
      port: fakePort(baselineOk, namingAndUncovered),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      hMoveInput,
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(result.ok).toBe(true);
  });

  it("rejects extra findings and unparseable output instead of trusting caller assertions", async () => {
    const extra = await checkHMoveDoctorNaming({
      port: fakePort(baselineOk, [...namingAndUncovered, "pair-freeze - violation: missing ref"]),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      hMoveInput,
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(extra.ok).toBe(false);
    const malformed = await checkHMoveDoctorNaming({
      port: fakePort(baselineOk, ["unstructured output"]),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      hMoveInput,
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(malformed).toMatchObject({ ok: false, code: "unparseable_doctor_output" });
    for (const [lines, code] of [
      [[], "empty_doctor_output"],
      [["test-design-naming - OKoops"], "unparseable_doctor_output"],
      [["test-design-naming - violation: "], "unparseable_doctor_output"],
    ] as const) {
      const invalid = await checkHMoveDoctorNaming({
        port: fakePort(baselineOk, lines),
        repoRoot: "C:/repo",
        baseCommit: "a".repeat(40),
        headCommit: "c".repeat(40),
        phase: "H_move",
        hMoveInput,
        t0Files: [file],
        moves: [move],
        layers,
      });
      expect(invalid).toMatchObject({ ok: false, code });
    }
    const okOnlyExitOne = await checkHMoveDoctorNaming({
      port: fakePort(baselineOk, ["test-design-naming - OK (checked=1)"], 1),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      hMoveInput,
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(okOnlyExitOne).toMatchObject({ ok: false, code: "unparseable_doctor_output" });
    const headerOnlyFailure = await checkHMoveDoctorNaming({
      port: fakePort(baselineOk, formatDoctor([]), 1),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      hMoveInput,
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(headerOnlyFailure).toMatchObject({ ok: false, code: "unparseable_doctor_output" });
    const nonNaming = await checkHMoveDoctorNaming({
      port: fakePort(
        baselineOk,
        formatDoctor([
          "coding-rules — violation 1 (src/feedback/baseline-preview.ts:149:max-source-params)",
        ]),
      ),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      hMoveInput,
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(nonNaming.ok).toBe(false);
    if (!nonNaming.ok) {
      expect(nonNaming.newFindings).toContainEqual({
        kind: "other",
        code: "coding-rules: 1 (src/feedback/baseline-preview.ts:149:max-source-params)",
      });
    }
  });

  it("passes formatter output through runner, port, adapter and D comparison", async () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "hmove-doctor-wire-"));
    execFileSync("git", ["init", "-q"], { cwd: repoRoot });
    writeFileSync(join(repoRoot, "fixture.txt"), "base\n");
    execFileSync("git", ["add", "fixture.txt"], { cwd: repoRoot });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "commit",
        "-qm",
        "base",
      ],
      { cwd: repoRoot },
    );
    const baseCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
    }).trim();
    writeFileSync(join(repoRoot, "fixture.txt"), "head\n");
    execFileSync(
      "git",
      [
        "-c",
        "user.name=fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "commit",
        "-qam",
        "head",
      ],
      { cwd: repoRoot },
    );
    const headCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
    }).trim();
    let doctorInvocation = 0;
    const entries: string[] = [];
    const fakeProcess: IsolatedDoctorProcess = ({ command, args, cwd }) => {
      if (command === "git" && args[0] === "rev-parse") {
        return {
          status: 0,
          stdout: args[1] === "--show-toplevel" ? `${cwd}\n` : ".git\n",
          stderr: "",
          signal: null,
        };
      }
      if (command === "npm" || args.some((arg) => arg.includes("npm ci"))) {
        return { status: 0, stdout: "", stderr: "", signal: null };
      }
      doctorInvocation += 1;
      entries.push(basename(args[0]));
      const checkMessages =
        doctorInvocation === 1
          ? ["test-design-naming - OK (checked=1, 右腕層命名標準 準拠)"]
          : [
              "test-design-naming - violation: L10-system-test-design.md: layer mismatch; tdn.layer_uncovered:L10",
            ];
      const stdout = JSON.stringify({
        messages: formatDoctor(checkMessages),
        timings: [{ id: "test-design-naming", ok: doctorInvocation === 1, message_count: 1 }],
      });
      return { status: doctorInvocation === 1 ? 0 : 1, stdout, stderr: "", signal: null };
    };
    try {
      const port = createIsolatedDoctorPort({ runner: createIsolatedDoctorRunner(fakeProcess) });
      const result = await checkHMoveDoctorNaming({
        port,
        repoRoot,
        baseCommit,
        headCommit,
        phase: "H_move",
        hMoveInput: hMoveInputFor(baseCommit, headCommit),
        t0Files: [file],
        moves: [move],
        layers,
      });
      expect(result.ok).toBe(true);
      expect(entries).toEqual(["cli.ts", "hmove-doctor-command.ts"]);
      expect(doctorInvocation).toBe(2);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  }, 120_000);

  const common = {
    repoRoot: "C:/repo",
    baseCommit: "a".repeat(40),
    headCommit: "c".repeat(40),
    t0Files: [file],
    moves: [move],
    layers,
  };

  // D の行に、head だけにある 1 check 分の行を足して検査 4 を通す。
  async function withHeadCheck(lines: string[], ok: boolean, checks?: DoctorCheckLines[]) {
    const start = namingAndUncovered.length;
    const messages = [...namingAndUncovered, ...lines.map((line) => `doctor: ${line}`)];
    const port = fakePort(baselineOk, messages, 1);
    return await checkHMoveDoctorNaming({
      ...common,
      phase: "H_move",
      hMoveInput,
      port: {
        async run(request) {
          const result = await port.run(request);
          if (!result.ok || request.commit === common.baseCommit) return result;
          const own = checks ?? [{ id: "x", ok, start, end: messages.length }];
          return { ok: true, run: { ...result.run, checks: own } };
        },
      },
    });
  }
  const placement = [
    "file-placement - warning: misplaced:dev/docs/a.md",
    "file-placement - misplaced=1",
  ];

  it.each([
    ["warning with its count line", placement],
    ["advisory", ["git-hooks-path - advisory: core.hooksPath=(未設定)"]],
  ])("records but does not count a passing check that reports %s", async (_label, lines) => {
    expect(await withHeadCheck(lines, true)).toMatchObject({
      ok: true,
      nonErrors: { base: [], head: lines.map((line) => `doctor: ${line}`) },
    });
  });

  it.each([
    ["the check itself failed", placement, false, undefined],
    ["a violation is mixed in", [...placement, "file-placement - violation: x"], true, undefined],
    ["a passing check has no known marker", ["file-placement - misplaced=1"], true, undefined],
    ["an error is mixed in", [...placement, "file-placement - error: x"], true, undefined],
    ["the word is not the marker of the line", ["a - result: warning: x"], true, undefined],
    ["the output has no per-check result", placement, true, []],
  ])("still counts the lines when %s", async (_label, lines, ok, checks) => {
    expect(await withHeadCheck(lines, ok, checks)).toMatchObject({
      ok: false,
      code: "non_naming_finding",
      nonErrors: { base: [], head: [] },
    });
  });

  it.each([
    ["only an OK line", ["file-placement - OK (checked=1)"]],
    ["no line", []],
  ])("rejects a failed check with %s next to the expected D", async (_label, lines) => {
    // 同じ行でも check が ok:true なら通るので、拒否の理由は check の失敗だけになる。
    expect(await withHeadCheck(lines, true)).toMatchObject({ ok: true });
    expect(await withHeadCheck(lines, false)).toEqual({
      ok: false,
      code: "unparseable_doctor_output",
      detail: "failed doctor check contains no findings: x",
    });
  });

  // 両側に同じ OK 行と note 行を出し、check の ok だけを変える。
  async function withSameLines(baseOk: boolean, headLines: readonly string[] = []) {
    const own = ["doctor: x — OK (n=1)", "doctor: x — note: unverified"];
    const base = [...baselineOk, ...own];
    const head = [...namingAndUncovered, ...own, ...headLines];
    const port = fakePort(base, head, 1);
    return await checkHMoveDoctorNaming({
      ...common,
      phase: "H_move",
      hMoveInput,
      port: {
        async run(request) {
          const result = await port.run(request);
          if (!result.ok) return result;
          const isBase = request.commit === common.baseCommit;
          const start = (isBase ? baselineOk : namingAndUncovered).length;
          const end = (isBase ? base : head).length;
          const checks = [{ id: "x", ok: isBase && baseOk, start, end }];
          return { ok: true, run: { ...result.run, checks } };
        },
      },
    });
  }

  it("rejects a newly failed check whose lines are all the same as in T0", async () => {
    expect(await withSameLines(true)).toEqual({
      ok: false,
      code: "unparseable_doctor_output",
      detail: "newly failed doctor check adds no findings: x",
    });
    // T0 から失敗している check の同じ行は、これまでどおり相殺する。
    expect(await withSameLines(false)).toMatchObject({ ok: true });
    // 新しい診断があれば、相殺されずに比較で落ちる。
    expect(await withSameLines(true, ["doctor: x — note: new"])).toMatchObject({
      ok: false,
      code: "non_naming_finding",
    });
  });

  it.each([
    ["H_move", undefined, "h_move_input_missing"],
    ["H_move", hMoveInputFor("e".repeat(40), "c".repeat(40)), "h_move_input_commit_mismatch"],
    ["H_move", hMoveInputFor("a".repeat(40), "e".repeat(40)), "h_move_input_commit_mismatch"],
    ["H_partial", hMoveInput, "h_move_input_not_allowed"],
    ["H_final", hMoveInput, "h_move_input_not_allowed"],
  ] as const)("rejects a wrong hMoveInput in %s before running doctor (%#)", async (phase, given, code) => {
    let runs = 0;
    const result = await checkHMoveDoctorNaming({
      ...common,
      phase,
      hMoveInput: given,
      port: {
        async run() {
          runs += 1;
          return { ok: false, code: "runner_failed" };
        },
      },
    });
    expect(result).toEqual({ ok: false, code });
    expect(runs).toBe(0);
  });

  it("passes hMoveInput only to the H_move doctor", async () => {
    const seen: unknown[] = [];
    const port = fakePort(baselineOk, namingAndUncovered);
    await checkHMoveDoctorNaming({
      ...common,
      phase: "H_move",
      hMoveInput,
      port: {
        run(request) {
          seen.push(request.hMoveInput);
          return port.run(request);
        },
      },
    });
    expect(seen).toEqual([undefined, hMoveInput]);
  });
});
