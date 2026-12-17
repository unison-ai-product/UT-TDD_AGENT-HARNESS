import { randomUUID } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GATE_RUN_EVIDENCE_ROOT,
  GATE_RUN_EVIDENCE_SCHEMA_ID,
  GATE_RUN_EVIDENCE_SCHEMA_REVISION,
  GATE_RUN_TMP_PREFIX,
} from "./run-evidence-envelope.ts";

/** envelope 導入前の writer が必ず書いていた key (L6 record-schema-update-gate.md §13)。 */
export const GATE_RUN_LEGACY_REQUIRED_KEYS = ["gate_run_id", "gate_id", "checked_at"] as const;

/** consumer root から root までの各段が、リンクでない通常の directory か (lstat の失敗は呼び出し側で扱う)。 */
function rootIsPlainDirectoryChain(consumerRoot: string): boolean {
  let ancestor = consumerRoot;
  for (const segment of GATE_RUN_EVIDENCE_ROOT.split("/")) {
    ancestor = join(ancestor, segment);
    const stat = lstatSync(ancestor);
    if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
  }
  return true;
}

/** リンクでない通常の file か。lstat できなければ false。 */
function isPlainFile(path: string): boolean {
  try {
    const stat = lstatSync(path);
    return !stat.isSymbolicLink() && stat.isFile();
  } catch {
    return false;
  }
}

/**
 * envelope の無い過去の gate 実行の証跡に envelope を加算する (idempotent、CANDIDATE-U-RSUPG-021)。
 * 対象は root 直下の `.json` で、`schema_id` と `schema_revision` の両方が無く、`schema_version === 1` で、
 * 必須 key の全部が string で、のものだけ。root・その祖先 (consumer root より下)・各 entry のリンクはたどらず、
 * root までの各段が通常の directory で entry が通常の file のときだけ書く (列挙が拒否する配置には書かない)。
 * 呼ぶのは「更新の FROM が envelope の writer より前」と判定された 1 回の更新だけで、記録の内容では過去かどうかを識別しない (L6 §13)。それ以外は書き換えない。書き換えた file の相対 path を返す。
 */
export function backfillGateRunEnvelopes(consumerRoot: string): string[] {
  const dir = join(consumerRoot, GATE_RUN_EVIDENCE_ROOT);
  let names: string[];
  try {
    if (!rootIsPlainDirectoryChain(consumerRoot)) return [];
    names = readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const changed: string[] = [];
  for (const name of names) {
    const path = join(dir, name);
    if (!isPlainFile(path)) continue;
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
      !GATE_RUN_LEGACY_REQUIRED_KEYS.every((key) => typeof record[key] === "string")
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
