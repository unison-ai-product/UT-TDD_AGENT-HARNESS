import { createHash } from "node:crypto";

export type AggregateName = "node-generation" | "windows-lane" | "windows-shard";
export interface AggregateArtifact {
  name: string;
  bytes: Uint8Array;
}
export interface AggregateAttemptContext {
  run_id: string;
  run_attempt: number;
  head_sha: string;
  workflow_revision: string;
  subject_revision: string;
  needs: readonly {
    job: string;
    result: "success" | "failure" | "cancelled" | "skipped" | "missing";
  }[];
  windows_lane: "full" | "doc";
}
export type AggregateSlotResolution =
  | {
      ok: true;
      selected: readonly {
        aggregate: AggregateName;
        slot: string;
        attempt: number;
        evidence: unknown;
      }[];
    }
  | {
      ok: false;
      reason: "attempt_binding_mismatch" | "attempt_source_unproven" | "malformed_evidence";
      affected: readonly string[];
    };

const slots: Record<AggregateName, readonly string[]> = {
  "node-generation": ["linux", "windows"],
  "windows-lane": ["linux", "windows-1", "windows-2", "windows-3"],
  "windows-shard": ["1/3", "2/3", "3/3"],
};
const prefixes: Record<AggregateName, string> = {
  "node-generation": "node-generation",
  "windows-lane": "harness-lane",
  "windows-shard": "windows-shard",
};
const naming =
  /^(node-generation|harness-lane|windows-shard)-([a-z0-9/-]+)-run-([0-9]+)-attempt-([1-9][0-9]*)\.(evidence|success)\.json$/;
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const parse = (bytes: Uint8Array): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(Buffer.from(bytes).toString("utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};
const deny = (
  reason: Exclude<AggregateSlotResolution, { ok: true }>["reason"],
  affected: readonly string[],
): AggregateSlotResolution => ({ ok: false, reason, affected: [...new Set(affected)] });

export function resolveAggregateSlots(
  artifacts: readonly AggregateArtifact[],
  current: AggregateAttemptContext,
): AggregateSlotResolution {
  if (
    !current ||
    typeof current.run_id !== "string" ||
    !current.run_id ||
    !Number.isSafeInteger(current.run_attempt) ||
    current.run_attempt < 1 ||
    !/^[a-f0-9]{40}$/.test(current.head_sha) ||
    current.workflow_revision !== current.head_sha ||
    current.subject_revision !== current.head_sha ||
    !["full", "doc"].includes(current.windows_lane)
  )
    return deny("malformed_evidence", ["current"]);
  const declaredNeeds = new Set(current.needs.map((item) => item.job));
  const requiredJobs = ["node-generation-linux", "node-generation-windows"];
  const hasExpandedWindowsNeeds = [...declaredNeeds].some(
    (job) => job.startsWith("windows-lane-") || job.startsWith("windows-shard-"),
  );
  if (hasExpandedWindowsNeeds)
    requiredJobs.push(
      ...slots["windows-lane"].map((slot) => `windows-lane-${slot}`),
      ...slots["windows-shard"].map((slot) => `windows-shard-${slot}`),
    );
  else requiredJobs.push("harness-check-windows");
  const failedNeeds = requiredJobs.filter(
    (job) =>
      current.needs.filter((item) => item.job === job).length !== 1 ||
      current.needs.find((item) => item.job === job)?.result !== "success",
  );
  if (failedNeeds.length) return deny("attempt_source_unproven", failedNeeds);

  type Item = {
    aggregate: AggregateName;
    slot: string;
    run: string;
    attempt: number;
    kind: "evidence" | "success";
    name: string;
    bytes: Uint8Array;
  };
  const items: Item[] = [];
  const malformed: string[] = [];
  const bindingMismatch: string[] = [];
  const sourceUnproven: string[] = [];
  for (const artifact of artifacts) {
    const m = naming.exec(artifact.name);
    if (!m) {
      if (/^(node-generation|harness-lane|windows-shard)-/.test(artifact.name))
        malformed.push(artifact.name);
      continue;
    }
    const [, prefix, slot, run, attemptText, kindText] = m;
    const aggregate = (Object.keys(prefixes) as AggregateName[]).find(
      (key) => prefixes[key] === prefix,
    );
    if (!aggregate) {
      malformed.push(artifact.name);
      continue;
    }
    const attempt = Number(attemptText);
    const at = `${aggregate}/${slot}/attempt-${attempt}`;
    if (!slots[aggregate].includes(slot) || !Number.isSafeInteger(attempt)) {
      malformed.push(at);
      continue;
    }
    if (attempt > current.run_attempt) {
      sourceUnproven.push(at);
      continue;
    }
    if (run !== current.run_id) {
      bindingMismatch.push(at);
      continue;
    }
    items.push({
      aggregate,
      slot,
      run,
      attempt,
      kind: kindText === "success" ? "success" : "evidence",
      name: artifact.name,
      bytes: artifact.bytes,
    });
  }
  if (malformed.length) return deny("malformed_evidence", malformed);
  if (bindingMismatch.length) return deny("attempt_binding_mismatch", bindingMismatch);

  const selected: { aggregate: AggregateName; slot: string; attempt: number; evidence: unknown }[] =
    [];
  const presentAggregates = new Set(items.map((item) => item.aggregate));
  const aggregates: AggregateName[] = (
    ["node-generation", "windows-lane", "windows-shard"] as AggregateName[]
  ).filter(
    (aggregate) =>
      presentAggregates.has(aggregate) &&
      (aggregate !== "windows-shard" || current.windows_lane === "full"),
  ) as AggregateName[];
  const malformedPayload: string[] = [];
  const payloadBinding: string[] = [];
  for (const aggregate of aggregates)
    for (const slot of slots[aggregate]) {
      const slotItems = items.filter((item) => item.aggregate === aggregate && item.slot === slot);
      const markers = slotItems.filter((item) => item.kind === "success");
      const evidenceFiles = slotItems.filter((item) => item.kind === "evidence");
      if (!markers.length) {
        sourceUnproven.push(`${aggregate}/${slot}`);
        continue;
      }
      if (
        markers.length !== new Set(markers.map((item) => item.attempt)).size ||
        evidenceFiles.length !== new Set(evidenceFiles.map((item) => item.attempt)).size
      ) {
        sourceUnproven.push(`${aggregate}/${slot}`);
        continue;
      }
      const maxMarker = Math.max(...markers.map((item) => item.attempt));
      if (slotItems.some((item) => item.kind === "evidence" && item.attempt > maxMarker)) {
        sourceUnproven.push(`${aggregate}/${slot}`);
        continue;
      }
      const marker = markers.find((item) => item.attempt === maxMarker);
      if (!marker) {
        sourceUnproven.push(`${aggregate}/${slot}`);
        continue;
      }
      const markerBody = parse(marker.bytes);
      const evidence = evidenceFiles.find((item) => item.attempt === maxMarker);
      if (
        !markerBody ||
        !evidence ||
        markerBody.schema_version !== "ci-aggregate-success.v1" ||
        markerBody.aggregate !== aggregate ||
        markerBody.slot !== slot ||
        markerBody.evidence_name !== evidence.name ||
        markerBody.evidence_sha256 !== sha256(evidence.bytes)
      ) {
        malformedPayload.push(`${aggregate}/${slot}`);
        continue;
      }
      if (
        markerBody.run_id !== current.run_id ||
        markerBody.run_attempt !== maxMarker ||
        markerBody.head_sha !== current.head_sha
      ) {
        payloadBinding.push(`${aggregate}/${slot}`);
        continue;
      }
      const body = parse(evidence.bytes);
      if (!body) {
        malformedPayload.push(`${aggregate}/${slot}`);
        continue;
      }
      const bodyHead = aggregate === "node-generation" ? body.workflow_revision : body.head_sha;
      if (
        body.run_id !== current.run_id ||
        bodyHead !== current.head_sha ||
        body.run_attempt !== maxMarker
      ) {
        payloadBinding.push(`${aggregate}/${slot}`);
        continue;
      }
      if (aggregate === "node-generation") {
        if (
          markerBody.workflow_revision !== current.workflow_revision ||
          markerBody.subject_revision !== current.subject_revision ||
          body.lane !== slot ||
          body.workflow_revision !== current.workflow_revision ||
          body.subject_revision !== current.subject_revision
        ) {
          malformedPayload.push(`${aggregate}/${slot}`);
          continue;
        }
      } else if (aggregate === "windows-lane") {
        if (body.leg !== slot || markerBody.lane !== body.lane) {
          malformedPayload.push(`${aggregate}/${slot}`);
          continue;
        }
      } else if (body.shard !== slot || markerBody.shard !== slot) {
        malformedPayload.push(`${aggregate}/${slot}`);
        continue;
      }
      selected.push({ aggregate, slot, attempt: maxMarker, evidence: body });
    }
  if (sourceUnproven.length) return deny("attempt_source_unproven", sourceUnproven);
  if (payloadBinding.length) return deny("attempt_binding_mismatch", payloadBinding);
  if (malformedPayload.length) return deny("malformed_evidence", malformedPayload);
  // A doc-lane current-attempt shard is retained for U-CISHARD-014; prior shards are ignored.
  if (current.windows_lane === "doc")
    for (const slot of slots["windows-shard"]) {
      const currentFiles = items.filter(
        (i) =>
          i.aggregate === "windows-shard" && i.slot === slot && i.attempt === current.run_attempt,
      );
      const currentEvidence = currentFiles.filter((i) => i.kind === "evidence");
      const currentMarkers = currentFiles.filter((i) => i.kind === "success");
      if (
        (currentEvidence.length > 0 || currentMarkers.length > 0) &&
        (currentEvidence.length !== 1 || currentMarkers.length !== 1)
      )
        sourceUnproven.push(`windows-shard/${slot}`);
      if (currentEvidence.length === 1 && currentMarkers.length === 1) {
        const file = currentEvidence.at(0);
        const markerArtifact = currentMarkers.at(0);
        if (!file || !markerArtifact) {
          sourceUnproven.push(`windows-shard/${slot}`);
          continue;
        }
        const marker = parse(markerArtifact.bytes);
        const body = parse(file.bytes);
        if (
          !marker ||
          !body ||
          marker.evidence_name !== file.name ||
          marker.evidence_sha256 !== sha256(file.bytes) ||
          marker.aggregate !== "windows-shard" ||
          marker.slot !== slot ||
          marker.run_id !== current.run_id ||
          marker.run_attempt !== current.run_attempt ||
          marker.head_sha !== current.head_sha ||
          body.run_id !== current.run_id ||
          body.head_sha !== current.head_sha ||
          body.run_attempt !== current.run_attempt ||
          body.shard !== slot
        )
          malformedPayload.push(`windows-shard/${slot}`);
        else
          selected.push({
            aggregate: "windows-shard",
            slot,
            attempt: current.run_attempt,
            evidence: body,
          });
      }
    }
  if (sourceUnproven.length) return deny("attempt_source_unproven", sourceUnproven);
  if (malformedPayload.length) return deny("malformed_evidence", malformedPayload);
  return { ok: true, selected };
}
