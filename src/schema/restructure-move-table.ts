import { z } from "zod";

/**
 * 再編の移動表 (#2196、canary.15 の再編リハーサル)。形は control が固定した interface:
 * `{ schema_version: 1, base_commit: <40桁>, moves: [{ from, to, kind: file|dir }] }`。
 */
// 先頭・末尾の `/`、`\`、`//`、`:` (drive letter)、制御文字を拒否する。
const REPO_RELATIVE_PATH = /^(?!\/)(?!.*[\\:])(?!.*\/$)(?!.*\/\/).+$/;
const hasControlCharacter = (value: string) =>
  [...value].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f);

const repoRelativePathSchema = z
  .string()
  .min(1)
  .regex(REPO_RELATIVE_PATH, "repo-relative posix path without leading/trailing slash")
  .refine((value) => !hasControlCharacter(value), "path must not contain control characters")
  .refine(
    (value) =>
      value
        .split("/")
        .every(
          (segment) => segment !== "." && segment !== ".." && segment.toLowerCase() !== ".git",
        ),
    "path must not contain '.', '..', or '.git' segments",
  );

export const moveKindSchema = z.enum(["file", "dir"]);

export const moveEntrySchema = z
  .object({
    from: repoRelativePathSchema,
    to: repoRelativePathSchema,
    kind: moveKindSchema,
  })
  .strict();

export const moveTableSchema = z
  .object({
    schema_version: z.literal(1),
    base_commit: z.string().regex(/^[0-9a-f]{40}$/, "base_commit must be a 40-hex commit id"),
    moves: z.array(moveEntrySchema).min(1),
  })
  .strict();

export type MoveKind = z.infer<typeof moveKindSchema>;
export type MoveEntry = z.infer<typeof moveEntrySchema>;
export type MoveTable = z.infer<typeof moveTableSchema>;
