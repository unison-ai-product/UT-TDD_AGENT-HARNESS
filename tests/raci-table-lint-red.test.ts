/**
 * Issue #770 / UTV4-FR-002 / UTV4-AC-003: RACI A-count Red tests.
 * Contract: docs/design/harness/L6-function-design/raci-table-lint.md.
 * Oracle: docs/test-design/harness/L7-raci-table-lint-test-design.md, 003-005.
 * The implementation is intentionally absent in this Red PR; Green promotes
 * these `it.fails` cases without changing their assertions.
 */
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadIfPresent, moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";

const MODULE_PATH = "src/lint/raci-table.ts";
const MODULE_SPEC = ["..", "src", "lint", "raci-table.ts"].join("/");
const loadModule = () => import(/* @vite-ignore */ MODULE_SPEC);

type RaciResult = {
  ok: boolean;
  findings: { code: string }[];
};

type RaciModule = {
  checkRaciTable(input: { text: string }): RaciResult;
};

const GATES = [
  "G0.5",
  "G1",
  "G2",
  "G3",
  "G4",
  "G5-G6",
  "G7",
  "G8-G9",
  "G10",
  "G11",
  "G12-G14",
] as const;

const ROLES = [
  "po",
  "pm",
  "tl",
  "se",
  "aim",
  "qa",
  "uiux",
  "control",
  "worker",
  "reviewer",
] as const;

function raciOk(): string {
  const header = ["工程", ...ROLES];
  const divider = header.map(() => "---");
  const rows = GATES.map((gate) => {
    const cells = Array<string>(ROLES.length).fill("");
    cells[0] = "A";
    if (gate === "G1" || gate === "G3" || gate === "G4") cells[ROLES.length - 1] = "C";
    return [gate, ...cells];
  });
  return [header, divider, ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");
}

function replaceGateRow(text: string, gate: string, cells: readonly string[]): string {
  const row = [gate, ...cells];
  const line = `| ${row.join(" | ")} |`;
  const pattern = new RegExp(`^\\| ${gate.replaceAll(".", "\\.")} \\|.*\\|$`, "m");
  return text.replace(pattern, line);
}

async function loadRaci(): Promise<Partial<RaciModule>> {
  return loadIfPresent<RaciModule>(MODULE_PATH, loadModule);
}

function check(impl: Partial<RaciModule>, text: string): RaciResult {
  const checkRaciTable = impl.checkRaciTable;
  if (typeof checkRaciTable !== "function") throw new Error("checkRaciTable is missing");
  return checkRaciTable({ text });
}

describe("Issue #770 Red: UTV4-AC-003 — 工程行の A は必ず 1 個", () => {
  it("fixture は必須 gate と role 列を過不足なく持つ", () => {
    const rows = raciOk().split("\n");
    expect(rows).toHaveLength(13);
    expect(rows[0]).toBe(`| 工程 | ${ROLES.join(" | ")} |`);
    expect(GATES.every((gate) => rows.some((row) => row.startsWith(`| ${gate} |`)))).toBe(true);
  });

  it.fails("CANDIDATE-U-RACI-003 UTV4-AC-003: A が 0 個の行を raci.row_a_zero で拒否する", async () => {
    const impl = await loadRaci();
    const cells = Array<string>(ROLES.length).fill("");
    const result = check(impl, replaceGateRow(raciOk(), "G0.5", cells));
    expect(result.ok).toBe(false);
    expect(result.findings.map((finding) => finding.code)).toContain("raci.row_a_zero");
  });

  it.fails("CANDIDATE-U-RACI-004 UTV4-AC-003: A が複数の行を raci.row_a_multiple で拒否する", async () => {
    const impl = await loadRaci();
    const cells = Array<string>(ROLES.length).fill("");
    cells[0] = "A";
    cells[1] = "A/R";
    const result = check(impl, replaceGateRow(raciOk(), "G1", cells));
    expect(result.ok).toBe(false);
    expect(result.findings.map((finding) => finding.code)).toContain("raci.row_a_multiple");
  });

  it.fails("CANDIDATE-U-RACI-005 UTV4-AC-003: A/R は A 1 個として有効にする", async () => {
    const impl = await loadRaci();
    const cells = Array<string>(ROLES.length).fill("");
    cells[0] = "A/R";
    const result = check(impl, replaceGateRow(raciOk(), "G0.5", cells));
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it("module が存在する場合は AC-003 の契約関数を export する", async () => {
    const executionRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
    const importPath = resolve(fileURLToPath(new URL(MODULE_SPEC, import.meta.url)));
    const importFromRoot = relative(executionRoot, importPath).split("\\").join("/");
    expect(importFromRoot).toBe(MODULE_PATH);
    const state = await moduleLoadState(MODULE_PATH, loadModule);
    expect(["absent", "loaded"]).toContain(state);
    if (state === "loaded") {
      const impl = await loadRaci();
      expect(impl.checkRaciTable).toBeTypeOf("function");
    }
  });
});
