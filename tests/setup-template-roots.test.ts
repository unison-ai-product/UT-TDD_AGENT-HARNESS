import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadTemplates } from "../src/setup/node-setup-deps.ts";
import { placedRootDir } from "../src/shared/design-root.ts";

describe("TPR-003 setup template roots", () => {
  it("merges source roots per key and ignores product paths in a Pack consumer", () => {
    const repo = mkdtempSync(join(tmpdir(), "ut-tdd-setup-dual-template-"));
    try {
      mkdirSync(join(repo, "docs", "templates", "github", "common"), { recursive: true });
      mkdirSync(join(repo, "docs", "templates", "github", "team"), { recursive: true });
      mkdirSync(join(repo, "docs", "templates", "adapter"), { recursive: true });
      writeFileSync(
        join(repo, "package.json"),
        JSON.stringify({ utTdd: { artifactProfile: "source" } }),
      );
      const oldRoot = join(repo, "docs", "templates", "github");
      const movedRel = placedRootDir("docs/templates/github");
      expect(movedRel).not.toBeNull();
      const movedRoot = join(repo, movedRel as string);
      mkdirSync(join(movedRoot, "common"), { recursive: true });
      writeFileSync(join(oldRoot, "common", "harness-check.yml"), "old-conflict\n");
      writeFileSync(join(movedRoot, "common", "harness-check.yml"), "new-conflict\n");
      writeFileSync(join(oldRoot, "team", "CODEOWNERS"), "old-only\n");
      writeFileSync(join(repo, "docs", "templates", "adapter", "AGENTS.md"), "adapter-custom\n");
      const source = loadTemplates(repo);
      expect(source["common/harness-check.yml"]).toBe("new-conflict\n");
      expect(source["team/CODEOWNERS"]).toBe("old-only\n");
      expect(source["common/pack-harness-check.yml"]).toBeDefined();
      expect(source["adapter/AGENTS.md"]).toBe("adapter-custom\n");

      const consumer = mkdtempSync(join(tmpdir(), "ut-tdd-pack-template-dual-"));
      try {
        mkdirSync(join(consumer, "product", "parts", "templates", "github", "common"), {
          recursive: true,
        });
        mkdirSync(join(consumer, "docs", "templates", "github", "common"), { recursive: true });
        writeFileSync(
          join(consumer, "product", "parts", "templates", "github", "common", "harness-check.yml"),
          "fake-product\n",
        );
        writeFileSync(
          join(consumer, "docs", "templates", "github", "common", "harness-check.yml"),
          "consumer-custom\n",
        );
        const pack = loadTemplates(consumer);
        expect(pack["common/harness-check.yml"]).toBe("consumer-custom\n");
        expect(pack["common/pack-harness-check.yml"]).toBeDefined();
      } finally {
        rmSync(consumer, { recursive: true, force: true });
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
