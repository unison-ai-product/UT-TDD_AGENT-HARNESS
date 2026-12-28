/** review custody の audit (JSONL) に追記する 1 行の形。 */
import type { ReviewFamily } from "../shared/review-family.ts";

export interface ReviewCustodyAuditEvent {
  readonly kind:
    | "attempt_execution_failed"
    | "attempt_verdict_rejected"
    | "attempt_outcome_conflict"
    | "attempt_completed"
    | "superseded_attempt"
    | "cleanup_pending";
  readonly requestDigest: string;
  readonly attempt: number;
  readonly exactHead: string;
  readonly verdictPath: string;
  readonly recordedAt: string;
  readonly reason: string;
  readonly provider?: ReviewFamily;
  readonly model?: string;
  readonly receiptDigest?: string;
  readonly exitCode?: number;
  readonly verdictDigest?: string;
  /** sha256 of the exact bytes committed to the review receipt path. */
  readonly receiptFileDigest?: string;
  readonly oldAttemptDigest?: string;
  readonly supersededAttempt?: number;
  /** attempt_completed の PR 番号と blocking 指摘。blind の再検対象を導く根拠。 */
  readonly pr?: number;
  readonly blockingFindings?: readonly string[];
}
