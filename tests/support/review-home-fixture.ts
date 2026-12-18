import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { resolveRepositoryRoot } from "../../src/feedback/repository-root.ts";
import { claudeProjectSlug } from "../../src/state-db/token-tracker.ts";

// strict review は author / reviewer の private memory の保存先が解決でき、かつ別であることを要求する
// (#2480 AC-063 c)。実 home に依存させないため、一時 home に両 family の保存先を作って HOME を差し替え、
// test の終了時に戻す。repoRoot をそのまま返すので、既存の引数の位置で包んで使える。
export function withReviewHome(repoRoot: string): string {
  const home = mkdtempSync(join(tmpdir(), "ut-tdd-review-home-"));
  const slug = claudeProjectSlug(resolveRepositoryRoot(repoRoot));
  mkdirSync(join(home, ".claude", "projects", slug, "memory"), { recursive: true });
  mkdirSync(join(home, ".codex", "memories"), { recursive: true });
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  onTestFinished(() => {
    for (const key of ["HOME", "USERPROFILE"] as const) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(home, { recursive: true, force: true });
  });
  return repoRoot;
}
