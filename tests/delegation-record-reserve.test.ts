import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeAdapterPlanForCli } from "../src/cli/delegation.ts";
import { beginRuntimeRecord } from "../src/cli/delegation-support.ts";
import { buildAdapterPlan } from "../src/runtime/adapter.ts";
import {
  DELEGATION_RECORD_SCHEMA,
  delegationRecordDir,
  deriveAuthorModel,
} from "../src/team/delegation-record.ts";
import { MODEL_IDS } from "../src/team/model-policy.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: docs/design/harness/L6-function-design/author-model-delegation-record.md §3.1 / §4.4 (Issue #2522)
// oracle: docs/test-design/harness/L7-author-model-delegation-record-test-design.md (CANDIDATE-U-AMREC-011〜013)

const H1 = "1".repeat(40);
const H2 = "2".repeat(40);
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
      schemaVersion: "ut-tdd.delegation-reservation/v1",
      recordId,
      provider: "codex",
      reviewLane: false,
      headAtStart: H1,
      startedAt: "2026-12-14T00:00:00.000Z",
      ...overrides,
    }),
    "utf8",
  );
}

function putMarker(root: string, name: string): void {
  writeFileSync(join(delegationRecordDir(root), name), "", "utf8");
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
      expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
        ok: false,
        reason: "delegation_record_unresolved_reservation",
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

describe("unresolved reservations and their resolution (#2522)", () => {
  const frontier = MODEL_IDS.codex.frontier;
  const worker = MODEL_IDS.codex.worker;
  const derive = (family: "codex" | "claude" = "codex", head = H1) =>
    deriveAuthorModel({
      repoRoot: roots[roots.length - 1] as string,
      authorFamily: family,
      exactHead: head,
    });

  it("CANDIDATE-U-AMREC-014: 確定失敗の予約が残れば、同じ head の正常 record があっても導出しない", () => {
    const root = newRoot();
    putRecord(root, "codex-m1", recordJson({ recordId: "codex-m1", model: frontier }));
    putReservation(root, "codex-r2");
    expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: false,
      reason: "delegation_record_unresolved_reservation",
    });
  });

  it("CANDIDATE-U-AMREC-015: 別 run の確定は未解決の予約を消さない。予約が確定すると ambiguous になる", () => {
    const root = newRoot();
    putRecord(root, "codex-m1", recordJson({ recordId: "codex-m1", model: frontier }));
    putReservation(root, "codex-r2");
    putRecord(root, "codex-m2", recordJson({ recordId: "codex-m2", model: worker }));
    expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: false,
      reason: "delegation_record_unresolved_reservation",
    });
    putRecord(root, "codex-r2", recordJson({ recordId: "codex-r2", model: worker }));
    expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: false,
      reason: "review_author_model_record_ambiguous",
    });
  });

  it("CANDIDATE-U-AMREC-016: .json があれば .reserved の残存は止めない。.abandoned があれば解決済み (候補が無ければ missing)", () => {
    const root = newRoot();
    putReservation(root, "codex-r3");
    putRecord(root, "codex-r3", recordJson({ recordId: "codex-r3", model: frontier }));
    expect(deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: true,
      model: frontier,
    });
    const other = newRoot();
    putReservation(other, "codex-r4");
    putMarker(other, "codex-r4.abandoned");
    expect(deriveAuthorModel({ repoRoot: other, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: false,
      reason: "review_author_model_record_missing",
    });
  });

  it("CANDIDATE-U-AMREC-017: 照合範囲は provider・reviewLane・HEAD (開始時 or null)。読めない予約は invalid", () => {
    const cases: Array<[string, Record<string, unknown>, "ignored" | "unresolved"]> = [
      ["claude-provider", { provider: "claude" }, "ignored"],
      ["reviewer", { reviewLane: true }, "ignored"],
      ["other-head", { headAtStart: H2 }, "ignored"],
      ["null-head", { headAtStart: null }, "unresolved"],
    ];
    for (const [id, overrides, expected] of cases) {
      const root = newRoot();
      putRecord(root, "codex-m1", recordJson({ recordId: "codex-m1", model: frontier }));
      putReservation(root, id, overrides);
      const result = derive();
      if (expected === "ignored") {
        expect(result).toEqual({ ok: true, model: frontier });
      } else {
        expect(result).toEqual({ ok: false, reason: "delegation_record_unresolved_reservation" });
      }
    }
    const broken = newRoot();
    mkdirSync(delegationRecordDir(broken), { recursive: true });
    writeFileSync(join(delegationRecordDir(broken), "codex-bad.reserved"), "{not json", "utf8");
    expect(deriveAuthorModel({ repoRoot: broken, authorFamily: "codex", exactHead: H1 })).toEqual({
      ok: false,
      reason: "review_author_model_record_invalid",
    });
  });
});
