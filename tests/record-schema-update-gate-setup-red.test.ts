import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import * as setupApi from "../src/setup/index.ts";
import {
  createRuntimeUpdateFixture,
  type RuntimeFixture,
  removeRuntimeUpdateFixtureTree,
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

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const { createRecordSchemaSnapshotFsSpy } = await import(
    "./support/record-schema-update-gate-fs-spy.ts"
  );
  return createRecordSchemaSnapshotFsSpy(actual);
});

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

  const install =
    (wiring: Wiring, barriers?: string[], failAt?: string) =>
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
    let before: string[] = [];
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        before = snapshotRuntimeUpdateTree(consumerRoot);
      },
      installUpdate: install(N, [], "atomicRenameActivePointerCAS"),
      expectUpdateError: (error, { consumerRoot }) => {
        expect(String(error)).not.toContain(INDETERMINATE);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-016: returning to a retained generation reuses its snapshot", async () => {
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => writeRecord(consumerRoot, "v2.json", 2),
      installUpdate: install(N),
      afterUpdate: async ({ consumerRoot }) => {
        const files = snapshotFiles(consumerRoot);
        const stats = files.map((name) => {
          const path = join(snapshotDir(consumerRoot), name);
          return [readFileSync(path), statSync(path, { bigint: true }).mtimeNs] as const;
        });
        await install(EMPTY)(fixture, { consumerRoot });
        files.forEach((name, index) => {
          const path = join(snapshotDir(consumerRoot), name);
          expect(readFileSync(path).equals(stats[index]?.[0] ?? Buffer.alloc(0))).toBe(true);
          expect(statSync(path, { bigint: true }).mtimeNs).toBe(stats[index]?.[1]);
        });
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-016: a retained generation's snapshot with different content fails closed", async () => {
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
        if (!changed) throw new Error("expected the retained snapshot of the first generation");
        const value = JSON.parse(readFileSync(changed, "utf8")) as Record<string, unknown>;
        writeFileSync(
          changed,
          JSON.stringify({ ...value, record_roots: [".ut-tdd/records/other"] }),
        );
        const before = snapshotRuntimeUpdateTree(consumerRoot);
        await expect(install(EMPTY)(fixture, { consumerRoot })).rejects.toThrow(
          /consumer_runtime_record_schema_incompatible[sS]*record-schema-snapshot-invalid|record-schema-snapshot-invalid[sS]*consumer_runtime_record_schema_incompatible/,
        );
        expect(readFileSync(nextPointer.path).equals(nextPointer.bytes)).toBe(true);
        expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-016: a pre-rename failure keeps a retained snapshot", async () => {
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => writeRecord(consumerRoot, "v2.json", 2),
      installUpdate: install(N),
      afterUpdate: async ({ consumerRoot }) => {
        const before = snapshotFiles(consumerRoot).map(
          (name) => [name, readFileSync(join(snapshotDir(consumerRoot), name))] as const,
        );
        await expect(
          install(EMPTY, [], "atomicRenameActivePointerCAS")(fixture, { consumerRoot }),
        ).rejects.toThrow();
        for (const [name, bytes] of before)
          expect(readFileSync(join(snapshotDir(consumerRoot), name)).equals(bytes), name).toBe(
            true,
          );
      },
    });
  });

  it.fails("CANDIDATE-U-RSUPG-017: snapshot publication follows write, fsync, rename, directory fsync", async () => {
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        resetSnapshotIo();
      },
      installUpdate: install(N),
      afterUpdate: () => {
        snapshotIo.enabled = false;
        const events = snapshotIo.events;
        const at = (predicate: (event: (typeof events)[number]) => boolean) =>
          events.findIndex(predicate);
        const open = at((e) => e.op === "open" && e.path.endsWith(".tmp") && e.flags.includes("x"));
        const write = at((e) => e.op === "write" && e.path.endsWith(".tmp"));
        const fsyncTemp = at((e) => e.op === "fsync" && e.path.endsWith(".tmp"));
        const close = at((e) => e.op === "close" && e.path.endsWith(".tmp"));
        const rename = at(
          (e) => e.op === "rename" && e.from.endsWith(".tmp") && e.to.endsWith(".json"),
        );
        const fsyncDir = at((e) => e.op === "fsync" && /\/record-schema\/?$/.test(e.path));
        const pointer = at((e) => e.op === "rename" && e.to.endsWith("/activation/active.json"));
        const order = [open, write, fsyncTemp, close, rename, fsyncDir, pointer];
        expect(order.every((index) => index >= 0)).toBe(true);
        expect([...order].sort((left, right) => left - right)).toEqual(order);
        expect(
          events.filter(
            (e) => e.op === "rename" && e.from.endsWith(".tmp") && !e.to.endsWith(".tmp"),
          ),
        ).toHaveLength(1);
        expect(events.filter((e) => e.op === "write" && e.path.endsWith(".json"))).toEqual([]);
      },
    });
  });

  const step018: [string, SnapshotFault[], boolean][] = [
    ["(a)(i) temp fsync", ["fsyncTemp"], false],
    ["(a)(ii) temp fsync + temp removal", ["fsyncTemp", "removeTemp"], true],
    ["(b)(i) rename", ["renameSnapshot"], false],
    ["(b)(ii) rename + temp removal", ["renameSnapshot", "removeTemp"], true],
    ["(c)(i) directory fsync", ["fsyncDirectory"], false],
    ["(c)(ii) directory fsync + snapshot removal", ["fsyncDirectory", "removeSnapshot"], true],
    ["(c)(iii) directory fsync + re-fsync", ["fsyncDirectory", "refsyncDirectory"], true],
  ];
  it.fails.each(step018)("CANDIDATE-U-RSUPG-018: %s", async (label, faults, indeterminate) => {
    let before: string[] = [];
    let pointerBefore: Buffer | undefined;
    await runner(EMPTY)({
      beforeUpdate: ({ consumerRoot, priorPointer }) => {
        writeRecord(consumerRoot, "v2.json", 2);
        before = snapshotRuntimeUpdateTree(consumerRoot);
        pointerBefore = priorPointer.bytes;
        resetSnapshotIo(faults);
      },
      installUpdate: install(N),
      expectUpdateError: (error, { consumerRoot, priorPointer }) => {
        snapshotIo.enabled = false;
        expect(pointerRenames()).toBe(0);
        expect(readFileSync(priorPointer.path).equals(pointerBefore ?? Buffer.alloc(0))).toBe(true);
        const tempFsyncs = snapshotIo.events.filter(
          (e) => e.op === "fsync" && e.path.endsWith(".tmp"),
        );
        expect(tempFsyncs.length).toBeLessThanOrEqual(1);
        if (indeterminate) {
          expect(String(error)).toContain(INDETERMINATE);
        } else {
          expect(String(error)).not.toContain(INDETERMINATE);
          expect(snapshotRuntimeUpdateTree(consumerRoot)).toEqual(before);
        }
        if (label.startsWith("(c)")) {
          const removal = snapshotIo.events.findIndex(
            (e) => e.op === "remove" && e.path.endsWith(".json"),
          );
          expect(removal).toBeGreaterThanOrEqual(0);
          if (label !== "(c)(ii) directory fsync + snapshot removal") {
            expect(snapshotIo.directoryFsyncs).toBe(2);
            const refsync = snapshotIo.events.findLastIndex(
              (e) => e.op === "fsync" && /\/record-schema\/?$/.test(e.path),
            );
            expect(refsync).toBeGreaterThan(removal);
          }
        }
      },
    });
  });
});
