import { join } from "node:path";
import { CLAUDE_COMMAND_FILES } from "./claude-command-templates.ts";
import type { GeneratedFile } from "./index.ts";

/** setup が全構成で生成する file と、その template 名の対応。 */
export const COMMON_FILES: { template: string; file: GeneratedFile }[] = [
  {
    template: "common/ut-tdd.mjs",
    file: {
      path: join(".ut-tdd", "bin", "ut-tdd.mjs"),
      category: "A",
      purpose: "Project-local UT-TDD hook wrapper",
    },
  },
  {
    template: "adapter/AGENTS.md",
    file: {
      path: "AGENTS.md",
      category: "A",
      purpose: "UT-TDD adapter instructions (managed block)",
    },
  },
  {
    template: "adapter/CLAUDE.md",
    file: {
      path: "CLAUDE.md",
      category: "A",
      purpose: "UT-TDD shared adapter context (managed block)",
    },
  },
  {
    template: "adapter/.codex/config.toml",
    file: {
      path: join(".codex", "config.toml"),
      category: "A",
      purpose: "Codex project-local hook enablement",
    },
  },
  {
    template: "adapter/.codex/hooks.json",
    file: {
      path: join(".codex", "hooks.json"),
      category: "A",
      purpose: "Codex hook settings for UT-TDD CLI entrypoints",
    },
  },
  {
    template: "adapter/.claude/CLAUDE.md",
    file: {
      path: join(".claude", "CLAUDE.md"),
      category: "A",
      purpose: "Claude runtime adapter instructions (managed block)",
    },
  },
  {
    template: "adapter/.claude/settings.json",
    file: {
      path: join(".claude", "settings.json"),
      category: "A",
      purpose: "Claude hook settings for UT-TDD CLI entrypoints",
    },
  },
  ...CLAUDE_COMMAND_FILES,
  {
    template: "adapter/.claude/commands/ut-tdd-status.md",
    file: {
      path: join(".claude", "commands", "ut-tdd-status.md"),
      category: "A",
      purpose: "Claude slash command for UT-TDD status checks",
    },
  },
  {
    template: "adapter/.claude/commands/ut-tdd-test.md",
    file: {
      path: join(".claude", "commands", "ut-tdd-test.md"),
      category: "A",
      purpose: "Claude slash command for UT-TDD verification",
    },
  },
  // UTF-8/LF 正規化 (mojibake 対策) は consumer-readiness の read-only 検査だけでなく
  // setup が実体を導入して保証する (PLAN-L7-425 I-2)。既存ファイルは runSetup の非破壊 skip に従う。
  {
    template: "common/.editorconfig",
    file: { path: ".editorconfig", category: "A", purpose: "UTF-8 / LF normalization (editor)" },
  },
  {
    template: "common/.gitattributes",
    file: { path: ".gitattributes", category: "A", purpose: "UTF-8 / LF normalization (git)" },
  },
  {
    template: "common/harness-check.yml",
    file: {
      path: join(".github", "workflows", "harness-check.yml"),
      category: "A",
      purpose: "CI (typecheck + regression)",
    },
  },
  {
    template: "common/commitlint.config.cjs",
    file: { path: "commitlint.config.cjs", category: "A", purpose: "Conventional Commits" },
  },
  {
    template: "common/escalation-stale.yml",
    file: {
      path: join(".github", "workflows", "escalation-stale.yml"),
      category: "A",
      purpose: "stale escalation issue workflow",
    },
  },
  {
    template: "common/recovery.md",
    file: {
      path: join(".github", "ISSUE_TEMPLATE", "recovery.md"),
      category: "A",
      purpose: "Recovery issue template",
    },
  },
  {
    template: "common/add-feature.md",
    file: {
      path: join(".github", "ISSUE_TEMPLATE", "add-feature.md"),
      category: "A",
      purpose: "Add-feature issue template",
    },
  },
  {
    template: "common/PULL_REQUEST_TEMPLATE.md",
    file: {
      path: join(".github", "PULL_REQUEST_TEMPLATE.md"),
      category: "A",
      purpose: "PR template",
    },
  },
];
