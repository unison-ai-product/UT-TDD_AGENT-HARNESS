import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeTestTree } from "./support/temp-tree.ts";

/** 導入先と同じ入口 (`ut-tdd hook work-guard`) を子 process で動かす。 */
const CLI = join(process.cwd(), "src", "cli.ts");
const FOREIGN = "foreign.ts";
const COMMITTED = "committed.ts";
/** setup が導入先の root に書く印。hook はこれで root を決める。 */
const IDENTITY = "ut-tdd.project.json";
let root = "";

const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
    {
      stdio: "ignore",
      windowsHide: true,
    },
  );
const marker = () => join(root, ".ut-tdd", "state", "foreign-edit-override");
const auditPath = () => join(root, ".ut-tdd", "logs", "foreign-edit-overrides.jsonl");

function writeMarker(reason: string): void {
  mkdirSync(join(root, ".ut-tdd", "state"), { recursive: true });
  writeFileSync(marker(), reason);
}

function edit(filePath: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: root, USERPROFILE: root };
  delete env.UT_TDD_ALLOW_FOREIGN_EDIT;
  delete env.CLAUDE_PROJECT_DIR;
  return spawnSync("node", [CLI, "hook", "work-guard"], {
    cwd: root,
    encoding: "utf8",
    env,
    input: JSON.stringify({ session_id: "s-1", cwd: root, tool_input: { file_path: filePath } }),
    windowsHide: true,
  });
}

describe("導入先の work-guard の one-shot marker", { timeout: 120_000 }, () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ut-tdd-wgmark-"));
    git("init", "-q");
    git("remote", "add", "origin", "https://github.com/example/consumer-app.git");
    writeFileSync(join(root, COMMITTED), "export const a = 1;\n");
    writeFileSync(
      join(root, IDENTITY),
      `${JSON.stringify({ schema_version: "ut-tdd.project/v1", repository_identity: "example/consumer-app" }, null, 2)}\n`,
    );
    git("add", COMMITTED, IDENTITY);
    git("commit", "-q", "-m", "base");
    writeFileSync(join(root, FOREIGN), "export const b = 1;\n");
  });
  afterEach(() => removeTestTree(root));

  it("CANDIDATE-U-WGMARK-001: marker が無い・理由が空なら拒否し、書き方を案内する", () => {
    const blocked = edit(FOREIGN);
    expect(blocked.status, blocked.stderr).toBe(2);
    expect(blocked.stderr).toContain(".ut-tdd/state/foreign-edit-override");
    writeMarker("  \n");
    expect(edit(FOREIGN).status).toBe(2);
    expect(existsSync(auditPath())).toBe(false);
  });

  it("CANDIDATE-U-WGMARK-002: 理由のある marker は 1 回だけ通し、記録を残す", () => {
    writeMarker("前の session の続き");
    const passed = edit(FOREIGN);
    expect(passed.status, passed.stderr).toBe(0);
    expect(existsSync(marker())).toBe(false);
    expect(JSON.parse(readFileSync(auditPath(), "utf8"))).toMatchObject({
      target: FOREIGN,
      reason: "前の session の続き",
      sessionId: "s-1",
    });
    expect(edit(FOREIGN).status).toBe(2);
  });

  it("CANDIDATE-U-WGMARK-003: 拒否にならない編集は marker を消費しない", () => {
    writeMarker("formatter の出力");
    const passed = edit(COMMITTED);
    expect(passed.status, passed.stderr).toBe(0);
    expect(existsSync(marker())).toBe(true);
    expect(existsSync(auditPath())).toBe(false);
  });

  it("CANDIDATE-U-WGMARK-004: 監査記録を残せなければ拒否する", () => {
    writeMarker("利用者が直したファイル");
    mkdirSync(auditPath(), { recursive: true });
    expect(edit(FOREIGN).status).toBe(2);
  });

  it("CANDIDATE-U-WGMARK-005: provider 標準メモリの拒否は marker で解除しない", () => {
    writeMarker("memory");
    const blocked = edit(join(root, ".claude", "projects", "p", "memory", "a.md"));
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain("ut-tdd memory add");
    expect(existsSync(marker())).toBe(true);
  });
});
