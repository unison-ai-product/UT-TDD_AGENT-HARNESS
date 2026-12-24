import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// 判定を提出する GUI セッションの特定 (#907)。環境変数の session id だけでは受理せず、その provider 自身の
// session 記録を引いて family と model を導く。手入力の宣言は受け取らない。
// 契約: dev/docs/design/harness/L6-function-design/gui-review-submit.md §3.3

export type ReviewerSessionResult =
  | {
      readonly ok: true;
      readonly provider: "codex" | "claude";
      readonly sessionId: string;
      readonly model: string;
    }
  | {
      readonly ok: false;
      readonly reason:
        | "reviewer_session_ambiguous"
        | "reviewer_session_unresolved"
        | "reviewer_session_record_missing"
        | "reviewer_session_model_missing";
    };

/** Claude は `projects/<slug>/<id>.jsonl`、Codex は `sessions/<日付>/rollout-<時刻>-<id>.jsonl`。 */
function findSessionRecords(
  provider: "codex" | "claude",
  homeDir: string,
  sessionId: string,
): string[] {
  if (provider === "claude") {
    const projects = join(homeDir, ".claude", "projects");
    return readdirSync(projects)
      .map((slug) => join(projects, slug, `${sessionId}.jsonl`))
      .filter((path) => existsSync(path));
  }
  const sessions = join(homeDir, ".codex", "sessions");
  return readdirSync(sessions, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(`-${sessionId}.jsonl`))
    .map((name) => join(sessions, name));
}

function readSessionRecord(
  provider: "codex" | "claude",
  homeDir: string,
  sessionId: string,
): string | null {
  try {
    const records = findSessionRecords(provider, homeDir, sessionId);
    return records.length === 1 ? readFileSync(records[0] as string, "utf8") : null;
  } catch {
    // 保存先が無い・読めないものは「記録なし」として拒否する。
    return null;
  }
}

interface SessionLine {
  readonly type?: unknown;
  readonly isSidechain?: unknown;
  readonly message?: { readonly model?: unknown };
  readonly payload?: { readonly model?: unknown };
}

function parseLine(line: string): SessionLine | null {
  try {
    return JSON.parse(line) as SessionLine | null;
  } catch {
    // 書き込み途中の末尾行は model の根拠にしない。
    return null;
  }
}

/** 記録の最後の model。Claude の subagent の行と、応答ではない `<synthetic>` は採らない。 */
function latestModel(provider: "codex" | "claude", text: string): string | undefined {
  for (const line of text.split("\n").reverse()) {
    const entry = parseLine(line);
    const model =
      provider === "claude"
        ? entry?.type === "assistant" && entry.isSidechain !== true && entry.message?.model
        : entry?.type === "turn_context" && entry.payload?.model;
    if (typeof model === "string" && model && model !== "<synthetic>") return model;
  }
  return undefined;
}

export function resolveReviewerSession(input: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homeDir: string;
}): ReviewerSessionResult {
  const inClaude = input.env.CLAUDECODE === "1";
  const codexId = input.env.CODEX_THREAD_ID?.trim();
  if (inClaude && codexId) return { ok: false, reason: "reviewer_session_ambiguous" };
  const provider = inClaude ? "claude" : "codex";
  const sessionId = inClaude ? input.env.CLAUDE_CODE_SESSION_ID?.trim() : codexId;
  if (!sessionId) return { ok: false, reason: "reviewer_session_unresolved" };
  const record = /^[0-9A-Za-z-]+$/.test(sessionId)
    ? readSessionRecord(provider, input.homeDir, sessionId)
    : null;
  if (record === null) return { ok: false, reason: "reviewer_session_record_missing" };
  const model = latestModel(provider, record);
  if (!model) return { ok: false, reason: "reviewer_session_model_missing" };
  return { ok: true, provider, sessionId, model };
}
