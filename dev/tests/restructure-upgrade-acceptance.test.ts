/**
 * issue #2421: CANDIDATE-U-RSTUP-001 / 006 と判定の関数 (003 の判定部分)。
 * 契約: dev/docs/design/harness/L6-function-design/restructure-upgrade-acceptance.md、
 * dev/docs/test-design/harness/L7-unit/L7-restructure-upgrade-acceptance-test-design.md。
 * 期待値は literal で持つ。実際の版上げと rollback (002〜005) は script 自身の実行で確かめる。
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "./support/hook-bounds.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const moduleName = "../scripts/at-restructure-upgrade-083.mjs";
const mod = await import(moduleName);
const TABLE_DIR = "docs/governance/candidates/v4-roadmap/migration";
const FROZEN_TABLE = "issue2234-move-table-production-r3.json";
const { guardBootstrapHookArgs, hookTimeoutSeconds, previousGuardBootstrapHookArgs } = await import(
  "../../src/lint/project-hook.ts"
);

function fixtureSource(
  tableBytes: Buffer | null,
  existing: string[],
  tableName = FROZEN_TABLE,
): string {
  const root = mkdtempSync(join(tmpdir(), "rstup-src-"));
  mkdirSync(join(root, TABLE_DIR), { recursive: true });
  if (tableBytes) writeFileSync(join(root, TABLE_DIR, tableName), tableBytes);
  for (const rel of existing) {
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), "x");
  }
  return root;
}

// 実行する script は 1 本なので、execution snapshot の読み取りはここ 1 箇所に集める。
const upgradeScriptPath = () =>
  join(headSnapshotRoot(), "dev/scripts/at-restructure-upgrade-083.mjs");

function runUpgradeScript(source: string, work: string, origin?: string) {
  return spawnSync(
    "node",
    [
      upgradeScriptPath(),
      "--source-dir",
      source,
      "--work",
      work,
      ...(origin ? ["--origin", origin] : []),
    ],
    { encoding: "utf8", windowsHide: true },
  );
}

describe("restructure upgrade acceptance (#2421)", () => {
  it("CANDIDATE-U-RSTUP-001/011: P0 は凍結 r3 digest と一致する正本だけを通す", () => {
    const canonicalBytes = readFileSync(join(headSnapshotRoot(), TABLE_DIR, FROZEN_TABLE));
    const canonical = JSON.parse(canonicalBytes.toString("utf8"));
    const movedFrom = canonical.moves.find((move: { kind: string }) => move.kind === "file").from;
    const none = fixtureSource(null, []);
    const remaining = fixtureSource(canonicalBytes, [movedFrom]);
    const done = fixtureSource(canonicalBytes, []);
    const r2Bytes = readFileSync(
      join(headSnapshotRoot(), TABLE_DIR, "issue2234-move-table-production-r2.json"),
    );
    const oldOnly = fixtureSource(r2Bytes, [], "issue2234-move-table-production-r2.json");
    const oldAtCanonicalPath = fixtureSource(r2Bytes, [], FROZEN_TABLE);
    try {
      expect(mod.checkRestructurePrecondition(none)).toMatchObject({ present: false, ok: false });
      expect(mod.checkRestructurePrecondition(remaining)).toMatchObject({
        present: true,
        ok: false,
        remainingFrom: [movedFrom],
      });
      expect(mod.checkRestructurePrecondition(done)).toMatchObject({ present: true, ok: true });
      expect(mod.checkRestructurePrecondition(oldOnly).ok).toBe(false);
      expect(mod.checkRestructurePrecondition(oldAtCanonicalPath).ok).toBe(false);
    } finally {
      for (const r of [none, remaining, done, oldOnly, oldAtCanonicalPath]) removeTestTree(r);
    }
  });

  it("CANDIDATE-U-RSTUP-008: pin の形が不正、または digest 不一致なら disk に書かずに止まる", async () => {
    const good = Buffer.from("asset-bytes");
    const digest = `sha256:${createHash("sha256").update(good).digest("hex")}`;
    const basePin = {
      repository: "o/r",
      tag: "v0.2.0-canary.14",
      assets: [{ name: "a.tgz", sha256: digest }],
    };
    const respond = (bytes: Buffer) => async () => ({ ok: true, arrayBuffer: async () => bytes });
    const prepare = (pin: unknown, fetchImpl = respond(good)) => {
      const root = mkdtempSync(join(tmpdir(), "rstup-pin-"));
      const pinPath = join(root, "pin.json");
      writeFileSync(pinPath, JSON.stringify(pin));
      const dir = join(root, "origin");
      return { root, dir, run: () => mod.fetchOrigin(pinPath, dir, () => {}, fetchImpl) };
    };
    const roots: string[] = [];
    try {
      const ok = prepare(basePin);
      roots.push(ok.root);
      await expect(ok.run()).resolves.toMatchObject({ tag: basePin.tag });
      expect(readdirSync(ok.dir)).toEqual(["a.tgz"]);

      const mismatch = prepare(basePin, respond(Buffer.from("tampered")));
      roots.push(mismatch.root);
      await expect(mismatch.run()).rejects.toMatchObject({ code: mod.EXIT.PIN });
      expect(readdirSync(mismatch.dir)).toEqual([]);

      const invalid = [
        { ...basePin, repository: "o/r/../x" },
        { ...basePin, tag: "v1/../../x" },
        { ...basePin, assets: [{ name: "../evil", sha256: digest }] },
        { ...basePin, assets: [{ name: "a/b", sha256: digest }] },
        { ...basePin, assets: [{ name: "a..b", sha256: digest }] },
        { ...basePin, assets: [{ name: "a.tgz", sha256: "sha256:zz" }] },
      ];
      for (const pin of invalid) {
        const bad = prepare(pin);
        roots.push(bad.root);
        await expect(bad.run()).rejects.toMatchObject({ code: mod.EXIT.INPUT });
        expect(existsSync(bad.dir)).toBe(false);
      }
    } finally {
      for (const r of roots) removeTestTree(r);
    }
  });

  it("CANDIDATE-U-RSTUP-007: 再編前の source は起点によらず exit 4 で、work を作らない", () => {
    const source = fixtureSource(null, []);
    const work = join(tmpdir(), `rstup-work-${process.pid}-${Date.now()}`);
    try {
      const run = runUpgradeScript(source, work);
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

  it("CANDIDATE-U-RSTUP-007 single-origin: P0 未達は canary14 指定でも exit 4", () => {
    const source = fixtureSource(null, []);
    const work = join(tmpdir(), `rstup-work-single-${process.pid}-${Date.now()}`);
    try {
      const run = runUpgradeScript(source, work, "canary14");
      expect(run.status).toBe(4);
      const out = JSON.parse(run.stdout.trim().split("\n").pop() ?? "{}");
      expect(out.origins.map((o: { origin: string; exit: number }) => [o.origin, o.exit])).toEqual([
        ["canary14", 4],
      ]);
      expect(out.acceptance).toBe(false);
      expect(existsSync(work)).toBe(false);
    } finally {
      removeTestTree(source);
    }
  });

  it("CANDIDATE-U-RSTUP-007b: 既存の work は P0 が未達でも入力エラー exit 2 になる", () => {
    const source = fixtureSource(null, []);
    const work = mkdtempSync(join(tmpdir(), "rstup-existing-work-"));
    try {
      const run = runUpgradeScript(source, work);
      expect(run.status).toBe(2);
    } finally {
      removeTestTree(source);
      removeTestTree(work);
    }
  });

  it("CANDIDATE-U-RSTUP-006: 2 起点の両方が 0 のときだけ全体が 0", () => {
    const bothPass = [
      { origin: "canary14", exit: 0 },
      { origin: "canary15", exit: 0 },
    ];
    expect(mod.combineOrigins(bothPass)).toBe(0);
    expect(mod.combineOrigins([{ origin: "canary14", exit: 0 }])).toBe(1);
    expect(mod.combineOrigins([{ origin: "canary15", exit: 0 }])).toBe(1);
    expect(mod.combineOrigins([{ origin: "canary14", exit: 1 }])).toBe(1);
    expect(mod.combineOrigins([{ origin: "canary14", exit: 3 }])).toBe(3);
    expect(mod.combineOrigins([{ origin: "canary14", exit: 4 }])).toBe(4);
    expect(
      mod.combineOrigins([
        { origin: "canary14", exit: 0 },
        { origin: "canary15", exit: 1 },
      ]),
    ).toBe(1);
    expect(
      mod.combineOrigins([
        { origin: "canary14", exit: 1 },
        { origin: "canary15", exit: 0 },
      ]),
    ).toBe(1);
    expect(
      mod.combineOrigins([
        { origin: "canary14", exit: 0 },
        { origin: "canary15", exit: 4 },
      ]),
    ).toBe(4);
    expect(
      mod.combineOrigins([
        { origin: "canary14", exit: 0 },
        { origin: "canary14", exit: 0 },
      ]),
    ).toBe(2);
    expect(
      mod.combineOrigins([
        { origin: "canary14", exit: 0 },
        { origin: "canary99", exit: 0 },
      ]),
    ).toBe(2);
    expect(mod.combineOrigins([])).toBe(2);
  });

  // State of a consumer as the judges see it (captureState の形)。否定は、この値を 1 か所ずつ壊して与える。
  const baseState = (over: Record<string, unknown> = {}) => ({
    records: new Map([
      ["docs/a.md", "644 aa"],
      ["docs/b.md", "644 bb"],
    ]),
    settings: {
      acceptanceSeed: "kept",
      permissions: { allow: ["a"] },
      hooks: {
        PreToolUse: [
          {
            matcher: "Agent|Task",
            hooks: [
              {
                type: "command",
                command: "node",
                args: [...guardBootstrapHookArgs("agent-guard")],
                timeout: hookTimeoutSeconds("agent-guard"),
                onFailure: "block",
                statusMessage: "agent-guard: generic subagent type and model check",
              },
            ],
          },
          {
            matcher: "Edit|Write|MultiEdit",
            hooks: [
              {
                type: "command",
                command: "node",
                args: [...guardBootstrapHookArgs("work-guard")],
                timeout: hookTimeoutSeconds("work-guard"),
                onFailure: "block",
                statusMessage: "work-guard: foreign edit protection",
              },
            ],
          },
        ],
      },
    },
    settingsText: '{"acceptanceSeed":"kept"}',
    esm: "sha256:origin",
    status: 0,
    smoke: { exit: 0, checked: 23, failed: 0 },
    bundle: new Map([["bundle-manifest.json", "644 cc"]]),
    head: "h1",
    ...over,
  });
  const failedIds = (verdicts: Array<{ id: string; ok: boolean }>) =>
    verdicts.filter((v) => !v.ok).map((v) => v.id);
  const upgrade = (
    origin: string,
    over: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) =>
    failedIds(
      mod.judgeUpgrade({
        origin,
        before: baseState(),
        after: baseState({ esm: "sha256:post", ...over }),
        expectedEsm: "sha256:post",
        ...extra,
      }),
    );
  const rollback = (over: Record<string, unknown>) =>
    failedIds(mod.judgeRollback({ before: baseState(), after: baseState(over) }));

  it("CANDIDATE-U-RSTUP-003: 版上げの判定は記録と設定の欠落を捕まえる (n1〜n6) と陽性対照", () => {
    // 陽性対照: 記録の追加、canary.14 の既定設定不変は通る。
    const records = baseState().records;
    expect(
      upgrade("canary15", { records: new Map([...records, ["docs/c.md", "644 cc"]]) }),
    ).toEqual([]);
    expect(upgrade("canary14", {})).toEqual([]);
    const priorSettings = baseState().settings;
    priorSettings.hooks.PreToolUse = [
      {
        matcher: "Agent|Task",
        hooks: [
          {
            type: "command",
            command: "node",
            args: [...previousGuardBootstrapHookArgs("agent-guard")],
            timeout: 60,
            onFailure: "block",
            statusMessage: "agent-guard: generic subagent type and model check",
          },
        ],
      },
      {
        matcher: "Edit|Write|MultiEdit",
        hooks: [
          {
            type: "command",
            command: "node",
            args: [...previousGuardBootstrapHookArgs("work-guard")],
            timeout: 60,
            onFailure: "block",
            statusMessage: "work-guard: foreign edit protection",
          },
        ],
      },
    ];
    expect(upgrade("canary14", {}, { before: baseState({ settings: priorSettings }) })).toEqual([]);
    // n1 削除、n2 1 byte 違い、n3 mode 違い
    expect(upgrade("canary15", { records: new Map([["docs/a.md", "644 aa"]]) })).toEqual([
      "003-records-kept",
    ]);
    expect(
      upgrade("canary15", {
        records: new Map([
          ["docs/a.md", "644 aa"],
          ["docs/b.md", "644 bX"],
        ]),
      }),
    ).toEqual(["003-records-kept"]);
    expect(
      upgrade("canary15", {
        records: new Map([
          ["docs/a.md", "644 aa"],
          ["docs/b.md", "600 bb"],
        ]),
      }),
    ).toEqual(["003-records-kept"]);
    // n4 利用者の key の消失、n5 許可外の key の変更、n6 canary.15 起点での hook 登録の変更
    const base = baseState().settings;
    expect(
      upgrade("canary14", { settings: { ...guardMigrated, acceptanceSeed: undefined } }),
    ).toEqual(["003-settings-kept"]);
    expect(
      upgrade("canary14", { settings: { ...base, permissions: { allow: [] } } }),
    ).toEqual(["003-settings-kept"]);
    expect(upgrade("canary15", { settings: { ...base, acceptanceSeed: "changed" } })).toEqual([
      "003-settings-kept",
    ]);
    expect(upgrade("canary15", { settings: { ...base, unexpectedSetting: true } })).toEqual([
      "003-settings-kept",
    ]);
    expect(
      upgrade("canary14", {
        settings: {
          ...base,
          hooks: {
            PreToolUse: base.hooks.PreToolUse.map((entry, index) =>
              index === 0
                ? { ...entry, hooks: [{ ...entry.hooks[0], command: "sh" }] }
                : entry,
            ),
          },
        },
      }),
    ).toEqual(["003-settings-kept"]);
    expect(
      upgrade("canary14", {
        settings: {
          ...base,
          hooks: {
            PreToolUse: base.hooks.PreToolUse.map((entry, index) =>
              index === 0
                ? { ...entry, hooks: [{ ...entry.hooks[0], args: ["node", "evil"] }] }
                : entry,
            ),
          },
        },
      }),
    ).toEqual(["003-settings-kept"]);
    expect(base.acceptanceSeed).toBe("kept");
  });

  it("CANDIDATE-U-RSTUP-004: 版上げの判定は起点のまま・smoke 不足・bundle 改変・HEAD の変化を捕まえる (n1〜n6)", () => {
    expect(upgrade("canary15", { esm: "sha256:origin" })).toEqual(["004-active-is-post"]);
    // 起点とも期待 digest とも違う別 release は成功にしない
    expect(upgrade("canary15", { esm: "sha256:unrelated-release" })).toEqual([
      "004-active-is-post",
    ]);
    expect(upgrade("canary15", {}, { expectedEsm: undefined })).toEqual(["004-active-is-post"]);
    expect(upgrade("canary15", { smoke: { exit: 0, checked: 23, failed: 1 } })).toEqual([
      "004-post-works",
    ]);
    expect(upgrade("canary15", { smoke: { exit: 0, checked: 22, failed: 0 } })).toEqual([
      "004-post-works",
    ]);
    expect(upgrade("canary15", { status: 1 })).toEqual(["004-post-works"]);
    expect(
      upgrade("canary15", {}, { originBundleAfter: new Map([["bundle-manifest.json", "644 XX"]]) }),
    ).toEqual(["004-origin-bundle-kept"]);
    expect(upgrade("canary15", {}, { originBundleAfter: new Map() })).toEqual([
      "004-origin-bundle-kept",
    ]);
    expect(upgrade("canary15", { head: "h2" })).toEqual(["004-in-place"]);
    expect(upgrade("canary15", {})).toEqual([]);
  });

  it("CANDIDATE-U-RSTUP-005: rollback の判定は戻りの不一致を捕まえる (n1〜n6) と陽性対照", () => {
    expect(rollback({})).toEqual([]);
    expect(rollback({ esm: "sha256:post" })).toEqual(["005-active-is-origin"]);
    expect(rollback({ settingsText: '{"acceptanceSeed":"kept" }' })).toEqual(["005-settings-cmp"]);
    expect(rollback({ records: new Map([["docs/a.md", "644 aa"]]) })).toEqual(["005-records-kept"]);
    const originalRecords = baseState().records;
    expect(
      rollback({ records: new Map([...originalRecords, ["docs/extra.md", "644 cc"]]) }),
    ).toEqual(["005-records-kept"]);
    expect(
      rollback({
        records: new Map([
          ["docs/a.md", "644 aa"],
          ["docs/b.md", "644 XX"],
        ]),
      }),
    ).toEqual(["005-records-kept"]);
    expect(rollback({ smoke: { exit: 0, checked: 22, failed: 0 } })).toEqual([
      "005-origin-works-again",
    ]);
    expect(rollback({ smoke: { exit: 0, checked: 23, failed: 1 } })).toEqual([
      "005-origin-works-again",
    ]);
    expect(rollback({ status: 1 })).toEqual(["005-origin-works-again"]);
  });
  it("CANDIDATE-U-RSTUP-009: sync-pack は sourceDir を cwd に実行し、その後 Pack の version を tag に揃える", () => {
    const pack = mkdtempSync(join(tmpdir(), "rstup-pack-"));
    const source = mkdtempSync(join(tmpdir(), "rstup-sync-src-"));
    try {
      writeFileSync(
        join(pack, "package.json"),
        `${JSON.stringify({ name: "ut-tdd-pack", version: "0.1.0", private: true }, null, 2)}\n`,
      );
      const calls: Array<{ label: string; args: string[]; opts: { cwd?: string; env?: unknown } }> =
        [];
      const env = { HOME: "h" };
      // sync-pack が version を書き戻しても、揃える処理はその後に走る。
      const exec = (label: string, _cmd: string, args: string[], opts: { cwd?: string }) => {
        calls.push({ label, args, opts });
        writeFileSync(
          join(pack, "package.json"),
          `${JSON.stringify({ name: "ut-tdd-pack", version: "0.1.5", private: true }, null, 2)}\n`,
        );
        return "";
      };
      mod.syncPack({ cli: "cli.ts", pack, sourceDir: source, env, tag: "v0.2.0-canary.99" }, exec);
      expect(calls).toHaveLength(1);
      expect(calls[0].label).toBe("sync-pack");
      expect(calls[0].opts.cwd).toBe(source);
      expect(calls[0].opts.env).toBe(env);
      expect(calls[0].args).toEqual([
        "cli.ts",
        "distribution",
        "sync-pack",
        "--repo-dir",
        pack,
        "--tag",
        "v0.2.0-canary.99",
        "--prune-local",
        "--json",
      ]);
      const text = readFileSync(join(pack, "package.json"), "utf8");
      expect(JSON.parse(text)).toEqual({
        name: "ut-tdd-pack",
        version: "0.2.0-canary.99",
        private: true,
      });
      expect(text.endsWith("}\n")).toBe(true);
    } finally {
      removeTestTree(pack);
      removeTestTree(source);
    }
  });

  it("CANDIDATE-U-RSTUP-010: 入力の不足は work を作らず exit 2、更新先の作成失敗も証跡を残す", () => {
    const script = upgradeScriptPath();
    const rehearse = (source: string, work: string, evidence: string) =>
      spawnSync(
        "node",
        [
          script,
          "--source-dir",
          source,
          "--work",
          work,
          "--evidence",
          evidence,
          "--rehearse-without-restructure",
        ],
        { encoding: "utf8", windowsHide: true },
      );
    // (a) helper も pin も無い source: 入力の誤りで exit 2、work を作らない。
    const bare = fixtureSource(null, []);
    // (b) 入力は揃うが git の checkout でない source: 更新先の作成が入力の誤りで止まり、証跡が残る。
    const notRepo = fixtureSource(null, [
      "dev/tests/support/release-upgrade-ci-home.ts",
      "dev/tests/fixtures/release-upgrade/canary14-pin.json",
      "dev/tests/fixtures/release-upgrade/canary15-pin.json",
    ]);
    writeFileSync(join(notRepo, "dev/tests/support/release-upgrade-ci-home.ts"), "");
    const out = mkdtempSync(join(tmpdir(), "rstup-out-"));
    try {
      const workA = join(out, "work-a");
      const a = rehearse(bare, workA, join(out, "a.json"));
      expect(a.status).toBe(2);
      expect(existsSync(workA)).toBe(false);

      const evidenceB = join(out, "b.json");
      const b = rehearse(notRepo, join(out, "work-b"), evidenceB);
      expect(b.status).toBe(2);
      const evidence = JSON.parse(readFileSync(evidenceB, "utf8"));
      expect(evidence.exit).toBe(2);
      expect(evidence.acceptance).toBe(false);
      expect(evidence.post).toBeUndefined();
      expect(
        evidence.results.map((r: { origin: string; exit: number }) => [r.origin, r.exit]),
      ).toEqual([
        ["canary14", 2],
        ["canary15", 2],
      ]);
      expect(evidence.results[0].error).toMatch(/^post assets: source sha failed/);
    } finally {
      for (const r of [bare, notRepo, out]) removeTestTree(r);
    }
  });
});
