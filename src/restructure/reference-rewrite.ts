export interface ByteRewrite {
  offset: number;
  end: number;
  replacement: string | Buffer;
}

export type RewriteBlobResult =
  | { ok: true; bytes: Buffer; applied: number }
  | { ok: false; reason: "rewrite_range_invalid" | "rewrite_overlap" };

/** Red-stage placeholder: byte-range rewrites are not implemented yet. */
export function rewriteBlob(_source: Buffer, _rewrites: readonly ByteRewrite[]): RewriteBlobResult {
  return { ok: false, reason: "rewrite_range_invalid" };
}
