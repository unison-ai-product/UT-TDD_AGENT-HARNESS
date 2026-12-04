/**
 * snapshot の公開 (L6 record-schema-update-gate.md §4 手順 5) の fs の呼び出しを記録し、
 * 1 か所に失敗を注入する spy。`<runtime_root>/record-schema/` と `active.json` に向く呼び出しだけを見る。
 */
export type SnapshotIoEvent =
  | { op: "open"; path: string; flags: string }
  | { op: "write"; path: string }
  | { op: "fsync"; path: string }
  | { op: "close"; path: string }
  | { op: "rename"; from: string; to: string }
  | { op: "remove"; path: string };

export type SnapshotFault =
  | "fsyncTemp"
  | "renameSnapshot"
  | "fsyncDirectory"
  | "removeTemp"
  | "removeSnapshot"
  | "refsyncDirectory";

export const snapshotIo = {
  enabled: false,
  events: [] as SnapshotIoEvent[],
  faults: new Set<SnapshotFault>(),
  directoryFsyncs: 0,
};

export function resetSnapshotIo(faults: SnapshotFault[] = []): void {
  snapshotIo.enabled = true;
  snapshotIo.events = [];
  snapshotIo.faults = new Set(faults);
  snapshotIo.directoryFsyncs = 0;
}

const norm = (value: unknown) => String(value).replaceAll("\\", "/");
const isSnapshotDir = (path: string) => /\/record-schema\/?$/.test(path);
const isSnapshotPath = (path: string) => /\/record-schema\//.test(path);
const isTemp = (path: string) => isSnapshotPath(path) && path.endsWith(".tmp");
const isPointer = (path: string) => path.endsWith("/activation/active.json");
const watched = (path: string) => isSnapshotDir(path) || isSnapshotPath(path) || isPointer(path);

export function createRecordSchemaSnapshotFsSpy(actual: typeof import("node:fs")) {
  const fdPaths = new Map<number, string>();
  const fail = (fault: SnapshotFault) => {
    const error = Object.assign(new Error(`injected ${fault}`), { code: "EIO" });
    throw error;
  };
  const remove = (target: unknown) => {
    const path = norm(target);
    if (snapshotIo.enabled && isSnapshotPath(path)) {
      snapshotIo.events.push({ op: "remove", path });
      if (isTemp(path) && snapshotIo.faults.has("removeTemp")) fail("removeTemp");
      if (!isTemp(path) && snapshotIo.faults.has("removeSnapshot")) fail("removeSnapshot");
    }
  };
  return {
    ...actual,
    openSync: ((path: unknown, flags?: unknown, mode?: unknown) => {
      const fd = actual.openSync(path as string, flags as string, mode as number);
      const p = norm(path);
      if (snapshotIo.enabled && watched(p)) {
        fdPaths.set(fd, p);
        snapshotIo.events.push({ op: "open", path: p, flags: String(flags ?? "r") });
      }
      return fd;
    }) as typeof actual.openSync,
    writeSync: ((fd: number, ...rest: unknown[]) => {
      const p = fdPaths.get(fd);
      if (snapshotIo.enabled && p) snapshotIo.events.push({ op: "write", path: p });
      return (actual.writeSync as (...args: unknown[]) => number)(fd, ...rest);
    }) as typeof actual.writeSync,
    writeFileSync: ((target: unknown, ...rest: unknown[]) => {
      const p = typeof target === "number" ? fdPaths.get(target) : norm(target);
      if (snapshotIo.enabled && p && watched(p)) snapshotIo.events.push({ op: "write", path: p });
      return (actual.writeFileSync as (...args: unknown[]) => void)(target, ...rest);
    }) as typeof actual.writeFileSync,
    fsyncSync: ((fd: number) => {
      const p = fdPaths.get(fd);
      if (snapshotIo.enabled && p) {
        snapshotIo.events.push({ op: "fsync", path: p });
        if (isTemp(p) && snapshotIo.faults.has("fsyncTemp")) fail("fsyncTemp");
        if (isSnapshotDir(p)) {
          snapshotIo.directoryFsyncs += 1;
          if (snapshotIo.directoryFsyncs === 1 && snapshotIo.faults.has("fsyncDirectory"))
            fail("fsyncDirectory");
          if (snapshotIo.directoryFsyncs === 2 && snapshotIo.faults.has("refsyncDirectory"))
            fail("refsyncDirectory");
        }
      }
      return actual.fsyncSync(fd);
    }) as typeof actual.fsyncSync,
    closeSync: ((fd: number) => {
      const p = fdPaths.get(fd);
      if (snapshotIo.enabled && p) snapshotIo.events.push({ op: "close", path: p });
      fdPaths.delete(fd);
      return actual.closeSync(fd);
    }) as typeof actual.closeSync,
    renameSync: ((from: unknown, to: unknown) => {
      const f = norm(from);
      const t = norm(to);
      if (snapshotIo.enabled && (watched(f) || watched(t))) {
        snapshotIo.events.push({ op: "rename", from: f, to: t });
        if (isTemp(f) && isSnapshotPath(t) && snapshotIo.faults.has("renameSnapshot"))
          fail("renameSnapshot");
      }
      return actual.renameSync(from as string, to as string);
    }) as typeof actual.renameSync,
    rmSync: ((target: unknown, options?: unknown) => {
      remove(target);
      return actual.rmSync(target as string, options as never);
    }) as typeof actual.rmSync,
    unlinkSync: ((target: unknown) => {
      remove(target);
      return actual.unlinkSync(target as string);
    }) as typeof actual.unlinkSync,
  };
}

/** 記録した events から、pointer の rename (active.json を移動先とする) を数える。 */
export function pointerRenames(): number {
  return snapshotIo.events.filter((event) => event.op === "rename" && isPointer(event.to)).length;
}
