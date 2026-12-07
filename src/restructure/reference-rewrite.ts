export interface ByteRewrite {
  offset: number;
  end: number;
  replacement: string | Buffer;
}

export interface RewriteMove {
  from: string;
  to: string;
  kind: "file" | "dir";
}

export interface RewriteCandidate extends ByteRewrite {
  file: string;
  blob: string;
  kind: string;
  from: string;
  text: string;
  resolvedPath?: string;
}

export interface RewriteResolution {
  file: string;
  blob: string;
  offset: number;
  action: "keep" | "replace";
  replacement?: string;
}

export interface PlannedRewrite {
  file: string;
  blob: string;
  offset: number;
  end: number;
  replacement: string;
}

export type ReferenceRewritePlan =
  | { ok: true; edits: readonly PlannedRewrite[] }
  | { ok: false; reason: "rewrite_unresolved"; unresolved: readonly RewriteCandidate[] };

export type RewriteBlobResult =
  | { ok: true; bytes: Buffer; applied: number }
  | { ok: false; reason: "rewrite_range_invalid" | "rewrite_overlap" };

/** Apply sorted, non-overlapping edits against the original blob bytes exactly once. */
export function rewriteBlob(source: Buffer, rewrites: readonly ByteRewrite[]): RewriteBlobResult {
  const edits = [...rewrites].sort((left, right) => left.offset - right.offset || left.end - right.end);
  let cursor = 0;
  let priorOffset = -1;
  for (const edit of edits) {
    if (
      !Number.isSafeInteger(edit.offset) ||
      !Number.isSafeInteger(edit.end) ||
      edit.offset < 0 ||
      edit.end < edit.offset ||
      edit.end > source.length
    ) {
      return { ok: false, reason: "rewrite_range_invalid" };
    }
    if (edit.offset < cursor || edit.offset === priorOffset) {
      return { ok: false, reason: "rewrite_overlap" };
    }
    cursor = edit.end;
    priorOffset = edit.offset;
  }
  if (edits.length === 0) return { ok: true, bytes: Buffer.from(source), applied: 0 };

  const chunks: Buffer[] = [];
  cursor = 0;
  for (const edit of edits) {
    chunks.push(source.subarray(cursor, edit.offset));
    chunks.push(typeof edit.replacement === "string" ? Buffer.from(edit.replacement, "utf8") : edit.replacement);
    cursor = edit.end;
  }
  chunks.push(source.subarray(cursor));
  return { ok: true, bytes: Buffer.concat(chunks), applied: edits.length };
}

/** Red-stage placeholder: path mapping and sidecar application are not implemented yet. */
export function planReferenceRewrites(
  _hits: readonly RewriteCandidate[],
  _moves: readonly RewriteMove[],
  _resolutions: readonly RewriteResolution[],
): ReferenceRewritePlan {
  return { ok: false, reason: "rewrite_unresolved", unresolved: [] };
}
