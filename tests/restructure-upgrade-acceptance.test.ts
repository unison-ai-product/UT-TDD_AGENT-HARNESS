/**
 * issue #2421: CANDIDATE-U-RSTUP-001 / 006 と判定の関数 (003 の判定部分)。
 * 契約: docs/design/harness/L6-function-design/restructure-upgrade-acceptance.md、
 * docs/test-design/harness/L7-restructure-upgrade-acceptance-test-design.md。
 * 期待値は literal で持つ。実際の版上げと rollback (002〜005) は script 自身の実行で確かめる。
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "./support/hook-bounds.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const scriptUrl = new URL("../scripts/at-restructure-upgrade-083.mjs", import.meta.url).href;
const mod = (await import(scriptUrl)) as typeof import("../scripts/at-restructure-upgrade-083.mjs");
const TABLE_DIR = "docs/governance/candidates/v4-roadmap/migration";

function fixtureSource(tableMoves: Array<{ from: string }> | null, existing: string[]): string {
  const root = mkdtempSync(join(tmpdir(), "rstup-src-"));
  mkdirSync(join(root, TABLE_DIR), { recursive: true });
  if (tableMoves) {
    writeFileSync(
      join(root, TABLE_DIR, "issue2196-move-table-production-test.json"),
      JSON.stringify({ schema_version: 1, base_commit: "x", moves: tableMoves }),
    );
  }
  for (const rel of existing) {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), "x");
  }
  return root;
}

describe("restructure upgrade acceptance (#2421)", () => {
  it("CANDIDATE-U-RSTUP-001: P0 は表が無い、または移動元が残る source を通さない", () => {
    const none = fixtureSource(null, []);
    const remaining = fixtureSource([{ from: "docs/templates/old.md" }], ["docs/templates/old.md"]);
    const done = fixtureSource([{ from: "docs/templates/old.md" }], []);
    try {
      expect(mod.checkRestructurePrecondition(none)).toMatchObject({ present: false, ok: false });
      expect(mod.checkRestructurePrecondition(remaining)).toMatchObject({
        present: true,
        ok: false,
        remainingFrom: ["docs/templates/old.md"],
      });
      expect(mod.checkRestructurePrecondition(done)).toMatchObject({ present: true, ok: true });
    } finally {
      for (const r of [none, remaining, done]) removeTestTree(r);
    }
  });

  it("CANDIDATE-U-RSTUP-007: 再編前の source は起点によらず exit 4 で、work を作らない", () => {
    const source = fixtureSource(null, []);
    const work = join(tmpdir(), `rstup-work-${process.pid}-${Date.now()}`);
    try {
      const run = spawnSync(
        "node",
        [
          join(headSnapshotRoot(), "scripts/at-restructure-upgrade-083.mjs"),
          "--source-dir",
          source,
          "--work",
          work,
        ],
        { encoding: "utf8", windowsHide: true },
      );
      expect(run.status).toBe(4);
      const out = JSON.parse(run.stdout.trim().split("\n").pop() ?? "{}");
      expect(out.acceptance).toBe(false);
      expect(out.origins.map((o: { origin: string; exit: number }) => [o.origin, o.exit])).toEqual([
        ["canary14", 4],
        ["canary15", 4],
      ]);
      expect(
        spawnSync("node", [
          "-e",
          `process.exit(require('fs').existsSync(${JSON.stringify(work)})?1:0)`,
        ]).status,
      ).toBe(0);
    } finally {
      removeTestTree(source);
    }
  });

  it("CANDIDATE-U-RSTUP-006: 2 起点の両方が 0 のときだけ全体が 0", () => {
    expect(mod.combineOrigins([{ exit: 0 }, { exit: 0 }])).toBe(0);
    expect(mod.combineOrigins([{ exit: 0 }, { exit: 1 }])).toBe(1);
    expect(mod.combineOrigins([{ exit: 1 }, { exit: 0 }])).toBe(1);
    expect(mod.combineOrigins([{ exit: 0 }, { exit: 4 }])).toBe(4);
    expect(mod.combineOrigins([])).toBe(2);
  });

  it("CANDIDATE-U-RSTUP-003: settings と記録の判定は消えた key・記録・許可外の変更を捕まえる", () => {
    const before = {
      acceptanceSeed: "kept",
      permissions: { allow: ["a"] },
      hooks: {
        PreToolUse: [{ matcher: "Edit", hooks: [{ command: "old" }] }],
        Stop: [{ hooks: [] }],
      },
    };
    const sameButGuard = {
      ...before,
      hooks: { ...before.hooks, PreToolUse: [{ matcher: "Edit", hooks: [{ command: "new" }] }] },
    };
    expect(mod.settingsProblems("canary15", before, before)).toEqual([]);
    expect(mod.settingsProblems("canary15", before, sameButGuard)).toEqual([
      "settings key changed: hooks",
    ]);
    expect(mod.settingsProblems("canary14", before, sameButGuard)).toEqual([]);
    const lostSeed = { ...sameButGuard, acceptanceSeed: undefined };
    expect(mod.settingsProblems("canary14", before, lostSeed)).toContain(
      "user setting acceptanceSeed not kept",
    );
    const changedPerm = { ...sameButGuard, permissions: { allow: [] } };
    expect(mod.settingsProblems("canary14", before, changedPerm)).toContain(
      "settings key changed: permissions",
    );
    const records = new Map([
      ["docs/a.md", "644 aa"],
      ["docs/b.md", "644 bb"],
    ]);
    expect(mod.missingOrChanged(records, new Map([...records, ["docs/c.md", "644 cc"]]))).toEqual(
      [],
    );
    expect(
      mod.missingOrChanged(
        records,
        new Map([
          ["docs/a.md", "644 aa"],
          ["docs/b.md", "644 XX"],
        ]),
      ),
    ).toEqual(["docs/b.md"]);
    expect(mod.missingOrChanged(records, new Map([["docs/a.md", "644 aa"]]))).toEqual([
      "docs/b.md",
    ]);
  });
});
