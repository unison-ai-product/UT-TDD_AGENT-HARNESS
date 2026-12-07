import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import * as setupApi from "../src/setup/index.ts";
import {
  createRuntimeUpdateFixture,
  type RuntimeFixture,
  removeRuntimeUpdateFixtureTree,
  runtimeUpdateActivePointer,
  snapshotRuntimeUpdateTree,
} from "./support/consumer-runtime-update-fixture.ts";
import { createRuntimeUpdateOracleRunner } from "./support/consumer-runtime-update-red-helper.ts";
import { describe, heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";
import type { SchemaRegistry } from "./support/record-schema-compat-fixture.ts";
import {
  emptyRegistry,
  envelope,
  ROOT,
  registryN,
} from "./support/record-schema-update-gate-fixture.ts";
import {
  pointerRenames,
  resetSnapshotIo,
  type SnapshotFault,
  snapshotIo,
} from "./support/record-schema-update-gate-fs-spy.ts";

// L7: docs/test-design/harness/L7-record-schema-update-gate-test-design.md (#481)。
// setup 経路の oracle (006〜010、014〜018)。未実装のため it.fails。
//
// Red が前提にする seam (Green が用意する):
// - `installConsumerRuntimeRelease` の入力 `recordSchema: { registry, roots }`
//   (実行中のコードに組み込まれた登録簿と RECORD_ROOTS を test から注入する。L7 §2)。
// - `fault(barrier)` の barrier に新しい port 名 `checkRecordSchema` と
//   `publishRecordSchemaSnapshot` が現れる (既存の port と同じ注入点)。
// - `installConsumerRuntimeRelease` の入力 `platform: "linux" | "win32"` (L6 §12 の deps.platform。r4)。

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const { createRecordSchemaSnapshotFsSpy } = await import(
    "./support/record-schema-update-gate-fs-spy.ts"
  );
  return createRecordSchemaSnapshotFsSpy(actual);
});

type Platform = "linux" | "win32";

interface Wiring {
  readonly registry: SchemaRegistry;
  readonly roots: readonly string[];
}

const N: Wiring = { registry: registryN(), roots: [ROOT] };
const EMPTY: Wiring = { registry: emptyRegistry(), roots: [] };
const INCOMPATIBLE = "consumer_runtime_record_schema_incompatible";
const INDETERMINATE = "consumer_runtime_indeterminate";

function writeRecord(consumerRoot: string, name: string, revision: number): void {
  const path = join(consumerRoot, ROOT, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, envelope(revision));
}

function snapshotDir(consumerRoot: string): string {
  return join(consumerRoot, ".ut-tdd", "runtime", "record-schema");
}

function snapshotFiles(consumerRoot: string): string[] {
  const directory = snapshotDir(consumerRoot);
  return existsSync(directory) ? readdirSync(directory).sort() : [];
}

describe("record schema update gate Red candidates (setup path)", () => {
  let fixture: RuntimeFixture;

  heavyBeforeAll("pack", async () => {
    fixture = await createRuntimeUpdateFixture();
  });

  heavyAfterAll("teardown", () => {
    if (fixture) removeRuntimeUpdateFixtureTree(fixture.root);
  });

  // `platform` は L6 §12 の `deps.platform` の注入 (Red が前提にする seam)。host の process.platform は見ない。
  const install =
    (wiring: Wiring, barriers?: string[], failAt?: string, platform: Platform = "linux") =>
    (
      releaseFixture: RuntimeFixture,
      options: { readonly consumerRoot: string; readonly fault?: (barrier: string) => void },
    ) =>
      setupApi.installConsumerRuntimeRelease({
        releaseDirectory: releaseFixture.releaseDir,
        expectedConsumerDigest: releaseFixture.anchor,
        consumerRoot: options.consumerRoot,
        tag: releaseFixture.tag,
        executingModulePath: join(
          releaseFixture.releaseDir,
          setupApi.releaseArtifactFileNames(releaseFixture.tag).compiledEsm,
        ),
        runtimeOnly: true,
        recordSchema: wiring,
        platform,
        fault: (barrier: string) => {
          barriers?.push(barrier);
          options.fault?.(barrier);
          if (barrier === failAt) throw new Error(`injected ${barrier}`);
        },
      } as unknown as Parameters<typeof setupApi.installConsumerRuntimeRelease>[0]) as Promise<{
        readonly status: "installed" | "already-installed";
      }>;

  /** A を `initial` の配線で入れ、B を `update` の配線で流す。 */
  const runner = (initial: Wiring) =>
    createRuntimeUpdateOracleRunner(() => fixture, install(initial));

  it.fails("CANDIDATE-U-RSUPG-006: an unreadable record stops the switch before staging", async () => {
    const barriers: string[] = [];
    let before: string[] = [];
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v1.json", 1);
        writeRecord(consumerRoot, "v2.json", 2);
        before = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: install(N, barriers),
      expectUpdateError: (error, { consumerRoot }) => {
        expect(String(error)).toContain(INCOMPATIBLE);
        expect(String(error)).toContain("upgrade-record-unreadable");
        expect(String(error)).toContain(`${ROOT}/v1.json`);
        expect(String(error)).not.toContain(`${ROOT}/v2.json`);
        const check = barriers.indexOf("checkRecordSchema");
        expect(check).toBeGreaterThan(barriers.indexOf("snapshotPriorActivePointer"));
        expect(barriers.slice(check)).not.toContain("createPrivateStaging");
        expect(barriers).not.toContain("sealActivationBundle");
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-007: a compatible update publishes the snapshot before the pointer switch", async () => {
    const barriers: string[] = [];
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => writeRecord(consumerRoot, "v2.json", 2),
      installUpdate: install(N, barriers),
      afterUpdate: ({ consumerRoot }) => {
        const order = [
          "checkRecordSchema",
          "createPrivateStaging",
          "sealActivationBundle",
          "publishRecordSchemaSnapshot",
          "atomicRenameActivePointerCAS",
        ].map((name) => barriers.indexOf(name));
        expect(order.every((index) => index >= 0)).toBe(true);
        expect([...order].sort((left, right) => left - right)).toEqual(order);
        const files = snapshotFiles(consumerRoot);
        expect(files.length).toBeGreaterThanOrEqual(1);
        const snapshots = files.map(
          (name) =>
            JSON.parse(readFileSync(join(snapshotDir(consumerRoot), name), "utf8")) as {
              registry: unknown;
              record_roots: unknown;
            },
        );
        expect(snapshots).toContainEqual(
          expect.objectContaining({ registry: registryN(), record_roots: [ROOT] }),
        );
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-008: a downgrade still counts the active generation's roots", async () => {
    let before: string[] = [];
    await runner(N)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v3.json", 3);
        before = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: install(EMPTY),
      expectUpdateError: (error, { consumerRoot }) => {
        expect(String(error)).toContain(INCOMPATIBLE);
        expect(String(error)).toContain("family-removed");
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-009: a broken active snapshot fails closed", async () => {
    let before: string[] = [];
    await runner(N)({
      beforeUpdate: ({ consumerRoot }) => {
        const [name] = snapshotFiles(consumerRoot);
        if (!name) throw new Error("expected the active snapshot");
        const path = join(snapshotDir(consumerRoot), name);
        const value = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
        writeFileSync(
          path,
          JSON.stringify({
            ...value,
            registry: {
              registry_revision: 1,
              families: [
                {
                  schema_id: "review-verdict",
                  readable_versions: [],
                  writable_version: 1,
                  migration_ref: null,
                },
              ],
            },
          }),
        );
        before = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: install(EMPTY),
      expectUpdateError: (error, { consumerRoot }) => {
        expect(String(error)).toContain(INCOMPATIBLE);
        expect(String(error)).toContain("record-schema-snapshot-invalid");
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-010: the setup path never reports rollback findings", async () => {
    for (const [initial, update, revision] of [
      [EMPTY, N, 1],
      [N, EMPTY, 3],
    ] as const) {
      await runner(initial)({
        beforeUpdate: ({ consumerRoot }) =>
          writeRecord(consumerRoot, `v${revision}.json`, revision),
        installUpdate: install(update),
        expectUpdateError: (error) => {
          expect(String(error)).toContain(INCOMPATIBLE);
          expect(String(error)).not.toMatch(/rollback-/);
        },
      });
    }
  });

  it.fails.each([
    "port",
    "renameSnapshot",
  ] as const)("CANDIDATE-U-RSUPG-014: snapshot publication failure (%s) keeps the prior pointer", async (where) => {
    let before: string[] = [];
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        before = snapshotRuntimeUpdateTree(consumerRoot);
        resetSnapshotIo(where === "renameSnapshot" ? ["renameSnapshot"] : []);
      },
      installUpdate: install(N, [], where === "port" ? "publishRecordSchemaSnapshot" : undefined),
      expectUpdateError: (error, { consumerRoot }) => {
        snapshotIo.enabled = false;
        expect(String(error)).not.toContain(INDETERMINATE);
        expect(pointerRenames()).toBe(0);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-015: a pre-rename pointer failure removes the snapshot this run created", async () => {
    const barriers: string[] = [];
    let before: string[] = [];
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        before = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: install(N, barriers, "atomicRenameActivePointerCAS"),
      expectUpdateError: (error, { consumerRoot }) => {
        // 本 port が snapshot を公開した後に CAS が失敗したことを前提として確かめる。
        const publish = barriers.indexOf("publishRecordSchemaSnapshot");
        expect(publish).toBeGreaterThanOrEqual(0);
        expect(publish).toBeLessThan(barriers.indexOf("atomicRenameActivePointerCAS"));
        expect(String(error)).not.toContain(INDETERMINATE);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  // 016 は「旧版の Release で setup を流し直す (同じ generation_id の再実体化)」。
  // 保持している bundle は使わない (保持 bundle からの戻しは consumer-runtime-rollback.md の update rollback)。
  it.fails("CANDIDATE-U-RSUPG-016: re-running setup with the old Release reuses the generation's snapshot", async () => {
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => writeRecord(consumerRoot, "v2.json", 2),
      installUpdate: install(N),
      afterUpdate: async ({ consumerRoot, priorPointer }) => {
        const files = snapshotFiles(consumerRoot);
        // A と B の snapshot がある (配線は切り替えの前に必ず公開する)。
        expect(files.length).toBeGreaterThanOrEqual(2);
        const stats = files.map((name) => {
          const path = join(snapshotDir(consumerRoot), name);
          return [readFileSync(path), statSync(path, { bigint: true }).mtimeNs] as const;
        });
        await expect(install(EMPTY)(fixture, { consumerRoot })).resolves.toMatchObject({
          status: "installed",
        });
        // 前提: 再実体化の bundle_path は初回と違い、sealActivationBundle で衝突しない。
        const again = runtimeUpdateActivePointer(consumerRoot);
        expect(again.bundlePath).not.toBe(priorPointer.bundlePath);
        files.forEach((name, index) => {
          const path = join(snapshotDir(consumerRoot), name);
          expect(readFileSync(path).equals(stats[index]?.[0] ?? Buffer.alloc(0))).toBe(true);
          expect(statSync(path, { bigint: true }).mtimeNs).toBe(stats[index]?.[1]);
        });
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-016: a re-materialized generation's snapshot with different content fails closed", async () => {
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => writeRecord(consumerRoot, "v2.json", 2),
      installUpdate: install(N),
      afterUpdate: async ({ consumerRoot, nextPointer }) => {
        const retained = snapshotFiles(consumerRoot).map((name) =>
          join(snapshotDir(consumerRoot), name),
        );
        const changed = retained.find((path) => {
          const value = JSON.parse(readFileSync(path, "utf8")) as { record_roots: string[] };
          return value.record_roots.length === 0;
        });
        if (!changed) throw new Error("expected the snapshot of the first generation");
        const value = JSON.parse(readFileSync(changed, "utf8")) as Record<string, unknown>;
        writeFileSync(
          changed,
          JSON.stringify({ ...value, record_roots: [".ut-tdd/records/other"] }),
        );
        const before = snapshotRuntimeUpdateTree(consumerRoot);
        const error = await install(EMPTY)(fixture, { consumerRoot }).then(
          () => undefined,
          (caught: unknown) => caught,
        );
        expect(String(error)).toContain(INCOMPATIBLE);
        expect(String(error)).toContain("record-schema-snapshot-invalid");
        expect(readFileSync(nextPointer.path).equals(nextPointer.bytes)).toBe(true);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-016: a pre-rename failure keeps the existing snapshot", async () => {
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => writeRecord(consumerRoot, "v2.json", 2),
      installUpdate: install(N),
      afterUpdate: async ({ consumerRoot }) => {
        const before = snapshotFiles(consumerRoot).map(
          (name) => [name, readFileSync(join(snapshotDir(consumerRoot), name))] as const,
        );
        expect(before.length).toBeGreaterThanOrEqual(2);
        const barriers: string[] = [];
        await expect(
          install(EMPTY, barriers, "atomicRenameActivePointerCAS")(fixture, { consumerRoot }),
        ).rejects.toThrow();
        expect(barriers).toContain("publishRecordSchemaSnapshot");
        expect(snapshotFiles(consumerRoot)).toEqual(before.map(([name]) => name));
        for (const [name, bytes] of before)
          expect(readFileSync(join(snapshotDir(consumerRoot), name)).equals(bytes), name).toBe(
            true,
          );
      },
    });
  });

  const dirFsyncPattern = /\/record-schema\/?$/;
  it.fails.each([
    "linux",
    "win32",
  ] as const)("CANDIDATE-U-RSUPG-017: snapshot publication order (%s)", async (platform) => {
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        resetSnapshotIo();
      },
      installUpdate: install(N, undefined, undefined, platform),
      afterUpdate: () => {
        snapshotIo.enabled = false;
        const events = snapshotIo.events;
        const at = (predicate: (event: (typeof events)[number]) => boolean) =>
          events.findIndex(predicate);
        const isJson = (path: string) => path.endsWith(".json") && !path.endsWith("/active.json");
        const open = at((e) => e.op === "open" && e.path.endsWith(".tmp") && e.flags.includes("x"));
        const write = at((e) => e.op === "write" && e.path.endsWith(".tmp"));
        const fsyncTemp = at((e) => e.op === "fsync" && e.path.endsWith(".tmp"));
        const close = at((e) => e.op === "close" && e.path.endsWith(".tmp"));
        const rename = at(
          (e) => e.op === "rename" && e.from.endsWith(".tmp") && e.to.endsWith(".json"),
        );
        const fsyncDir = at((e) => e.op === "fsync" && dirFsyncPattern.test(e.path));
        const pointer = at((e) => e.op === "rename" && e.to.endsWith("/activation/active.json"));
        const publishedOpens = events
          .map((e, index) => ({ e, index }))
          .filter(({ e }) => e.op === "open" && isJson(e.path));
        const order = [open, write, fsyncTemp, close, rename];
        if (platform === "win32") {
          // 段 3a: rename の後、directory の fsync の前に "r+" の open → fsync → close が 1 組。
          expect(publishedOpens).toHaveLength(1);
          const published = publishedOpens[0];
          expect(published?.e).toMatchObject({ flags: "r+" });
          const fsyncFile = at((e) => e.op === "fsync" && isJson(e.path));
          const closeFile = at((e) => e.op === "close" && isJson(e.path));
          expect(events.filter((e) => e.op === "fsync" && isJson(e.path))).toHaveLength(1);
          order.push(published?.index ?? -1, fsyncFile, closeFile);
        } else {
          expect(publishedOpens).toEqual([]);
        }
        order.push(fsyncDir, pointer);
        expect(order.every((index) => index >= 0)).toBe(true);
        expect([...order].sort((left, right) => left - right)).toEqual(order);
        // win32 系でも directory の fsync を呼ぶ (許容は失敗したときだけ)。
        expect(events.filter((e) => e.op === "fsync" && dirFsyncPattern.test(e.path))).toHaveLength(
          1,
        );
        expect(
          events.filter(
            (e) => e.op === "rename" && e.from.endsWith(".tmp") && !e.to.endsWith(".tmp"),
          ),
        ).toHaveLength(1);
        expect(events.filter((e) => e.op === "write" && isJson(e.path))).toEqual([]);
      },
    });
  });

  // outcome: plain = 通常の非 0、indeterminate = consumer_runtime_indeterminate、success = exit 0。
  // dirFsyncs: 期待する directory の fsync の回数 (null = 検査しない)。removal: 公開済み snapshot の削除が試みられる。
  interface Case018 {
    readonly label: string;
    readonly platform: Platform;
    readonly faults: SnapshotFault[];
    readonly outcome: "plain" | "indeterminate" | "success";
    readonly dirFsyncs: number | null;
    readonly removal: boolean;
  }
  const c = (
    label: string,
    platform: Platform,
    faults: SnapshotFault[],
    outcome: Case018["outcome"],
    dirFsyncs: number | null,
    removal: boolean,
  ): Case018 => ({ label, platform, faults, outcome, dirFsyncs, removal });
  const step018: Case018[] = [
    c("(a)(i) temp fsync", "linux", ["fsyncTemp"], "plain", null, false),
    c(
      "(a)(ii) temp fsync + temp removal",
      "linux",
      ["fsyncTemp", "removeTemp"],
      "indeterminate",
      null,
      false,
    ),
    c("(b)(i) rename", "linux", ["renameSnapshot"], "plain", null, false),
    c(
      "(b)(ii) rename + temp removal",
      "linux",
      ["renameSnapshot", "removeTemp"],
      "indeterminate",
      null,
      false,
    ),
    c("(c)(i) directory fsync", "linux", ["fsyncDirectory"], "plain", 2, true),
    c(
      "(c)(ii) directory fsync + snapshot removal",
      "linux",
      ["fsyncDirectory", "removeSnapshot"],
      "indeterminate",
      null,
      true,
    ),
    c(
      "(c)(iii) directory fsync + re-fsync",
      "linux",
      ["fsyncDirectory", "refsyncDirectory"],
      "indeterminate",
      2,
      true,
    ),
    // r4 (c-p): POSIX は EPERM を許容しない。
    c("(c-p) linux directory fsync EPERM", "linux", ["fsyncDirectoryEperm"], "plain", 2, true),
    // r4 (c-w1): win32 の directory fsync の EPERM は満たしたとみなす (成功。削除も再 fsync もしない)。
    c(
      "(c-w1) win32 directory fsync EPERM is tolerated",
      "win32",
      ["fsyncDirectoryEperm"],
      "success",
      1,
      false,
    ),
    // r4 (c-w2): win32 の EIO は許容しない。POSIX 系の (i)(ii)(iii) と同じ。
    c("(c-w2)(i) win32 directory fsync EIO", "win32", ["fsyncDirectory"], "plain", 2, true),
    c(
      "(c-w2)(ii) win32 directory fsync EIO + snapshot removal",
      "win32",
      ["fsyncDirectory", "removeSnapshot"],
      "indeterminate",
      null,
      true,
    ),
    c(
      "(c-w2)(iii) win32 directory fsync EIO + re-fsync",
      "win32",
      ["fsyncDirectory", "refsyncDirectory"],
      "indeterminate",
      2,
      true,
    ),
    // r4 (c-w3): open の段の EPERM は許容しない (片付けの再 fsync を含み、通常の非 0)。
    c("(c-w3) win32 directory open EPERM", "win32", ["openDirectoryEperm"], "plain", 1, true),
    // r4 (c-w4): 削除の後の再 fsync (purpose delete) の EPERM は win32 でも許容しない。
    c(
      "(c-w4) win32 re-fsync after delete EPERM",
      "win32",
      ["fsyncDirectory", "refsyncDirectoryEperm"],
      "indeterminate",
      2,
      true,
    ),
    // r4 (d): rename 先の file の fsync の失敗。(c) の (i)(ii) と同じ。
    c("(d)(i) win32 published-file fsync EIO", "win32", ["fsyncPublishedFile"], "plain", 1, true),
    c(
      "(d)(ii) win32 published-file fsync EIO + snapshot removal",
      "win32",
      ["fsyncPublishedFile", "removeSnapshot"],
      "indeterminate",
      null,
      true,
    ),
  ];
  // 準備の健全性 (非 it.fails): fixture の準備と spy の配線が壊れていれば、ここで落ちる。
  // 上の it.fails 群が「準備の失敗」で偶然通ることを防ぐ。配線 (gate) が無い現状でも成立する。
  it("018 preflight: the fixture prepares, the spy records, and an update runs", async () => {
    let prepared = false;
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        resetSnapshotIo();
        prepared = true;
      },
      installUpdate: install(N, undefined, undefined, "win32"),
      afterUpdate: () => {
        snapshotIo.enabled = false;
        expect(prepared).toBe(true);
        expect(snapshotIo.events.some((e) => e.op === "rename")).toBe(true);
        expect(snapshotIo.fired).toEqual([]);
      },
    });
  });

  // 注入の健全性 (非 it.fails): spy 単体で、設定した失敗が実際に発火し、符号と発火列が記録される。
  it("018 injection soundness: the spy fires the configured faults and logs them in order", () => {
    const dir = mkdtempSync(join(tmpdir(), "rsupg-spy-"));
    try {
      const snapDir = join(dir, "runtime", "record-schema");
      mkdirSync(snapDir, { recursive: true });
      resetSnapshotIo(["fsyncTemp", "fsyncDirectoryEperm"]);
      const tmpFd = openSync(join(snapDir, "g.json.tmp"), "wx");
      expect(() => fsyncSync(tmpFd)).toThrow(/injected fsyncTemp/);
      closeSync(tmpFd);
      const dirFd = openSync(snapDir, "r");
      let code: unknown;
      try {
        fsyncSync(dirFd);
      } catch (error) {
        code = (error as { code?: string }).code;
      }
      closeSync(dirFd);
      snapshotIo.enabled = false;
      expect(code).toBe("EPERM");
      expect(snapshotIo.fired).toEqual(["fsyncTemp", "fsyncDirectoryEperm"]);
    } finally {
      snapshotIo.enabled = false;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.fails.each(step018)("CANDIDATE-U-RSUPG-018: $label", async (spec) => {
    const { platform, faults, outcome, dirFsyncs, removal } = spec;
    let before: string[] = [];
    let pointerBefore: Buffer | undefined;
    let snapshotsBefore: string[] = [];
    const check = (consumerRoot: string, priorPointerPath: string, error?: unknown) => {
      snapshotIo.enabled = false;
      const events = snapshotIo.events;
      const removeAt = events.findIndex((e) => e.op === "remove" && e.path.endsWith(".json"));
      // 注入した失敗が実際に、指定した順と回数で発火した (別の早い失敗で通っていない)。
      expect(snapshotIo.fired).toEqual(faults);
      // 一時ファイルの fsync は必ず 1 回試みられる (a は注入した失敗で失敗する)。
      const tempFsyncs = events.filter((e) => e.op === "fsync" && e.path.endsWith(".tmp"));
      expect(tempFsyncs).toHaveLength(1);
      if (spec.label.startsWith("(a)") || spec.label.startsWith("(b)")) {
        // a・b は一時ファイルの削除が試みられる ((ii) では削除の失敗が発火済み)。
        expect(events.some((e) => e.op === "remove" && e.path.endsWith(".tmp"))).toBe(true);
      }
      if (outcome === "success") {
        expect(readFileSync(priorPointerPath).equals(pointerBefore ?? Buffer.alloc(0))).toBe(false);
        expect(pointerRenames()).toBe(1);
        expect(removeAt).toBe(-1);
        // 初回の install (旧世代) の snapshot は残り、今回の世代の snapshot がちょうど 1 つ増える。
        const after = snapshotFiles(consumerRoot).filter((f) => f.endsWith(".json"));
        const added = after.filter((f) => !snapshotsBefore.includes(f));
        expect(snapshotsBefore.every((f) => after.includes(f))).toBe(true);
        expect(added).toHaveLength(1);
        const content = JSON.parse(
          readFileSync(join(snapshotDir(consumerRoot), added[0] ?? ""), "utf8"),
        ) as { registry: unknown; record_roots: unknown };
        expect(content).toMatchObject({ registry: registryN(), record_roots: [ROOT] });
        const dirFsync = events.findIndex((e) => e.op === "fsync" && dirFsyncPattern.test(e.path));
        const pointer = events.findIndex(
          (e) => e.op === "rename" && e.to.endsWith("/activation/active.json"),
        );
        expect(dirFsync).toBeGreaterThanOrEqual(0);
        expect(pointer).toBeGreaterThan(dirFsync);
      } else {
        expect(pointerRenames()).toBe(0);
        expect(readFileSync(priorPointerPath).equals(pointerBefore ?? Buffer.alloc(0))).toBe(true);
        if (outcome === "indeterminate") {
          expect(String(error)).toContain(INDETERMINATE);
        } else {
          expect(String(error)).not.toContain(INDETERMINATE);
          expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
        }
        if (removal) {
          expect(removeAt).toBeGreaterThanOrEqual(0);
          if (dirFsyncs !== null) {
            expect(snapshotIo.directoryFsyncs).toBe(dirFsyncs);
            const refsync = events.findLastIndex(
              (e) => e.op === "fsync" && dirFsyncPattern.test(e.path),
            );
            expect(refsync).toBeGreaterThan(removeAt);
          }
        }
      }
      if (dirFsyncs !== null && outcome === "success")
        expect(snapshotIo.directoryFsyncs).toBe(dirFsyncs);
    };
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot, priorPointer }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        before = snapshotRuntimeUpdateTree(consumerRoot);
        pointerBefore = priorPointer.bytes;
        snapshotsBefore = snapshotFiles(consumerRoot).filter((f) => f.endsWith(".json"));
        resetSnapshotIo(faults);
      },
      installUpdate: install(N, undefined, undefined, platform),
      ...(outcome === "success"
        ? {
            afterUpdate: ({
              consumerRoot,
              priorPointer,
            }: {
              consumerRoot: string;
              priorPointer: { path: string };
            }) => check(consumerRoot, priorPointer.path),
          }
        : {
            expectUpdateError: (
              error: unknown,
              {
                consumerRoot,
                priorPointer,
              }: { consumerRoot: string; priorPointer: { path: string } },
            ) => check(consumerRoot, priorPointer.path, error),
          }),
    });
  });
});
