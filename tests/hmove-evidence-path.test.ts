import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createHMoveEvidencePathResolver,
  hMoveEvidencePathHasLegacyPrefix,
} from "../src/restructure/hmove-contract-input.ts";
import { GitRepo } from "./support/restructure-tree-hash-fixture.ts";

function check(rows: Array<{ from: string; to: string; kind: "file" | "dir" }>, files: string[]) {
  const repo = GitRepo.init();
  const table = Buffer.from(JSON.stringify({ schema_version: 1, moves: rows }), "utf8");
  const digest = `sha256:${createHash("sha256").update(table).digest("hex")}`;
  const tree = repo.tree(
    Object.fromEntries(files.map((path) => [path, { content: "evidence\n" }])),
  );
  const commit = repo.commit(tree, []);
  return {
    repo,
    digest,
    input: {
      repoRoot: repo.dir,
      t0Commit: "a".repeat(40),
      moveTableDigest: digest,
      moveTablePath: "moves.json",
      moveTableBytes: table,
      hMoveTreeDigest: tree,
      contractPath: "docs/process/vmodel-contract.yaml",
      sourceBytes: new TextEncoder().encode("schema_version: v1\n"),
    },
    commit,
  };
}

describe("H_move evidence path resolver", () => {
  it("accepts a moved legacy tests path and an unmoved current path", () => {
    const f = check(
      [{ from: "tests/legacy.json", to: "dev/tests/legacy.json", kind: "file" }],
      ["dev/tests/legacy.json", "docs/tokens.yaml"],
    );
    try {
      const exists = createHMoveEvidencePathResolver(f.input);
      expect(exists("tests/legacy.json")).toBe(true);
      expect(exists("docs/tokens.yaml")).toBe(true);
      expect(hMoveEvidencePathHasLegacyPrefix(both.input, "dev/tests/legacy.json")).toBe(true);
      expect(hMoveEvidencePathHasLegacyPrefix(both.input, "dev/tests/direct.json")).toBe(false);
      expect(hMoveEvidencePathHasLegacyPrefix(both.input, "dev/docs/direct.json")).toBe(false);
      expect(exists("../escape.json")).toBe(false);
      expect(exists("outside/file.json")).toBe(false);
    } finally {
      f.repo.cleanup();
    }
  });

  it("rejects altered table bytes, ambiguous moves, and missing move destinations", () => {
    const valid = check([{ from: "docs/old.json", to: "dev/docs/new.json", kind: "file" }], []);
    try {
      const altered = { ...valid.input, moveTableBytes: Buffer.from("{}") };
      expect(() => createHMoveEvidencePathResolver(altered)).toThrow(
        "h_move_move_table_digest_mismatch",
      );
      const ambiguous = check(
        [
          { from: "docs/old.json", to: "dev/docs/new.json", kind: "file" },
          { from: "docs/old.json", to: "dev/docs/other.json", kind: "file" },
        ],
        [],
      );
      try {
        expect(createHMoveEvidencePathResolver(ambiguous.input)("docs/old.json")).toBe(false);
      } finally {
        ambiguous.repo.cleanup();
      }
      expect(createHMoveEvidencePathResolver(valid.input)("docs/old.json")).toBe(false);
    } finally {
      valid.repo.cleanup();
    }
  });

  it("requires both UX token and accessibility evidence, resolving each only from its old path", () => {
    const tokenOld = "docs/design/ui/tokens.yaml";
    const a11yOld = "docs/design/ui/ui-standard.md";
    const rows = [
      { from: tokenOld, to: "dev/docs/design/ui/tokens.yaml", kind: "file" as const },
      { from: a11yOld, to: "dev/docs/design/ui/ui-standard.md", kind: "file" as const },
    ];
    const both = check(rows, [
      "dev/docs/design/ui/tokens.yaml",
      "dev/docs/design/ui/ui-standard.md",
    ]);
    try {
      const exists = createHMoveEvidencePathResolver(both.input);
      expect(exists(tokenOld)).toBe(true);
      expect(exists(a11yOld)).toBe(true);
      expect(exists("dev/docs/design/ui/tokens.yaml")).toBe(false);
      expect(exists("dev/docs/design/ui/ui-standard.md")).toBe(false);
    } finally {
      both.repo.cleanup();
    }
    const tokenOnly = check(rows, ["dev/docs/design/ui/tokens.yaml"]);
    try {
      const exists = createHMoveEvidencePathResolver(tokenOnly.input);
      expect(exists(tokenOld)).toBe(true);
      expect(exists(a11yOld)).toBe(false);
    } finally {
      tokenOnly.repo.cleanup();
    }
    const a11yOnly = check(rows, ["dev/docs/design/ui/ui-standard.md"]);
    try {
      const exists = createHMoveEvidencePathResolver(a11yOnly.input);
      expect(exists(tokenOld)).toBe(false);
      expect(exists(a11yOld)).toBe(true);
    } finally {
      a11yOnly.repo.cleanup();
    }
  });
});
