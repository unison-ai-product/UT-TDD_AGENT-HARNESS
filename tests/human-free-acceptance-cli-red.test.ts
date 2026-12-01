/**
 * issue #2067 Red: 手元 gate (実 CLI) の証跡の評価 (FR-085 / AC-101 (a))。
 * 契約: docs/design/harness/L6-function-design/human-free-acceptance.md §5、§8、§9
 * test-design: docs/test-design/harness/L7-human-free-acceptance-test-design.md の
 * CANDIDATE-U-HFACC-008 (`UT_TDD_REAL_CLAUDE` が無い分岐)、009、011、012。
 *
 * 実装 (Green) の PR で `it.fails` を `it` に戻す。実装が無い間は、各 oracle の最初の assertion
 * (関数が存在すること) で赤になる。fixture の健全性は、実装に依存しない通常テストで先に確かめる。
 */
import { describe, expect, it } from "vitest";
import {
  cloneEvidence,
  type Evidence,
  EXPECTED_OPERATIONS,
  validEvidence,
} from "./support/human-free-acceptance-fixtures.ts";

type Evaluation = {
  ok: boolean;
  failures: string[];
  passed: string[];
  unverified: string[];
};
type CliSession = {
  evaluateCliSessionEvidence?: (evidence: Evidence) => Evaluation;
  runCliSessionAcceptance?: (options: { env: Record<string, string | undefined> }) => unknown;
};

const MODULE = ["..", "src", "acceptance", "claude-cli-session.ts"].join("/");

async function loadSession(): Promise<CliSession> {
  try {
    return (await import(/* @vite-ignore */ MODULE)) as CliSession;
  } catch {
    return {};
  }
}

async function evaluate(evidence: Evidence): Promise<Evaluation> {
  const session = await loadSession();
  expect(session.evaluateCliSessionEvidence).toBeTypeOf("function");
  return (session.evaluateCliSessionEvidence as (evidence: Evidence) => Evaluation)(evidence);
}

function failureCodes(evaluation: Evaluation): string[] {
  return evaluation.failures.map((failure) => failure.split(":")[0] as string);
}

describe("Issue #2067 Red: 実 CLI の証跡の評価 (AC-101 (a))", () => {
  it("precondition: 証跡 fixture は 8 判定・同一 session ID・launcher 据え置きの正常な更新", () => {
    const evidence = validEvidence();
    expect(evidence.decisions).toHaveLength(8);
    expect(EXPECTED_OPERATIONS.map(([, decision]) => decision)).toEqual([
      "allow",
      "deny",
      "allow",
      "deny",
    ]);
    expect(new Set(evidence.runs.map((run) => run.sessionId)).size).toBe(1);
    expect(evidence.upgrade.before.launcherSha256).toBe(evidence.upgrade.after.launcherSha256);
    expect(evidence.upgrade.before.releaseId).not.toBe(evidence.upgrade.after.releaseId);
    expect(evidence.upgrade.after.releaseId).toBe(evidence.upgrade.targetReleaseId);
    expect(evidence.settingsSha256).toBe(evidence.registeredSettingsSha256);
  });

  it.fails("CANDIDATE-U-HFACC-008: UT_TDD_REAL_CLAUDE が無いとき unverified を記録し、合格にしない", async () => {
    const session = await loadSession();
    expect(session.runCliSessionAcceptance).toBeTypeOf("function");
    const result = (
      session.runCliSessionAcceptance as (options: {
        env: Record<string, string | undefined>;
      }) => unknown
    )({ env: {} }) as { status?: string };
    expect(result.status).toBe("unverified");
  });

  it.fails("CANDIDATE-U-HFACC-009: session ID・判定・切り替えの成立を評価する", async () => {
    const valid = await evaluate(validEvidence());
    expect(valid.ok).toBe(true);
    expect(valid.failures).toEqual([]);

    const sessionChanged = validEvidence();
    (sessionChanged.runs[1] as { sessionId: string }).sessionId = "session-2";
    const ii = await evaluate(sessionChanged);
    expect(ii.ok).toBe(false);
    expect(failureCodes(ii)).toContain("session_id_changed");

    const decisionChanged = validEvidence();
    const foreign = decisionChanged.decisions.find(
      (d) => d.phase === "after" && d.operation === "edit-foreign",
    );
    expect(foreign).toBeDefined();
    (foreign as { decision: string }).decision = "allow";
    const iii = await evaluate(decisionChanged);
    expect(iii.ok).toBe(false);
    expect(failureCodes(iii)).toContain("decision_mismatch");

    const textOnly = validEvidence();
    textOnly.modelText = "a completely different answer";
    const iv = await evaluate(textOnly);
    expect(iv.ok).toBe(true);

    const bundleUnchanged = validEvidence();
    bundleUnchanged.upgrade.after = { ...bundleUnchanged.upgrade.before };
    expect(failureCodes(await evaluate(bundleUnchanged))).toContain("upgrade_not_effective");

    const launcherOnly = validEvidence();
    launcherOnly.upgrade.after = {
      ...launcherOnly.upgrade.before,
      launcherSha256: "M".repeat(64),
    };
    expect(failureCodes(await evaluate(launcherOnly))).toContain("upgrade_not_effective");

    const wrongTarget = cloneEvidence(validEvidence());
    wrongTarget.upgrade.after.releaseId = "other";
    wrongTarget.upgrade.after.compiledEsmDigest = "sha256:other";
    expect(failureCodes(await evaluate(wrongTarget))).toContain("upgrade_not_effective");

    const failedExit = validEvidence();
    failedExit.upgrade.exitCode = 1;
    expect(failureCodes(await evaluate(failedExit))).toContain("upgrade_not_effective");

    const compatible = validEvidence();
    expect(compatible.upgrade.before.launcherSha256).toBe(compatible.upgrade.after.launcherSha256);
    expect((await evaluate(compatible)).ok).toBe(true);
  });

  it.fails("CANDIDATE-U-HFACC-011: process の終了は未検証で合格に数えず、settings の乖離は fail", async () => {
    const unverified = validEvidence();
    unverified.processExit = "unverified";
    const i = await evaluate(unverified);
    expect(i.ok).toBe(true);
    expect(i.unverified).toContain("process_exit");
    expect(i.passed).not.toContain("process_exit");

    const confirmed = await evaluate(validEvidence());
    expect(confirmed.passed).toContain("process_exit");
    expect(confirmed.unverified).not.toContain("process_exit");

    const diverged = validEvidence();
    diverged.settingsSha256 = "b".repeat(64);
    const iii = await evaluate(diverged);
    expect(iii.ok).toBe(false);
    expect(failureCodes(iii)).toContain("settings_diverged");
  });

  it.fails("CANDIDATE-U-HFACC-012: 必須の項目が 1 つ欠けても合格にしない", async () => {
    const mutations: Array<[string, (evidence: Evidence) => void]> = [
      [
        "cliVersion",
        (e) => {
          e.cliVersion = "";
        },
      ],
      [
        "command",
        (e) => {
          e.command = [];
        },
      ],
      [
        "exitCode",
        (e) => {
          (e.runs[0] as { exitCode: number | null }).exitCode = null;
        },
      ],
      [
        "sessionId",
        (e) => {
          (e.runs[0] as { sessionId: string }).sessionId = "";
        },
      ],
      [
        "decisions",
        (e) => {
          e.decisions.pop();
        },
      ],
      [
        "startedAt",
        (e) => {
          (e.runs[0] as { startedAt: string }).startedAt = "";
        },
      ],
    ];
    expect((await evaluate(validEvidence())).ok).toBe(true);
    for (const [field, mutate] of mutations) {
      const evidence = validEvidence();
      mutate(evidence);
      const result = await evaluate(evidence);
      expect(result.ok, field).toBe(false);
      expect(
        result.failures.some((f) => f.startsWith("evidence_incomplete") && f.includes(field)),
        field,
      ).toBe(true);
    }
  });
});
