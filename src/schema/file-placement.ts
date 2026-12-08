import { z } from "zod";

/**
 * 移動表 (move table) の zod schema と loader。
 * 正本の仕様: docs/design/harness/L4-basic-design/repository-placement.md §4.1 (2026-12-07 凍結、`schema_version: 1`)。
 * 本 module は依存の末端 (schema 層) で、git にも file system にも触れない。
 * git を要する規則 (規則 1 の main の祖先、規則 3 の追跡確認、規則 4 の既存 tree との比較) は
 * codemod が `base_commit` に対して別途検証する。ここでは表自身だけで判定できる規則を持つ。
 */

export const FILE_PLACEMENT_SCHEMA_VERSION = 1 as const;
export const MOVE_KINDS = ["file", "dir"] as const;
export const PROTECTED_ROOTS = [".git", ".ut-tdd", ".claude", ".codex", ".github"] as const;

/** 正規形 (§4.1): 要素ごとの単純な小文字化。大文字小文字を区別しない checkout での同一判定に使う。 */
export function canonicalPath(path: string): string {
  return path.toLowerCase();
}

function isCanonicalPath(path: string): boolean {
  if (path === "" || path.startsWith("/") || path.endsWith("/")) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function isSameOrWithin(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function ancestorsAndSelf(path: string): string[] {
  const parts = path.split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** 規則 2: POSIX 区切りの repo 相対 path。 */
export const MovePathSchema = z.string().refine(isCanonicalPath, {
  message:
    "rule-2: path must be a repo-relative POSIX path without leading/trailing '/', '.', '..' or empty parts",
});

export const MoveSchema = z
  .object({
    from: MovePathSchema,
    to: MovePathSchema,
    kind: z.enum(MOVE_KINDS),
  })
  .strict();

/** 規則 1 の形の部分: 40 桁の小文字 16 進。main の祖先であることは git 側で確かめる。 */
export const BaseCommitSchema = z.string().regex(/^[0-9a-f]{40}$/, {
  message: "rule-1: base_commit must be 40 lowercase hex digits",
});

const MoveTableObjectSchema = z
  .object({
    schema_version: z.literal(FILE_PLACEMENT_SCHEMA_VERSION),
    base_commit: BaseCommitSchema,
    moves: z.array(MoveSchema),
  })
  .strict();

function compareBytes(a: string, b: string): number {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return Buffer.compare(x, y);
}

/** 表自身で判定できる規則 4 (新しく作る共有の祖先同士)・5・6・7。 */
export const MoveTableSchema = MoveTableObjectSchema.superRefine((table, ctx) => {
  const { moves } = table;
  const fail = (rule: string, message: string, index?: number): void => {
    ctx.addIssue({
      code: "custom",
      message: `${rule}: ${message}`,
      path: index === undefined ? ["moves"] : ["moves", index],
    });
  };

  if (moves.length === 0) fail("rule-6", "moves must not be empty");
  for (let i = 1; i < moves.length; i++) {
    const prev = moves[i - 1];
    const cur = moves[i];
    if (prev === undefined || cur === undefined) continue;
    const order = compareBytes(prev.from, cur.from);
    if (order === 0) fail("rule-6", `duplicate from: ${cur.from}`, i);
    else if (order > 0) fail("rule-6", `moves must be sorted by from (byte order): ${cur.from}`, i);
  }

  moves.forEach((move, i) => {
    for (const side of ["from", "to"] as const) {
      const canon = canonicalPath(move[side]);
      if (PROTECTED_ROOTS.some((root) => isSameOrWithin(canon, root))) {
        fail("rule-7", `${side} touches a protected area: ${move[side]}`, i);
      }
    }
  });

  // 規則 4 (表内): 全 move の to とその祖先で、正規形が同じなら byte 列も同じ。
  const seenByCanon = new Map<string, string>();
  moves.forEach((move, i) => {
    for (const ancestor of ancestorsAndSelf(move.to)) {
      const canon = canonicalPath(ancestor);
      const prior = seenByCanon.get(canon);
      if (prior === undefined) seenByCanon.set(canon, ancestor);
      else if (prior !== ancestor) {
        fail("rule-4", `to ancestors collide case-insensitively: ${prior} vs ${ancestor}`, i);
      }
    }
  });

  // 規則 5: 別の move の from/to と、正規形で同じか祖先・子孫であってはならない。
  for (let i = 0; i < moves.length; i++) {
    for (let j = i + 1; j < moves.length; j++) {
      const a = moves[i];
      const b = moves[j];
      if (a === undefined || b === undefined) continue;
      const overlap = [a.from, a.to].some((x) =>
        [b.from, b.to].some((y) => {
          const cx = canonicalPath(x);
          const cy = canonicalPath(y);
          return isSameOrWithin(cx, cy) || isSameOrWithin(cy, cx);
        }),
      );
      if (overlap) fail("rule-5", `moves overlap: ${a.from} -> ${a.to} / ${b.from} -> ${b.to}`, j);
    }
  }
});

export type Move = z.infer<typeof MoveSchema>;
export type MoveTable = z.infer<typeof MoveTableSchema>;

export type ParseMoveTableResult =
  | { ok: true; table: MoveTable; canonical: string }
  | { ok: false; errors: string[] };

/** 直列化 (§4.1): `JSON.stringify(table, null, 2) + "\n"`。key は schema_version, base_commit, moves / from, to, kind の順。 */
export function serializeMoveTable(table: MoveTable): string {
  const ordered = {
    schema_version: table.schema_version,
    base_commit: table.base_commit,
    moves: table.moves.map((m) => ({ from: m.from, to: m.to, kind: m.kind })),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** 表の file のバイト列 (UTF-8 文字列) を検証する。何も動かさず、外れた規則を errors に返す。 */
export function parseMoveTable(text: string): ParseMoveTableResult {
  if (text.charCodeAt(0) === 0xfeff)
    return { ok: false, errors: ["serialization: BOM is not allowed"] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      errors: [`json: ${error instanceof Error ? error.message : String(error)}`],
    };
  }
  // schema_version は先に見て、1 以外の表は他の規則を評価せず拒否する (§4.1 形式の変更)。
  const version =
    typeof raw === "object" && raw !== null
      ? (raw as Record<string, unknown>).schema_version
      : undefined;
  if (version !== FILE_PLACEMENT_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [`schema_version: only ${FILE_PLACEMENT_SCHEMA_VERSION} is accepted`],
    };
  }
  const parsed = MoveTableSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      ),
    };
  }
  const canonical = serializeMoveTable(parsed.data);
  if (canonical !== text) {
    return {
      ok: false,
      errors: [
        "serialization: bytes differ from the canonical form (key order, indent, LF, trailing newline)",
      ],
    };
  }
  return { ok: true, table: parsed.data, canonical };
}

/**
 * 段階 3 の目標構造の行と経過措置の行 (Issue #2412)。
 * 正本の仕様: docs/design/harness/L6-function-design/target-placement-registry.md §2〜§4。
 * JSON の移動表はこの行から生成する交換形式で、行が JSON を読む向きにはしない (RP §9 判断 6)。
 */
export type PlacementClass = "system" | "parts" | "dev" | "tool-root";

export type TargetPlacementRow =
  | {
      readonly id: string;
      readonly placementClass: PlacementClass;
      readonly form: "path";
      readonly target: string;
      readonly source: string | null;
      readonly keep?: readonly string[];
    }
  | {
      readonly id: string;
      readonly placementClass: PlacementClass;
      readonly form: "layer-files";
      readonly target: string;
      readonly sourceDir: string;
      readonly fromLayer: number;
      readonly toLayer: number;
    };

export interface TransitionalPlacementRow {
  readonly id: string;
  readonly path: string;
  readonly ownerIssue: number;
  readonly reason: string;
}

const pathRow = (
  id: string,
  placementClass: PlacementClass,
  target: string,
  source: string | null,
  keep?: readonly string[],
): TargetPlacementRow => ({
  id,
  placementClass,
  form: "path",
  target,
  source,
  ...(keep ? { keep } : {}),
});
const layerRow = (
  id: string,
  placementClass: PlacementClass,
  target: string,
  sourceDir: string,
  fromLayer: number,
  toLayer: number,
): TargetPlacementRow => ({
  id,
  placementClass,
  form: "layer-files",
  target,
  sourceDir,
  fromLayer,
  toLayer,
});

const TEST_DESIGN = "docs/test-design/harness/";
const VMODEL = "docs/templates/vmodel/";
const TPL_DESIGN = "product/parts/templates/design/";
const TPL_TEST = "product/parts/templates/test-design/";
const MIGRATION = "docs/governance/candidates/v4-roadmap/migration/";

/** 本番の移動表の置き場 (RP §4.1 の「置き場」)。TPR-020 の keep で動かない。 */
export const PRODUCTION_MOVE_TABLE_PATH = `${MIGRATION}issue2234-move-table-production.json`;

export const TARGET_PLACEMENT_ROWS: readonly TargetPlacementRow[] = Object.freeze([
  pathRow("TPR-001", "parts", "product/parts/skills/", "skills/"),
  layerRow("TPR-002", "parts", TPL_DESIGN, "docs/templates/design/", 6, 6),
  pathRow("TPR-003", "parts", "product/parts/templates/github/", "docs/templates/github/"),
  pathRow("TPR-004", "parts", "product/parts/templates/prompts/", "docs/templates/prompts/"),
  pathRow("TPR-005", "parts", "product/parts/templates/state/", "docs/templates/state/"),
  pathRow("TPR-007", "parts", "product/parts/adapters/claude/", null),
  pathRow("TPR-008", "parts", "product/parts/adapters/codex/", null),
  pathRow("TPR-010", "system", "product/README.md", "README.md"),
  pathRow("TPR-011", "system", "product/LICENSE", "LICENSE"),
  pathRow("TPR-012", "system", "product/NOTICE", "NOTICE"),
  pathRow("TPR-013", "system", "product/CHANGELOG.md", "CHANGELOG.md"),
  pathRow("TPR-014", "system", "product/.node-version", ".node-version"),
  pathRow("TPR-015", "system", "product/kernel/", null),
  pathRow("TPR-016", "system", "product/engine/", null),
  pathRow("TPR-017", "system", "product/contracts/", null),
  pathRow("TPR-020", "dev", "dev/docs/governance/", "docs/governance/", [MIGRATION]),
  pathRow(
    "TPR-021",
    "dev",
    "dev/docs/design/harness/L0-planning/",
    "docs/design/harness/L0-planning/",
  ),
  pathRow(
    "TPR-022",
    "dev",
    "dev/docs/design/harness/L1-requirements/",
    "docs/design/harness/L1-requirements/",
  ),
  pathRow("TPR-023", "dev", "dev/docs/design/harness/L2-screen/", "docs/design/harness/L2-screen/"),
  pathRow(
    "TPR-024",
    "dev",
    "dev/docs/design/harness/L3-functional/",
    "docs/design/harness/L3-functional/",
  ),
  pathRow(
    "TPR-025",
    "dev",
    "dev/docs/design/harness/L4-basic-design/",
    "docs/design/harness/L4-basic-design/",
  ),
  pathRow(
    "TPR-026",
    "dev",
    "dev/docs/design/harness/L5-detailed-design/",
    "docs/design/harness/L5-detailed-design/",
  ),
  pathRow(
    "TPR-027",
    "dev",
    "dev/docs/design/harness/L6-function-design/",
    "docs/design/harness/L6-function-design/",
  ),
  layerRow("TPR-030", "dev", "dev/docs/test-design/harness/L7-unit/", TEST_DESIGN, 7, 7),
  layerRow("TPR-031", "dev", "dev/docs/test-design/harness/L9-integration/", TEST_DESIGN, 8, 9),
  layerRow("TPR-032", "dev", "dev/docs/test-design/harness/L10-system/", TEST_DESIGN, 9, 10),
  layerRow("TPR-033", "dev", "dev/docs/test-design/harness/L11-ux/", TEST_DESIGN, 10, 11),
  layerRow("TPR-034", "dev", "dev/docs/test-design/harness/L12-acceptance/", TEST_DESIGN, 11, 12),
  layerRow("TPR-035", "dev", "dev/docs/test-design/harness/L12-acceptance/", TEST_DESIGN, 12, 12),
  layerRow("TPR-036", "dev", "dev/docs/test-design/harness/L13-post-deploy/", TEST_DESIGN, 13, 13),
  layerRow("TPR-037", "dev", "dev/docs/test-design/harness/L14-operational/", TEST_DESIGN, 14, 14),
  pathRow("TPR-038", "dev", "dev/docs/test-design/harness/L8-as-built/", null),
  pathRow("TPR-039", "dev", "dev/docs/archive/plans/", "docs/archive/plans/"),
  pathRow("TPR-040", "dev", "dev/tests/", "tests/"),
  pathRow("TPR-041", "dev", "dev/scripts/", "scripts/"),
  pathRow("TPR-042", "dev", "dev/vitest.config.ts", "vitest.config.ts"),
  pathRow("TPR-043", "dev", "dev/records/", null),
  pathRow("TPR-044", "dev", "dev/release/", null),
  pathRow("TPR-045", "dev", "dev/README.md", null),
  pathRow("TPR-050", "tool-root", "package.json", "package.json"),
  pathRow("TPR-051", "tool-root", "package-lock.json", "package-lock.json"),
  pathRow("TPR-052", "tool-root", "biome.json", "biome.json"),
  pathRow("TPR-053", "tool-root", ".gitignore", ".gitignore"),
  pathRow("TPR-054", "tool-root", ".gitattributes", ".gitattributes"),
  pathRow("TPR-055", "tool-root", ".editorconfig", ".editorconfig"),
  ...[0, 1, 2, 3, 4, 5, 6].map((n) => layerRow(`TPR-06${n}`, "parts", TPL_DESIGN, VMODEL, n, n)),
  layerRow("TPR-067", "parts", TPL_TEST, VMODEL, 7, 7),
  layerRow("TPR-068", "parts", TPL_TEST, VMODEL, 8, 9),
  layerRow("TPR-069", "parts", TPL_TEST, VMODEL, 9, 10),
  layerRow("TPR-070", "parts", TPL_TEST, VMODEL, 10, 11),
  layerRow("TPR-071", "parts", TPL_TEST, VMODEL, 11, 12),
  layerRow("TPR-072", "parts", TPL_TEST, VMODEL, 12, 12),
  layerRow("TPR-073", "parts", TPL_TEST, VMODEL, 13, 13),
  layerRow("TPR-074", "parts", TPL_TEST, VMODEL, 14, 14),
  pathRow("TPR-076", "parts", "product/parts/templates/optional/", `${VMODEL}optional/`),
  pathRow(
    "TPR-077",
    "parts",
    "product/parts/templates/review-examples/",
    `${VMODEL}review-examples/`,
  ),
  pathRow("TPR-078", "parts", "product/parts/templates/README.md", `${VMODEL}README.md`),
]);

/** 本番の表に入れない行 (L6 §3 の「入れない」)。その移動元は経過措置の行になる。 */
const NOT_IN_PRODUCTION = new Set(["TPR-010", "TPR-011", "TPR-012", "TPR-013", "TPR-014"]);

export const PRODUCTION_ROW_IDS: readonly string[] = Object.freeze(
  TARGET_PLACEMENT_ROWS.map((row) => row.id).filter((id) => !NOT_IN_PRODUCTION.has(id)),
);

const SRC_OWNER = 2420;
const ROWS_OWNER = 2412;
const trn = (
  id: string,
  path: string,
  reason: string,
  ownerIssue = ROWS_OWNER,
): TransitionalPlacementRow => ({
  id,
  path,
  ownerIssue,
  reason,
});

export const TRANSITIONAL_PLACEMENT_ROWS: readonly TransitionalPlacementRow[] = Object.freeze([
  trn("TRN-001", "src/", "O-01: component から帯への対応が未定", SRC_OWNER),
  trn("TRN-002", MIGRATION, "TPR-020 の keep: 移動表の置き場 (RP §4.1)"),
  trn("TRN-003", "docs/adr/", "O-02"),
  trn("TRN-004", "docs/archive/governance/", "O-03"),
  trn("TRN-005", "docs/archive/memory-legacy-2026-09/", "O-03"),
  trn("TRN-006", "docs/archive/v4-roadmap-pre-20261113/", "O-03"),
  trn("TRN-007", "docs/archive/ut-tdd-agent-harness-concept_v2.1.md", "O-03"),
  trn("TRN-008", "docs/archive/ut-tdd-agent-harness-concept_v3.0.md", "O-03"),
  trn("TRN-009", "docs/archive/ut-tdd-agent-harness-requirements_v1.0.md", "O-03"),
  trn("TRN-010", "docs/archive/ut-tdd-agent-harness-requirements_v1.1.md", "O-03"),
  trn("TRN-011", "docs/templates/adapter/", "O-05"),
  trn("TRN-012", "docs/templates/ops-controls/", "O-06"),
  trn("TRN-013", `${TEST_DESIGN}proposal-document-coverage-routing.md`, "O-07"),
  trn("TRN-014", `${TEST_DESIGN}resource-kernel-fixture-manifest.yaml`, "O-07"),
  trn("TRN-015", "docs/design/harness/L10-ux/", "O-08"),
  trn("TRN-016", "docs/process/", "O-09"),
  trn("TRN-017", "docs/memory/", "O-10"),
  trn("TRN-018", "docs/handover/", "O-10"),
  trn("TRN-019", "docs/migration/", "O-10"),
  trn("TRN-020", "docs/reference/", "O-10"),
  trn("TRN-021", "docs/research/", "O-10"),
  trn("TRN-022", "docs/feedback-log.md", "O-10"),
  trn("TRN-023", "docs/improvement-backlog.md", "O-10"),
  trn("TRN-024", "tsconfig.json", "O-11"),
  trn("TRN-025", "tsconfig.node.json", "O-11"),
  trn("TRN-026", "README.md", "O-12: TPR-010 は本番に入れない"),
  trn("TRN-027", "LICENSE", "O-12: TPR-011 は本番に入れない"),
  trn("TRN-028", "NOTICE", "O-12: TPR-012 は本番に入れない"),
  trn("TRN-029", "CHANGELOG.md", "O-12: TPR-013 は本番に入れない"),
  trn("TRN-030", ".node-version", "O-12: TPR-014 は本番に入れない"),
  trn("TRN-031", ".jscpd.json", "O-13"),
  trn("TRN-032", "ut-tdd.project.json", "O-13"),
  trn("TRN-033", "docs/design/.gitkeep", "O-14: 前処理で削除"),
  trn("TRN-034", "docs/test-design/.gitkeep", "O-14: 前処理で削除"),
  trn("TRN-035", ".vscode/", "RP §3.1 root の規則 4: 前処理で追跡をやめる"),
]);
