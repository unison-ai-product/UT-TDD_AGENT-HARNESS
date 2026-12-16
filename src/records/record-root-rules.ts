import {
  GATE_RUN_EVIDENCE_ROOT,
  GATE_RUN_EVIDENCE_SCHEMA_ID,
  GATE_RUN_EVIDENCE_SCHEMA_REVISION,
  GATE_RUN_TMP_PREFIX,
} from "../gate/run-evidence-envelope.ts";

/**
 * 置き場ごとの列挙の規則 (L6 record-schema-update-gate.md §13)。宣言の無い置き場は規則なしで数える。
 * - `transient_prefix`: root 直下の通常の file でこの prefix で始まるものは記録ではない (atomic write の中間物)。
 * - `legacy`: envelope の無い `.json` のうち、最上位の `schema_version` が `schema_version` に等しいものを
 *   その family の `schema_revision` の記録として数える (書き換えない)。
 */
export interface RecordRootRule {
  readonly transient_prefix?: string;
  readonly legacy?: {
    readonly schema_id: string;
    readonly schema_version: number;
    readonly schema_revision: number;
  };
}
export const RECORD_ROOT_RULES: Readonly<Record<string, RecordRootRule>> = {
  [GATE_RUN_EVIDENCE_ROOT]: {
    transient_prefix: GATE_RUN_TMP_PREFIX,
    legacy: {
      schema_id: GATE_RUN_EVIDENCE_SCHEMA_ID,
      schema_version: 1,
      schema_revision: GATE_RUN_EVIDENCE_SCHEMA_REVISION,
    },
  },
};
