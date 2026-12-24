import { basename, join } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type {
  ClaudeWakeAuthority,
  ClaudeWakeCapability,
  ClaudeWakeGeneration,
  ClaudeWakeGenerationFailure,
  RequiredClaudeWakeCapability,
} from "./claude-wake-generation-upgrade.ts";

type InspectionResult =
  | {
      readonly ok: true;
      readonly generation: string;
      readonly authorityEpoch: number;
      readonly authority: ClaudeWakeAuthority;
    }
  | { readonly ok: false; readonly reason: ClaudeWakeGenerationFailure };

interface InspectionDependencies {
  readonly parseGeneration: (bytes: string) => ClaudeWakeGeneration | undefined;
  readonly parseCapability: (bytes: string) => ClaudeWakeCapability | undefined;
  readonly parseAuthority: (bytes: string) => ClaudeWakeAuthority | undefined;
  readonly resolveRequiredCapability: () => RequiredClaudeWakeCapability;
  readonly capabilityPath: (root: string, sessionId: string) => string;
  readonly authorityPath: (root: string, workspaceId: string) => string;
  readonly sha256: (bytes: string) => string;
}

export function inspectClaudeWakeGenerationFiles(
  root: string,
  workspaceId: string,
  dependencies: InspectionDependencies,
): InspectionResult {
  const markerPaths = existsSync(root)
    ? readdirSync(root).filter((name) => name.endsWith(".generation"))
    : [];
  if (markerPaths.length !== 1) {
    return {
      ok: false,
      reason: markerPaths.length > 1 ? "multiple_active_generations" : "generation_marker_invalid",
    };
  }
  const markerPath = join(root, markerPaths[0]);
  const markerBytes = readFileSync(markerPath, "utf8");
  const marker = dependencies.parseGeneration(markerBytes);
  if (!marker) return { ok: false, reason: "generation_marker_invalid" };
  if (marker.workspaceId !== workspaceId)
    return { ok: false, reason: "foreign_workspace_generation" };

  const sessionId = basename(markerPath, ".generation");
  const profileFile = dependencies.capabilityPath(root, sessionId);
  if (!existsSync(profileFile)) return { ok: false, reason: "capability_profile_missing" };
  const profileBytes = readFileSync(profileFile, "utf8");
  const profile = dependencies.parseCapability(profileBytes);
  if (!profile) return { ok: false, reason: "capability_profile_invalid" };
  if (
    profile.generation !== marker.generation ||
    profile.workspaceId !== marker.workspaceId ||
    profile.markerDigest !== dependencies.sha256(markerBytes)
  ) {
    return { ok: false, reason: "capability_identity_mismatch" };
  }
  const required = dependencies.resolveRequiredCapability();
  if (profile.policyDigest !== required.requiredPolicyDigest) {
    return { ok: false, reason: "capability_policy_mismatch" };
  }
  if (profile.capabilityRevision < required.minimumCompatibleRevision) {
    return { ok: false, reason: "capability_revision_unsupported" };
  }

  const recordPath = dependencies.authorityPath(root, workspaceId);
  if (!existsSync(recordPath)) return { ok: false, reason: "authority_record_missing" };
  const authority = dependencies.parseAuthority(readFileSync(recordPath, "utf8"));
  if (!authority) return { ok: false, reason: "authority_record_invalid" };
  if (
    authority.workspaceId !== workspaceId ||
    authority.sessionId !== sessionId ||
    authority.generation !== marker.generation ||
    authority.authorityEpoch !== profile.authorityEpoch ||
    authority.markerDigest !== profile.markerDigest ||
    authority.profileDigest !== dependencies.sha256(profileBytes) ||
    authority.runtimeSourceRevision !== profile.runtimeSourceRevision
  ) {
    return { ok: false, reason: "authority_identity_mismatch" };
  }
  return {
    ok: true,
    generation: marker.generation,
    authorityEpoch: authority.authorityEpoch,
    authority,
  };
}

interface ReactivationDependencies {
  readonly inspect: (root: string, workspaceId: string) => InspectionResult;
  readonly parseRecord: (bytes: string) => Record<string, unknown> | undefined;
  readonly safeName: (sessionId: string) => string;
  readonly handoffSchema: string;
  readonly internalStopSource: string;
}

function isWakeRestartHandoff(input: {
  readonly value: Record<string, unknown>;
  readonly sessionId: string;
  readonly workspaceId: string;
  readonly epoch: number;
  readonly handoffSchema: string;
}): boolean {
  const { value, sessionId, workspaceId, epoch } = input;
  return (
    value.schema === input.handoffSchema &&
    value.workspaceId === workspaceId &&
    value.previousSessionId === sessionId &&
    typeof value.replacementSessionId === "string" &&
    Number.isSafeInteger(value.authorityEpoch) &&
    value.authorityEpoch === epoch
  );
}

function isAllowedWakeRestartSource(value: Record<string, unknown>, internalStopSource: string): boolean {
  if (value.initiator === "stop") return value.source === internalStopSource;
  if (value.initiator !== undefined && value.initiator !== "session-start") return false;
  return value.source === "startup" || value.source === "resume" || value.source === "compact";
}

/** A current own authority wins; otherwise only the latest numeric non-self handoff may reactivate. */
export function canReactivateClaudeWakeSessionFromFiles(
  input: {
    readonly root: string;
    readonly sessionId: string;
    readonly workspaceId: string;
    readonly dependencies: ReactivationDependencies;
  },
): boolean {
  const { root, sessionId, workspaceId, dependencies } = input;
  const ownSessionId = dependencies.safeName(sessionId);
  try {
    const current = dependencies.inspect(root, workspaceId);
    if (current.ok && current.authority.sessionId === ownSessionId) return true;
  } catch {
    return false;
  }
  const supersededRoot = join(root, "superseded");
  if (!existsSync(supersededRoot)) return true;

  const handoffRoot = join(root, "handoffs");
  const candidates: { epoch: number; record?: Record<string, unknown> }[] = [];
  let supersededNames: string[];
  try {
    supersededNames = readdirSync(supersededRoot);
  } catch {
    return false;
  }
  for (const name of supersededNames) {
    const match = /^(\d+)-(.+\.generation)$/.exec(name);
    if (match?.[2] !== `${ownSessionId}.generation`) continue;
    const epoch = Number(match[1]);
    if (!Number.isSafeInteger(epoch) || epoch <= 0) continue;
    const path = join(handoffRoot, `${match[1]}-${ownSessionId}.restart.json`);
    let record: Record<string, unknown> | undefined;
    try {
      record = dependencies.parseRecord(readFileSync(path, "utf8"));
    } catch {
      // A superseded generation without its handoff cannot authorize reactivation.
    }
    if (
      !record ||
      !isWakeRestartHandoff({
        value: record,
        sessionId: ownSessionId,
        workspaceId,
        epoch,
        handoffSchema: dependencies.handoffSchema,
      })
    ) {
      candidates.push({ epoch });
      continue;
    }
    if (record.replacementSessionId !== ownSessionId) candidates.push({ epoch, record });
  }
  candidates.sort((left, right) => right.epoch - left.epoch);
  const latest = candidates[0];
  return latest?.record
    ? isAllowedWakeRestartSource(latest.record, dependencies.internalStopSource)
    : latest === undefined;
}

export function validateClaudeWakeClaimAgainstCurrent(input: {
  readonly root: string;
  readonly expected: ClaudeWakeAuthority;
  readonly leaseToken: string;
  readonly inspect: (root: string, workspaceId: string) => InspectionResult;
  readonly sha256: (bytes: string) => string;
}): { readonly ok: true } | { readonly ok: false; readonly reason: ClaudeWakeGenerationFailure } {
  const current = input.inspect(input.root, input.expected.workspaceId);
  if (!current.ok) return current;
  if (
    current.authority.authorityEpoch !== input.expected.authorityEpoch ||
    current.authority.generation !== input.expected.generation ||
    current.authority.sessionId !== input.expected.sessionId ||
    current.authority.markerDigest !== input.expected.markerDigest ||
    current.authority.profileDigest !== input.expected.profileDigest
  ) {
    return { ok: false, reason: "claim_authority_revoked" };
  }
  if (current.authority.leaseTokenDigest !== input.sha256(input.leaseToken)) {
    return { ok: false, reason: "claim_lease_token_mismatch" };
  }
  return { ok: true };
}
