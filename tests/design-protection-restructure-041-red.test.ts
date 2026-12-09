import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as designProtection from "../src/github/design-protection.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

interface RestructureMovePin {
  moveTablePath: string;
  moveTableSha256: string;
  handEditsPath: string;
  handEditsSha256: string;
  codemodEntryPath: string;
  resolutionsSha256: string | null;
}

const PIN_API = designProtection as unknown as {
  RESTRUCTURE_MOVE_PIN: RestructureMovePin | null;
  allowedRestructurePins?: (l6Text: string) => RestructureMovePin[] | null;
};
const L6_PATH = "docs/design/harness/L6-function-design/design-protection-restructure-move.md";
const TABLE_HEADER =
  "| moveTablePath | moveTableSha256 | handEditsPath | handEditsSha256 | codemodEntryPath | resolutionsSha256 | 用途 |";
const TABLE_SEPARATOR = "|---|---|---|---|---|---|---|";
const EMPTY_TABLE_MARKER = "許可した pin の一覧 (0 行):";

const PIN_ONE: RestructureMovePin = {
  moveTablePath: "docs/governance/candidates/v4-roadmap/migration/issue2344-red-moves.json",
  moveTableSha256: "a".repeat(64),
  handEditsPath: "docs/governance/candidates/v4-roadmap/migration/issue2344-red-hand-edits.json",
  handEditsSha256: "b".repeat(64),
  codemodEntryPath: "scripts/codemod-restructure.mjs",
  resolutionsSha256: "c".repeat(64),
};
const PIN_TWO: RestructureMovePin = {
  moveTablePath: "docs/governance/candidates/v4-roadmap/migration/issue2344-red-moves-2.json",
  moveTableSha256: "d".repeat(64),
  handEditsPath: "docs/governance/candidates/v4-roadmap/migration/issue2344-red-hand-edits-2.json",
  handEditsSha256: "e".repeat(64),
  codemodEntryPath: "scripts/codemod-restructure-2.mjs",
  resolutionsSha256: "f".repeat(64),
};

function pinRow(pin: RestructureMovePin, purpose: string): string {
  return `| ${pin.moveTablePath} | ${pin.moveTableSha256} | ${pin.handEditsPath} | ${pin.handEditsSha256} | ${pin.codemodEntryPath} | ${pin.resolutionsSha256} | ${purpose} |`;
}

function l6Snapshot(): string {
  return readFileSync(join(headSnapshotRoot(), L6_PATH), "utf8");
}

function replaceEmptyTable(text: string, rows: string[]): string {
  const lines = text.split(/\r?\n/);
  const markerIndex = lines.findIndex((line) => line.includes(EMPTY_TABLE_MARKER));
  expect(
    markerIndex,
    "actual L6 empty-list marker exists in detached HEAD snapshot",
  ).toBeGreaterThanOrEqual(0);
  const headerIndex = lines.findIndex(
    (line, index) => index > markerIndex && line.trim() === TABLE_HEADER,
  );
  expect(headerIndex, "actual L6 table header follows the empty-list marker").toBeGreaterThan(
    markerIndex,
  );
  expect(lines[headerIndex + 1]?.trim(), "actual L6 table separator follows the header").toBe(
    TABLE_SEPARATOR,
  );
  lines.splice(headerIndex + 2, 0, ...rows);
  lines[markerIndex] = lines[markerIndex].replace("(0 行)", `(${rows.length} 行)`);
  return lines.join("\n");
}

function parsedPins(text: string): RestructureMovePin[] | null {
  if (typeof PIN_API.allowedRestructurePins !== "function") {
    throw new Error("Green contract missing: allowedRestructurePins(l6Text)");
  }
  return PIN_API.allowedRestructurePins(text);
}

describe("issue #2344 U-DPROT-041 L6 static pin table and pure parser", () => {
  it("U-DPROT-041: actual L6 snapshot has zero rows and null production pin", {
    fails: true,
  }, () => {
    const actualL6 = l6Snapshot();
    expect(PIN_API.RESTRUCTURE_MOVE_PIN).toBeNull();
    expect(parsedPins(actualL6)).toEqual([]);
  });

  it("U-DPROT-041(a): two allowed rows fail closed", {
    fails: true,
  }, () => {
    const twoRows = replaceEmptyTable(l6Snapshot(), [
      pinRow(PIN_ONE, "fixture one"),
      pinRow(PIN_TWO, "fixture two"),
    ]);
    expect(
      parsedPins(twoRows),
      "more than one row must be rejected, not partially accepted",
    ).toBeNull();
  });

  it("U-DPROT-041(b): changed table heading fails closed", {
    fails: true,
  }, () => {
    const changedHeading = l6Snapshot().replace(
      TABLE_HEADER,
      TABLE_HEADER.replace("moveTableSha256", "moveTableHash"),
    );
    expect(changedHeading).not.toBe(l6Snapshot());
    expect(
      parsedPins(changedHeading),
      "an unrecognized schema must not look like the valid zero-row table",
    ).toBeNull();
  });

  it("U-DPROT-041(c): one-field pin mismatch reports the differing field", {
    fails: true,
  }, () => {
    const oneRowL6 = replaceEmptyTable(l6Snapshot(), [pinRow(PIN_ONE, "fixture one")]);
    const mismatchedPin = { ...PIN_ONE, handEditsSha256: "9".repeat(64) };
    const differingFields = (Object.keys(PIN_ONE) as (keyof RestructureMovePin)[]).filter(
      (field) => PIN_ONE[field] !== mismatchedPin[field],
    );
    const parsed = parsedPins(oneRowL6);
    expect(parsed).toEqual([PIN_ONE]);
    const fieldsAgainstDocument = (Object.keys(PIN_ONE) as (keyof RestructureMovePin)[]).filter(
      (field) => parsed?.[0]?.[field] !== mismatchedPin[field],
    );
    expect(differingFields, "fixture construction must differ in one field").toEqual([
      "handEditsSha256",
    ]);
    expect(fieldsAgainstDocument, "diagnosis must identify the constant/document mismatch").toEqual(
      ["handEditsSha256"],
    );
  });
});
