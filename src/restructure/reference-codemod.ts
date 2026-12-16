import { TextDecoder } from "node:util";
import type { TreeEntry } from "./git-tree.ts";
import { checkMovedAttributes } from "./reference-attributes.ts";
import type { Candidate } from "./reference-candidates.ts";
import { type GitTreeEntry, writeGitBlob, writeGitTreeCommit } from "./reference-commit.ts";
import { classifyContractOccurrence } from "./reference-contract-classification.ts";
import {
  projectReferenceHit,
  projectUnchangedReferenceHit,
  type ReferenceReportHit,
} from "./reference-report-hit.ts";
import { inspectResolutions } from "./reference-resolution.ts";
import {
  type ContractNoOpClass,
  type PlannedRewrite,
  planReferenceRewrites,
  type RewriteInputHit,
  type RewriteMove,
  type RewriteResolution,
} from "./reference-rewrite.ts";
import { planReferenceTree, type TreePlanEntry } from "./reference-tree-plan.ts";
import type {
  ResolutionSelection,
  ResolutionSelectionEntry,
  ResolutionTableBlob,
} from "./resolution-selection.ts";

export interface ReferenceCodemodReport {
  report_kind: "restructure-codemod";
  base_commit: string;
  move_table_path: string;
  move_table_sha256: string;
  codemod_commit: string;
  resolution_table: {
    status: "selected" | "empty" | "blocked";
    path: string;
    sha256: string;
    reason?: string;
  };
  counts: Readonly<Record<string, number>>;
  hits: readonly ReferenceReportHit[];
  stop_reasons: readonly {
    reason: CodemodStop["reason"];
    occurrences: readonly ReferenceReportHit[];
    paths?: readonly string[];
  }[];
  stopped: readonly ReportedCodemodStop[];
  tail_generic: readonly ReferenceReportHit[];
  excluded: readonly ReferenceReportHit[];
  moved_file_count: number;
  rewritten_file_count: number;
  tree_oid?: string;
  effective_tree?: string;
}

export interface CodemodStop {
  reason:
    | "blocked_link"
    | "blocked_binary"
    | "unresolved"
    | "resolution_malformed"
    | "resolution_ambiguous"
    | "resolution_supersedes_invalid"
    | "resolution_stale"
    | "resolution_not_needed"
    | "attribute_change"
    | "case_collision";
  hits?: readonly RewriteInputHit[];
  paths?: readonly string[];
}

export type ReportedCodemodStop = Omit<CodemodStop, "hits"> & {
  hits?: readonly ReferenceReportHit[];
};

export type BuildRestructureCommitResult =
  | { ok: true; commitOid: string; treeOid: string; report: ReferenceCodemodReport }
  | { ok: false; report: ReferenceCodemodReport };

export interface BuildRestructureCommitInput {
  repo: string;
  baseCommit: string;
  codemodCommit: string;
  moveTablePath: string;
  moveTableSha256: string;
  moves: readonly RewriteMove[];
  baseEntries: readonly GitTreeEntry[];
  baseBlobs: ReadonlyMap<string, Buffer>;
  hits: readonly RewriteInputHit[];
  counts: Readonly<Record<string, number>>;
  resolutionTables: readonly ResolutionTableBlob[];
  selection?: ResolutionSelection;
  normalizePath: (path: string) => string;
  commitMessage: string;
  effectiveTree?: string;
}

const REASON_ORDER: readonly CodemodStop["reason"][] = [
  "blocked_link",
  "blocked_binary",
  "unresolved",
  "resolution_malformed",
  "resolution_ambiguous",
  "resolution_supersedes_invalid",
  "resolution_stale",
  "resolution_not_needed",
  "attribute_change",
  "case_collision",
];

function compareUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
}

function hitOrder(left: RewriteInputHit, right: RewriteInputHit): number {
  return (
    compareUtf8(left.file, right.file) ||
    left.offset - right.offset ||
    compareUtf8(left.from, right.from) ||
    compareUtf8(left.kind, right.kind)
  );
}

function orderStops(stops: readonly CodemodStop[]): CodemodStop[] {
  const order = new Map(REASON_ORDER.map((reason, index) => [reason, index]));
  const grouped = new Map<CodemodStop["reason"], CodemodStop>();
  for (const stop of stops) {
    const existing = grouped.get(stop.reason);
    if (existing) {
      if (stop.hits) existing.hits = [...(existing.hits ?? []), ...stop.hits];
      if (stop.paths) existing.paths = [...(existing.paths ?? []), ...stop.paths];
    } else {
      grouped.set(stop.reason, { ...stop });
    }
  }
  return [...grouped.values()]
    .map((stop) => ({
      ...stop,
      ...(stop.hits
        ? {
            hits: [
              ...new Map(
                stop.hits.map((hit) => [`${hit.file}\0${hit.offset}\0${hit.kind}`, hit]),
              ).values(),
            ].sort(hitOrder),
          }
        : {}),
      ...(stop.paths ? { paths: [...new Set(stop.paths)].sort(compareUtf8) } : {}),
    }))
    .sort((left, right) => (order.get(left.reason) ?? 0) - (order.get(right.reason) ?? 0));
}

interface MakeReportInput {
  input: BuildRestructureCommitInput;
  appliedEdits?: readonly PlannedRewrite[];
  resolution: {
    status: "selected" | "empty" | "blocked";
    path: string;
    sha256: string;
    reason?: string;
  };
  stops: readonly CodemodStop[];
  movedFileCount?: number;
  rewrittenFileCount?: number;
  treeOid?: string;
}

function makeReport({
  input,
  appliedEdits = [],
  resolution,
  stops,
  movedFileCount = 0,
  rewrittenFileCount = 0,
  treeOid,
}: MakeReportInput): ReferenceCodemodReport {
  const editsByOccurrence = new Map(
    appliedEdits.map((edit) => [`${edit.file}\0${edit.blob}\0${edit.offset}`, edit] as const),
  );
  const reportHits = input.hits.map((hit) => {
    const edit = editsByOccurrence.get(`${hit.file}\0${hit.blob}\0${hit.offset}`);
    return edit ? projectReferenceHit(hit, edit) : projectUnchangedReferenceHit(hit);
  });
  const reportStops: ReportedCodemodStop[] = orderStops(stops).map((stop) => {
    const { hits, ...summary } = stop;
    return {
      ...summary,
      ...(hits ? { hits: hits.map(projectUnchangedReferenceHit) } : {}),
    };
  });
  return {
    report_kind: "restructure-codemod",
    base_commit: input.baseCommit,
    move_table_path: input.moveTablePath,
    move_table_sha256: input.moveTableSha256,
    codemod_commit: input.codemodCommit,
    resolution_table: resolution,
    counts: input.counts,
    hits: reportHits,
    stop_reasons: reportStops.map((stop) => ({
      reason: stop.reason,
      occurrences: stop.hits ?? [],
      ...(stop.paths ? { paths: stop.paths } : {}),
    })),
    stopped: reportStops,
    tail_generic: reportHits.filter((hit) => hit.kind === "tail_generic").sort(hitOrder),
    excluded: reportHits
      .filter((hit) => ["excluded", "excluded_pinned", "excluded_foreign_repo"].includes(hit.kind))
      .sort(hitOrder),
    moved_file_count: movedFileCount,
    rewritten_file_count: rewrittenFileCount,
    ...(treeOid ? { tree_oid: treeOid } : {}),
    ...(input.effectiveTree ? { effective_tree: input.effectiveTree } : {}),
  };
}

function classifierCandidate(
  hit: RewriteInputHit,
  moves: readonly RewriteMove[],
  sourceBytes: Buffer,
): { candidate: Candidate; lineOffset: number; line: string } | undefined {
  if (hit.kind !== "ambiguous" && hit.kind !== "tail_distinctive") return undefined;
  const move = moves.find((item) => item.from === hit.from);
  if (
    !move ||
    !Number.isSafeInteger(hit.offset) ||
    !Number.isSafeInteger(hit.end) ||
    hit.offset < 0 ||
    hit.end > sourceBytes.length ||
    hit.offset >= hit.end
  )
    return undefined;
  const previousNewline = hit.offset === 0 ? -1 : sourceBytes.lastIndexOf(10, hit.offset - 1);
  const lineOffset = previousNewline + 1;
  const lineEnd = sourceBytes.indexOf(10, hit.offset);
  const lineBytes = sourceBytes.subarray(lineOffset, lineEnd < 0 ? sourceBytes.length : lineEnd);
  const prefixBytes = hit.offset - lineOffset;
  const occurrenceBytes = sourceBytes.subarray(hit.offset, hit.end);
  if (!occurrenceBytes.equals(Buffer.from(hit.text, "utf8"))) return undefined;
  let line: string;
  let prefix: string;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    line = decoder.decode(lineBytes);
    prefix = decoder.decode(lineBytes.subarray(0, prefixBytes));
  } catch {
    return undefined;
  }
  const start = prefix.length;
  if (line.slice(start, start + hit.text.length) !== hit.text) return undefined;
  return {
    candidate: {
      start,
      end: start + hit.text.length,
      move,
      kind: hit.kind,
      text: hit.text,
      ...(hit.resolvedPath !== undefined ? { resolvedPath: hit.resolvedPath } : {}),
    },
    lineOffset,
    line,
  };
}

function classifyNoOpHits(
  hits: readonly RewriteInputHit[],
  input: BuildRestructureCommitInput,
  resolutionRows: readonly ResolutionSelectionEntry[],
): ReadonlyMap<string, ContractNoOpClass> {
  const entries: TreeEntry[] = input.baseEntries.map((entry) => ({
    ...entry,
    type: entry.mode === "160000" ? "commit" : "blob",
    pathBytes: Buffer.from(entry.path, "utf8"),
  }));
  const tree = { entries, blobs: input.baseBlobs };
  const noOps = new Map<string, ContractNoOpClass>();
  const occurrenceCounts = new Map<string, number>();
  for (const hit of input.hits) {
    const key = `${hit.file}\0${hit.blob}\0${hit.offset}`;
    occurrenceCounts.set(key, (occurrenceCounts.get(key) ?? 0) + 1);
  }
  const copiedResolutionRows = resolutionRows.map((row) => ({ ...row }));
  for (const hit of hits) {
    if (hit.kind !== "ambiguous" && hit.kind !== "tail_distinctive") continue;
    const key = `${hit.file}\0${hit.blob}\0${hit.offset}`;
    if (occurrenceCounts.get(key) !== 1) continue;
    const sourceBytes = input.baseBlobs.get(hit.blob);
    const location = sourceBytes && classifierCandidate(hit, input.moves, sourceBytes);
    if (!sourceBytes || !location) continue;
    const classification = classifyContractOccurrence({
      candidate: location.candidate,
      context: {
        file: hit.file,
        blob: hit.blob,
        sourceBytes,
        lineOffset: location.lineOffset,
        line: location.line,
      },
      tree,
      resolutionRows: copiedResolutionRows,
    });
    if (classification.action === "no-op") noOps.set(key, classification.contract_class);
  }
  return noOps;
}

/** Construct the exact codemod tree and commit from one base scan and frozen inputs. */
export function buildRestructureCommit(
  input: BuildRestructureCommitInput,
): BuildRestructureCommitResult {
  const baseFileBlobs = new Map(input.baseEntries.map((entry) => [entry.path, entry.oid]));
  const resolution = inspectResolutions<RewriteInputHit>({
    moveTableSha256: input.moveTableSha256,
    tables: input.resolutionTables,
    hits: input.hits,
    baseFileBlobs,
    baseBlobs: input.baseBlobs,
    ...(input.selection ? { selection: input.selection } : {}),
  });
  const resolutionTable = resolution.ok
    ? resolution.tablePath
      ? { status: "selected" as const, path: resolution.tablePath, sha256: resolution.sha256 ?? "" }
      : { status: "empty" as const, path: "", sha256: "" }
    : {
        status: "blocked" as const,
        path: resolution.tablePath ?? "",
        sha256: resolution.sha256 ?? "",
        reason: resolution.reason,
      };
  const classifiedNoOps = resolution.ok
    ? classifyNoOpHits(resolution.unresolvedHits, input, resolution.entries)
    : new Map<string, ContractNoOpClass>();
  const stops: CodemodStop[] = [];
  for (const kind of ["blocked_link", "blocked_binary"] as const) {
    const hits = input.hits.filter((hit) => hit.kind === kind);
    if (hits.length > 0) stops.push({ reason: kind, hits });
  }
  if (!resolution.ok) {
    stops.push({ reason: resolution.reason });
  }
  const unresolvedAfterClassification = resolution.unresolvedHits.filter(
    (hit) => !classifiedNoOps.has(`${hit.file}\0${hit.blob}\0${hit.offset}`),
  );
  if (unresolvedAfterClassification.length > 0) {
    stops.push({ reason: "unresolved", hits: unresolvedAfterClassification });
  }

  const manualResolutions: readonly RewriteResolution[] = resolution.ok ? resolution.entries : [];
  const rewritePlan = planReferenceRewrites({
    hits: input.hits,
    moves: input.moves,
    resolutions: manualResolutions,
    classifiedNoOps,
  });
  let plannedEdits: readonly PlannedRewrite[] = [];
  if (!rewritePlan.ok) {
    stops.push({ reason: "unresolved", hits: rewritePlan.unresolved });
  } else {
    plannedEdits = rewritePlan.edits;
  }

  const attributeCheck = checkMovedAttributes({
    repo: input.repo,
    baseCommit: input.baseCommit,
    moves: input.moves,
    entries: input.baseEntries,
  });
  if (!attributeCheck.ok) {
    stops.push({ reason: "attribute_change", paths: attributeCheck.paths });
  }

  const treePlan = planReferenceTree({
    entries: input.baseEntries,
    blobs: input.baseBlobs,
    moves: input.moves,
    edits: plannedEdits,
    normalizePath: input.normalizePath,
  });
  if (!treePlan.ok && treePlan.reason === "attribute_change") {
    stops.push({ reason: "attribute_change", paths: treePlan.paths });
  } else if (!treePlan.ok && treePlan.reason === "case_collision") {
    stops.push({ reason: "case_collision", paths: treePlan.paths });
  } else if (!treePlan.ok) {
    throw new Error(`reference tree planning failed: ${treePlan.reason}`);
  }

  if (stops.length > 0) {
    return {
      ok: false,
      report: makeReport({ input, resolution: resolutionTable, stops }),
    };
  }
  if (!treePlan.ok) throw new Error("target tree unavailable after successful preflight");

  const targetEntries: GitTreeEntry[] = [];
  for (const planned of treePlan.entries as readonly TreePlanEntry[]) {
    if (!planned.bytes) {
      targetEntries.push({ mode: planned.mode, oid: planned.oid, path: planned.path });
      continue;
    }
    const blob = writeGitBlob(input.repo, planned.bytes);
    if (!blob.ok) throw new Error(`could not write rewritten blob for ${planned.path}`);
    targetEntries.push({ mode: planned.mode, oid: blob.oid, path: planned.path });
  }
  const commit = writeGitTreeCommit({
    repo: input.repo,
    baseCommit: input.baseCommit,
    baseEntries: input.baseEntries,
    targetEntries,
    message: input.commitMessage,
  });
  if (!commit.ok) throw new Error("could not write exact tree commit");
  const report = makeReport({
    input,
    appliedEdits: plannedEdits,
    resolution: resolutionTable,
    stops: [],
    movedFileCount: treePlan.movedFileCount,
    rewrittenFileCount: treePlan.rewrittenFileCount,
    treeOid: commit.treeOid,
  });
  return { ok: true, commitOid: commit.commitOid, treeOid: commit.treeOid, report };
}
