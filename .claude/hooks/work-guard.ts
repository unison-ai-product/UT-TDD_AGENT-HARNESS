#!/usr/bin/env node
/**
 * Claude Code PreToolUse(Edit|Write|MultiEdit) hook entry — UT-TDD 作業衝突ガードレール (PLAN-L7-114)。
 *
 * 別の session が作業中のとき、このセッションが触っていない uncommitted ファイルへの Edit/Write を
 * block し、相手の未コミット成果の上書きを防ぐ。作業中の session が無ければ警告して通す。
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
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { beginE4GuardReceipt } from "../../src/runtime/e4-guard-receipt.ts";
import { runHookReadOnlyGit } from "../../src/git/hook-read-only-git.ts";
import { fileURLToPath } from "node:url";
import {
  consumeForeignEditMarker,
  otherSessionActive,
  readForeignEditMarker,
  sessionTouchedFilesForGuard,
} from "../../src/cli/guard-hook-input.ts";
import { runPlacementGuard } from "../../src/placement/placement-hook.ts";
import {
  createGitIgnoreCheck,
  resolvePlacementRegistry,
} from "../../src/placement/placement-registry.ts";
import {
  evaluateProviderMemoryTargets,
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

// fail-open: 検証不能 (stdin/JSON/git/state) は exit 0。block は衝突を確証できた時のみ。
// tool_input は Claude (file_path) と Codex apply_patch (freeform patch 本文) で形が違うため unknown で受け、
// extractEditTargets で両形を吸収する (PLAN-L7-139)。
const finishReceipt = beginE4GuardReceipt("work-guard");
let input: { tool_input?: unknown; session_id?: string; cwd?: string };
try {
  const raw = await readStdin();
  input = JSON.parse(raw || "{}");
} catch {
  process.exit(0);
}

try {
  // AC-091 (a): provider 標準メモリ (~/.claude/projects/*/memory, ~/.codex/memories) への書き込みは
  // foreign 判定や override に関係なく拒否し、`ut-tdd memory add` へ案内する。
  const providerMemory = evaluateProviderMemoryTargets({
    toolInput: input.tool_input,
    homeDir: homedir(),
    cwd: typeof input.cwd === "string" ? input.cwd : undefined,
  });
  if (providerMemory) {
    finishReceipt?.(input, 2, providerMemory.message);
    process.stderr.write(`${providerMemory.message}\n`);
    process.exit(2);
  }
  // apply_patch は複数ファイルを 1 patch で編集しうる。全対象を評価し、1 つでも foreign なら block。
  const targets = extractEditTargets(input.tool_input)
    .map((t) => normalizeRepoRelative(t, repoRoot))
    .filter((t) => t.length > 0);
  const override = resolveForeignEditOverride({
    env: process.env.UT_TDD_ALLOW_FOREIGN_EDIT,
    markerReason: readForeignEditMarker(repoRoot),
  });
  const uncommitted = gitUncommittedFiles();
  const touched = sessionTouchedFilesForGuard(repoRoot, input.session_id ?? "unknown");
  const otherActive = otherSessionActive(repoRoot, input.session_id);
  let blocked: WorkGuardResult | null = null;
  for (const target of targets) {
    const result = evaluateWorkGuard({
      targetPath: target,
      uncommittedFiles: uncommitted,
      sessionTouchedFiles: touched,
      bypass: override.bypass,
      otherSessionActive: otherActive,
    });
    if (result.reason === "idle-uncommitted") process.stderr.write(`${result.message}\n`);
    if (result.decision === "block") {
      blocked = result;
      break;
    }
  }
  if (override.source === "marker" && targets.length > 0) {
    // marker による override は監査に残して 1 回で消費する。
    consumeForeignEditMarker(repoRoot, {
      target: targets.join(", "),
      reason: override.reason,
      sessionId: input.session_id ?? "unknown",
    });
  }
  const placement = runPlacementGuard({
    repoRoot,
    targets,
    sessionId: input.session_id ?? "unknown",
    registry: resolvePlacementRegistry(createGitIgnoreCheck(repoRoot)),
  });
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
