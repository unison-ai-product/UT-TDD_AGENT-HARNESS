import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  classifyPlacementPath,
  PLACEMENT_FILE_ROWS,
  PLACEMENT_SUBTREE_ROWS,
} from "../../src/schema/file-placement.ts";

/* repository-placement.md §4.2 段階 1 の path ルール (registry の単体、AC-083 (a)(b) Green 基準 3)。 */
describe("placement path rules (stage 1)", () => {
  it("既存 dir の下は深さによらず placed", () => {
    expect(classifyPlacementPath("src/placement/a/b/c.ts").status).toBe("placed");
    expect(classifyPlacementPath("docs/design/harness/x.md").status).toBe("placed");
    expect(classifyPlacementPath("dev/tests/anything/x.test.ts").status).toBe("placed");
    expect(classifyPlacementPath("src/cli.ts").status).toBe("placed");
  });

  it("governed root の中の未登録 path は unplaced で、docs は候補を辞書順で返す", () => {
    const r = classifyPlacementPath("docs/scratch-notes/x.md");
    expect(r.status).toBe("unplaced");
    expect(r.suggestedPaths).toEqual(["docs/reference/x.md", "docs/research/x.md"]);
    expect(classifyPlacementPath("src/newdir/x.ts")).toEqual({
      status: "unplaced",
      suggestedPaths: [],
    });
    expect(classifyPlacementPath("product/x.md").status).toBe("unplaced");
    expect(classifyPlacementPath("docs/new-root-file.md").status).toBe("unplaced");
  });

  it("governed root の外と ignore 対象は outside-governed", () => {
    expect(classifyPlacementPath("README.md").status).toBe("outside-governed");
    expect(classifyPlacementPath(".ut-tdd/x.json").status).toBe("outside-governed");
    expect(classifyPlacementPath("product/parts/skills/a/SKILL.md").status).toBe("outside-governed");
    expect(classifyPlacementPath("docs/scratch/x.md", () => true).status).toBe("outside-governed");
  });

  it("大文字小文字は正規形で照合する", () => {
    expect(classifyPlacementPath("Docs/Design/x.md").status).toBe("placed");
    expect(classifyPlacementPath("SRC/cli.ts").status).toBe("placed");
  });

  it("排他: subtree の行は祖先・子孫の関係に無く、file の行は subtree の下に無い", () => {
    for (const a of PLACEMENT_SUBTREE_ROWS)
      for (const b of PLACEMENT_SUBTREE_ROWS) if (a !== b) expect(b.startsWith(a)).toBe(false);
    for (const f of PLACEMENT_FILE_ROWS)
      expect(PLACEMENT_SUBTREE_ROWS.some((row) => f.startsWith(row))).toBe(false);
  });

  it("不変条件: suggestedPaths はすべて placed になり、同じ入力は同じ結果", () => {
    for (const p of ["docs/scratch-notes/x.md", "docs/a/b/y.md"]) {
      const r = classifyPlacementPath(p);
      for (const s of r.suggestedPaths) expect(classifyPlacementPath(s).status).toBe("placed");
      expect(classifyPlacementPath(p)).toEqual(r);
    }
  });

  it("実 repo: tracked file はすべて placed か outside-governed (表が実 tree と一致する)", () => {
    const out = execFileSync("git", ["ls-files", "-z"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    const unplaced = out
      .split("\0")
      .filter((p) => p.length > 0)
      .filter((p) => classifyPlacementPath(p).status === "unplaced");
    expect(unplaced).toEqual([]);
  });
});
