import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { backfillGateRunEnvelopes } from "../gate/run-evidence-backfill.ts";
import { GATE_RUN_EVIDENCE_SCHEMA_ID } from "../gate/run-evidence-envelope.ts";
import {
  checkRecordSchemaBeforeSwitch,
  compareCodePoints,
  errorCode,
  type InventoryFs,
  nodeSnapshotPublishFs,
  publishRecordSchemaSnapshot,
  RECORD_ROOTS,
  RECORD_SCHEMA_REGISTRY,
  type RecordSchemaConfig,
  type RecordSchemaInstallHooks,
  type RecordSchemaSnapshot,
  readRecordSchemaSnapshot,
  removePublishedRecordSchemaSnapshot,
  type SnapshotRead,
} from "./record-inventory.ts";
import { ConsumerRecordSchemaIncompatibilityError } from "./record-schema-install-error.ts";

/**
 * 更新の FROM (今動いている世代の snapshot) が envelope の writer より前か (L6 §13)。snapshot が無い、または
 * その登録簿に gate-run-evidence の family が無ければ、FROM の runtime は envelope を書いていない。
 * 記録の内容ではなく install の状態 (snapshot は更新ごとに記録の外へ公開される) だけで決める。
 */
function fromPredatesEnvelopeWriter(active: SnapshotRead): boolean {
  if (active.kind === "absent") return true;
  if (active.kind !== "ok") return false;
  return !active.snapshot.registry.families.some(
    (f) => f.schema_id === GATE_RUN_EVIDENCE_SCHEMA_ID,
  );
}

export function createRecordSchemaInstallHooks(input: {
  readonly config?: RecordSchemaConfig;
  readonly runtimeRoot: string;
  readonly consumerRoot: string;
  readonly operationId: string;
  readonly platform: NodeJS.Platform;
  readonly priorGeneration: () => string | undefined;
  readonly fault?: (barrier: string) => void;
}): RecordSchemaInstallHooks {
  const config = input.config ?? { registry: RECORD_SCHEMA_REGISTRY, roots: RECORD_ROOTS };
  const fs = nodeSnapshotPublishFs(input.platform);
  let published: ReturnType<typeof publishRecordSchemaSnapshot> | undefined;
  return {
    checkRecordSchema: () => {
      input.fault?.("checkRecordSchema");
      const generationId = input.priorGeneration();
      const activeSnapshot = generationId
        ? readRecordSchemaSnapshot({ runtimeRoot: input.runtimeRoot, generationId }, fs)
        : { kind: "absent" as const };
      if (fromPredatesEnvelopeWriter(activeSnapshot)) backfillGateRunEnvelopes(input.consumerRoot);
      const barriers = { count: 0 };
      const decision = checkRecordSchemaBeforeSwitch(
        {
          executingRegistry: config.registry,
          executingRoots: config.roots,
          activeSnapshot,
          consumerRoot: input.consumerRoot,
          runtimeRoot: input.runtimeRoot,
        },
        { fs: nodeInventoryFs(), gate: { proceed: () => (barriers.count += 1) } },
      );
      if (!decision.allowStart || barriers.count !== 1)
        throw new ConsumerRecordSchemaIncompatibilityError(decision.findings);
    },
    publishRecordSchemaSnapshot: (bundle) => {
      const snapshot: RecordSchemaSnapshot = {
        schema: "ut-tdd.record-schema-snapshot.v1",
        generation_id: bundle.identity.generation_id,
        registry: config.registry,
        record_roots: [...new Set(config.roots)].sort(compareCodePoints),
      };
      try {
        published = publishRecordSchemaSnapshot(
          { runtimeRoot: input.runtimeRoot, snapshot, operationId: input.operationId },
          fs,
        );
      } catch (error) {
        if (error instanceof Error && error.message === "record-schema-snapshot-invalid")
          throw new ConsumerRecordSchemaIncompatibilityError([
            { rule: "record-schema-snapshot-invalid", subject: "record-schema" },
          ]);
        throw error;
      }
      input.fault?.("publishRecordSchemaSnapshot");
    },
    cleanupPublishedRecordSchemaSnapshot: () => {
      if (!published) return;
      removePublishedRecordSchemaSnapshot(published, fs);
      published = undefined;
    },
  };
}

export function nodeInventoryFs(): InventoryFs {
  return {
    lstat(path) {
      try {
        const stat = lstatSync(path);
        if (stat.isSymbolicLink()) return "symlink";
        if (stat.isDirectory()) return "directory";
        if (stat.isFile()) return "file";
        return "other";
      } catch (error) {
        if (errorCode(error) === "ENOENT") return null;
        throw error;
      }
    },
    readdir: (path) => readdirSync(path),
    readFile: (path) => readFileSync(path, "utf8"),
  };
}
