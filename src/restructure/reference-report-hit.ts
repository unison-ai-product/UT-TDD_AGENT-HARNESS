import type { PlannedRewrite } from "./reference-rewrite.ts";
import type { ReferenceHit } from "./reference-scan.ts";

/** The strict occurrence shape admitted by the independent report decoder. */
export interface ReferenceReportHit {
  file: string;
  blob: string;
  offset: number;
  end: number;
  text: string;
  replacement: string;
  kind: string;
  from: string;
  resolvedPath?: string;
}

/** Project scanner metadata away while binding the report replacement to its actual edit. */
export function projectReferenceHit(hit: ReferenceHit, edit: PlannedRewrite): ReferenceReportHit {
  if (
    hit.file !== edit.file ||
    hit.blob !== edit.blob ||
    hit.offset !== edit.offset ||
    hit.end !== edit.end
  ) {
    throw new Error("rewrite does not identify the scanned occurrence");
  }
  return {
    file: hit.file,
    blob: hit.blob,
    offset: hit.offset,
    end: hit.end,
    text: hit.text,
    replacement: edit.replacement,
    kind: hit.kind,
    from: hit.from,
    ...(hit.resolvedPath !== undefined ? { resolvedPath: hit.resolvedPath } : {}),
  };
}
