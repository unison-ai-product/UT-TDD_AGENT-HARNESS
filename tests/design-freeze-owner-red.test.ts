import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitTextRaw as git } from "./support/git.ts";
import { importRepoModule } from "./support/repo-layout.ts";
import { removeTestTree } from "./support/temp-tree.ts";

/*
 * L3 / L4 設計文書の freeze を owner 以外に許さない gate の Red テスト (issue #2479、AC-040 (b))。
 * 契約: docs/design/harness/L6-function-design/design-freeze-owner-gate.md
 * oracle: docs/test-design/harness/L7-design-freeze-owner-gate-test-design.md (U-DFRZ-001〜010、CANDIDATE-U-DFRZ-011〜017)
 *
 * Red の段階では全件 `it.fails` (期待 Red)。モジュールは import せず各 test の中で動的に読むので、
 * 実装が無い間も本ファイルは読み込めて、各 test は契約と違う結果で落ちる。
 * Green の PR で `it.fails` を `it` に戻した (test は弱めていない)。
 *
 * Issue #2784 (L6 §2.1 confirmed 文書の本文保護): U-DFRZ-010 (b) の期待改訂と CANDIDATE-U-DFRZ-013〜017。
 * まだ実装の無い期待は `it.fails` (期待 Red) で置き、今の実装でも成り立つ期待 (正しい改訂手順・範囲外) は `it` で置く。
 */

const CLI_PATH = join(process.cwd(), "src", "cli.ts");
const L3_PATH = "docs/design/harness/L3-functional/a.md";
const L4_PATH = "docs/design/harness/L4-basic-design/d.md";
const L5_PATH = "docs/design/harness/L5-detailed-design/c.md";
const CLAUDE_TRAILER = "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>";
const CODEX_TRAILER = "Co-Authored-By: Codex <noreply@openai.com>";

// 実装前は module が無い。import 先を変数に置いて型解決を遅らせ、tsc を通したまま各 test を Red にする。
const FREEZE_MODULE = "src/github/design-freeze-owner.ts";

interface FreezeTransition {
  path: string;
  ownerText: string;
  freezeCommitMessage: string | null;
}

interface FreezeModule {
  familyOfCommit(message: string): string;
  ownerFamily(ownerText: string): string;
  checkDesignFreezeOwner(input: { freezes: FreezeTransition[] }): {
    ok: boolean;
    findings: { path: string; code: string }[];
  };
  confirmedBodyChangeCode(beforeText: string | null, afterText: string | null): string | null;
}

const freezeModule = () => importRepoModule<FreezeModule>(FREEZE_MODULE);

const DFRZ_OK = {
  path: L3_PATH,
  ownerText: "PM (claude)",
  freezeCommitMessage: `docs(design): freeze a\n\n${CLAUDE_TRAILER}\n`,
};

function doc(owner: string | null, status: "draft" | "confirmed", layer = "L3"): string {
  const ownerLine = owner === null ? "" : `owner: ${owner}\n`;
  return `---\nlayer: ${layer}\nstatus: ${status}\n${ownerLine}---\n\n# 本文\n`;
}

const L0_DOC = "docs/design/harness/L0-planning/x.md";
const L6_DOC = "docs/design/harness/L6-function-design/x.md";
const L7_DOC = "docs/test-design/harness/L7-x-test-design.md";

/** 本文保護用の文書。status が null なら status 行を書かない。 */
function bodyDoc(
  status: string | null,
  body: string,
  updated = "2026-12-01",
  layer = "L6",
): string {
  const statusLine = status === null ? "" : `status: ${status}\n`;
  return `---\nlayer: ${layer}\n${statusLine}updated: ${updated}\n---\n\n# 見出し\n\n${body}`;
}

function freezeFindings(json: Record<string, unknown>): { path: string; code: string }[] {
  const freezeOwner = json.freezeOwner as
    | { findings?: { path: string; code: string }[] }
    | undefined;
  return freezeOwner?.findings ?? [];
}

function initRepo(files: Record<string, string>): { root: string; base: string } {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-design-freeze-owner-"));
  git(root, "init", "--quiet");
  git(root, "config", "user.email", "test@example.invalid");
  git(root, "config", "user.name", "UT-TDD test");
  for (const [path, content] of Object.entries(files)) writeRepoFile(root, path, content);
  commit(root, "seed");
  return { root, base: git(root, "rev-parse", "HEAD").trim() };
}

function writeRepoFile(root: string, path: string, content: string): void {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

function commit(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "--allow-empty", "-m", message);
  return git(root, "rev-parse", "HEAD").trim();
}

function runCli(root: string, args: string[]) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function designProtectionJson(root: string, base: string, head: string) {
  const run = runCli(root, [
    "github",
    "design-protection",
    "--base",
    base,
    "--head",
    head,
    "--json",
  ]);
  expect(run.error?.message ?? "", "production CLI must start").toBe("");
  return {
    status: run.status,
    json: JSON.parse(run.stdout) as { ok: boolean; violations: unknown[] } & Record<
      string,
      unknown
    >,
  };
}

function withRepo(files: Record<string, string>, body: (root: string, base: string) => void) {
  const { root, base } = initRepo(files);
  try {
    body(root, base);
  } finally {
    removeTestTree(root);
  }
}

describe("design freeze owner gate: familyOfCommit", () => {
  it("U-DFRZ-001: Claude の trailer は claude (model 名を問わない)", async () => {
    const { familyOfCommit } = await freezeModule();
    expect(
      familyOfCommit("docs: x\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n"),
    ).toBe("claude");
    expect(
      familyOfCommit("docs: x\n\nCo-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>\n"),
    ).toBe("claude");
  });

  it("U-DFRZ-002: Codex / OpenAI / GPT の表記はすべて codex", async () => {
    const { familyOfCommit } = await freezeModule();
    for (const name of ["Codex", "OpenAI Codex", "GPT-6"]) {
      expect(
        familyOfCommit(`docs: x\n\nCo-Authored-By: ${name} <noreply@openai.com>\n`),
        name,
      ).toBe("codex");
    }
  });

  it("U-DFRZ-003: trailer が無い・両方ある・本文中の行は unknown", async () => {
    const { familyOfCommit } = await freezeModule();
    expect(familyOfCommit("docs: x\n\nbody only\n")).toBe("unknown");
    expect(
      familyOfCommit(
        "docs: x\n\nCo-Authored-By: Claude Opus 5.5 <a@example.invalid>\nCo-Authored-By: Codex <b@example.invalid>\n",
      ),
    ).toBe("unknown");
    expect(
      familyOfCommit(
        "docs: x\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n\n本文に書いた行です。\n",
      ),
    ).toBe("unknown");
  });
});

describe("design freeze owner gate: ownerFamily", () => {
  it("U-DFRZ-004: 丸括弧の中の語だけを family とする", async () => {
    const { ownerFamily } = await freezeModule();
    expect(ownerFamily("PM (claude)")).toBe("claude");
    expect(ownerFamily("PM (codex)")).toBe("codex");
    expect(ownerFamily("PM")).toBe("unknown");
    expect(ownerFamily("PM (Opus)")).toBe("unknown");
  });
});

describe("design freeze owner gate: checkDesignFreezeOwner", () => {
  it("U-DFRZ-005: owner と freeze の family が一致すれば finding なし", async () => {
    const { checkDesignFreezeOwner } = await freezeModule();
    expect(checkDesignFreezeOwner({ freezes: [DFRZ_OK] })).toEqual({ ok: true, findings: [] });
  });

  it("U-DFRZ-006: owner と違う family の freeze は freezer_not_owner", async () => {
    const { checkDesignFreezeOwner } = await freezeModule();
    const result = checkDesignFreezeOwner({
      freezes: [{ ...DFRZ_OK, ownerText: "PM (codex)" }],
    });
    expect(result.ok).toBe(false);
    expect(result.findings).toEqual([{ path: L3_PATH, code: "dfrz.freezer_not_owner" }]);
  });

  it("U-DFRZ-007: family が unknown なら family_unknown (通さない)", async () => {
    const { checkDesignFreezeOwner } = await freezeModule();
    const result = checkDesignFreezeOwner({
      freezes: [
        { ...DFRZ_OK, freezeCommitMessage: "docs: freeze a\n\nno trailer\n" },
        { ...DFRZ_OK, path: L4_PATH, ownerText: "PM" },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.findings).toEqual([
      { path: L3_PATH, code: "dfrz.family_unknown" },
      { path: L4_PATH, code: "dfrz.family_unknown" },
    ]);
  });

  it("U-DFRZ-008: owner が 0 名または 2 名なら owner_count_invalid", async () => {
    const { checkDesignFreezeOwner } = await freezeModule();
    const none = checkDesignFreezeOwner({ freezes: [{ ...DFRZ_OK, ownerText: "" }] });
    expect(none.findings).toEqual([{ path: L3_PATH, code: "dfrz.owner_count_invalid" }]);
    const two = checkDesignFreezeOwner({
      freezes: [{ ...DFRZ_OK, ownerText: "PM (claude) / TL (codex)" }],
    });
    expect(two.findings).toEqual([{ path: L3_PATH, code: "dfrz.owner_count_invalid" }]);
  });

  it("U-DFRZ-009: 入力順に依らず全違反を path と code の辞書順で返す", async () => {
    const { checkDesignFreezeOwner } = await freezeModule();
    const violationA = { ...DFRZ_OK, ownerText: "PM (codex)" };
    const violationB = {
      ...DFRZ_OK,
      path: L4_PATH,
      ownerText: "PM",
    };
    const ok = { ...DFRZ_OK, path: "docs/design/harness/L4-basic-design/c.md" };
    const forward = checkDesignFreezeOwner({ freezes: [violationA, violationB, ok] });
    const reverse = checkDesignFreezeOwner({ freezes: [ok, violationB, violationA] });
    expect(forward).toEqual(reverse);
    expect(forward.findings.map((f) => `${f.path}:${f.code}`)).toEqual([
      `${L3_PATH}:dfrz.freezer_not_owner`,
      `${L4_PATH}:dfrz.family_unknown`,
    ]);
  });
});

describe("design freeze owner gate: CLI wiring (実 git repo)", () => {
  it("U-DFRZ-010: draft→confirmed の freeze は owner と family が一致する時だけ通る。L5・改名・fail-close の扱い", () => {
    // (a) L3 draft→confirmed、family 不一致 → 終了 code 1
    withRepo(
      {
        [L3_PATH]: doc("PM (codex)", "draft"),
        [L5_PATH]: doc("PM (codex)", "draft", "L5"),
        "docs/design/harness/L3-functional/b.md": doc("PM (claude)", "confirmed"),
      },
      (root, base) => {
        writeRepoFile(root, L3_PATH, doc("PM (codex)", "confirmed"));
        const head = commit(root, `docs(design): freeze a\n\n${CLAUDE_TRAILER}`);
        const run = designProtectionJson(root, base, head);
        expect(run.status).toBe(1);
        expect(run.json).toMatchObject({ ok: false });
      },
    );
    // (c) L5 の draft→confirmed は対象外 → 0
    withRepo({ [L5_PATH]: doc("PM (codex)", "draft", "L5") }, (root, base) => {
      writeRepoFile(root, L5_PATH, doc("PM (codex)", "confirmed", "L5"));
      const head = commit(root, `docs(design): freeze c\n\n${CLAUDE_TRAILER}`);
      const run = designProtectionJson(root, base, head);
      expect(run.status).toBe(0);
    });
    // (d) L4 draft のまま L5 へ改名して confirmed → 旧 path (L4) で判定して 1
    withRepo({ [L4_PATH]: doc("PM (claude)", "draft", "L4") }, (root, base) => {
      mkdirSync(dirname(join(root, L5_PATH)), { recursive: true });
      git(root, "mv", L4_PATH, L5_PATH);
      writeRepoFile(root, L5_PATH, doc("PM (claude)", "confirmed", "L5"));
      const head = commit(root, `docs(design): move and freeze\n\n${CODEX_TRAILER}`);
      const run = designProtectionJson(root, base, head);
      expect(run.status).toBe(1);
    });
    // (e) git が読めない (存在しない base ref) → fail-close で 1、freezeOwner.ok は false
    withRepo({ [L3_PATH]: doc("PM (claude)", "draft") }, (root) => {
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "confirmed"));
      const head = commit(root, `docs(design): freeze e\n\n${CLAUDE_TRAILER}`);
      const run = designProtectionJson(root, "no-such-ref-dfrz-e", head);
      expect(run.status).toBe(1);
      expect(run.json).toMatchObject({ ok: false, freezeOwner: { ok: false } });
    });
  });

  it("CANDIDATE-U-DFRZ-011: merge-base と head の両端が confirmed でも区間内の freeze 遷移を検査する", () => {
    // 区間内の commit 2 で owner 以外が confirmed に戻す → 1
    withRepo({ [L3_PATH]: doc("PM (claude)", "confirmed") }, (root, base) => {
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "draft"));
      commit(root, "docs(design): reopen a");
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "confirmed"));
      const head = commit(root, `docs(design): refreeze a\n\n${CODEX_TRAILER}`);
      const run = designProtectionJson(root, base, head);
      expect(run.status).toBe(1);
      expect(run.json).toMatchObject({ ok: false });
    });
    // owner を欠く文書の再 freeze → 1 (owner_count_invalid)
    withRepo({ [L3_PATH]: doc("PM (claude)", "confirmed") }, (root, base) => {
      writeRepoFile(root, L3_PATH, doc(null, "draft"));
      commit(root, "docs(design): reopen a");
      writeRepoFile(root, L3_PATH, doc(null, "confirmed"));
      const head = commit(root, `docs(design): refreeze a\n\n${CLAUDE_TRAILER}`);
      expect(designProtectionJson(root, base, head).status).toBe(1);
    });
    // owner と family が一致する再 freeze → 0
    withRepo({ [L3_PATH]: doc("PM (claude)", "confirmed") }, (root, base) => {
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "draft"));
      commit(root, "docs(design): reopen a");
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "confirmed"));
      const head = commit(root, `docs(design): refreeze a\n\n${CLAUDE_TRAILER}`);
      expect(designProtectionJson(root, base, head).status).toBe(0);
    });
    // 変種: 非 owner の freeze (commit 1) を後の owner の再 freeze (commit 3) で打ち消さない → 1
    withRepo({ [L3_PATH]: doc("PM (claude)", "draft") }, (root, base) => {
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "confirmed"));
      commit(root, `docs(design): freeze a\n\n${CODEX_TRAILER}`);
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "draft"));
      commit(root, "docs(design): reopen a");
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "confirmed"));
      const head = commit(root, `docs(design): refreeze a\n\n${CLAUDE_TRAILER}`);
      expect(designProtectionJson(root, base, head).status).toBe(1);
    });
    // merge commit: 両 parent で draft の文書を merge 結果で confirmed にした非 owner の遷移を検査する → 1
    withRepo({ [L3_PATH]: doc("PM (claude)", "draft") }, (root, base) => {
      git(root, "checkout", "--quiet", "-b", "side");
      writeRepoFile(root, "side.txt", "side\n");
      commit(root, "chore: side");
      git(root, "checkout", "--quiet", "-");
      writeRepoFile(root, "main.txt", "main\n");
      commit(root, "chore: main");
      git(root, "merge", "--no-ff", "--no-commit", "side");
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "confirmed"));
      const head = commit(root, `Merge side\n\n${CODEX_TRAILER}`);
      expect(designProtectionJson(root, base, head).status).toBe(1);
    });
    // owner が YAML 配列 ["(claude)", "PM"] は 2 名 (countOwners と同じ数え方) → 1
    withRepo({ [L3_PATH]: doc('["(claude)", "PM"]', "draft") }, (root, base) => {
      writeRepoFile(root, L3_PATH, doc('["(claude)", "PM"]', "confirmed"));
      const head = commit(root, `docs(design): freeze a\n\n${CLAUDE_TRAILER}`);
      expect(designProtectionJson(root, base, head).status).toBe(1);
    });
  });

  it("CANDIDATE-U-DFRZ-012: owner と family が一致する freeze は入口でも通る (検出した freeze を無条件に拒否しない)", () => {
    // owner PM (claude) の L3 を Claude の trailer 付き commit が confirmed にする → 0
    withRepo({ [L3_PATH]: doc("PM (claude)", "draft") }, (root, base) => {
      writeRepoFile(root, L3_PATH, doc("PM (claude)", "confirmed"));
      const head = commit(root, `docs(design): freeze a\n\n${CLAUDE_TRAILER}`);
      const run = designProtectionJson(root, base, head);
      expect(run.status).toBe(0);
      expect(run.json).toMatchObject({ ok: true, violations: [] });
    });
    // owner PM (codex) の L3 を Codex の trailer 付き commit が confirmed にする → 0
    withRepo({ [L3_PATH]: doc("PM (codex)", "draft") }, (root, base) => {
      writeRepoFile(root, L3_PATH, doc("PM (codex)", "confirmed"));
      const head = commit(root, `docs(design): freeze a\n\n${CODEX_TRAILER}`);
      expect(designProtectionJson(root, base, head).status).toBe(0);
    });
    // L4 の owner PM (claude) を Claude が confirmed にする → 0
    withRepo({ [L4_PATH]: doc("PM (claude)", "draft", "L4") }, (root, base) => {
      writeRepoFile(root, L4_PATH, doc("PM (claude)", "confirmed", "L4"));
      const head = commit(root, `docs(design): freeze d\n\n${CLAUDE_TRAILER}`);
      expect(designProtectionJson(root, base, head).status).toBe(0);
    });
  });
});

describe("design freeze owner gate: confirmed 文書の本文保護 (issue #2784)", () => {
  it.fails("U-DFRZ-010 (b): 既に confirmed の L3 を status を変えずに編集すると、owner 系 finding は出さず本文保護で 1", () => {
    withRepo(
      { "docs/design/harness/L3-functional/b.md": doc("PM (claude)", "confirmed") },
      (root, base) => {
        writeRepoFile(
          root,
          "docs/design/harness/L3-functional/b.md",
          `${doc("PM (claude)", "confirmed")}追記\n`,
        );
        const head = commit(root, `docs(design): typo\n\n${CODEX_TRAILER}`);
        const run = designProtectionJson(root, base, head);
        expect(run.status).toBe(1);
        expect(freezeFindings(run.json)).toEqual([
          { path: "docs/design/harness/L3-functional/b.md", code: "dfrz.confirmed_body_changed" },
        ]);
      },
    );
  });

  it.fails("CANDIDATE-U-DFRZ-013: confirmedBodyChangeCode は status 行だけを除いた本文で判定する", async () => {
    const { confirmedBodyChangeCode } = await freezeModule();
    const confirmed = bodyDoc("confirmed", "本文\n");
    // (a) confirmed のまま本文を変える
    expect(confirmedBodyChangeCode(confirmed, bodyDoc("confirmed", "本文改\n"))).toBe(
      "dfrz.confirmed_body_changed",
    );
    // (b) status 行の削除・別の値で逃がさない
    expect(confirmedBodyChangeCode(confirmed, bodyDoc(null, "本文改\n"))).toBe(
      "dfrz.confirmed_body_changed",
    );
    expect(confirmedBodyChangeCode(confirmed, bodyDoc("approved", "本文改\n"))).toBe(
      "dfrz.confirmed_body_changed",
    );
    // (c) draft に戻して本文を変える
    expect(confirmedBodyChangeCode(confirmed, bodyDoc("draft", "本文改\n"))).toBeNull();
    // (d) status 行だけの freeze commit
    expect(confirmedBodyChangeCode(bodyDoc("draft", "本文\n"), confirmed)).toBeNull();
    // (e) freeze commit が本文も変える
    expect(confirmedBodyChangeCode(bodyDoc("draft", "本文前\n"), confirmed)).toBe(
      "dfrz.freeze_not_status_only",
    );
    // (f) freeze commit が frontmatter の他の行も変える
    expect(
      confirmedBodyChangeCode(
        bodyDoc("draft", "本文\n", "2026-12-16"),
        bodyDoc("confirmed", "本文\n", "2026-12-17"),
      ),
    ).toBe("dfrz.freeze_not_status_only");
    // (g) draft のまま本文を変える
    expect(
      confirmedBodyChangeCode(bodyDoc("draft", "本文\n"), bodyDoc("draft", "本文改\n")),
    ).toBeNull();
    // (h) 全文が同じ
    expect(confirmedBodyChangeCode(confirmed, confirmed)).toBeNull();
    // (i) 追加 (before が null)
    expect(confirmedBodyChangeCode(null, confirmed)).toBeNull();
    // (j) frontmatter の外の status: 行は本文
    expect(
      confirmedBodyChangeCode(
        bodyDoc("confirmed", "status: draft\n"),
        bodyDoc("confirmed", "status: confirmed\n"),
      ),
    ).toBe("dfrz.confirmed_body_changed");
  });

  it.fails("CANDIDATE-U-DFRZ-014 (a): confirmed のまま本文だけを変える commit は L0〜L7 で 1", () => {
    withRepo(
      {
        [L6_DOC]: bodyDoc("confirmed", "本文\n", undefined, "L6"),
        [L0_DOC]: bodyDoc("confirmed", "本文\n", undefined, "L0"),
        [L7_DOC]: bodyDoc("confirmed", "本文\n", undefined, "L7"),
        [L3_PATH]: doc("PM (claude)", "confirmed"),
      },
      (root, base) => {
        writeRepoFile(root, L6_DOC, bodyDoc("confirmed", "本文改\n", undefined, "L6"));
        writeRepoFile(root, L0_DOC, bodyDoc("confirmed", "本文改\n", undefined, "L0"));
        writeRepoFile(root, L7_DOC, bodyDoc("confirmed", "本文改\n", undefined, "L7"));
        writeRepoFile(root, L3_PATH, `${doc("PM (claude)", "confirmed")}追記\n`);
        const head = commit(root, `docs(design): edit\n\n${CLAUDE_TRAILER}`);
        const run = designProtectionJson(root, base, head);
        expect(run.status).toBe(1);
        expect(freezeFindings(run.json)).toEqual(
          [L0_DOC, L3_PATH, L6_DOC, L7_DOC]
            .sort((a, b) => a.localeCompare(b))
            .map((path) => ({ path, code: "dfrz.confirmed_body_changed" })),
        );
      },
    );
  });

  it("CANDIDATE-U-DFRZ-014 (b)(c): draft に戻した改訂と status 行だけの freeze は通る", () => {
    withRepo(
      {
        [L6_DOC]: bodyDoc("confirmed", "本文\n", undefined, "L6"),
        [L3_PATH]: doc("PM (claude)", "confirmed"),
      },
      (root, base) => {
        writeRepoFile(root, L6_DOC, bodyDoc("draft", "本文改\n", undefined, "L6"));
        writeRepoFile(root, L3_PATH, `${doc("PM (claude)", "draft")}追記\n`);
        const revised = commit(root, `docs(design): revise\n\n${CLAUDE_TRAILER}`);
        // (b) draft に戻した改訂だけの区間 → 0
        expect(designProtectionJson(root, base, revised).status).toBe(0);
        writeRepoFile(root, L6_DOC, bodyDoc("confirmed", "本文改\n", undefined, "L6"));
        writeRepoFile(root, L3_PATH, `${doc("PM (claude)", "confirmed")}追記\n`);
        const frozen = commit(root, `docs(design): freeze\n\n${CLAUDE_TRAILER}`);
        // (c) 両端 confirmed でも commit ごとに見て通す → 0
        const run = designProtectionJson(root, base, frozen);
        expect(run.status).toBe(0);
        expect(freezeFindings(run.json)).toEqual([]);
      },
    );
  });

  it("CANDIDATE-U-DFRZ-015 (a): 改訂済みの枝と同じ本文を取り込むだけの merge は通る", () => {
    withRepo({ [L6_DOC]: bodyDoc("confirmed", "本文\n", undefined, "L6") }, (root, base) => {
      git(root, "checkout", "--quiet", "-b", "side");
      writeRepoFile(root, L6_DOC, bodyDoc("draft", "本文改\n", undefined, "L6"));
      commit(root, "docs(design): revise");
      writeRepoFile(root, L6_DOC, bodyDoc("confirmed", "本文改\n", undefined, "L6"));
      commit(root, `docs(design): freeze\n\n${CLAUDE_TRAILER}`);
      git(root, "checkout", "--quiet", "-");
      writeRepoFile(root, "main.txt", "main\n");
      commit(root, "chore: main");
      git(root, "merge", "--quiet", "--no-ff", "-m", "Merge side", "side");
      const head = git(root, "rev-parse", "HEAD").trim();
      expect(designProtectionJson(root, base, head).status).toBe(0);
    });
  });

  it.fails("CANDIDATE-U-DFRZ-015 (b): merge の解決で confirmed のまま本文を書き換えると 1", () => {
    withRepo({ [L6_DOC]: bodyDoc("confirmed", "本文\n", undefined, "L6") }, (root, base) => {
      git(root, "checkout", "--quiet", "-b", "side");
      writeRepoFile(root, "side.txt", "side\n");
      commit(root, "chore: side");
      git(root, "checkout", "--quiet", "-");
      writeRepoFile(root, "main.txt", "main\n");
      commit(root, "chore: main");
      git(root, "merge", "--quiet", "--no-ff", "--no-commit", "side");
      writeRepoFile(root, L6_DOC, bodyDoc("confirmed", "本文改\n", undefined, "L6"));
      const head = commit(root, "Merge side");
      const run = designProtectionJson(root, base, head);
      expect(run.status).toBe(1);
      expect(freezeFindings(run.json)).toEqual([
        { path: L6_DOC, code: "dfrz.confirmed_body_changed" },
      ]);
    });
  });

  it("CANDIDATE-U-DFRZ-016: L8 以降・L10・内容を変えない改名・削除・追加は本文保護の対象外", () => {
    const l10 = "docs/design/harness/L10-ux/x.md";
    const l8 = "docs/test-design/harness/L8-x-test-design.md";
    withRepo(
      {
        [l10]: bodyDoc("confirmed", "本文\n", undefined, "L10"),
        [l8]: bodyDoc("confirmed", "本文\n", undefined, "L8"),
        [L6_DOC]: bodyDoc("confirmed", "本文\n", undefined, "L6"),
        "docs/design/harness/L6-function-design/gone.md": bodyDoc(
          "confirmed",
          "消す\n",
          undefined,
          "L6",
        ),
      },
      (root, base) => {
        // (a) L10 と L8 の本文を confirmed のまま変える
        writeRepoFile(root, l10, bodyDoc("confirmed", "本文改\n", undefined, "L10"));
        writeRepoFile(root, l8, bodyDoc("confirmed", "本文改\n", undefined, "L8"));
        commit(root, "docs: edit out of scope");
        // (b) 内容を変えずに改名する
        git(root, "mv", L6_DOC, "docs/design/harness/L6-function-design/y.md");
        commit(root, "docs(design): rename");
        // (c) 削除する。(d) confirmed で追加する (別 commit にして改名と見なされないようにする)
        git(root, "rm", "--quiet", "docs/design/harness/L6-function-design/gone.md");
        commit(root, "docs(design): delete");
        writeRepoFile(
          root,
          "docs/design/harness/L6-function-design/new.md",
          bodyDoc("confirmed", "新規\n", undefined, "L6"),
        );
        const head = commit(root, "docs(design): add");
        const run = designProtectionJson(root, base, head);
        expect(run.status).toBe(0);
        expect(freezeFindings(run.json)).toEqual([]);
      },
    );
  });

  it.fails("CANDIDATE-U-DFRZ-017: 改名しつつ confirmed のまま本文を変えても 1 件の finding で 1", () => {
    const body = "本文の行\n".repeat(20);
    withRepo({ [L6_DOC]: bodyDoc("confirmed", body, undefined, "L6") }, (root, base) => {
      mkdirSync(dirname(join(root, L5_PATH)), { recursive: true });
      git(root, "mv", L6_DOC, L5_PATH);
      writeRepoFile(root, L5_PATH, bodyDoc("confirmed", `${body}追記\n`, undefined, "L6"));
      const head = commit(root, "docs(design): move and edit");
      const run = designProtectionJson(root, base, head);
      expect(run.status).toBe(1);
      const findings = freezeFindings(run.json);
      expect(findings).toHaveLength(1);
      expect(findings[0]?.code).toBe("dfrz.confirmed_body_changed");
      expect([L6_DOC, L5_PATH]).toContain(findings[0]?.path);
    });
  });
});
