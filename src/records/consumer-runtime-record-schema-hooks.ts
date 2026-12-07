import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  createRecordSchemaInstallHooks,
  type RecordSchemaConfig,
  type RecordSchemaInstallHooks,
} from "./record-inventory.ts";

export function previousRecordGeneration(input: {
  readonly runtimeRoot: string;
  readonly pointerBytes: Uint8Array | undefined;
  readonly parsePointer: (bytes: Uint8Array) => Record<string, string>;
}): string | undefined {
  if (!input.pointerBytes) return undefined;
  const bundlePath = input.parsePointer(input.pointerBytes).bundle_path;
  if (typeof bundlePath !== "string") throw new Error("consumer_runtime_identity_mismatch");
  const rel = relative(resolve(input.runtimeRoot), bundlePath);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new Error("consumer_runtime_identity_mismatch");
  const manifest = JSON.parse(readFileSync(join(bundlePath, "bundle-manifest.json"), "utf8")) as {
    identity?: { generation_id?: unknown };
  };
  if (typeof manifest.identity?.generation_id !== "string")
    throw new Error("consumer_runtime_identity_mismatch");
  return manifest.identity.generation_id;
}

export function createConsumerNodeRuntimeRecordSchemaHooks(input: {
  readonly identity: {
    readonly runtime_root: string;
    readonly consumer_root: string;
    readonly operation_id: string;
  };
  readonly options: {
    readonly recordSchema?: RecordSchemaConfig;
    readonly platform?: NodeJS.Platform;
  };
  readonly state: { readonly prior: { readonly bytes: Uint8Array } | null };
  readonly parsePointerSnapshot: (bytes: Uint8Array) => Record<string, string>;
  readonly fault: (barrier: string) => void;
}): RecordSchemaInstallHooks {
  return createRecordSchemaInstallHooks({
    config: input.options.recordSchema,
    runtimeRoot: input.identity.runtime_root,
    consumerRoot: input.identity.consumer_root,
    operationId: input.identity.operation_id,
    platform: input.options.platform ?? process.platform,
    priorGeneration: () =>
      previousRecordGeneration({
        runtimeRoot: input.identity.runtime_root,
        pointerBytes: input.state.prior?.bytes,
        parsePointer: input.parsePointerSnapshot,
      }),
    fault: input.fault,
  });
}
