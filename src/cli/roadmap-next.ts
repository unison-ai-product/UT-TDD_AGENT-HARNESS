import type { Command } from "commander";
import { checkRoadmap, loadRoadmap, ROADMAP_RELATIVE_PATH } from "../roadmap/canonical.ts";
import {
  exitCodeOf,
  invalidResult,
  LANES,
  type RoadmapNextResult,
  renderRoadmapNext,
} from "../roadmap/next.ts";
import type { Catalog, RoadmapIo } from "../roadmap/schema.ts";

/** `ut-tdd roadmap next` の使い方の文 (L6 roadmap-next §7 の 1: 3 つの lane を示す)。 */
export const ROADMAP_NEXT_USAGE = `usage: ut-tdd roadmap next --lane <${LANES.join("|")}> [--json]`;

/** `--lane` がちょうど 1 つで、固定の集合 (control / claude / codex) のどれかなら、その lane。 */
export function parseLane(values: string[]): string | undefined {
  if (values.length !== 1) return undefined;
  const lane = values[0] as string;
  return (LANES as readonly string[]).includes(lane) ? lane : undefined;
}

/**
 * `ut-tdd roadmap next --lane <lane>` (UTV4-FR-082、issue #2082)。`roadmap` の command から登録する。
 * io と catalog は `roadmap check` と同じものを受け取り、引数を検証するまで呼ばない。
 */
export function registerRoadmapNextCommand(
  roadmap: Command,
  deps: { io: () => RoadmapIo; catalog: () => Catalog; root: () => string },
): void {
  roadmap
    .command("next")
    .description("その lane が次にやる 1 件と理由を、決まった規則で出す (FR-082)")
    .option(
      "--lane <lane>",
      `lane (${LANES.join(" / ")})`,
      (value: string, previous: string[]) => [...previous, value],
      [] as string[],
    )
    .option("--json", "JSON output")
    .action(async (opts: { lane: string[]; json?: boolean }) => {
      // L6 §7 の 1: 引数の誤りは正本の読み込みと取得の前に判定し、取得せずに終了コード 2 で終わる。
      const lane = parseLane(opts.lane);
      if (lane === undefined) {
        process.stderr.write(
          `${ROADMAP_NEXT_USAGE}\n--lane は ${LANES.join(" / ")} のどれか 1 つを 1 回だけ指定する\n`,
        );
        process.exitCode = 2;
        return;
      }
      // L6 §8: 正本は取得より先に現行の file で読む。欠陥があれば取得もキャッシュも使わず roadmap-invalid。
      const loaded = loadRoadmap(ROADMAP_RELATIVE_PATH, deps.io());
      if (loaded.kind !== "ok" || checkRoadmap(loaded.roadmap, deps.catalog()).length > 0) {
        const result = invalidResult(lane);
        const out = renderRoadmapNext(result, opts.json === true ? "json" : "text");
        process.stdout.write(out.stdout);
        process.exitCode = exitCodeOf(result);
        return;
      }
      // L6 §8: 取得し、失敗したら snapshot から再生する。どちらも無ければ unavailable (終了コード 0)。
      // 取得の層 (gh / FR-083 の取得を含む) は、引数と正本の検査を通った後にだけ読み込む。
      const { createRoadmapNextPorts, loadRoadmapNext } = await import("../roadmap/next-inputs.ts");
      const result = await loadRoadmapNext(createRoadmapNextPorts(deps.root(), loaded.roadmap), {
        lane,
        nowMs: Date.now(),
      });
      const out = renderRoadmapNext(result, opts.json === true ? "json" : "text");
      process.stdout.write(out.stdout);
      for (const line of out.stderr) process.stderr.write(`${line}\n`);
      process.exitCode = exitCodeOf(result);
    });
}

/** `session start` で `roadmap next` を待つ安全網 (L6 §8.4 の 2)。 */
export const SESSION_START_ROADMAP_NEXT_TIMEOUT_MS = 10_000;

/** `UT_TDD_LANE` (`<lane>` または `<lane>/<role>`) の `/` より前が lane の値のときだけ返す (L6 §8.4 の 1)。 */
export function laneFromEnv(value: string | undefined): string | undefined {
  const lane = value?.split("/")[0];
  return lane !== undefined && (LANES as readonly string[]).includes(lane) ? lane : undefined;
}

export interface SessionStartRoadmapNextInput {
  /** `UT_TDD_LANE` の値。 */
  laneEnv: string | undefined;
  /** 取得の注入点 (L6 §8.4 の 2。既定は同じ process の `loadRoadmapNext`)。 */
  roadmapNext: (lane: string) => Promise<RoadmapNextResult>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  timeoutMs?: number;
}

/**
 * `session start` からの `roadmap next` (L6 §8.4、L7 `026`)。lane を決められなければ呼ばない。
 * 例外・終了コード 1 / 2 / 3・10 秒の超過のどれでも例外を投げず、`session start` を続行させる
 * (終了コードは継承しない)。失敗は標準エラーの 1 行 `roadmap next: skipped (<理由>)` に留める。
 */
export async function runSessionStartRoadmapNext(
  input: SessionStartRoadmapNextInput,
): Promise<void> {
  const lane = laneFromEnv(input.laneEnv);
  if (lane === undefined) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("timeout")),
        input.timeoutMs ?? SESSION_START_ROADMAP_NEXT_TIMEOUT_MS,
      );
    });
    const result = await Promise.race([input.roadmapNext(lane), timeout]);
    const out = renderRoadmapNext(result, "text");
    input.stdout(out.stdout);
    for (const line of out.stderr) input.stderr(`${line}\n`);
    const code = exitCodeOf(result);
    if (code !== 0) input.stderr(`roadmap next: skipped (exit ${code})\n`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    input.stderr(`roadmap next: skipped (${reason.split(/\r?\n/)[0]})\n`);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** 既定の注入点: `roadmap next` の CLI と同じく、取得の前に正本を読んで検査する。 */
export async function defaultSessionStartRoadmapNext(
  repoRoot: string,
  cliCommands: string[],
  lane: string,
): Promise<RoadmapNextResult> {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { buildRepoCatalog } = await import("./roadmap.ts");
  const loaded = loadRoadmap(ROADMAP_RELATIVE_PATH, {
    readText: (path: string) => readFileSync(join(repoRoot, path), "utf8"),
  });
  if (
    loaded.kind !== "ok" ||
    checkRoadmap(loaded.roadmap, buildRepoCatalog(repoRoot, cliCommands)).length > 0
  ) {
    return invalidResult(lane);
  }
  const { createRoadmapNextPorts, loadRoadmapNext } = await import("../roadmap/next-inputs.ts");
  return loadRoadmapNext(createRoadmapNextPorts(repoRoot, loaded.roadmap), {
    lane,
    nowMs: Date.now(),
  });
}

/** `session start` の配線 (cli.ts から 1 行で呼ぶ)。 */
export function sessionStartRoadmapNext(
  repoRoot: string,
  program: { commands: readonly { name(): string }[] },
): Promise<void> {
  const cliCommands = program.commands.map((c) => c.name());
  return runSessionStartRoadmapNext({
    laneEnv: process.env.UT_TDD_LANE,
    roadmapNext: (lane) => defaultSessionStartRoadmapNext(repoRoot, cliCommands, lane),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
