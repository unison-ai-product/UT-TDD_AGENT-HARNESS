import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";

export type SetupFileSnapshot = { readonly bytes: Buffer; readonly mode: number } | null;
export type SetupSnapshot = {
  readonly files: ReadonlyMap<string, SetupFileSnapshot>;
  readonly directories: ReadonlyMap<string, { readonly exists: boolean; readonly mode?: number }>;
};
export type ReadRegularSetupFile = (path: string) =>
  | { readonly kind: "absent" }
  | { readonly kind: "not-regular" }
  | {
      readonly kind: "file";
      readonly bytes: Buffer;
      readonly mode: number;
    };

export function captureConsumerSetupFiles(
  repoRoot: string,
  relativePaths: readonly string[],
  readRegularFile: ReadRegularSetupFile,
): SetupSnapshot {
  const files = new Map<string, SetupFileSnapshot>();
  const directories = new Map<string, { readonly exists: boolean; readonly mode?: number }>();
  for (const relativePath of relativePaths) {
    const path = resolve(repoRoot, relativePath);
    const file = readRegularFile(path);
    if (file.kind === "not-regular") throw new Error("consumer_runtime_setup_snapshot");
    files.set(path, file.kind === "absent" ? null : { bytes: file.bytes, mode: file.mode });
    let parent = dirname(path);
    while (parent !== resolve(repoRoot) && parent !== dirname(parent)) {
      if (!directories.has(parent)) {
        if (!existsSync(parent)) directories.set(parent, { exists: false });
        else {
          const stat = statSync(parent);
          if (!stat.isDirectory()) throw new Error("consumer_runtime_setup_snapshot");
          directories.set(parent, { exists: true, mode: stat.mode & 0o777 });
        }
      }
      parent = dirname(parent);
    }
  }
  return { files, directories };
}

export function restoreConsumerSetupFiles(snapshot: SetupSnapshot): void {
  for (const [path, value] of snapshot.files) {
    if (value === null) {
      rmSync(path, { recursive: true, force: true });
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value.bytes, { mode: value.mode });
    chmodSync(path, value.mode);
  }
  for (const [path, value] of [...snapshot.directories.entries()].sort(
    ([left], [right]) => right.length - left.length,
  )) {
    if (!value.exists) {
      if (existsSync(path) && statSync(path).isDirectory() && readdirSync(path).length === 0)
        rmSync(path, { recursive: false, force: true });
      continue;
    }
    mkdirSync(path, { recursive: true });
    chmodSync(path, value.mode ?? 0o755);
  }
}
