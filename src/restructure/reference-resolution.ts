import {
  type ResolutionSelection,
  type ResolutionSelectionEntry,
  type ResolutionTableBlob,
  selectResolutionTable,
} from "./resolution-selection.ts";

export interface ResolutionHit {
  file: string;
  blob: string;
  offset: number;
  end: number;
  kind: string;
  text: string;
}

export interface ResolutionCheckInput {
  moveTableSha256: string;
  tables: readonly ResolutionTableBlob[];
  hits: readonly ResolutionHit[];
  baseFileBlobs: ReadonlyMap<string, string>;
  baseBlobs: ReadonlyMap<string, Buffer>;
  selection?: ResolutionSelection;
}

export interface ResolutionCheckSuccess {
  ok: true;
  tablePath: string | null;
  sha256: string | null;
  entries: readonly ResolutionSelectionEntry[];
  unresolvedHits: readonly ResolutionHit[];
}

export interface ResolutionCheckFailure {
  ok: false;
  reason:
    | "resolution_malformed"
    | "resolution_ambiguous"
    | "resolution_supersedes_invalid"
    | "resolution_stale"
    | "resolution_not_needed";
}

export type ResolutionCheck = ResolutionCheckSuccess | ResolutionCheckFailure;

export interface ResolutionInspectionFailure {
  ok: false;
  reason: ResolutionCheckFailure["reason"];
  tablePath: string | null;
  sha256: string | null;
  entries: readonly ResolutionSelectionEntry[];
  unresolvedHits: readonly ResolutionHit[];
}

export type ResolutionInspection = ResolutionCheckSuccess | ResolutionInspectionFailure;

const NEVER_RESOLVABLE = new Set([
  "excluded",
  "excluded_pinned",
  "excluded_foreign_repo",
  "tail_generic",
  "blocked_link",
  "blocked_binary",
]);

function validateEntries(
  entries: readonly ResolutionSelectionEntry[],
  hits: readonly ResolutionHit[],
  baseBlobs: ReadonlyMap<string, Buffer>,
  baseFileBlobs: ReadonlyMap<string, string>,
): ResolutionCheckFailure | null {
  const hitByKey = new Map(
    hits.map((hit) => [`${hit.file}\0${hit.blob}\0${hit.offset}`, hit] as const),
  );
  for (const entry of entries) {
    const hit = hitByKey.get(`${entry.file}\0${entry.blob}\0${entry.offset}`);
    const baseBlob = baseBlobs.get(entry.blob);
    const textBytes = Buffer.from(entry.text, "utf8");
    if (
      baseFileBlobs.get(entry.file) !== entry.blob ||
      !baseBlob ||
      !baseBlob.subarray(entry.offset, entry.offset + textBytes.length).equals(textBytes)
    ) {
      return { ok: false, reason: "resolution_stale" };
    }
    if (!hit || hit.end !== entry.offset + textBytes.length || hit.text !== entry.text) {
      return { ok: false, reason: "resolution_not_needed" };
    }
    if (
      NEVER_RESOLVABLE.has(hit.kind) ||
      ((hit.kind === "path" || hit.kind === "relative") && entry.action !== "keep")
    ) {
      return { ok: false, reason: "resolution_not_needed" };
    }
  }
  return null;
}

/** Inspect sidecar selection, entry binding, and stopping hits without applying edits. */
export function inspectResolutions(input: ResolutionCheckInput): ResolutionInspection {
  const stoppingKinds = ["ambiguous", "segment_split", "tail_distinctive"];
  const unresolvedHits = input.hits.filter((hit) => stoppingKinds.includes(hit.kind));
  const selection =
    input.selection ??
    selectResolutionTable({
      moveTableSha256: input.moveTableSha256,
      tables: input.tables,
    });
  if (!selection.ok) {
    return { ...selection, tablePath: null, sha256: null, entries: [], unresolvedHits };
  }
  const entries = selection.table?.entries ?? [];
  const invalid = validateEntries(entries, input.hits, input.baseBlobs, input.baseFileBlobs);
  if (invalid) {
    return {
      ...invalid,
      tablePath: selection.table?.path ?? null,
      sha256: selection.table?.sha256 ?? null,
      entries,
      unresolvedHits,
    };
  }
  const resolved = new Set(entries.map((entry) => `${entry.file}\0${entry.blob}\0${entry.offset}`));
  return {
    ok: true,
    tablePath: selection.table?.path ?? null,
    sha256: selection.table?.sha256 ?? null,
    entries,
    unresolvedHits: unresolvedHits.filter(
      (hit) => !resolved.has(`${hit.file}\0${hit.blob}\0${hit.offset}`),
    ),
  };
}

/** Validate the selected frozen sidecar against base-commit hits and blob bytes. */
export function validateResolutions(input: ResolutionCheckInput): ResolutionCheck {
  return inspectResolutions(input);
}
