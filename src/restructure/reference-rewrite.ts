export interface ByteRewrite {
  offset: number;
  end: number;
  replacement: string | Buffer;
}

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
