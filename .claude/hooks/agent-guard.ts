#!/usr/bin/env node
/**
 * Claude Code PreToolUse(Agent) hook entry — UT-TDD subagent guard。
 *
 * 環境非依存 (Node 実行、bash / python3 不要)。判定本体は src/runtime/agent-guard.ts。
 * settings.json:
 *   "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/agent-guard.ts\""
 *
 * stdin: Claude Code が渡す tool 呼び出し JSON ({ tool_name, tool_input: { subagent_type, model } })。
 * exit:  0 = pass / 2 = block (Claude Code が Agent 呼び出しを抑止)。
 * bypass: 環境変数 UT_TDD_ALLOW_RAW_AGENT=1。
 */
import "../../src/runtime/windows-hide.ts";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AgentGuardInput, evaluateAgentGuard } from "../../src/runtime/agent-guard.ts";
import { DEFAULT_MAX_PARALLEL, nodeAgentSlotsDeps, recordGuardFire } from "../../src/runtime/agent-slots.ts";

import { nodeCodexSpawnCheck } from "../../src/runtime/codex-model/spawn-check.ts";
import { beginE4GuardReceipt } from "../../src/runtime/e4-guard-receipt.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

// matcher="Agent" でのみ発火する hook のため、stdin 読取・JSON 解析の失敗は
// 「Agent 呼び出しの安全性を検証できない」状態 = fail-close で block する (exit 2)。
const finishReceipt = beginE4GuardReceipt("agent-guard");
let raw: string;
try {
  raw = await readStdin();
} catch {
  process.stderr.write("[ut-tdd-guard] BLOCK: hook stdin の読み取りに失敗しました (fail-close)。\n");
  process.exit(2);
}
let input: AgentGuardInput;
try {
  input = JSON.parse(raw || "{}") as AgentGuardInput;
} catch {
  process.stderr.write("[ut-tdd-guard] BLOCK: hook stdin の JSON 解析に失敗しました (fail-close)。\n");
  process.exit(2);
}

const decision = evaluateAgentGuard(input, {
  allowRaw: process.env.UT_TDD_ALLOW_RAW_AGENT === "1",
  codexSpawn: nodeCodexSpawnCheck(repoRoot),
});

if (decision.message) process.stderr.write(`${decision.message}\n`);

// IMP-050 助言: pass (code 0) 時のみ subagent fire を記録し並列超過なら warn。
// block 判定 (fail-close) には一切影響しない。slot I/O 失敗は recordGuardFire 内で握る (fail-open)。
const passedKind = input.tool_input?.subagent_type;
if (decision.code === 0 && passedKind) {
  try {
    const { activeCount, exceeded } = recordGuardFire(
      { agentKind: passedKind },
      nodeAgentSlotsDeps(repoRoot),
    );
    if (exceeded) {
      process.stderr.write(
        `[ut-tdd-guard] ⚠ 並列 subagent が ${activeCount} 件 (上限 ${DEFAULT_MAX_PARALLEL} 超)。直列化要否を確認 (.claude/CLAUDE.md 並列実行 / IMP-049)。\n`,
      );
    }
  } catch {
    // 助言の失敗で Agent 呼び出しを止めない (fail-open)
  }
}

finishReceipt?.(input, decision.code, decision.message);
process.exit(decision.code);
