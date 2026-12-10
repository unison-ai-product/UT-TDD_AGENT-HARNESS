/**
 * Work guard (PLAN-L7-114) — PreToolUse(Edit|Write|MultiEdit) の作業衝突ガードレール。
 *
 * hybrid 多ランタイム (Claude ↔ Codex) では working tree を双方が同時に書き換える。
 * doc 規律「相手のファイルに触れない」だけでは盲目的なクロバー (互いの未コミット成果の
 * 上書き) を防げなかった (実際に surface.ts / PLAN を相互 adopt して衝突した)。本ガードは
 * その機械強制: **このセッションが触っていない uncommitted ファイル (= 他ランタイムの
 * in-flight 成果と推定) への Edit/Write を block** し、意図的な編集は override (+evidence)
 * を要求する。これにより「相手の成果の上に積む / 触る前に確認」を機械で担保する。
 *
 * 判定本体は純関数。git / session-log / env の I/O は hook 側 (source repo は .claude/hooks/work-guard.ts、
 * 導入先 (Pack consumer) は setup が生成する settings.json の command から `.ut-tdd/bin/ut-tdd.mjs hook work-guard`)。
 */

import { posix } from "node:path";

export { extractEditTargets, normalizeRepoRelative } from "../shared/edit-targets.ts";

export interface WorkGuardInput {
  /** 編集対象 (repo-relative, forward-slash 正規化済)。 */
  targetPath: string;
  /** git 上の uncommitted パス群 (modified + untracked、repo-relative 正規化済)。 */
  uncommittedFiles: string[];
  /** このセッションが既に touch した (= 自分の作業) パス群 (正規化済)。 */
  sessionTouchedFiles: string[];
  /** override env (UT_TDD_ALLOW_FOREIGN_EDIT=1) が立っているか。 */
  bypass: boolean;
}

export interface WorkGuardResult {
  decision: "pass" | "block";
  /** 機械判定理由 (ledger / surface 用の安定キー)。 */
  reason: "bypass" | "foreign-uncommitted" | "clean-or-own" | "no-target";
  /** 人間向けメッセージ (block 時のみ非空)。 */
  message: string;
}

export interface WorkGuardTargetResult extends WorkGuardResult {
  targetPath: string;
}

export interface WorkGuardTargetsResult {
  decision: "pass" | "block";
  reason: WorkGuardResult["reason"];
  results: WorkGuardTargetResult[];
  blocked: WorkGuardTargetResult | null;
}

/**
 * 作業衝突を評価する純関数。
 *
 * block 条件: target が uncommitted (他者 or 既存の未コミット変更) **かつ** このセッションが
 * 未 touch (= 自分が作った/触った形跡が無い = 他ランタイムの in-flight と推定) **かつ** 未 bypass。
 * 自分が今セッションで作成/編集中のファイル (session-touched) や、クリーンな (uncommitted でない)
 * ファイルへの編集は pass する (誤検知で自分の作業を止めない)。
 */
export function evaluateWorkGuard(input: WorkGuardInput): WorkGuardResult {
  if (!input.targetPath) {
    return { decision: "pass", reason: "no-target", message: "" };
  }
  if (input.bypass) {
    return { decision: "pass", reason: "bypass", message: "" };
  }
  const uncommitted = new Set(input.uncommittedFiles);
  const touched = new Set(input.sessionTouchedFiles);
  if (uncommitted.has(input.targetPath) && !touched.has(input.targetPath)) {
    return {
      decision: "block",
      reason: "foreign-uncommitted",
      message:
        `[ut-tdd-work-guard] BLOCK: ${input.targetPath} はこのセッションが触っていない uncommitted ファイルです` +
        ` (他ランタイムの in-flight 成果の可能性)。盲目的に編集すると相手の未コミット成果をクロバーします。` +
        ` git log / git status で出所を確認し、相手の commit の上に積む / 自分の意図ファイルのみ編集すること。` +
        ` 意図的に編集する場合のみ UT_TDD_ALLOW_FOREIGN_EDIT=1 (理由を記録) で override。`,
    };
  }
  return { decision: "pass", reason: "clean-or-own", message: "" };
}

export function evaluateWorkGuardTargets(input: {
  targetPaths: string[];
  uncommittedFiles: string[];
  sessionTouchedFiles: string[];
  bypass: boolean;
}): WorkGuardTargetsResult {
  const uniqueTargets = [...new Set(input.targetPaths.filter((target) => target.length > 0))];
  if (uniqueTargets.length === 0) {
    return {
      decision: "pass",
      reason: "no-target",
      results: [],
      blocked: null,
    };
  }
  const results = uniqueTargets.map((targetPath): WorkGuardTargetResult => {
    const result = evaluateWorkGuard({
      targetPath,
      uncommittedFiles: input.uncommittedFiles,
      sessionTouchedFiles: input.sessionTouchedFiles,
      bypass: input.bypass,
    });
    return { ...result, targetPath };
  });
  const blocked = results.find((result) => result.decision === "block") ?? null;
  if (blocked) {
    return {
      decision: "block",
      reason: blocked.reason,
      results,
      blocked,
    };
  }
  return {
    decision: "pass",
    reason: results.some((result) => result.reason === "bypass") ? "bypass" : "clean-or-own",
    results,
    blocked: null,
  };
}

export interface ForeignEditOverride {
  bypass: boolean;
  /** どこから override したか (audit 用)。 */
  source: "env" | "marker" | "none";
  /** override 理由 (marker は本文、env は固定文言)。none は空。 */
  reason: string;
}

/**
 * foreign-edit override を解決する純関数 (agent-accessible 経路、PLAN-L7-114 correction)。
 *
 * override は 2 経路:
 *  - `env`: `UT_TDD_ALLOW_FOREIGN_EDIT=1` (人間が out-of-band で設定)。
 *  - `marker`: `.ut-tdd/state/foreign-edit-override` に **非空の理由** を書く。env はセッション中に
 *    agent が設定できないため、agent が意図的に foreign 編集する時はこの marker を使う。理由が空の
 *    marker は override 不成立 (silent bypass を許さない = 必ず理由を残す)。
 *
 * hook は marker bypass を durable log へ追記して audit する (証跡を残す)。
 */
export function resolveForeignEditOverride(opts: {
  env?: string;
  markerReason?: string | null;
}): ForeignEditOverride {
  if (opts.env === "1") {
    return { bypass: true, source: "env", reason: "UT_TDD_ALLOW_FOREIGN_EDIT=1" };
  }
  const reason = (opts.markerReason ?? "").trim();
  if (reason) {
    return { bypass: true, source: "marker", reason };
  }
  return { bypass: false, source: "none", reason: "" };
}

export interface ProviderMemoryWriteInput {
  /** 編集対象の絶対パス (Windows 表記 / バックスラッシュを許容)。 */
  targetPath: string;
  /** 利用者の home directory (テストでは temp home を注入する)。 */
  homeDir: string;
}

export interface ProviderMemoryWriteResult {
  decision: "pass" | "block";
  reason: "provider-standard-memory" | "not-provider-memory";
  message: string;
}

const PROVIDER_MEMORY_GUIDANCE =
  "[ut-tdd-work-guard] BLOCK: provider 標準メモリ (~/.claude/projects/*/memory/ / ~/.codex/memories) へは書けません。" +
  " 教訓は `ut-tdd memory add` で登録してください (正本は .ut-tdd/memory/ で管理されます)。";

function toPosixLower(p: string): string {
  return posix.normalize(p.replace(/\\/g, "/")).replace(/\/+$/, "").toLowerCase();
}

/**
 * provider 標準メモリへの書き込みを判定する純関数 (AC-091 (a))。
 * `<home>/.claude/projects/<project>/memory/**` と `<home>/.codex/memories` (配下を含む) を対象にする。
 * 同名接頭辞の別ディレクトリ (memories-archive 等) は対象外。
 */
export function evaluateProviderMemoryWrite(
  input: ProviderMemoryWriteInput,
): ProviderMemoryWriteResult {
  const target = toPosixLower(input.targetPath);
  const home = toPosixLower(input.homeDir);
  if (!target || !home) {
    return { decision: "pass", reason: "not-provider-memory", message: "" };
  }
  const claudeProjects = `${home}/.claude/projects/`;
  let hit = false;
  if (target.startsWith(claudeProjects)) {
    const segments = target.slice(claudeProjects.length).split("/");
    hit = segments.length >= 3 && segments[0] !== "" && segments[1] === "memory";
  }
  const codexMemories = `${home}/.codex/memories`;
  if (target === codexMemories || target.startsWith(`${codexMemories}/`)) hit = true;
  if (hit) {
    return {
      decision: "block",
      reason: "provider-standard-memory",
      message: PROVIDER_MEMORY_GUIDANCE,
    };
  }
  return { decision: "pass", reason: "not-provider-memory", message: "" };
}
