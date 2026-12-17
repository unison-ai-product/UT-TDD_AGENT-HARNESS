import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GATE_RUN_ENVELOPE_CUTOFF,
  GATE_RUN_EVIDENCE_ROOT,
  GATE_RUN_EVIDENCE_SCHEMA_ID,
  GATE_RUN_EVIDENCE_SCHEMA_REVISION,
  GATE_RUN_TMP_PREFIX,
} from "./run-evidence-envelope.ts";

/** envelope 導入前の writer が必ず書いていた key (L6 record-schema-update-gate.md §13)。 */
export const GATE_RUN_LEGACY_REQUIRED_KEYS = ["gate_run_id", "gate_id", "checked_at"] as const;

/**
 * envelope の無い過去の gate 実行の証跡に envelope を加算する (idempotent、CANDIDATE-U-RSUPG-021)。
 * 対象は root 直下の `.json` で、`schema_id` と `schema_revision` の両方が無く、`schema_version === 1` で、
 * 必須 key の全部が string で、`checked_at` が `GATE_RUN_ENVELOPE_CUTOFF` より前のものだけ。それ以外は書き換えない。書き換えた file の相対 path を返す。
 */
export function backfillGateRunEnvelopes(consumerRoot: string): string[] {
  const dir = join(consumerRoot, GATE_RUN_EVIDENCE_ROOT);
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const changed: string[] = [];
  for (const name of names) {
    const path = join(dir, name);
    let value: unknown;
    try {
      value = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      continue;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    if (
      record.schema_id !== undefined ||
      record.schema_revision !== undefined ||
      record.schema_version !== 1 ||
      !GATE_RUN_LEGACY_REQUIRED_KEYS.every((key) => typeof record[key] === "string") ||
      !(Date.parse(record.checked_at as string) < Date.parse(GATE_RUN_ENVELOPE_CUTOFF))
    )
      continue;
    const next = {
      schema_id: GATE_RUN_EVIDENCE_SCHEMA_ID,
      schema_revision: GATE_RUN_EVIDENCE_SCHEMA_REVISION,
      ...record,
    };
    const temporary = join(dir, `${GATE_RUN_TMP_PREFIX}${randomUUID()}`);
    writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
    });
    renameSync(temporary, path);
    changed.push(`${GATE_RUN_EVIDENCE_ROOT}/${name}`);
  }
  return changed;
}
