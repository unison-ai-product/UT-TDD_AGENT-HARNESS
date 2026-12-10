import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BASELINE_PATH,
  evaluateRedTeamRepoGate,
  RECORDS_DIR,
  REGISTRY_PATH,
  RESOLUTIONS_PATH,
  type RepoGatePort,
} from "../src/redteam/repo-gate.ts";

const baselineText = readFileSync(BASELINE_PATH, "utf8");
const R = "a".repeat(40);
const record = (scenarioId: string, outcome = "blocked", targetRevision = R) =>
  JSON.stringify({
    scenarioId,
    targetRevision,
    outcome,
    blockingMechanismRef: "src/m.ts",
    attackerFamily: "claude",
    authorFamily: "codex",
    targetKind: "harness_self",
  });

interface Fake {
  base?: Record<string, string>;
  working?: Record<string, string>;
  changed?: string[];
  sinceRecord?: string[];
  throws?: boolean;
}
function port(f: Fake = {}): RepoGatePort {
  const working: Record<string, string> = {
    [BASELINE_PATH]: baselineText,
    "tests/redteam-scenarios.test.ts": "x",
    ...f.working,
  };
  return {
    diffNames(from) {
      if (f.throws) throw new Error("git failed");
      return from === R ? (f.sinceRecord ?? []) : (f.changed ?? []);
    },
    commitExists: (ref) => ref === R,
    showAtRef: (_ref, path) => (f.base ?? { [BASELINE_PATH]: baselineText })[path],
    readWorking: (path) => working[path],
    listDir: (path) =>
      path === RECORDS_DIR
        ? Object.keys(working)
            .filter((k) => k.startsWith(`${RECORDS_DIR}/`))
            .map((k) => k.slice(RECORDS_DIR.length + 1))
        : [],
  };
}
const run = (f?: Fake) => evaluateRedTeamRepoGate({ git: port(f), baseRef: "origin/main" });
const rules = (f?: Fake) => run(f).findings.map((x) => `${x.rule}:${x.subject}`);

describe("CANDIDATE-U-REDTEAM-022 実経路への接続 (fail-close)", () => {
  it("基準は ok", () => {
    expect(run()).toEqual({ ok: true, findings: [] });
  });
  it("base に登録簿があり baseline が無ければ baseline_missing", () => {
    expect(rules({ base: { [REGISTRY_PATH]: "x" } })).toEqual(["baseline_missing:trustedBaseline"]);
  });
  it("導入 PR (base に登録簿も baseline も無い) は作業 tree の baseline を使う", () => {
    expect(run({ base: {} }).ok).toBe(true);
  });
  it("記録の JSON が壊れていれば record_file_invalid", () => {
    expect(rules({ working: { [`${RECORDS_DIR}/bad.json`]: "{nope" } })).toEqual([
      "record_file_invalid:bad.json",
    ]);
    expect(rules({ working: { [RESOLUTIONS_PATH]: "{}" } })).toEqual([
      "record_file_invalid:resolutions.json",
    ]);
  });
  it("resolution の無い成功は unresolved_success", () => {
    const f = { working: { [`${RECORDS_DIR}/a.json`]: record("RT-S-001", "succeeded") } };
    expect(rules(f)).toEqual([`unresolved_success:RT-S-001@${R}`]);
  });
  it("hook の file を変えて記録が無ければ scenario_rerun_missing", () => {
    expect(rules({ changed: [".claude/hooks/work-guard.ts"] })).toEqual([
      "scenario_rerun_missing:RT-S-003",
    ]);
    expect(rules({ changed: ["src/feedback/review-verdict-custody.ts"] })).toEqual([
      "scenario_rerun_missing:RT-S-004",
    ]);
  });
  it("攻撃の後に面が変わっていなければ再実行とみなす。変わっていれば不足", () => {
    const working = { [`${RECORDS_DIR}/a.json`]: record("RT-S-003") };
    const changed = [".claude/hooks/work-guard.ts"];
    expect(run({ working, changed, sinceRecord: [] }).ok).toBe(true);
    expect(rules({ working, changed, sinceRecord: [".claude/hooks/session-log.ts"] })).toEqual([
      "scenario_rerun_missing:RT-S-003",
    ]);
  });
  it("git の失敗は repo_gate_unavailable で、例外を投げない", () => {
    expect(rules({ throws: true })).toEqual(["repo_gate_unavailable:origin/main"]);
  });
});
