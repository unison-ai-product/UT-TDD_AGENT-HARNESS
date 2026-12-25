import type { Command } from "commander";
import { checkPrivacyScan } from "../lint/privacy-scan-inputs.ts";

/** 履歴を書き換えずに直す手順。検査の結果と終了コードは変えない (#3088 C-11)。 */
const COMMIT_META_GUIDANCE = `privacy-scan: commit の author / committer / message に email の形があります。
  1. git config user.email <GitHub の noreply アドレス>
  2. git switch -c <新しい branch> origin/main && git merge --squash <今の branch>
  3. git commit し、新しい branch で PR を出し直す (元の branch は書き換えない)
`;

/**
 * privacy scan (`ut-tdd privacy-scan check`, issue #1391). Registered from src/cli.ts.
 * Read-only: email-shape check over the committed tree or a PR range. The local default is a
 * warning (exit 0); `--fail-close` (CI) exits 1 on findings. The denylist is never read here.
 */
export function registerPrivacyScanCommands(program: Command): void {
  const privacyScan = program.command("privacy-scan").description("privacy scan (#1391)");
  privacyScan
    .command("check")
    .description("check the committed tree or a PR range for personal email addresses")
    .requiredOption("--mode <mode>", "tree | diff")
    .option("--rev <rev>", "commit to scan in tree mode", "HEAD")
    .option("--base <rev>", "PR base commit (diff mode)")
    .option("--head <rev>", "PR head commit (diff mode)")
    .option("--fail-close", "exit 1 when findings exist (CI)")
    .action(
      (opts: { mode: string; rev: string; base?: string; head?: string; failClose?: boolean }) => {
        if (opts.mode !== "tree" && opts.mode !== "diff") {
          process.stderr.write("privacy-scan: --mode must be tree or diff\n");
          process.exitCode = 1;
          return;
        }
        const range =
          opts.base !== undefined && opts.head !== undefined
            ? { base: opts.base, head: opts.head }
            : undefined;
        const result = checkPrivacyScan({
          repoRoot: process.cwd(),
          mode: opts.mode,
          rev: opts.rev,
          range,
        });
        for (const message of result.messages) process.stdout.write(`${message}\n`);
        if (result.messages.some((message) => message.startsWith("commit:")))
          process.stderr.write(COMMIT_META_GUIDANCE);
        process.exitCode = opts.failClose && !result.ok ? 1 : 0;
      },
    );
}
