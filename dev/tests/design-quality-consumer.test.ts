import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadL6FrCoverageDocs } from "../../src/lint/l6-fr-coverage.ts";
import { openHarnessDb } from "../../src/state-db/index.ts";
import { migrate } from "../../src/state-db/migration.ts";
import { projectDesignQualityCoverage } from "../../src/state-db/projection-writer.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTestTree(root);
});

/** 導入先 (本体の印が無い package.json) の一時 repo。 */
function consumer(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-design-quality-"));
  roots.push(root);
  for (const [rel, text] of Object.entries({ "package.json": "{}", ...files })) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text, "utf8");
  }
  return root;
}

function project(root: string) {
  const db = openHarnessDb(":memory:", { repoRoot: root });
  try {
    migrate(db);
    projectDesignQualityCoverage(root, db);
    return {
      coverage: db.prepare("SELECT subject_id FROM coverage WHERE scope = 'design-quality'").all(),
      loadErrors: db
        .prepare("SELECT subject_id FROM findings WHERE kind = 'design-quality-load-error'")
        .all(),
    };
  } finally {
    db.close();
  }
}

/** Red の試験 (#889)。実装の PR で `it.fails` を `it` に戻す。 */
describe("設計品質の投影と導入先 (#889)", () => {
  it.fails("U-DESIGNDB-R5: harness 配置の設計 root が無い導入先では、行も load-error も出さない", () => {
    const trees: Record<string, string>[] = [{}, { "docs/design/overview.md": "# 自分の設計\n" }];
    for (const files of trees) {
      expect(project(consumer(files))).toEqual({ coverage: [], loadErrors: [] });
    }
  });

  it("U-DESIGNDB-R5: 設計 root があるのに入力が欠けるときは、load-error を残す", () => {
    const root = consumer({ "docs/design/harness/README.md": "# 作りかけ\n" });
    expect(project(root).loadErrors).not.toEqual([]);
  });

  it.fails("U-DESIGNDB-R6: l6-fr-coverage の FR registry は、渡した repo から読む", () => {
    const l1 = [
      "## §1 機能一覧",
      "",
      "| ID | 名称 | 出典 | 入力 | 出力 | 優先 | 画面 |",
      "|---|---|---|---|---|---|---|",
      "| **FR-L1-99** | f | s | i | o | P1 | - |",
      "",
      "### §1.1 補足",
      "",
    ].join("\n");
    const root = consumer({
      "docs/design/harness/L1-requirements/functional-requirements.md": l1,
      "docs/design/harness/L1-requirements/screen-requirements.md": "# screen\n",
      "docs/design/harness/L3-functional/functional-requirements.md": "# L3\n",
      "docs/design/harness/L6-function-design/fr-unit-coverage.md": "# matrix\n",
    });
    expect(loadL6FrCoverageDocs(root).frIds).toEqual(["FR-L1-99"]);
  });
});
