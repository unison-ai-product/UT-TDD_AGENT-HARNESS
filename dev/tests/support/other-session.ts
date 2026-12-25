import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 別の session が作業中の状態を作る (work-guard は作業中の session があるときだけ block する)。 */
export function seedOtherSession(repoRoot: string): void {
  const dir = join(repoRoot, ".ut-tdd", "logs", "session");
  mkdirSync(dir, { recursive: true });
  // fixture の git status に log を出さない。
  writeFileSync(join(dir, "..", ".gitignore"), "*\n");
  writeFileSync(
    join(dir, "other-session.jsonl"),
    `${JSON.stringify({ ts: new Date().toISOString(), event_type: "tool_use" })}\n`,
  );
}
