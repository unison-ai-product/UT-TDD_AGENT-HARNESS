import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { executeAdapterPlanForCli } from "../../src/cli/delegation.ts";
import { beginRuntimeRecord } from "../../src/cli/delegation-support.ts";
import { buildAdapterPlan } from "../../src/runtime/adapter.ts";
import { delegationRecordDir } from "../../src/team/delegation-record.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: dev/docs/design/harness/L6-function-design/author-model-delegation-record.md §3.1
// 「実装は子を時間で止めない。`deadlineAt` は、owner が消えた予約の回収を始めてよい時刻である」
// oracle: U-CMDINPUT-024 (provider の起動に timeout を付けない) を、record を持つ委譲にも当てる。

const H1 = "1".repeat(40);
const fakeDir = mkdtempSync(join(tmpdir(), "ut-amrec-timeout-codex-"));
const fakeBin = join(fakeDir, "codex");
writeFileSync(fakeBin, "");
beforeEach(() => {
  process.env.UT_TDD_CODEX_BIN = fakeBin;
});
afterAll(() => removeTestTree(fakeDir));

function run(spawnSync: (c: string, a: readonly string[], o: Record<string, unknown>) => unknown) {
  const root = mkdtempSync(join(tmpdir(), "ut-amrec-timeout-"));
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
  const plan = buildAdapterPlan(
    {
      provider: "codex",
      role: "se",
      task: "probe",
      model: "gpt-6.1-sol",
      resolvedModel: "gpt-6.1-sol",
      execute: true,
    },
    "codex-only",
  );
  try {
    const result = executeAdapterPlanForCli(
      plan,
      {
        sessionPrefix: "amrec-timeout",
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
        spawnSync: spawnSync as never,
      },
    );
    return { root, result };
  } finally {
    cwd.mockRestore();
  }
}

describe("a recorded delegation does not stop its child by elapsed time (#3088 B06)", () => {
  it("U-CMDINPUT-024: record を持つ委譲の子にも timeout と killSignal を渡さない", () => {
    let seen: Record<string, unknown> | undefined;
    let window = Number.NaN;
    const { root } = run((_c, _a, options) => {
      seen = options;
      const dir = delegationRecordDir(process.cwd());
      const name = readdirSync(dir).find((n) => n.endsWith(".reserved")) ?? "";
      const reserved = JSON.parse(readFileSync(join(dir, name), "utf8")) as {
        startedAt: string;
        deadlineAt: string;
      };
      window = Date.parse(reserved.deadlineAt) - Date.parse(reserved.startedAt);
      return { status: 0, signal: null, pid: 4242 };
    });
    expect(seen).toBeDefined();
    expect(Object.hasOwn(seen ?? {}, "timeout")).toBe(false);
    expect(Object.hasOwn(seen ?? {}, "killSignal")).toBe(false);
    // 予約の回収開始時刻は残る。
    expect(window).toBeGreaterThan(0);
    removeTestTree(root);
  });

  it("外から止められた子も record を確定し、予約は残らない", () => {
    const { root, result } = run(() => ({
      status: null,
      signal: "SIGKILL",
      pid: 4242,
    }));
    const names = readdirSync(delegationRecordDir(root));
    const json = names.filter((n) => n.endsWith(".json"));
    expect(json).toHaveLength(1);
    expect(names.filter((n) => n.endsWith(".reserved"))).toHaveLength(0);
    const record = JSON.parse(readFileSync(join(delegationRecordDir(root), json[0] ?? ""), "utf8"));
    expect(record.exitCode).toBeNull();
    expect(result.exit_code).toBeNull();
    removeTestTree(root);
  });
});
