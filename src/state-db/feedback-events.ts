import { stableId as defaultStableId } from "../stable-id.ts";
import type { HarnessDb } from "./index.ts";
import { upsertRow } from "./index.ts";
import { detectorRouteCandidateAction } from "./route-candidate-review.ts";

export interface FeedbackEvent {
  feedback_event_id: string;
  finding_id: string;
  plan_id: string;
  source_table: string;
  source_id: string;
  source_generation: string;
  source_color: string;
  signal_type: string;
  severity: string;
  status: string;
  next_action: string;
  created_at: string;
}

export interface EmitDbFeedbackEventsOptions {
  nowIso?: () => string;
  stableId?: (prefix: string, subject: string) => string;
  writeEvent?: (event: FeedbackEvent) => void;
}

function feedbackSignalSeverity(status: unknown): string {
  const normalized = String(status ?? "warn").toLowerCase();
  if (normalized === "fail" || normalized === "error") return normalized;
  if (normalized === "warn") return "warn";
  return "info";
}

interface EmitContext {
  makeId: (prefix: string, subject: string) => string;
  createdAt: string;
  push: (event: FeedbackEvent) => void;
}

function emitFindingFeedback(db: HarnessDb, ctx: EmitContext, excludedIds: Set<string>): void {
  for (const finding of db.prepare("SELECT * FROM findings WHERE status = 'open'").all()) {
    const findingId = String(finding.finding_id ?? "");
    if (excludedIds.has(findingId)) continue;
    const subject = String(finding.subject_id ?? finding.finding_id ?? "");
    const id = findingId || subject;
    ctx.push({
      feedback_event_id: ctx.makeId("feedback:finding", id),
      finding_id: findingId,
      plan_id: subject.startsWith("PLAN-") ? subject : "",
      source_table: "findings",
      source_id: id,
      source_generation: ctx.makeId(
        "feedback-generation",
        `findings:${id}:${String(finding.kind ?? "finding")}:${String(finding.severity ?? "warn")}:${subject}:${String(finding.source ?? "")}:${String(finding.evidence_path ?? "")}`,
      ),
      source_color: "",
      signal_type: String(finding.kind ?? "finding"),
      severity: String(finding.severity ?? "warn"),
      status: "open",
      next_action: `review finding ${finding.finding_id ?? subject}`,
      created_at: ctx.createdAt,
    });
  }
}

function emitDetectorCandidateFeedback(db: HarnessDb, ctx: EmitContext): Set<string> {
  const candidates = db
    .prepare(
      `SELECT route_candidate_id, source_table, source_id, finding_kind, severity, subject_id,
              filing_target_id, target_layer, target_sub_doc, candidate_status, reason
       FROM detector_route_candidates
       WHERE candidate_status IN ('non_ready', 'ready', 'open')
       ORDER BY route_candidate_id`,
    )
    .all();
  for (const candidate of candidates) {
    const candidateId = String(candidate.route_candidate_id ?? "");
    const subject = String(candidate.subject_id ?? candidateId);
    const id = candidateId || subject;
    const findingKind = String(candidate.finding_kind ?? "detector-route-candidate");
    const status = String(candidate.candidate_status ?? "non_ready");
    const severity = feedbackSignalSeverity(candidate.severity);
    ctx.push({
      feedback_event_id: ctx.makeId("feedback:detector-route-candidate", id),
      finding_id: "",
      plan_id: subject.startsWith("PLAN-") ? subject : "",
      source_table: "detector_route_candidates",
      source_id: id,
      source_generation: ctx.makeId(
        "feedback-generation",
        `detector_route_candidates:${id}:${status}:${findingKind}:${severity}:${subject}:${String(candidate.filing_target_id ?? "")}:${String(candidate.target_layer ?? "")}:${String(candidate.target_sub_doc ?? "")}:${String(candidate.reason ?? "")}`,
      ),
      source_color: status,
      signal_type: `detector_route_candidate:${findingKind}`,
      severity,
      status: "open",
      next_action: detectorRouteCandidateAction(candidate),
      created_at: ctx.createdAt,
    });
  }
  return new Set(
    candidates
      .filter((c) => String(c.source_table ?? "") === "findings")
      .map((c) => String(c.source_id ?? ""))
      .filter(Boolean),
  );
}

function emitQualitySignalFeedback(db: HarnessDb, ctx: EmitContext): void {
  for (const signal of db
    .prepare("SELECT * FROM quality_signals WHERE status IN ('fail', 'warn')")
    .all()) {
    const subject = String(signal.subject_id ?? signal.signal_id ?? "");
    const id = String(signal.signal_id ?? subject);
    const metric = String(signal.metric ?? "quality_signal");
    ctx.push({
      feedback_event_id: ctx.makeId("feedback:signal", id),
      finding_id: "",
      plan_id: subject.startsWith("PLAN-") ? subject : "",
      source_table: "quality_signals",
      source_id: id,
      source_generation: ctx.makeId(
        "feedback-generation",
        `quality_signals:${id}:${String(signal.source ?? "")}:${subject}:${metric}:${String(signal.status ?? "warn")}:${String(signal.value ?? "")}:${String(signal.threshold ?? "")}`,
      ),
      source_color: "",
      signal_type: metric,
      severity: feedbackSignalSeverity(signal.status),
      status: "open",
      next_action: `review quality signal ${id}`,
      created_at: ctx.createdAt,
    });
  }
}

function emitHookAndProgressFeedback(db: HarnessDb, ctx: EmitContext): void {
  for (const hook of db
    .prepare(
      "SELECT event_id, session_id, plan_id, occurred_at FROM hook_events WHERE event_type = 'memory_promotion_missed' ORDER BY event_id",
    )
    .all()) {
    const id = String(hook.event_id ?? "") || String(hook.session_id ?? "");
    ctx.push({
      feedback_event_id: ctx.makeId("feedback:memory-promotion", id),
      finding_id: "",
      plan_id: String(hook.plan_id ?? ""),
      source_table: "hook_events",
      source_id: id,
      source_generation: ctx.makeId(
        "feedback-generation",
        `hook_events:${id}:memory_promotion_missed`,
      ),
      source_color: "",
      signal_type: "memory_promotion_missed",
      severity: "info",
      status: "open",
      next_action:
        "review session changes and promote durable knowledge to HARNESS memory when warranted",
      created_at: ctx.createdAt,
    });
  }
  for (const progress of db
    .prepare(
      `SELECT artifact_path, color, state, reason, recovery_plan_ids
       FROM artifact_progress
       WHERE color IN ('red', 'yellow')
       ORDER BY CASE color WHEN 'red' THEN 0 ELSE 1 END, artifact_path`,
    )
    .all()) {
    const artifactPath = String(progress.artifact_path ?? "");
    const color = String(progress.color ?? "");
    const state = String(progress.state ?? "");
    const reason = String(progress.reason ?? "");
    const recoveryPlanIds = String(progress.recovery_plan_ids ?? "");
    const action =
      color === "red"
        ? `trigger dependency/reverse recovery for ${artifactPath}: ${reason}`
        : recoveryPlanIds
          ? `continue recovery workflow for ${artifactPath}: ${recoveryPlanIds}`
          : `run linked tests or add test evidence for ${artifactPath}: ${reason}`;
    ctx.push({
      feedback_event_id: ctx.makeId(
        "feedback:artifact-progress",
        `${artifactPath}:${color}:${state}`,
      ),
      finding_id: "",
      plan_id: "",
      source_table: "artifact_progress",
      source_id: artifactPath,
      source_generation: ctx.makeId(
        "feedback-generation",
        `artifact_progress:${artifactPath}:${color}:${state}:${reason}:${recoveryPlanIds}`,
      ),
      source_color: color,
      signal_type: `artifact_progress_${color}`,
      severity: color === "red" ? "warn" : "info",
      status: "open",
      next_action: action,
      created_at: ctx.createdAt,
    });
  }
}

export function emitDbFeedbackEvents(
  db: HarnessDb,
  options: EmitDbFeedbackEventsOptions = {},
): FeedbackEvent[] {
  const makeId = options.stableId ?? defaultStableId;
  const createdAt = (options.nowIso ?? (() => new Date().toISOString()))();
  const writeEvent =
    options.writeEvent ??
    ((event: FeedbackEvent) =>
      upsertRow(db, {
        table: "feedback_events",
        primaryKey: "feedback_event_id",
        row: { ...event },
      }));
  const events: FeedbackEvent[] = [];
  const ctx: EmitContext = {
    makeId,
    createdAt,
    push: (event) => {
      writeEvent(event);
      events.push(event);
    },
  };
  const excludedIds = emitDetectorCandidateFeedback(db, ctx);
  emitFindingFeedback(db, ctx, excludedIds);
  emitQualitySignalFeedback(db, ctx);
  emitHookAndProgressFeedback(db, ctx);
  return events;
}
