import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildRestructureCommit,
  type ReferenceCodemodReport,
} from "../src/restructure/reference-codemod.ts";
import { scanReferences } from "../src/restructure/reference-scan.ts";

function git(root: string, args: readonly string[]): Buffer {
  return execFileSync("git", ["-C", root, ...args], { stdio: ["ignore", "pipe", "pipe"] });
}
describe("issue #2237 producer classification adapter", () => {
  let root = "";
  let report!: ReferenceCodemodReport;
  let buildInput!: Parameters<typeof buildRestructureCommit>[0];

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-report-contract-"));
    git(root, ["init", "--quiet"]);
    git(root, ["config", "user.name", "Fixture"]);
    git(root, ["config", "user.email", "fixture@example.invalid"]);
    mkdirSync(join(root, "old"), { recursive: true });
    writeFileSync(join(root, "old", "item.md"), "synthetic source\n", "utf8");
    writeFileSync(join(root, "index.md"), "[item](old/item.md)\n", "utf8");
    writeFileSync(join(root, "notes.md"), "old directory is mentioned in prose.\n", "utf8");
    writeFileSync(join(root, "source.ts"), 'const registry = "old";\n', "utf8");
    git(root, ["add", "old/item.md", "index.md", "notes.md", "source.ts"]);
    git(root, ["commit", "--quiet", "-m", "report contract fixture"]);

    const baseCommit = git(root, ["rev-parse", "HEAD"]).toString("ascii").trim();
    const blobOid = git(root, ["rev-parse", "HEAD:old/item.md"]).toString("ascii").trim();
    const blob = git(root, ["cat-file", "blob", blobOid]);
    const indexOid = git(root, ["rev-parse", "HEAD:index.md"]).toString("ascii").trim();
    const indexBlob = git(root, ["cat-file", "blob", indexOid]);
    const notesOid = git(root, ["rev-parse", "HEAD:notes.md"]).toString("ascii").trim();
    const notesBlob = git(root, ["cat-file", "blob", notesOid]);
    const sourceOid = git(root, ["rev-parse", "HEAD:source.ts"]).toString("ascii").trim();
    const sourceBlob = git(root, ["cat-file", "blob", sourceOid]);
    const moves = [{ from: "old", to: "new", kind: "dir" as const }];
    const scan = scanReferences({ repo: root, baseCommit, moves });
    expect(scan.hits.length).toBeGreaterThan(0);
    buildInput = {
      repo: root,
      baseCommit,
      codemodCommit: baseCommit,
      moveTablePath:
        "docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r2.json",
      moveTableSha256: "a".repeat(64),
      moves,
      baseEntries: [
        { mode: "100644", oid: blobOid, path: "old/item.md" },
        { mode: "100644", oid: indexOid, path: "index.md" },
        { mode: "100644", oid: notesOid, path: "notes.md" },
        { mode: "100644", oid: sourceOid, path: "source.ts" },
      ],
      baseBlobs: new Map([
        [blobOid, blob],
        [indexOid, indexBlob],
        [notesOid, notesBlob],
        [sourceOid, sourceBlob],
      ]),
      hits: scan.hits,
      counts: scan.summary,
      resolutionTables: [],
      normalizePath: (path) => path.toLowerCase(),
      commitMessage: "codemod report contract fixture",
    };
    const result = buildRestructureCommit(buildInput);

    expect(result.ok).toBe(false);
    expect(result.report.stopped).toContainEqual(
      expect.objectContaining({
        reason: "unresolved",
        hits: expect.arrayContaining([expect.objectContaining({ file: "source.ts", text: "old" })]),
      }),
    );
    expect(result.report.hits).toContainEqual(
      expect.objectContaining({
        file: "notes.md",
        kind: "ambiguous",
        text: "old",
        replacement: "old",
        offset: 0,
      }),
    );
    expect(result.report.stopped.flatMap((stop) => stop.hits ?? [])).toContainEqual(
      expect.objectContaining({ file: "notes.md", offset: 0, text: "old" }),
    );

    report = result.report;
  });

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("keeps the producer blocked when evidence is incomplete", () => {
    expect(report.tree_oid).toBeUndefined();
    expect(report.stop_reasons.map((stop) => stop.reason)).toContain("unresolved");
  });

  // L7 CANDIDATE-U-RCODEMOD-061/063: no-op 分類 (prose_bare) の件数と digest が報告に記録されない間は、
  // no-op 分類だけが残る入力でも止まり、commit を作らない (止まらない抜け道を作らない)。
  it("keeps stopping when only no-op classifiable occurrences remain and no class record exists", () => {
    const hits = buildInput.hits.filter((hit) => hit.file !== "source.ts");
    const result = buildRestructureCommit({ ...buildInput, hits });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("no-op-only input must not commit without a class record");
    expect(result.report.tree_oid).toBeUndefined();
    expect(result.report).not.toHaveProperty("contract_classes");
    expect(result.report.stopped).toContainEqual(
      expect.objectContaining({
        reason: "unresolved",
        hits: expect.arrayContaining([
          expect.objectContaining({ file: "notes.md", offset: 0, text: "old" }),
        ]),
      }),
    );
  });

  it("reports a duplicated occurrence key as unresolved", () => {
    const original = buildInput.hits.find(
      (hit) => hit.file === "notes.md" && hit.kind === "ambiguous" && hit.text === "old",
    );
    if (!original) throw new Error("ambiguous prose hit missing from scanner fixture");
    const duplicate = { ...original, end: original.end + 1 };
    const hits = [
      ...buildInput.hits.filter((hit) => hit.file !== "source.ts"),
      original,
      duplicate,
    ];
    const result = buildRestructureCommit({ ...buildInput, hits });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("duplicate occurrence key must remain unresolved");
    expect(result.report.stopped).toContainEqual(
      expect.objectContaining({
        reason: "unresolved",
        hits: expect.arrayContaining([
          expect.objectContaining({ file: "notes.md", offset: 0, kind: "ambiguous", text: "old" }),
        ]),
      }),
    );
  });
});
