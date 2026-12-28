import type { Command } from "commander";
import {
  classifyDirectives,
  type DirectiveFact,
  formatDirectiveSection,
} from "../handover/po-directive.ts";
import {
  createAncestorCheck,
  createDirectiveSnapshot,
  type DirectiveProject,
  fetchDirectiveFacts,
  readDirectiveSnapshot,
  writeDirectiveSnapshot,
} from "../handover/po-directive-inputs.ts";
import { requireProjectMemoryRoot } from "../memory/project-memory-root.ts";
import { createGhGraphqlRunner } from "../roadmap/next-fetch.ts";

// 契約: dev/docs/design/harness/L6-function-design/po-directive-tracking.md §6.2・§7

const message = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";

interface Fetched {
  fetchedAt: string;
  facts: DirectiveFact[];
}

export interface PoDirectivesPorts {
  fetchFacts: () => DirectiveFact[];
  writeSnapshot: (fetched: Fetched) => void;
  clock: () => number;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

/** §7.1 の一覧。終了コードを返す。取得できないときは、前の snapshot を今の結果として出さない。 */
export function runPoDirectivesCommand(ports: PoDirectivesPorts, json = false): number {
  const fetchedAt = new Date(ports.clock()).toISOString();
  let facts: DirectiveFact[];
  try {
    facts = ports.fetchFacts();
  } catch (error) {
    ports.stderr(`po-directives: 取得できなかった (${message(error)})\n`);
    return 1;
  }
  let written = true;
  try {
    ports.writeSnapshot({ fetchedAt, facts });
  } catch (error) {
    written = false;
    ports.stderr(`po-directives: snapshot を書けなかった (${message(error)})\n`);
  }
  const nowMs = ports.clock();
  const report = classifyDirectives(facts, nowMs);
  const lines = json
    ? [JSON.stringify({ fetchedAt, ...report }, null, 2)]
    : formatDirectiveSection({ ok: true, fetchedAt, facts }, nowMs);
  ports.stdout(`${lines.join("\n")}\n`);
  return written && report.findings.length === 0 ? 0 : 1;
}

const fetchFrom = (repoRoot: string): DirectiveFact[] =>
  fetchDirectiveFacts({
    graphql: createGhGraphqlRunner(repoRoot),
    isAncestor: createAncestorCheck(repoRoot),
    clock: Date.now,
  });

const writeTo = (project: DirectiveProject, fetched: Fetched): void =>
  writeDirectiveSnapshot(project, createDirectiveSnapshot(project, fetched));

/** `ut-tdd pr merge` の成功後に snapshot を取り直す (§6.2)。失敗は呼び出し側が扱う。 */
export function refreshPoDirectives(repoRoot: string): void {
  const fetchedAt = new Date().toISOString();
  writeTo(requireProjectMemoryRoot(repoRoot), { fetchedAt, facts: fetchFrom(repoRoot) });
}

/** 取り直しの失敗を標準エラーの 1 行に留め、merge の結果と終了コードを変えない。 */
export function refreshAfterMerge(refresh: (repoRoot: string) => void, repoRoot: string): void {
  try {
    refresh(repoRoot);
  } catch (error) {
    process.stderr.write(`po-directives: refresh failed (${message(error)})\n`);
  }
}

/** §7.2 の開店時の表示。snapshot だけを読み、`gh` を起動しない。session を止めない。 */
export function surfacePoDirectives(project: DirectiveProject): void {
  let lines: string[];
  try {
    lines = formatDirectiveSection(readDirectiveSnapshot(project), Date.now());
  } catch (error) {
    lines = formatDirectiveSection({ ok: false, reason: message(error) }, Date.now());
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

export function registerPoDirectivesCommand(github: Command): void {
  github
    .command("po-directives")
    .description("PO 指示の Issue の完了と停止を検出し、開店時の一覧を更新する")
    .option("--json", "JSON output")
    .action((options: { json?: boolean }) => {
      const repoRoot = process.cwd();
      process.exitCode = runPoDirectivesCommand(
        {
          fetchFacts: () => fetchFrom(repoRoot),
          writeSnapshot: (fetched) => writeTo(requireProjectMemoryRoot(repoRoot), fetched),
          clock: Date.now,
          stdout: (text) => process.stdout.write(text),
          stderr: (text) => process.stderr.write(text),
        },
        options.json,
      );
    });
}
