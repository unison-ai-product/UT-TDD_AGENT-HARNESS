#!/usr/bin/env node
/**
 * Claude Code PreToolUse(Edit|Write|MultiEdit) hook entry — UT-TDD 作業衝突ガードレール (PLAN-L7-114)。
 *
 * hybrid 多ランタイムで、このセッションが触っていない uncommitted ファイル (= 他ランタイムの
 * in-flight 成果と推定) への盲目的 Edit/Write を block し、相手の未コミット成果のクロバーを防ぐ。
 * 判定本体は src/runtime/work-guard.ts (純関数)。
 *
 * settings.json:
 *   "matcher": "Edit|Write|MultiEdit",
 *   "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/work-guard.ts\""
 *
 * stdin: { tool_name, tool_input: { file_path }, session_id }。
 * exit:  0 = pass / 2 = block。
 * override: UT_TDD_ALLOW_FOREIGN_EDIT=1 (env、人間が out-of-band で設定) か、`.ut-tdd/state/
 *   foreign-edit-override` に非空の理由を書く marker。marker は **one-shot**: foreign 編集を伴う
 *   1 tool-call で消費 (削除) する。古い marker が残って「今回だけの例外」が「以後ずっと例外」に
 *   ならないようにする (env override は人間管理ゆえ消費しない)。
 * 内部エラー (git 失敗 / parse 失敗 / state 不明) は **fail-open** (exit 0): ガードの不調で
 * 全 Edit を止めない。block は「衝突を確実に検知できた時」のみ。
 */
import "../../src/runtime/windows-hide.ts";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { beginE4GuardReceipt } from "../../src/runtime/e4-guard-receipt.ts";
import { runHookReadOnlyGit } from "../../src/git/hook-read-only-git.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import { evaluatePlacementWrites } from "../../src/placement/placement-guard.ts";
import type { PlacementRegistryPort } from "../../src/placement/placement-registry-port.ts";
import { resolvePlacementRegistry } from "../../src/placement/placement-registry.ts";
import {
  evaluateWorkGuard,
  extractEditTargets,
  normalizeRepoRelative,
  resolveForeignEditOverride,
  type WorkGuardResult,
} from "../../src/runtime/work-guard.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = process.env.CLAUDE_PROJECT_DIR ?? join(here, "..", "..");

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function gitUncommittedFiles(): string[] {
  // porcelain v1: "XY <path>" / rename "R  old -> new"。path 部のみを repo-relative で取る。
  const out = runHookReadOnlyGit(["status", "--porcelain"], {
    cwd: repoRoot,
    encoding: "utf8",
    windowsHide: true,
  });
  const files: string[] = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const rest = line.slice(3).trim();
    const path = rest.includes(" -> ") ? rest.split(" -> ")[1] : rest;
    files.push(normalizeRepoRelative(path.replace(/^"|"$/g, ""), repoRoot));
  }
  return files;
}

/**
 * session-log の `target` は `summarize()` (src/runtime/session-log.ts) が書く
 * `${tool_name} ${path}` 形 (path 系ツールのみ、frozen: U-SLOG-007 系)。work-guard が突合する
 * `targetPath` は path 単体なので、生の target をそのまま touched set に入れるだけでは
 * 常に不一致になる (2026-09-24 是正: own-session の apply_patch/write_file が誤って
 * foreign-uncommitted 扱いされていた)。raw 値に加え、先頭の空白区切りトークン (tool_name) を
 * 剥がした残り (= path 候補) も候補に含める (src/cli.ts の sessionLogTargetCandidates と同じ規約)。
 */
function sessionLogTargetCandidates(target: string, repoRoot: string): string[] {
  const candidates = [normalizeRepoRelative(target, repoRoot)];
  const spaceIdx = target.indexOf(" ");
  if (spaceIdx > 0) {
    candidates.push(normalizeRepoRelative(target.slice(spaceIdx + 1), repoRoot));
  }
  return candidates;
}

function sessionTouchedFiles(sessionId: string): string[] {
  const safe = sessionId.replace(/[\\/]+/g, "_");
  const file = join(repoRoot, ".ut-tdd", "logs", "session", `${safe}.jsonl`);
  if (!existsSync(file)) return [];
  const touched: string[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line) as { target?: string };
      if (ev.target) touched.push(...sessionLogTargetCandidates(ev.target, repoRoot));
    } catch {
      // 壊れ行は skip (fail-open)。
    }
  }
  return touched;
}

const OVERRIDE_MARKER = join(repoRoot, ".ut-tdd", "state", "foreign-edit-override");
const OVERRIDE_AUDIT = join(repoRoot, ".ut-tdd", "logs", "foreign-edit-overrides.jsonl");

/** agent-accessible override marker (`.ut-tdd/state/foreign-edit-override`) の本文 (=理由) を読む。 */
function readOverrideMarker(): string | null {
  try {
    return existsSync(OVERRIDE_MARKER) ? readFileSync(OVERRIDE_MARKER, "utf8") : null;
  } catch {
    return null;
  }
}

/** marker 経由 override を durable log へ追記 (silent bypass を許さない = 証跡を残す)。 */
function auditOverride(entry: { target: string; reason: string; sessionId: string }): void {
  try {
    mkdirSync(dirname(OVERRIDE_AUDIT), { recursive: true });
    appendFileSync(OVERRIDE_AUDIT, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`);
  } catch {
    // audit 失敗は override 自体を妨げない (fail-open)。
  }
}

/**
 * marker を one-shot 消費する (使用後に削除)。これで stale marker が以後の foreign edit を
 * 恒久バイパスし続けるのを防ぐ。次の foreign 編集には新しい理由 marker が要る。
 */
function consumeOverrideMarker(): void {
  try {
    rmSync(OVERRIDE_MARKER, { force: true });
  } catch {
    // 削除失敗は block 判断に影響させない (fail-open)。次回 marker が残っても audit は残る。
  }
}

const PLACEMENT_MARKER = join(repoRoot, ".ut-tdd", "state", "placement-override");
const PLACEMENT_AUDIT = join(repoRoot, ".ut-tdd", "logs", "placement-overrides.jsonl");

/** 置き場の guard (L6 placement-guard §2)。新規 file だけを評価し、override は理由つき marker (one-shot)。 */
async function loadPlacementRegistry(): Promise<PlacementRegistryPort | undefined> {
  // test 用の port 注入口 (hook 実行の統合テスト)。未設定なら実 registry の解決口を使う。
  const injected = process.env.UT_TDD_PLACEMENT_REGISTRY_MODULE;
  if (!injected) return resolvePlacementRegistry();
  const mod = (await import(pathToFileURL(injected).href)) as { default?: PlacementRegistryPort };
  return mod.default;
}

async function evaluatePlacement(
  targets: string[],
  sessionId: string,
): Promise<{ blocked: boolean; message: string }> {
  try {
    const reason = existsSync(PLACEMENT_MARKER) ? readFileSync(PLACEMENT_MARKER, "utf8") : null;
    const decision = evaluatePlacementWrites({
      targets: targets.map((targetPath) => ({
        targetPath,
        targetExists: existsSync(join(repoRoot, targetPath)),
      })),
      registry: await loadPlacementRegistry(),
      overrideReason: reason,
    });
    if (decision.reason === "override") {
      mkdirSync(dirname(PLACEMENT_AUDIT), { recursive: true });
      appendFileSync(
        PLACEMENT_AUDIT,
        `${JSON.stringify({ ts: new Date().toISOString(), target: targets.join(", "), reason: reason?.trim(), sessionId })}\n`,
      );
      rmSync(PLACEMENT_MARKER, { force: true });
    }
    return { blocked: decision.decision === "deny", message: decision.message };
  } catch {
    return { blocked: false, message: "" }; // fail-open
  }
}

// fail-open: 検証不能 (stdin/JSON/git/state) は exit 0。block は衝突を確証できた時のみ。
// tool_input は Claude (file_path) と Codex apply_patch (freeform patch 本文) で形が違うため unknown で受け、
// extractEditTargets で両形を吸収する (PLAN-L7-139)。
const finishReceipt = beginE4GuardReceipt("work-guard");
let input: { tool_input?: unknown; session_id?: string };
try {
  const raw = await readStdin();
  input = JSON.parse(raw || "{}");
} catch {
  process.exit(0);
}

try {
  // apply_patch は複数ファイルを 1 patch で編集しうる。全対象を評価し、1 つでも foreign なら block。
  const targets = extractEditTargets(input.tool_input)
    .map((t) => normalizeRepoRelative(t, repoRoot))
    .filter((t) => t.length > 0);
  const override = resolveForeignEditOverride({
    env: process.env.UT_TDD_ALLOW_FOREIGN_EDIT,
    markerReason: readOverrideMarker(),
  });
  const uncommitted = gitUncommittedFiles();
  const touched = sessionTouchedFiles(input.session_id ?? "unknown");
  let blocked: WorkGuardResult | null = null;
  for (const target of targets) {
    const result = evaluateWorkGuard({
      targetPath: target,
      uncommittedFiles: uncommitted,
      sessionTouchedFiles: touched,
      bypass: override.bypass,
    });
    if (result.decision === "block") {
      blocked = result;
      break;
    }
  }
  if (override.source === "marker" && targets.length > 0) {
    // agent-accessible override は silent にせず durable に audit する (証跡を残す)。
    auditOverride({
      target: targets.join(", "),
      reason: override.reason,
      sessionId: input.session_id ?? "unknown",
    });
    // 使用したら marker を消費 (one-shot)。残置による恒久バイパスを防ぐ。
    consumeOverrideMarker();
  }
  const placement = await evaluatePlacement(targets, input.session_id ?? "unknown");
  const message = [blocked?.message, placement.blocked ? placement.message : ""]
    .filter(Boolean)
    .join("\n");
  const deny = Boolean(blocked) || placement.blocked;
  finishReceipt?.(input, deny ? 2 : 0, message || undefined);
  if (deny) {
    process.stderr.write(`${message}\n`);
    process.exit(2);
  }
  process.exit(0);
} catch {
  // git 不在 / 権限 / その他 I/O 失敗 → ガードを諦めて通す (作業を止めない)。
  process.exit(0);
}
