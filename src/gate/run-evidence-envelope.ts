/**
 * gate 実行の証跡の記録の版 (UTV4-AC-095、L6 record-schema-update-gate.md §13)。
 * writer (`run-evidence.ts`) と記録の列挙 (`src/records/record-inventory.ts`) が共有する定数。
 * 依存を持たない (consumer runtime の bundle に同梱される側から import できるようにする)。
 */
export const GATE_RUN_EVIDENCE_SCHEMA_ID = "gate-run-evidence";
export const GATE_RUN_EVIDENCE_SCHEMA_REVISION = 1;
export const GATE_RUN_EVIDENCE_ROOT = ".ut-tdd/gate_runs";
/** writer の atomic write の一時ファイルの prefix。記録の列挙はこの prefix を記録として数えない。 */
export const GATE_RUN_TMP_PREFIX = ".tmp-";
/**
 * envelope 導入の期限。`checked_at` がこれより前の記録だけが「envelope 導入前の過去の記録」で、
 * backfill の対象になる。以後に書かれた envelope の無い記録は writer の退行であり補わない (L6 §13)。
 */
export const GATE_RUN_ENVELOPE_CUTOFF = "2026-12-19T00:00:00.000Z";
