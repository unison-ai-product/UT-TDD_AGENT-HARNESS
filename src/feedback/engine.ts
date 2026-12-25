import { dirname, resolve } from "node:path";
import { stableId } from "../stable-id.ts";
import { emitDbFeedbackEvents, type FeedbackEvent } from "../state-db/feedback-events.ts";
import type { HarnessDb } from "../state-db/index.ts";
import { upsertRow } from "../state-db/index.ts";
import {
  formatPostMergeBackstop,
  type PostMergeBackstopReason,
  type PostMergeBackstopResult,
  scanPostMergeBackstop,
} from "./post-merge-backstop.ts";

export type { FeedbackEvent };

export interface EmitFeedbackEventsOptions {
  postMergeBackstop?: PostMergeBackstopResult;
  includePostMergeBackstop?: boolean;
  nowIso?: () => string;
  stableId?: (prefix: string, subject: string) => string;
  writeEvent?: (event: FeedbackEvent) => void;
}

function appendBackstopEvents(input: {
  backstop: PostMergeBackstopResult;
  makeId: (prefix: string, subject: string) => string;
  createdAt: string;
  push: (event: FeedbackEvent) => void;
}): void {
  const { backstop, makeId, createdAt, push } = input;
  const reasons: PostMergeBackstopReason[] = ["bypass_merge", "merged_without_verdict"];
  for (const reason of reasons) {
    const findings = backstop.detections.filter((finding) => finding.reason === reason);
    if (findings.length === 0) continue;
    push({
      feedback_event_id: makeId("feedback:post-merge-backstop", reason),
      finding_id: "",
      plan_id: "",
      source_table: "post_merge_backstop",
      source_id: reason,
      source_generation: makeId(
        "feedback-generation",
        `${reason}:${findings.map((finding) => `${finding.pr}:${finding.headSha}`).join(",")}`,
      ),
      source_color: backstop.ok ? "" : "detection_unavailable",
      signal_type: `post_merge_backstop:${reason}`,
      severity: "warn",
      status: "open",
      next_action: formatPostMergeBackstop(backstop),
      created_at: createdAt,
    });
  }
  if (!backstop.ok) {
    push({
      feedback_event_id: makeId("feedback:post-merge-backstop", "detection-unavailable"),
      finding_id: "",
      plan_id: "",
      source_table: "post_merge_backstop",
      source_id: "detection-unavailable",
      source_generation: makeId(
        "feedback-generation",
        `detection-unavailable:${backstop.unavailableReason ?? "unknown"}:${backstop.detections.map((finding) => `${finding.reason}:${finding.pr}`).join(",")}`,
      ),
      source_color: "detection_unavailable",
      signal_type: "post_merge_backstop:detection_unavailable",
      severity: "warn",
      status: "open",
      next_action: formatPostMergeBackstop(backstop),
      created_at: createdAt,
    });
  }
}

export function emitFeedbackEvents(
  db: HarnessDb,
  options: EmitFeedbackEventsOptions = {},
): FeedbackEvent[] {
  const makeId = options.stableId ?? stableId;
  const createdAt = (options.nowIso ?? (() => new Date().toISOString()))();
  const writeEvent =
    options.writeEvent ??
    ((event: FeedbackEvent) =>
      upsertRow(db, {
        table: "feedback_events",
        primaryKey: "feedback_event_id",
        row: { ...event },
      }));
  const backstop =
    options.includePostMergeBackstop === false
      ? undefined
      : (options.postMergeBackstop ??
        (db.path === ":memory:"
          ? undefined
          : scanPostMergeBackstop({ repoRoot: resolve(dirname(resolve(db.path)), "..") })));
  const events = emitDbFeedbackEvents(db, {
    nowIso: () => createdAt,
    stableId: makeId,
    writeEvent,
  });
  if (backstop) {
    appendBackstopEvents({
      backstop,
      makeId,
      createdAt,
      push: (event) => {
        writeEvent(event);
        events.push(event);
      },
    });
  }
  return events.sort((a, b) => a.feedback_event_id.localeCompare(b.feedback_event_id));
}
