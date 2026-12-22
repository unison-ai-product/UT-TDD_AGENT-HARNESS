import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadTemplates } from "../src/setup/node-setup-deps.ts";
import { BUILTIN_GITHUB_TEMPLATES } from "../src/setup/templates.ts";

describe("TPR-003 setup template roots", () => {
  it("CANDIDATE-U-TGROOT-009: merges source roots per key and ignores Pack product paths", () => {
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
      const movedRoot = join(repo, "product", "parts", "templates", "github");
      mkdirSync(join(movedRoot, "common"), { recursive: true });
      writeFileSync(join(oldRoot, "common", "harness-check.yml"), "old-conflict\n");
      writeFileSync(join(movedRoot, "common", "harness-check.yml"), "new-conflict\n");
      writeFileSync(join(oldRoot, "team", "CODEOWNERS"), "old-only\n");
      writeFileSync(join(repo, "docs", "templates", "adapter", "AGENTS.md"), "adapter-custom\n");
      const source = loadTemplates(repo);
      expect(source["common/harness-check.yml"]).toBe("new-conflict\n");
      expect(source["team/CODEOWNERS"]).toBe("old-only\n");
      expect(source["common/recovery.md"]).toBe(BUILTIN_GITHUB_TEMPLATES["common/recovery.md"]);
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
        expect(pack["common/recovery.md"]).toBe(BUILTIN_GITHUB_TEMPLATES["common/recovery.md"]);
      } finally {
        rmSync(consumer, { recursive: true, force: true });
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("CANDIDATE-U-TGROOT-009: asserts required-key loss for unrelated-only old and new roots", () => {
    const repo = mkdtempSync(join(tmpdir(), "ut-tdd-setup-dual-missing-"));
    try {
      mkdirSync(join(repo, "docs", "templates", "github", "other"), { recursive: true });
      mkdirSync(join(repo, "product", "parts", "templates", "github", "other"), {
        recursive: true,
      });
      writeFileSync(
        join(repo, "package.json"),
        JSON.stringify({ utTdd: { artifactProfile: "source" } }),
      );
      writeFileSync(
        join(repo, "docs", "templates", "github", "other", "README.md"),
        "old unrelated\n",
      );
      writeFileSync(
        join(repo, "product", "parts", "templates", "github", "other", "README.md"),
        "new unrelated\n",
      );
      const actual = loadTemplates(repo);
      const expectedKeys = [
        "common/harness-check.yml",
        "common/pack-harness-check.yml",
        "team/CODEOWNERS",
      ];
      const missing = expectedKeys.filter((key) => !Object.hasOwn(actual, key));
      expect(missing).toEqual(["common/pack-harness-check.yml"]);
      expect(actual["common/pack-harness-check.yml"]).toBeUndefined();
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
