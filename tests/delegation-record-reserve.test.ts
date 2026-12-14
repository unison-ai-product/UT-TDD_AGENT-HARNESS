import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeAdapterPlanForCli } from "../src/cli/delegation.ts";
import { beginRuntimeRecord } from "../src/cli/delegation-support.ts";
import { buildAdapterPlan } from "../src/runtime/adapter.ts";
import { reapDelegationRecords } from "../src/team/delegation-reap.ts";
import {
  DELEGATION_ABANDONED_SCHEMA,
  DELEGATION_REAPED_SCHEMA,
  DELEGATION_RECORD_SCHEMA,
  DELEGATION_RESERVATION_SCHEMA,
  delegationRecordDir,
  deriveAuthorModel,
} from "../src/team/delegation-record.ts";
import { MODEL_IDS } from "../src/team/model-policy.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: docs/design/harness/L6-function-design/author-model-delegation-record.md §3.1 / §4.4 (Issue #2522)
// oracle: docs/test-design/harness/L7-author-model-delegation-record-test-design.md (CANDIDATE-U-AMREC-011〜013)

const H1 = "1".repeat(40);
const roots: string[] = [];

function newRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "ut-amrec-"));
  roots.push(root);
  return root;
}

function recordJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: DELEGATION_RECORD_SCHEMA,
    recordId: "codex-x",
    provider: "codex",
    role: "se",
    model: "gpt-6.1-sol",
    reviewLane: false,
    headAtStart: H1,
    headAtEnd: H1,
    startedAt: "2026-12-14T00:00:00.000Z",
    completedAt: "2026-12-14T00:00:05.000Z",
    exitCode: 0,
    ...overrides,
  };
}

function putReservation(
  root: string,
  recordId: string,
  overrides: Record<string, unknown> = {},
): void {
  const directory = delegationRecordDir(root);
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, `${recordId}.reserved`),
    JSON.stringify({
      schemaVersion: DELEGATION_RESERVATION_SCHEMA,
      recordId,
      provider: "codex",
      reviewLane: false,
      model: MODEL_IDS.codex.frontier,
      headAtStart: H1,
      startedAt: "2026-12-14T00:00:00.000Z",
      deadlineAt: "2099-01-01T00:00:00.000Z",
      ownerPid: process.pid,
      ownerHost: hostname(),
      ...overrides,
    }),
    "utf8",
  );
}

function putMarkerJson(root: string, name: string, body: unknown): void {
  const directory = delegationRecordDir(root);
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, name),
    typeof body === "string" ? body : JSON.stringify(body),
    "utf8",
  );
}

/** 実 commit を 3 つ持つ git repo (祖先判定用)。 */
function gitRepo(): { readonly root: string; readonly commits: readonly string[] } {
  const root = newRoot();
  const run = (args: string[]): string =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  run(["init", "-q"]);
  run(["config", "user.email", "amrec@example.invalid"]);
  run(["config", "user.name", "amrec"]);
  run(["config", "commit.gpgsign", "false"]);
  const commits: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    writeFileSync(join(root, `f${i}.txt`), String(i), "utf8");
    run(["add", "."]);
    run(["commit", "-q", "-m", `c${i}`]);
    commits.push(run(["rev-parse", "HEAD"]));
  }
  return { root, commits };
}

function putRecord(root: string, name: string, body: unknown): void {
  const directory = delegationRecordDir(root);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `${name}.json`), JSON.stringify(body), "utf8");
}

afterEach(() => {
  for (const root of roots.splice(0)) removeTestTree(root);
  vi.restoreAllMocks();
});

describe("delegation record reserve and commit (#2522)", () => {
  it("CANDIDATE-U-AMREC-011: 起動前の確保に失敗したら起動せず、reason delegation_record_reserve_failed で止まる", () => {
    const root = newRoot();
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      // records dir の位置に file を置き、records dir を作れなくする。
      mkdirSync(join(root, ".ut-tdd", "delegation"), { recursive: true });
      writeFileSync(delegationRecordDir(root), "blocker", "utf8");
      const spawnSync = vi.fn(() => ({ status: 0, signal: null }));
      const plan = buildAdapterPlan(
        { provider: "codex", role: "se", task: "probe", model: "gpt-6.1-sol", execute: true },
        "codex-only",
      );
      const result = executeAdapterPlanForCli(
        plan,
        {
          sessionPrefix: "amrec-011",
          toolName: "codex",
          runtime: beginRuntimeRecord({
            provider: "codex",
            role: "se",
            routing: { model: "gpt-6.1-sol" },
            deps: { gitHead: () => H1 },
          }),
        },
        {
          gitHead: () => H1,
          runSessionStartSideEffects: () => {},
          writeHandoverWarnings: () => {},
          spawnSync,
        },
      );
      expect(spawnSync).not.toHaveBeenCalled();
      expect(result.exit_code).toBe(1);
      expect(stderr).toHaveBeenCalledWith("delegation_record_reserve_failed\n");
      expect(existsSync(delegationRecordDir(root))).toBe(true);
      expect(
        readdirSync(join(root, ".ut-tdd", "delegation")).filter((n) => n.endsWith(".json")),
      ).toHaveLength(0);
    } finally {
      stderr.mockRestore();
      cwd.mockRestore();
    }
  });

  it("CANDIDATE-U-AMREC-012: 起動後の確定に失敗したら .json は残さず、.reserved を残して delegation_record_commit_failed で止まる", () => {
    const root = newRoot();
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const directory = delegationRecordDir(root);
    const moved = `${directory}-moved`;
    try {
      const plan = buildAdapterPlan(
        { provider: "codex", role: "se", task: "probe", model: "gpt-6.1-sol", execute: true },
        "codex-only",
      );
      const spawnSync = vi.fn(() => {
        // 子プロセスの実行中に records dir を file に差し替え、終了時の .json 作成を失敗させる。
        renameSync(directory, moved);
        writeFileSync(directory, "blocker", "utf8");
        return { status: 0, signal: null };
      });
      const result = executeAdapterPlanForCli(
        plan,
        {
          sessionPrefix: "amrec-012",
          toolName: "codex",
          runtime: beginRuntimeRecord({
            provider: "codex",
            role: "se",
            routing: { model: "gpt-6.1-sol" },
            deps: { gitHead: () => H1 },
          }),
        },
        {
          gitHead: () => H1,
          runSessionStartSideEffects: () => {},
          writeHandoverWarnings: () => {},
          spawnSync,
        },
      );
      expect(spawnSync).toHaveBeenCalledTimes(1);
      expect(result.exit_code).toBe(1);
      expect(stderr).toHaveBeenCalledWith("delegation_record_commit_failed\n");
      // 後始末: records dir を元に戻し、.reserved と .json の状態を確かめる。
      rmSync(directory);
      renameSync(moved, directory);
      const names = readdirSync(directory);
      expect(names.filter((n) => n.endsWith(".json"))).toHaveLength(0);
      expect(names.filter((n) => n.endsWith(".reserved"))).toHaveLength(1);
      // 予約は model を持つ候補になる (§3.2 手順 3)。他に record が無ければ予約の model を導出する。
      expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
        ok: true,
        model: MODEL_IDS.codex.frontier,
      });
    } finally {
      stderr.mockRestore();
      cwd.mockRestore();
    }
  });
});

describe("author model derivation provider filter (#2522)", () => {
  it("CANDIDATE-U-AMREC-013: 別 provider の record は候補から外れ、同じ head でも family 検査に進まない", () => {
    const root = newRoot();
    putRecord(
      root,
      "claude-a",
      recordJson({ recordId: "claude-a", provider: "claude", model: "claude-opus-5-5" }),
    );
    expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: false,
      reason: "review_author_model_record_missing",
    });
    putRecord(root, "codex-b", recordJson({ recordId: "codex-b", model: "gpt-6.1-sol" }));
    expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: true,
      model: "gpt-6.1-sol",
    });
  });
});

describe("unresolved reservations, markers and reap (#2522)", () => {
  const frontier = MODEL_IDS.codex.frontier;
  const worker = MODEL_IDS.codex.worker;
  const derive = (root: string, head: string, family: "codex" | "claude" = "codex") =>
    deriveAuthorModel({ repoRoot: root, authorFamily: family, exactHead: head });
  const AMBIGUOUS = { ok: false, reason: "review_author_model_record_ambiguous" };
  const MISSING = { ok: false, reason: "review_author_model_record_missing" };
  const INVALID = { ok: false, reason: "review_author_model_record_invalid" };

  it("CANDIDATE-U-AMREC-014: 予約が既存 record と別 model なら ambiguous。同じ model なら導出する", () => {
    const { root, commits } = gitRepo();
    const [c1] = commits as [string, string, string];
    putRecord(
      root,
      "codex-m1",
      recordJson({ recordId: "codex-m1", model: frontier, headAtStart: c1, headAtEnd: c1 }),
    );
    putReservation(root, "codex-r2", { model: worker, headAtStart: c1 });
    expect(derive(root, c1)).toEqual(AMBIGUOUS);
    const same = gitRepo();
    putRecord(
      same.root,
      "codex-m1",
      recordJson({
        recordId: "codex-m1",
        model: frontier,
        headAtStart: same.commits[0],
        headAtEnd: same.commits[0],
      }),
    );
    putReservation(same.root, "codex-r2", { model: frontier, headAtStart: same.commits[0] });
    expect(derive(same.root, same.commits[0] as string)).toEqual({ ok: true, model: frontier });
  });

  it("CANDIDATE-U-AMREC-015: 別 run の確定は未解決の予約を消さない。予約が確定すると ambiguous のまま", () => {
    const { root, commits } = gitRepo();
    const [c1] = commits as [string, string, string];
    putRecord(
      root,
      "codex-m1",
      recordJson({ recordId: "codex-m1", model: frontier, headAtStart: c1, headAtEnd: c1 }),
    );
    putReservation(root, "codex-r2", { model: worker, headAtStart: c1 });
    putRecord(
      root,
      "codex-m3",
      recordJson({ recordId: "codex-m3", model: frontier, headAtStart: c1, headAtEnd: c1 }),
    );
    expect(derive(root, c1)).toEqual(AMBIGUOUS);
    putRecord(
      root,
      "codex-r2",
      recordJson({ recordId: "codex-r2", model: worker, headAtStart: c1, headAtEnd: c1 }),
    );
    expect(derive(root, c1)).toEqual(AMBIGUOUS);
  });

  it("CANDIDATE-U-AMREC-016: .json があれば予約は解決済み。.abandoned だけなら予約は候補に入らず missing", () => {
    const { root, commits } = gitRepo();
    const [c1] = commits as [string, string, string];
    putReservation(root, "codex-r3", { model: frontier, headAtStart: c1 });
    putRecord(
      root,
      "codex-r3",
      recordJson({ recordId: "codex-r3", model: frontier, headAtStart: c1, headAtEnd: c1 }),
    );
    expect(derive(root, c1)).toEqual({ ok: true, model: frontier });
    const other = gitRepo();
    putReservation(other.root, "codex-r4", { model: worker, headAtStart: other.commits[0] });
    putMarkerJson(other.root, "codex-r4.abandoned", {
      schemaVersion: DELEGATION_ABANDONED_SCHEMA,
      recordId: "codex-r4",
      abandonedAt: "2026-12-14T00:00:01.000Z",
    });
    expect(derive(other.root, other.commits[0] as string)).toEqual(MISSING);
  });

  it("CANDIDATE-U-AMREC-017: 照合範囲は provider・reviewLane・祖先関係。開始 HEAD だけで捨てない", () => {
    const cases: Array<[string, Record<string, unknown>, unknown]> = [
      [
        "claude-provider",
        { provider: "claude", model: MODEL_IDS.claude.opus },
        { ok: true, model: frontier },
      ],
      ["reviewer", { reviewLane: true, model: worker }, { ok: true, model: frontier }],
      ["ancestor-start", { model: worker, headAtStart: "" }, AMBIGUOUS],
      ["null-start", { model: worker, headAtStart: null }, AMBIGUOUS],
      ["descendant-start", { model: worker, headAtStart: "" }, { ok: true, model: frontier }],
    ];
    for (const [id, overrides, expected] of cases) {
      const { root, commits } = gitRepo();
      const [c1, c2, c3] = commits as [string, string, string];
      putRecord(
        root,
        "codex-m1",
        recordJson({ recordId: "codex-m1", model: frontier, headAtStart: c2, headAtEnd: c2 }),
      );
      const resolved = { ...overrides };
      if (resolved.headAtStart === "") resolved.headAtStart = id === "ancestor-start" ? c1 : c3;
      putReservation(root, id, resolved);
      expect(derive(root, c2), id).toEqual(expected);
    }
    const broken = gitRepo();
    putMarkerJson(broken.root, "codex-x.reserved", "{not json");
    expect(derive(broken.root, broken.commits[0] as string)).toEqual(INVALID);
  });

  it("CANDIDATE-U-AMREC-018: 委譲中に HEAD が動き確定が失敗した予約 (旧 head 起点) は、新 head の別 model record と ambiguous", () => {
    const { root, commits } = gitRepo();
    const [c1, c2] = commits as [string, string, string];
    putReservation(root, "codex-r5", { model: worker, headAtStart: c1 });
    putRecord(
      root,
      "codex-m1",
      recordJson({ recordId: "codex-m1", model: frontier, headAtStart: c2, headAtEnd: c2 }),
    );
    expect(derive(root, c2)).toEqual(AMBIGUOUS);
  });

  it("CANDIDATE-U-AMREC-019: 親の crash で残った予約は候補のまま。.tmp は読まない", () => {
    const { root, commits } = gitRepo();
    const [c1, c2] = commits as [string, string, string];
    putReservation(root, "codex-r6", {
      model: worker,
      headAtStart: c2,
      ownerHost: "other-host",
      ownerPid: 1,
    });
    putRecord(
      root,
      "codex-m1",
      recordJson({ recordId: "codex-m1", model: frontier, headAtStart: c2, headAtEnd: c2 }),
    );
    expect(derive(root, c2)).toEqual(AMBIGUOUS);
    const tmpOnly = gitRepo();
    putReservation(tmpOnly.root, "codex-r7", { model: frontier, headAtStart: tmpOnly.commits[0] });
    putMarkerJson(tmpOnly.root, "codex-r7.json.tmp", "{garbage");
    expect(derive(tmpOnly.root, tmpOnly.commits[0] as string)).toEqual({
      ok: true,
      model: frontier,
    });
    expect(c1).toBeTruthy();
  });

  it("CANDIDATE-U-AMREC-020: 期限後かつ owner が無い予約だけ回収され、回収後の子孫 head では範囲外になる。導出は書かない", () => {
    const { root, commits } = gitRepo();
    const [c1, c2, c3] = commits as [string, string, string];
    const past = "2020-01-01T00:00:00.000Z";
    putReservation(root, "codex-r8", {
      model: worker,
      headAtStart: c1,
      deadlineAt: past,
      ownerHost: "other-host",
      ownerPid: 1,
    });
    putRecord(
      root,
      "codex-m1",
      recordJson({ recordId: "codex-m1", model: frontier, headAtStart: c3, headAtEnd: c3 }),
    );
    expect(derive(root, c3)).toEqual(AMBIGUOUS);
    expect(readdirSync(delegationRecordDir(root))).not.toContain("codex-r8.reaped");
    reapDelegationRecords({
      repoRoot: root,
      headNow: c2,
      now: new Date("2026-12-14T01:00:00.000Z"),
    });
    expect(
      JSON.parse(readFileSync(join(delegationRecordDir(root), "codex-r8.reaped"), "utf8")),
    ).toMatchObject({
      schemaVersion: DELEGATION_REAPED_SCHEMA,
      recordId: "codex-r8",
      headAtReap: c2,
    });
    expect(derive(root, c3)).toEqual({ ok: true, model: frontier });
    expect(derive(root, c2)).toEqual({ ok: true, model: worker });
    // 期限前・生きた owner の予約は回収しない
    const live = gitRepo();
    putReservation(live.root, "codex-r9", {
      model: worker,
      headAtStart: live.commits[0],
      deadlineAt: past,
    });
    reapDelegationRecords({
      repoRoot: live.root,
      headNow: live.commits[1] ?? null,
      now: new Date("2026-12-14T01:00:00.000Z"),
    });
    expect(readdirSync(delegationRecordDir(live.root))).not.toContain("codex-r9.reaped");
    const future = gitRepo();
    putReservation(future.root, "codex-r10", {
      model: worker,
      headAtStart: future.commits[0],
      ownerHost: "other-host",
      ownerPid: 1,
    });
    reapDelegationRecords({
      repoRoot: future.root,
      headNow: future.commits[1] ?? null,
      now: new Date("2026-12-14T01:00:00.000Z"),
    });
    expect(readdirSync(delegationRecordDir(future.root))).not.toContain("codex-r10.reaped");
  });

  it("CANDIDATE-U-AMREC-021: .abandoned / .reaped は exact keys と recordId の一致を検査する。空 file は不正", () => {
    const { root, commits } = gitRepo();
    const [c1] = commits as [string, string, string];
    putRecord(
      root,
      "codex-m1",
      recordJson({ recordId: "codex-m1", model: frontier, headAtStart: c1, headAtEnd: c1 }),
    );
    putMarkerJson(root, "codex-e1.abandoned", "");
    expect(derive(root, c1)).toEqual(INVALID);
    const extra = gitRepo();
    putRecord(
      extra.root,
      "codex-m1",
      recordJson({
        recordId: "codex-m1",
        model: frontier,
        headAtStart: extra.commits[0],
        headAtEnd: extra.commits[0],
      }),
    );
    putMarkerJson(extra.root, "codex-e2.abandoned", {
      schemaVersion: DELEGATION_ABANDONED_SCHEMA,
      recordId: "codex-e2",
      abandonedAt: "x",
      extra: 1,
    });
    expect(derive(extra.root, extra.commits[0] as string)).toEqual(INVALID);
    const mismatch = gitRepo();
    putRecord(
      mismatch.root,
      "codex-m1",
      recordJson({
        recordId: "codex-m1",
        model: frontier,
        headAtStart: mismatch.commits[0],
        headAtEnd: mismatch.commits[0],
      }),
    );
    putMarkerJson(mismatch.root, "codex-e3.abandoned", {
      schemaVersion: DELEGATION_ABANDONED_SCHEMA,
      recordId: "other",
      abandonedAt: "x",
    });
    expect(derive(mismatch.root, mismatch.commits[0] as string)).toEqual(INVALID);
    const valid = gitRepo();
    putRecord(
      valid.root,
      "codex-m1",
      recordJson({
        recordId: "codex-m1",
        model: frontier,
        headAtStart: valid.commits[0],
        headAtEnd: valid.commits[0],
      }),
    );
    putMarkerJson(valid.root, "codex-e4.abandoned", {
      schemaVersion: DELEGATION_ABANDONED_SCHEMA,
      recordId: "codex-e4",
      abandonedAt: "x",
    });
    putMarkerJson(valid.root, "codex-e5.reaped", {
      schemaVersion: DELEGATION_REAPED_SCHEMA,
      recordId: "codex-e5",
      headAtReap: null,
      reapedAt: "x",
    });
    expect(derive(valid.root, valid.commits[0] as string)).toEqual({ ok: true, model: frontier });
  });

  it("CANDIDATE-U-AMREC-022: 並行 run の予約 (owner 生存) は、確定するまで別 run の導出を止める", () => {
    const { root, commits } = gitRepo();
    const [c1] = commits as [string, string, string];
    putReservation(root, "codex-a", { model: worker, headAtStart: c1 });
    putRecord(
      root,
      "codex-b",
      recordJson({ recordId: "codex-b", model: frontier, headAtStart: c1, headAtEnd: c1 }),
    );
    expect(derive(root, c1)).toEqual(AMBIGUOUS);
    putRecord(
      root,
      "codex-a",
      recordJson({ recordId: "codex-a", model: frontier, headAtStart: c1, headAtEnd: c1 }),
    );
    expect(derive(root, c1)).toEqual({ ok: true, model: frontier });
  });
});
