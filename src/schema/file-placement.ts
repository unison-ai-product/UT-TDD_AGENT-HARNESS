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

const pathRow = (input: {
  id: string;
  placementClass: PlacementClass;
  target: string;
  source: string | null;
  keep?: readonly string[];
}): TargetPlacementRow => {
  const { id, placementClass, target, source, keep } = input;
  return {
    id,
    placementClass,
    form: "path",
    target,
    source,
    ...(keep ? { keep } : {}),
  };
};
const layerRow = (input: {
  id: string;
  placementClass: PlacementClass;
  target: string;
  sourceDir: string;
  fromLayer: number;
  toLayer: number;
}): TargetPlacementRow => {
  const { id, placementClass, target, sourceDir, fromLayer, toLayer } = input;
  return {
    id,
    placementClass,
    form: "layer-files",
    target,
    sourceDir,
    fromLayer,
    toLayer,
  };
};

const TEST_DESIGN = "docs/test-design/harness/";
const VMODEL = "docs/templates/vmodel/";
const TPL_DESIGN = "product/parts/templates/design/";
const TPL_TEST = "product/parts/templates/test-design/";
const MIGRATION = "docs/governance/candidates/v4-roadmap/migration/";

/** 本番の移動表の置き場 (RP §4.1 の「置き場」)。TPR-020 の keep で動かない。 */
export const PRODUCTION_MOVE_TABLE_PATH = `${MIGRATION}issue2234-move-table-production.json`;

export const TARGET_PLACEMENT_ROWS: readonly TargetPlacementRow[] = Object.freeze([
  pathRow({
    id: "TPR-001",
    placementClass: "parts",
    target: "product/parts/skills/",
    source: "skills/",
  }),
  layerRow({
    id: "TPR-002",
    placementClass: "parts",
    target: TPL_DESIGN,
    sourceDir: "docs/templates/design/",
    fromLayer: 6,
    toLayer: 6,
  }),
  pathRow({
    id: "TPR-003",
    placementClass: "parts",
    target: "product/parts/templates/github/",
    source: "docs/templates/github/",
  }),
  pathRow({
    id: "TPR-004",
    placementClass: "parts",
    target: "product/parts/templates/prompts/",
    source: "docs/templates/prompts/",
  }),
  pathRow({
    id: "TPR-005",
    placementClass: "parts",
    target: "product/parts/templates/state/",
    source: "docs/templates/state/",
  }),
  pathRow({
    id: "TPR-007",
    placementClass: "parts",
    target: "product/parts/adapters/claude/",
    source: null,
  }),
  pathRow({
    id: "TPR-008",
    placementClass: "parts",
    target: "product/parts/adapters/codex/",
    source: null,
  }),
  pathRow({
    id: "TPR-010",
    placementClass: "system",
    target: "product/README.md",
    source: "README.md",
  }),
  pathRow({
    id: "TPR-011",
    placementClass: "system",
    target: "product/LICENSE",
    source: "LICENSE",
  }),
  pathRow({ id: "TPR-012", placementClass: "system", target: "product/NOTICE", source: "NOTICE" }),
  pathRow({
    id: "TPR-013",
    placementClass: "system",
    target: "product/CHANGELOG.md",
    source: "CHANGELOG.md",
  }),
  pathRow({
    id: "TPR-014",
    placementClass: "system",
    target: "product/.node-version",
    source: ".node-version",
  }),
  pathRow({ id: "TPR-015", placementClass: "system", target: "product/kernel/", source: null }),
  pathRow({ id: "TPR-016", placementClass: "system", target: "product/engine/", source: null }),
  pathRow({ id: "TPR-017", placementClass: "system", target: "product/contracts/", source: null }),
  pathRow({
    id: "TPR-020",
    placementClass: "dev",
    target: "dev/docs/governance/",
    source: "docs/governance/",
    keep: [MIGRATION],
  }),
  pathRow({
    id: "TPR-021",
    placementClass: "dev",
    target: "dev/docs/design/harness/L0-planning/",
    source: "docs/design/harness/L0-planning/",
  }),
  pathRow({
    id: "TPR-022",
    placementClass: "dev",
    target: "dev/docs/design/harness/L1-requirements/",
    source: "docs/design/harness/L1-requirements/",
  }),
  pathRow({
    id: "TPR-023",
    placementClass: "dev",
    target: "dev/docs/design/harness/L2-screen/",
    source: "docs/design/harness/L2-screen/",
  }),
  pathRow({
    id: "TPR-024",
    placementClass: "dev",
    target: "dev/docs/design/harness/L3-functional/",
    source: "docs/design/harness/L3-functional/",
  }),
  pathRow({
    id: "TPR-025",
    placementClass: "dev",
    target: "dev/docs/design/harness/L4-basic-design/",
    source: "docs/design/harness/L4-basic-design/",
  }),
  pathRow({
    id: "TPR-026",
    placementClass: "dev",
    target: "dev/docs/design/harness/L5-detailed-design/",
    source: "docs/design/harness/L5-detailed-design/",
  }),
  pathRow({
    id: "TPR-027",
    placementClass: "dev",
    target: "dev/docs/design/harness/L6-function-design/",
    source: "docs/design/harness/L6-function-design/",
  }),
  layerRow({
    id: "TPR-030",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L7-unit/",
    sourceDir: TEST_DESIGN,
    fromLayer: 7,
    toLayer: 7,
  }),
  layerRow({
    id: "TPR-031",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L9-integration/",
    sourceDir: TEST_DESIGN,
    fromLayer: 8,
    toLayer: 9,
  }),
  layerRow({
    id: "TPR-032",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L10-system/",
    sourceDir: TEST_DESIGN,
    fromLayer: 9,
    toLayer: 10,
  }),
  layerRow({
    id: "TPR-033",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L11-ux/",
    sourceDir: TEST_DESIGN,
    fromLayer: 10,
    toLayer: 11,
  }),
  layerRow({
    id: "TPR-034",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L12-acceptance/",
    sourceDir: TEST_DESIGN,
    fromLayer: 11,
    toLayer: 12,
  }),
  layerRow({
    id: "TPR-035",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L12-acceptance/",
    sourceDir: TEST_DESIGN,
    fromLayer: 12,
    toLayer: 12,
  }),
  layerRow({
    id: "TPR-036",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L13-post-deploy/",
    sourceDir: TEST_DESIGN,
    fromLayer: 13,
    toLayer: 13,
  }),
  layerRow({
    id: "TPR-037",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L14-operational/",
    sourceDir: TEST_DESIGN,
    fromLayer: 14,
    toLayer: 14,
  }),
  pathRow({
    id: "TPR-038",
    placementClass: "dev",
    target: "dev/docs/test-design/harness/L8-as-built/",
    source: null,
  }),
  pathRow({
    id: "TPR-039",
    placementClass: "dev",
    target: "dev/docs/archive/plans/",
    source: "docs/archive/plans/",
  }),
  pathRow({ id: "TPR-040", placementClass: "dev", target: "dev/tests/", source: "tests/" }),
  pathRow({ id: "TPR-041", placementClass: "dev", target: "dev/scripts/", source: "scripts/" }),
  pathRow({
    id: "TPR-042",
    placementClass: "dev",
    target: "dev/vitest.config.ts",
    source: "vitest.config.ts",
  }),
  pathRow({ id: "TPR-043", placementClass: "dev", target: "dev/records/", source: null }),
  pathRow({ id: "TPR-044", placementClass: "dev", target: "dev/release/", source: null }),
  pathRow({ id: "TPR-045", placementClass: "dev", target: "dev/README.md", source: null }),
  pathRow({
    id: "TPR-050",
    placementClass: "tool-root",
    target: "package.json",
    source: "package.json",
  }),
  pathRow({
    id: "TPR-051",
    placementClass: "tool-root",
    target: "package-lock.json",
    source: "package-lock.json",
  }),
  pathRow({
    id: "TPR-052",
    placementClass: "tool-root",
    target: "biome.json",
    source: "biome.json",
  }),
  pathRow({
    id: "TPR-053",
    placementClass: "tool-root",
    target: ".gitignore",
    source: ".gitignore",
  }),
  pathRow({
    id: "TPR-054",
    placementClass: "tool-root",
    target: ".gitattributes",
    source: ".gitattributes",
  }),
  pathRow({
    id: "TPR-055",
    placementClass: "tool-root",
    target: ".editorconfig",
    source: ".editorconfig",
  }),
  ...[0, 1, 2, 3, 4, 5, 6].map((n) =>
    layerRow({
      id: `TPR-06${n}`,
      placementClass: "parts",
      target: TPL_DESIGN,
      sourceDir: VMODEL,
      fromLayer: n,
      toLayer: n,
    }),
  ),
  layerRow({
    id: "TPR-067",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 7,
    toLayer: 7,
  }),
  layerRow({
    id: "TPR-068",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 8,
    toLayer: 9,
  }),
  layerRow({
    id: "TPR-069",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 9,
    toLayer: 10,
  }),
  layerRow({
    id: "TPR-070",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 10,
    toLayer: 11,
  }),
  layerRow({
    id: "TPR-071",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 11,
    toLayer: 12,
  }),
  layerRow({
    id: "TPR-072",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 12,
    toLayer: 12,
  }),
  layerRow({
    id: "TPR-073",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 13,
    toLayer: 13,
  }),
  layerRow({
    id: "TPR-074",
    placementClass: "parts",
    target: TPL_TEST,
    sourceDir: VMODEL,
    fromLayer: 14,
    toLayer: 14,
  }),
  pathRow({
    id: "TPR-076",
    placementClass: "parts",
    target: "product/parts/templates/optional/",
    source: `${VMODEL}optional/`,
  }),
  pathRow({
    id: "TPR-077",
    placementClass: "parts",
    target: "product/parts/templates/review-examples/",
    source: `${VMODEL}review-examples/`,
  }),
  pathRow({
    id: "TPR-078",
    placementClass: "parts",
    target: "product/parts/templates/README.md",
    source: `${VMODEL}README.md`,
  }),
]);

/** 本番の表に入れない行 (L6 §3 の「入れない」)。その移動元は経過措置の行になる。 */
const NOT_IN_PRODUCTION = new Set(["TPR-010", "TPR-011", "TPR-012", "TPR-013", "TPR-014"]);

export const PRODUCTION_ROW_IDS: readonly string[] = Object.freeze(
  TARGET_PLACEMENT_ROWS.map((row) => row.id).filter((id) => !NOT_IN_PRODUCTION.has(id)),
);

const SRC_OWNER = 2420;
const ROWS_OWNER = 2412;
const trn = (input: {
  id: string;
  path: string;
  reason: string;
  ownerIssue?: number;
}): TransitionalPlacementRow => ({
  id: input.id,
  path: input.path,
  ownerIssue: input.ownerIssue ?? ROWS_OWNER,
  reason: input.reason,
});

export const TRANSITIONAL_PLACEMENT_ROWS: readonly TransitionalPlacementRow[] = Object.freeze([
  trn({
    id: "TRN-001",
    path: "src/",
    reason: "O-01: component から帯への対応が未定",
    ownerIssue: SRC_OWNER,
  }),
  trn({ id: "TRN-002", path: MIGRATION, reason: "TPR-020 の keep: 移動表の置き場 (RP §4.1)" }),
  trn({ id: "TRN-003", path: "docs/adr/", reason: "O-02" }),
  trn({ id: "TRN-004", path: "docs/archive/governance/", reason: "O-03" }),
  trn({ id: "TRN-005", path: "docs/archive/memory-legacy-2026-09/", reason: "O-03" }),
  trn({ id: "TRN-006", path: "docs/archive/v4-roadmap-pre-20261113/", reason: "O-03" }),
  trn({ id: "TRN-007", path: "docs/archive/ut-tdd-agent-harness-concept_v2.1.md", reason: "O-03" }),
  trn({ id: "TRN-008", path: "docs/archive/ut-tdd-agent-harness-concept_v3.0.md", reason: "O-03" }),
  trn({
    id: "TRN-009",
    path: "docs/archive/ut-tdd-agent-harness-requirements_v1.0.md",
    reason: "O-03",
  }),
  trn({
    id: "TRN-010",
    path: "docs/archive/ut-tdd-agent-harness-requirements_v1.1.md",
    reason: "O-03",
  }),
  trn({ id: "TRN-011", path: "docs/templates/adapter/", reason: "O-05" }),
  trn({ id: "TRN-012", path: "docs/templates/ops-controls/", reason: "O-06" }),
  trn({
    id: "TRN-013",
    path: `${TEST_DESIGN}proposal-document-coverage-routing.md`,
    reason: "O-07",
  }),
  trn({
    id: "TRN-014",
    path: `${TEST_DESIGN}resource-kernel-fixture-manifest.yaml`,
    reason: "O-07",
  }),
  trn({ id: "TRN-015", path: "docs/design/harness/L10-ux/", reason: "O-08" }),
  trn({ id: "TRN-016", path: "docs/process/", reason: "O-09" }),
  trn({ id: "TRN-017", path: "docs/memory/", reason: "O-10" }),
  trn({ id: "TRN-018", path: "docs/handover/", reason: "O-10" }),
  trn({ id: "TRN-019", path: "docs/migration/", reason: "O-10" }),
  trn({ id: "TRN-020", path: "docs/reference/", reason: "O-10" }),
  trn({ id: "TRN-021", path: "docs/research/", reason: "O-10" }),
  trn({ id: "TRN-022", path: "docs/feedback-log.md", reason: "O-10" }),
  trn({ id: "TRN-023", path: "docs/improvement-backlog.md", reason: "O-10" }),
  trn({ id: "TRN-024", path: "tsconfig.json", reason: "O-11" }),
  trn({ id: "TRN-025", path: "tsconfig.node.json", reason: "O-11" }),
  trn({ id: "TRN-026", path: "README.md", reason: "O-12: TPR-010 は本番に入れない" }),
  trn({ id: "TRN-027", path: "LICENSE", reason: "O-12: TPR-011 は本番に入れない" }),
  trn({ id: "TRN-028", path: "NOTICE", reason: "O-12: TPR-012 は本番に入れない" }),
  trn({ id: "TRN-029", path: "CHANGELOG.md", reason: "O-12: TPR-013 は本番に入れない" }),
  trn({ id: "TRN-030", path: ".node-version", reason: "O-12: TPR-014 は本番に入れない" }),
  trn({ id: "TRN-031", path: ".jscpd.json", reason: "O-13" }),
  trn({ id: "TRN-032", path: "ut-tdd.project.json", reason: "O-13" }),
  trn({ id: "TRN-033", path: "docs/design/.gitkeep", reason: "O-14: 前処理で削除" }),
  trn({ id: "TRN-034", path: "docs/test-design/.gitkeep", reason: "O-14: 前処理で削除" }),
  trn({ id: "TRN-035", path: ".vscode/", reason: "RP §3.1 root の規則 4: 前処理で追跡をやめる" }),
]);
