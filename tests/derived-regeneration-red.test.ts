/**
 * issue #2114 (親 #2087、UTV4-FR-080 / UTV4-AC-096) Red tests。
 * 契約: docs/design/harness/L6-function-design/derived-regeneration.md
 * test-design: docs/test-design/harness/L7-derived-regeneration-test-design.md
 * (CANDIDATE-U-DERIVE-001〜029)。
 *
 * 実装 (`src/derive/regenerate.ts`、`src/cli/regenerate.ts`) は未実装なので、各 oracle は `it.fails`
 * (期待 Red)。Green の PR で `it.fails` を `it` に戻す。各 oracle の最初の assertion は
 * 「実装の関数が存在すること」で、実装の module が無い間はそこで赤になる。module のソースが在るのに
 * 読み込めないときは例外が伝わり、通常テスト (`module load state`) が赤になる。
 * 期待値は fixture の literal (例 F の X) と、fixture 側で書き直した L6 §3 の式で持ち、被検関数から作らない。
 *
 * 除外した oracle と理由:
 * - 023 (c): FR-084 の L6 が D と和集合の対象外判定を取り込む PR の merge 後に有効化する (L7 §6、L6 §8)。
 *   (a)(b) は現在の FR-084 だけで有効なので登録する。
 * - 025: 実 repo の登録簿・`ut-tdd regenerate --check`・workflow の step が Green PR で入るため、
 *   Green 後に有効化する (L7 §4 の 025 と §6)。
 * - 021 のうち git の操作 0 回: `RegenerateIo` は `writeFile` だけを持つ契約で、fake の io は
 *   それ以外のプロパティへの参照で例外を投げる (git の経路が io に存在しないことを構造で確かめる)。
 */
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  type Api,
  acCoverage,
  acCoverageBody,
  BODY,
  baseFiles,
  bashRunScript,
  type CliApi,
  DIGEST,
  DIGEST_GEN2,
  DIGEST_PATH2,
  E0,
  E0_OUT,
  E1,
  type Entry,
  expectedDigest,
  expectedOutput,
  type Finding,
  fakeRepo,
  GENERATORS,
  type Input,
  loadIfPresent,
  MARKER,
  makeInput,
  markerOf,
  moduleLoadState,
  OUT,
  type Plan,
  type Result,
  readSnapshotSource,
  SRC,
  SRC_SHA256,
  SRC_TEXT,
  workflowYaml,
  X,
} from "./support/derived-regeneration-fixture.ts";

const CORE_PATH = "src/derive/regenerate.ts";
const CLI_PATH = "src/cli/regenerate.ts";
const loadCore = () =>
  import(/* @vite-ignore */ ["..", "src", "derive", "regenerate.ts"].join("/"));
const loadCli = () => import(/* @vite-ignore */ ["..", "src", "cli", "regenerate.ts"].join("/"));

async function api(): Promise<Api> {
  const mod = await loadIfPresent<Api>(CORE_PATH, loadCore);
  for (const name of [
    "planRegenerate",
    "applyRegeneratePlan",
    "checkRegeneratePlan",
    "parseDerivedMarker",
    "isDerivedFile",
    "analyzeRegenerateCiWiring",
    "exitCodeOf",
  ] as const)
    expect(mod[name], `${CORE_PATH} must export ${name}`).toBeTypeOf("function");
  return mod as Api;
}

async function cliApi(): Promise<CliApi> {
  const mod = await loadIfPresent<CliApi>(CLI_PATH, loadCli);
  expect(mod.runRegenerateCli, `${CLI_PATH} must export runRegenerateCli`).toBeTypeOf("function");
  return mod as CliApi;
}

/** 結果の型を検証する。実装が無い・形が違う結果を「何も起きなかった」で通さない。 */
function expectResultShape(result: Result, mode: "write" | "check"): void {
  expect(result.schema_version).toBe("regenerate-result.v1");
  expect(result.mode).toBe(mode);
  expect(Array.isArray(result.changed)).toBe(true);
  expect(Array.isArray(result.unchanged)).toBe(true);
  expect(Array.isArray(result.findings)).toBe(true);
  expect(typeof result.ok).toBe("boolean");
}

async function check(files: Record<string, string>, registry: Entry[], extra: Partial<Input> = {}) {
  const a = await api();
  const repo = fakeRepo(files);
  const plan = a.planRegenerate(makeInput(repo, registry, extra));
  const result = a.checkRegeneratePlan(plan);
  expectResultShape(result, "check");
  return { a, repo, plan, result, exit: a.exitCodeOf(result) };
}

async function write(files: Record<string, string>, registry: Entry[], extra: Partial<Input> = {}) {
  const a = await api();
  const repo = fakeRepo(files);
  const plan = a.planRegenerate(makeInput(repo, registry, extra));
  const result = a.applyRegeneratePlan(plan, repo.io);
  expectResultShape(result, "write");
  return { a, repo, plan, result, exit: a.exitCodeOf(result) };
}

const rules = (findings: Finding[]) => findings.map((f) => f.rule);
const withOut = (text: string, registryFiles: Record<string, string> = {}) => ({
  ...baseFiles(),
  [OUT]: text,
  ...registryFiles,
});
const STALE_E0 = `${expectedOutput(E0, { [SRC]: SRC_TEXT }).split("\n\n")[0]}\n\n| stale |\n`;
const withE0 = (text: string) => withOut(text, { [E0_OUT]: STALE_E0 });

describe("issue #2114 Red preconditions: fixture soundness (no implementation needed)", () => {
  it("example F literals agree with the independent L6 section 3 computation", () => {
    expect(expectedDigest("ac-coverage@1", { [SRC]: SRC_TEXT })).toBe(DIGEST);
    expect(expectedDigest("ac-coverage@2", { [SRC]: SRC_TEXT })).toBe(DIGEST_GEN2);
    expect(expectedDigest("ac-coverage@1", { "docs/acceptance2.md": SRC_TEXT })).toBe(DIGEST_PATH2);
    expect(expectedOutput(E1, { [SRC]: SRC_TEXT })).toBe(X);
    expect(acCoverageBody([SRC_TEXT])).toBe(BODY);
    expect(MARKER.split("\n")).toHaveLength(1);
    expect(X.split("\n")).toHaveLength(7);
    expect(SRC_SHA256).toHaveLength(64);
  });

  it("module load state: an existing implementation source must load", async () => {
    expect(["absent", "loaded"]).toContain(await moduleLoadState(CORE_PATH, loadCore));
    expect(["absent", "loaded"]).toContain(await moduleLoadState(CLI_PATH, loadCli));
  });

  it("the 027 fixture aggregate script fails on a failed regeneration check (real bash)", () => {
    const script = 'test "$CLASSIFY_RESULT" = "success" && test "$REGEN_RESULT" = "success"';
    expect(bashRunScript(script, { CLASSIFY_RESULT: "success", REGEN_RESULT: "success" })).toBe(0);
    expect(bashRunScript(script, { CLASSIFY_RESULT: "success", REGEN_RESULT: "failure" })).not.toBe(
      0,
    );
  });

  it("the fake generators are deterministic and the fake io refuses non-writeFile operations", () => {
    expect(acCoverage([{ path: SRC, text: SRC_TEXT }])).toBe(
      acCoverage([{ path: SRC, text: SRC_TEXT }]),
    );
    expect(Object.keys(GENERATORS)).toEqual(["ac-coverage@1", "ac-coverage@2"]);
    const repo = fakeRepo({});
    expect(() => (repo.io as unknown as { git: unknown }).git).toThrow();
  });
});

describe("issue #2114 Red: derived regeneration (FR-080 / AC-096)", () => {
  it.fails("CANDIDATE-U-DERIVE-001 (AC-096 a baseline): matching output has no findings", async () => {
    const { plan, result, exit } = await check(withOut(X), [E1]);
    expect(result.findings).toEqual([]);
    expect(result.changed).toEqual([]);
    expect(result.unchanged).toEqual([OUT]);
    expect(result.ok).toBe(true);
    expect(exit).toBe(0);
    expect(plan.entries[0]?.expected).toBe(X);
  });

  it.fails("CANDIDATE-U-DERIVE-002 (AC-096 a): a hand edit is stale on check and overwritten on write", async () => {
    const edited = X.replace("| AC-1 | FR-1 |", "| AC-1 | FR-9 |");
    const c = await check(withOut(edited), [E1]);
    expect(c.result.findings).toEqual([{ rule: "derived-stale", subject: OUT }]);
    expect(c.result.ok).toBe(false);
    expect(c.exit).toBe(1);
    const w = await write(withOut(edited), [E1]);
    expect(w.result.changed).toEqual([
      { id: "ac-coverage", output: OUT, overwrittenManualEdit: true },
    ]);
    expect(w.repo.writes).toEqual([{ path: OUT, text: X }]);
    expect(w.result.findings).toEqual([]);
    expect(w.result.ok).toBe(true);
    expect(w.exit).toBe(0);
  });

  it.fails("CANDIDATE-U-DERIVE-003 (AC-096 a): byte-exact comparison, no normalization", async () => {
    const variants = [
      X.replace("| AC-1 | FR-1 |", "| AC-1 | FR-1 | "),
      X.replace(BODY, BODY.replace(/\n/g, "\r\n")),
      `${X}\n`,
      X.replace(/\n$/, ""),
      X.replace("| AC-1 | FR-1 |\n| AC-2 | FR-2 |", "| AC-2 | FR-2 |\n| AC-1 | FR-1 |"),
    ];
    for (const text of variants) {
      expect(text).not.toBe(X);
      const c = await check(withOut(text), [E1]);
      expect(rules(c.result.findings)).toEqual(["derived-stale"]);
      expect(c.result.ok).toBe(false);
      expect(c.exit).toBe(1);
    }
  });

  it.fails("CANDIDATE-U-DERIVE-004 (AC-096 a): a changed source with an unregenerated output is a mismatch only", async () => {
    const files = { ...withOut(X), [SRC]: `${SRC_TEXT}AC-3 FR-3\n` };
    const c = await check(files, [E1]);
    expect(c.result.findings).toEqual([{ rule: "derived-source-identity-mismatch", subject: OUT }]);
    expect(c.exit).toBe(1);
    const expected = expectedOutput(E1, { [SRC]: `${SRC_TEXT}AC-3 FR-3\n` });
    expect(expected).not.toBe(X);
    const w = await write(files, [E1]);
    expect(w.repo.writes).toEqual([{ path: OUT, text: expected }]);
    expect(w.result.changed.map((entry) => entry.output)).toEqual([OUT]);
    expect(w.result.findings).toEqual([]);
  });

  it.fails("CANDIDATE-U-DERIVE-005 (AC-096 a): a correct marker does not make an edited body trusted", async () => {
    const edited = X.replace(BODY, `${BODY}| AC-9 | FR-9 |\n`);
    expect(edited.split("\n")[0]).toBe(MARKER);
    const c = await check(withOut(edited), [E1]);
    expect(c.result.findings).toEqual([{ rule: "derived-stale", subject: OUT }]);
    expect(c.result.ok).toBe(false);
  });

  it.fails("CANDIDATE-U-DERIVE-006: regeneration is idempotent", async () => {
    const edited = X.replace("FR-1 |", "FR-7 |");
    const w = await write(withOut(edited), [E1]);
    expect(w.result.changed).toEqual([
      { id: "ac-coverage", output: OUT, overwrittenManualEdit: true },
    ]);
    const again = w.a.planRegenerate(makeInput(w.repo, [E1]));
    expect(again.entries[0]?.status).toBe("unchanged");
    expect(again.findings).toEqual([]);
    const before = w.repo.writes.length;
    const second = w.a.applyRegeneratePlan(again, w.repo.io);
    expectResultShape(second, "write");
    expect(w.repo.writes.length).toBe(before);
    expect(second.changed).toEqual([]);
  });

  it.fails("CANDIDATE-U-DERIVE-007: an absent output is stale on check and created on write", async () => {
    const c = await check(baseFiles(), [E1]);
    expect(c.result.findings).toEqual([
      { rule: "derived-stale", subject: OUT, reason: "output-absent" },
    ]);
    expect(c.result.ok).toBe(false);
    expect(c.repo.writes).toEqual([]);
    expect(OUT in c.repo.files).toBe(false);
    const w = await write(baseFiles(), [E1]);
    expect(w.repo.files[OUT]).toBe(X);
    expect(w.result.changed).toEqual([
      { id: "ac-coverage", output: OUT, overwrittenManualEdit: false },
    ]);
    expect(w.result.ok).toBe(true);
  });

  it.fails("CANDIDATE-U-DERIVE-008: a marker-less hand-written output is protected; a broken registry writes nothing", async () => {
    const hand = "| hand | edited |\n";
    const c = await check(withOut(hand), [E1]);
    expect(c.result.findings).toEqual([{ rule: "derived-marker-missing", subject: OUT }]);
    expect(c.plan.entries[0]?.status).toBe("protected");
    const w = await write(withOut(hand), [E1]);
    expect(w.repo.writes).toEqual([]);
    expect(w.repo.files[OUT]).toBe(hand);
    expect(rules(w.result.findings)).toEqual(["derived-marker-missing"]);
    expect(w.result.ok).toBe(false);
    const e2: Entry = { ...E1, id: "e2", output: "docs/trace/E2.md", generator: "missing-gen@1" };
    const b = await write(withE0(hand), [E0, E1, e2]);
    expect(b.plan.writable).toBe(false);
    expect(b.repo.writes).toEqual([]);
    expect(rules(b.result.findings)).toEqual(
      expect.arrayContaining(["derived-generator-unknown", "derived-marker-missing"]),
    );
  });

  it.fails("CANDIDATE-U-DERIVE-009 (AC-096 b): an entry with an execution field is rejected", async () => {
    for (const field of [{ command: "node scripts/x.mjs" }, { script: "x" }, { run: "x" }]) {
      const entry: Entry = { ...E1, ...field };
      const w = await write(withE0(X), [E0, entry]);
      expect(w.result.findings).toContainEqual({
        rule: "derived-multiple-commands",
        subject: "ac-coverage",
      });
      expect(w.result.ok).toBe(false);
      expect(w.plan.writable).toBe(false);
      expect(w.repo.writes).toEqual([]);
    }
    const ok = await check(withOut(X), [E1]);
    expect(rules(ok.result.findings)).not.toContain("derived-multiple-commands");
    expect(ok.result.ok).toBe(true);
  });

  it.fails("CANDIDATE-U-DERIVE-010 (AC-096 b): only extra derived-writing commands are rejected", async () => {
    const regenerate = { name: "regenerate", derivedWriter: true };
    const status = { name: "status", derivedWriter: false };
    const surface = (cli: { name: string; derivedWriter: boolean }[]) => ({
      commandSurface: { cli, scripts: [], packageScripts: {}, workflows: [] },
    });
    const run = async (cli: { name: string; derivedWriter: boolean }[], only?: string) =>
      check(withOut(X), [E1], { ...surface(cli), ...(only ? { only } : {}) });
    for (const ok of [
      await run([regenerate, status]),
      await run([regenerate, status], "ac-coverage"),
    ]) {
      expect(rules(ok.result.findings)).not.toContain("derived-multiple-commands");
      expect(ok.result.ok).toBe(true);
    }
    for (const name of ["regen", "derive-all"]) {
      const bad = await run([regenerate, status, { name, derivedWriter: true }]);
      expect(bad.result.findings).toContainEqual({
        rule: "derived-multiple-commands",
        subject: name,
      });
      expect(bad.result.ok).toBe(false);
    }
  });

  it.fails("CANDIDATE-U-DERIVE-011 (AC-096 b): direct generator calls are rejected with a per-entrance subject", async () => {
    const withSurface = (commandSurface: Partial<Input["commandSurface"]>) =>
      check(withOut(X), [E1], {
        commandSurface: {
          cli: [{ name: "regenerate", derivedWriter: true }],
          scripts: [],
          packageScripts: {},
          workflows: [],
          ...commandSurface,
        },
      });
    const subjects = async (surface: Partial<Input["commandSurface"]>) =>
      (await withSurface(surface)).result.findings
        .filter((f) => f.rule === "derived-multiple-commands")
        .map((f) => f.subject);
    expect(
      await subjects({
        scripts: [
          { path: "scripts/x.mjs", text: "import { gen } from '../src/derive/generators.ts'" },
        ],
      }),
    ).toEqual(["scripts/x.mjs"]);
    expect(
      await subjects({
        workflows: [{ name: "harness-check.yml", text: "run: node src/derive/generators.ts" }],
      }),
    ).toEqual(["harness-check.yml"]);
    expect(
      await subjects({ packageScripts: { "regen:trace": "node src/derive/generators.ts" } }),
    ).toEqual(["regen:trace"]);
    expect(
      await subjects({
        scripts: [{ path: "scripts/ok.mjs", text: "ut-tdd regenerate --check" }],
        workflows: [
          { name: "ok.yml", text: "run: ut-tdd regenerate --only ac-coverage --json" },
          { name: "ok2.yml", text: "run: ut-tdd regenerate" },
        ],
        packageScripts: { regen: "ut-tdd regenerate --check" },
      }),
    ).toEqual([]);
  });

  it.fails("CANDIDATE-U-DERIVE-012: entry violations write nothing and have distinct subjects", async () => {
    const mk = (n: number, patch: Partial<Entry>): Entry => ({
      ...E1,
      id: `v${n}`,
      output: `docs/trace/V${n}.md`,
      ...patch,
    });
    const cases: [string, Entry[], Record<string, string>][] = [
      ["derived-path-invalid", [mk(1, { output: "../x.md" })], {}],
      ["derived-path-invalid", [mk(2, { output: "/etc/x.md" })], {}],
      [
        "derived-path-invalid",
        [mk(3, { sources: [".ut-tdd/state.json"] })],
        { ".ut-tdd/state.json": "{}\n" },
      ],
      [
        "derived-duplicate-output",
        [mk(4, { output: "docs/trace/DUP.md" }), mk(44, { output: "docs/trace/DUP.md" })],
        {},
      ],
      ["derived-generator-unknown", [mk(5, { generator: "ac-coverage@9" })], {}],
      ["derived-source-missing", [mk(6, { sources: ["docs/missing.md"] })], {}],
    ];
    const subjects: string[] = [];
    for (const [rule, entries, files] of cases) {
      const w = await write({ ...withE0(X), ...files }, [E0, ...entries]);
      const found = w.result.findings.filter((f) => f.rule === rule);
      expect(found.length).toBeGreaterThan(0);
      subjects.push(found[0]?.subject ?? "");
      expect(w.plan.writable).toBe(false);
      expect(w.repo.writes).toEqual([]);
    }
    expect(new Set(subjects).size).toBe(cases.length);
  });

  it.fails("CANDIDATE-U-DERIVE-013: a derived output as another entry's source is rejected", async () => {
    const e2: Entry = { ...E1, id: "e2", output: "docs/trace/E2.md", sources: [OUT] };
    const w = await write(withE0(X), [E0, E1, e2]);
    expect(w.result.findings).toContainEqual({ rule: "derived-source-is-derived", subject: "e2" });
    expect(w.plan.writable).toBe(false);
    expect(w.repo.writes).toEqual([]);
  });

  it.fails("CANDIDATE-U-DERIVE-014 (AC-096 c): files without a valid marker candidate are not accepted as derived", async () => {
    const noForbid = X.replace(" | 編集禁止: `ut-tdd regenerate` で再生成する", "");
    const late = `l1\nl2\nl3\nl4\nl5\n${MARKER}\n\n${BODY}`;
    for (const text of ["| AC | FR |\n", noForbid, late]) {
      const c = await check(withOut(text), [E1]);
      expect(c.result.findings).toEqual([{ rule: "derived-marker-missing", subject: OUT }]);
      expect(c.result.ok).toBe(false);
      expect(c.plan.entries[0]?.status).toBe("protected");
      const w = await write(withOut(text), [E1]);
      expect(w.repo.writes).toEqual([]);
    }
  });

  it.fails("CANDIDATE-U-DERIVE-015 (AC-096 c): an incomplete identity is repaired, not treated as marker-less", async () => {
    const hex = DIGEST;
    const variants = [
      X.replace(` | source_digest=sha256:${hex}`, ""),
      X.replace("id=ac-coverage | ", ""),
      X.replace("generator=ac-coverage@1 | ", ""),
      X.replace(`sha256:${hex}`, `sha256:${hex.slice(0, 63)}`),
      X.replace("ut-tdd:derived v1", "ut-tdd:derived v2"),
    ];
    for (const text of variants) {
      expect(text).not.toBe(X);
      const c = await check(withOut(text), [E1]);
      expect(c.result.findings).toEqual([
        { rule: "derived-source-identity-missing", subject: OUT },
      ]);
      expect(c.result.ok).toBe(false);
      expect(c.exit).toBe(1);
      const w = await write(withOut(text), [E1]);
      expect(w.repo.writes).toEqual([{ path: OUT, text: X }]);
      expect(w.result.changed.map((entry) => entry.output)).toEqual([OUT]);
      expect(w.result.findings).toEqual([]);
      expect(w.result.ok).toBe(true);
    }
  });

  it.fails("CANDIDATE-U-DERIVE-016 (AC-096 c): a complete marker that disagrees with the registry is a mismatch", async () => {
    const flipped = DIGEST.replace(/^./, DIGEST.startsWith("0") ? "1" : "0");
    const variants = [
      X.replace("id=ac-coverage", "id=other"),
      X.replace("generator=ac-coverage@1", "generator=ac-coverage@2"),
      X.replace(DIGEST, flipped),
    ];
    for (const text of variants) {
      const c = await check(withOut(text), [E1]);
      expect(c.result.findings).toEqual([
        { rule: "derived-source-identity-mismatch", subject: OUT },
      ]);
      expect(c.result.ok).toBe(false);
      const w = await write(withOut(text), [E1]);
      expect(w.repo.writes).toEqual([{ path: OUT, text: X }]);
      expect(w.result.changed.map((entry) => entry.output)).toEqual([OUT]);
    }
  });

  it.fails("CANDIDATE-U-DERIVE-017: the written marker has the specified content and round-trips", async () => {
    const w = await write(baseFiles(), [E1]);
    const text = w.repo.files[OUT] ?? "";
    const head = text.split("\n").slice(0, 5);
    const line = head.find((l) => l.includes("ut-tdd:derived")) ?? "";
    expect(line).toBe(MARKER);
    for (const part of [
      "ut-tdd:derived v1",
      "id=ac-coverage",
      "generator=ac-coverage@1",
      `source_digest=sha256:${DIGEST}`,
      "編集禁止",
    ])
      expect(line).toContain(part);
    expect(line).not.toContain(SRC);
    const parsed = JSON.stringify(w.a.parseDerivedMarker(head.join("\n")));
    for (const part of ["complete", "ac-coverage", "ac-coverage@1", DIGEST])
      expect(parsed).toContain(part);
    expect(JSON.stringify(w.a.parseDerivedMarker("# plain\n"))).toContain("none");
    // FR-084 の現行の除外規則 (先頭 5 行以内で `編集禁止` と生成元 marker を持つ)
    expect(head.some((l) => l.includes("編集禁止") && l.includes("ut-tdd:derived"))).toBe(true);
  });

  it.fails("CANDIDATE-U-DERIVE-018: unregistered derived files are found, quoted markers are not", async () => {
    const found = await check(withOut(X), [E1], {
      scan: [{ path: "docs/x.md", head: `${X.split("\n").slice(0, 3).join("\n")}\n` }],
    });
    expect(found.result.findings).toEqual([{ rule: "derived-unregistered", subject: "docs/x.md" }]);
    expect(found.result.ok).toBe(false);
    const quoted = await check(withOut(X), [E1], {
      scan: [
        { path: "docs/y.md", head: "# 設計\n\n本文\n\n次の節\n" },
        { path: OUT, head: X.split("\n").slice(0, 5).join("\n") },
      ],
    });
    expect(quoted.result.findings).toEqual([]);
    expect(quoted.result.ok).toBe(true);
  });

  it.fails("CANDIDATE-U-DERIVE-019: output is independent of input order, line endings and locale", async () => {
    const a = await api();
    const plan = (files: Record<string, string>, registry: Entry[]) =>
      a.planRegenerate(makeInput(fakeRepo(files), registry));
    const once = plan(baseFiles(), [E1]);
    expect(once.entries[0]?.expected).toBe(X);
    expect(plan(baseFiles(), [E1])).toEqual(once);
    const crlf = plan({ [SRC]: SRC_TEXT.replace(/\n/g, "\r\n") }, [E1]);
    expect(crlf.entries[0]?.expected).toBe(X);
    const two: Entry = {
      ...E1,
      id: "b",
      output: "docs/trace/B.md",
      sources: [SRC, "docs/other.md"],
    };
    const files = { ...baseFiles(), "docs/other.md": "AC-5 FR-5\n" };
    const forward = plan(files, [E1, two]);
    const reversed = plan(files, [{ ...two, sources: [...two.sources].reverse() }, E1]);
    const byId = (p: Plan) => Object.fromEntries(p.entries.map((e) => [e.id, e.expected]));
    expect(byId(reversed)).toEqual(byId(forward));
    expect(byId(forward).b).toBe(
      expectedOutput(two, { [SRC]: SRC_TEXT, "docs/other.md": "AC-5 FR-5\n" }),
    );
    const paths = ["docs/B.md", "docs/a.md", "docs/é.md"];
    const entries: Entry[] = [...paths]
      .reverse()
      .map((p, i) => ({ ...E1, id: `p${i}`, output: p, sources: [SRC] }));
    const c = await check(baseFiles(), entries);
    expect(c.result.findings.map((f) => f.subject)).toEqual(paths);
    const w = await write(baseFiles(), entries);
    expect(w.result.changed.map((e) => e.output)).toEqual(paths);
  });

  it.fails("CANDIDATE-U-DERIVE-020: a nondeterministic generator is rejected and nothing is written", async () => {
    let calls = 0;
    const unstable = () => `body ${calls++}\n`;
    const w = await write(withE0(X), [E0, E1], { generators: { "ac-coverage@1": unstable } });
    expect(w.result.findings).toContainEqual({
      rule: "derived-nondeterministic",
      subject: "ac-coverage",
    });
    expect(w.plan.writable).toBe(false);
    expect(w.repo.writes).toEqual([]);
  });

  it.fails("CANDIDATE-U-DERIVE-021: write touches only the differing outputs, check touches nothing", async () => {
    const e2: Entry = { ...E1, id: "e2", output: "docs/trace/E2.md" };
    const files = {
      ...baseFiles(),
      [OUT]: X.replace("FR-1 |", "FR-8 |"),
      "docs/trace/E2.md": expectedOutput(e2, { [SRC]: SRC_TEXT }),
    };
    const w = await write(files, [E1, e2]);
    expect(w.repo.writes.map((x) => x.path)).toEqual([OUT]);
    expect(w.repo.files[SRC]).toBe(SRC_TEXT);
    const c = await check(files, [E1, e2]);
    expect(c.repo.writes).toEqual([]);
    expect(c.repo.files).toEqual(files);
  });

  it.fails("CANDIDATE-U-DERIVE-022: exit codes and the JSON result", async () => {
    const cli = await cliApi();
    const run = (files: Record<string, string>, registry: Entry[], argv: string[]) => {
      const repo = fakeRepo(files);
      return cli.runRegenerateCli(argv, { input: makeInput(repo, registry), io: repo.io });
    };
    expect(run(withOut(X), [E1], []).exitCode).toBe(0);
    expect(run(withOut(X.replace("FR-1 |", "FR-8 |")), [E1], ["--check"]).exitCode).toBe(1);
    expect(run(withOut(X), [{ ...E1, generator: "missing@1" }], ["--check"]).exitCode).toBe(1);
    expect(run(withOut(X), [E1], ["--bogus"]).exitCode).toBe(2);
    expect(run(withOut(X), [E1], ["--only", "no-such-id"]).exitCode).toBe(2);
    const json = run(withOut(X), [E1], ["--check", "--json"]);
    expect(json.exitCode).toBe(0);
    const parsed = JSON.parse(json.stdout) as Result;
    expect(parsed.schema_version).toBe("regenerate-result.v1");
    expect(parsed.mode).toBe("check");
    expect(parsed.changed).toEqual([]);
    expect(parsed.unchanged).toEqual([OUT]);
    expect(parsed.findings).toEqual([]);
    expect(parsed.ok).toBe(true);
    const stale = JSON.parse(
      run(withOut(X.replace("FR-1 |", "FR-8 |")), [E1], ["--json"]).stdout,
    ) as Result;
    expect(stale.mode).toBe("write");
    expect(stale.changed).toEqual([
      { id: "ac-coverage", output: OUT, overwrittenManualEdit: true },
    ]);
  });

  it.fails("CANDIDATE-U-DERIVE-023 (a)(b): the D verification and isDerivedFile truth table", async () => {
    const w = await write(baseFiles(), [E1]);
    const again = w.a.planRegenerate(makeInput(w.repo, [E1]));
    expect(again.entries.every((e) => e.status === "unchanged")).toBe(true);
    expect(again.findings).toEqual([]);
    const registry = [E1];
    const markerHead = X.split("\n").slice(0, 5).join("\n");
    expect(w.a.isDerivedFile(OUT, registry, "# no marker\n")).toBe(true);
    expect(w.a.isDerivedFile("docs/other.md", registry, markerHead)).toBe(true);
    expect(w.a.isDerivedFile("docs/plain.md", registry, "# plain\n\ntext\n")).toBe(false);
    expect(w.a.isDerivedFile("docs/late.md", registry, `a\nb\nc\nd\ne\nf\ng\n${MARKER}\n`)).toBe(
      false,
    );
  });

  it.fails("CANDIDATE-U-DERIVE-024: output always ends with exactly one newline", async () => {
    for (const body of ["no newline", "two blank\n\n\n", "one\n"]) {
      const c = await check(baseFiles(), [E1], { generators: { "ac-coverage@1": () => body } });
      const expected = c.plan.entries[0]?.expected ?? "";
      expect(expected).toMatch(/[^\n]\n$/);
      expect(expected).toBe(
        `${markerOf(E1, expectedDigest("ac-coverage@1", { [SRC]: SRC_TEXT }))}\n\n${body.replace(/\n+$/, "")}\n`,
      );
      // FR-084 のクラス A (末尾の改行を 1 つにする) が何も変えない
      expect(expected.replace(/\n*$/, "\n")).toBe(expected);
    }
  });

  it.fails("CANDIDATE-U-DERIVE-026: --only narrows evaluation but not registry validation", async () => {
    const e2: Entry = { ...E1, id: "e2", output: "docs/trace/E2.md" };
    const files = {
      ...baseFiles(),
      [OUT]: X,
      "docs/trace/E2.md": `${expectedOutput(e2, { [SRC]: SRC_TEXT }).split("\n\n")[0]}\n\n| stale |\n`,
    };
    const one = await check(files, [E1, e2], { only: "ac-coverage" });
    expect(one.result.findings).toEqual([]);
    expect(one.result.ok).toBe(true);
    const two = await check(files, [E1, e2], { only: "e2" });
    expect(two.result.findings).toEqual([{ rule: "derived-stale", subject: "docs/trace/E2.md" }]);
    const dup: Entry = { ...E1, id: "e3" };
    const bad = await write(files, [E1, e2, dup], { only: "ac-coverage" });
    expect(rules(bad.result.findings)).toContain("derived-duplicate-output");
    expect(bad.plan.writable).toBe(false);
    expect(bad.repo.writes).toEqual([]);
    const staleBoth = { ...files, [OUT]: X.replace("FR-1 |", "FR-8 |") };
    const scoped = await write(staleBoth, [E1, e2], { only: "e2" });
    expect(scoped.repo.writes.map((x) => x.path)).toEqual(["docs/trace/E2.md"]);
  });

  describe("CANDIDATE-U-DERIVE-027 (AC-096 a): CI failure propagation", () => {
    const wf = (options: Parameters<typeof workflowYaml>[0] = {}) => [
      { name: "harness-check.yml", text: workflowYaml(options) },
    ];
    const run = async (options: Parameters<typeof workflowYaml>[0] = {}) => {
      const a = await api();
      const calls: { script: string; env: Record<string, string> }[] = [];
      const found = a.analyzeRegenerateCiWiring(wf(options), (script, env) => {
        calls.push({ script, env });
        return bashRunScript(script, env);
      });
      return { rules: found.map((f) => f.rule).sort(), calls };
    };
    const failingEnv = { CLASSIFY_RESULT: "success", REGEN_RESULT: "failure" };

    it.fails("(i)(viii)(xv) correct wirings have no violation and the aggregate fails on a failed check", async () => {
      for (const options of [
        {},
        { jobExtra: "if: ${{ always() }}" },
        { envPlacement: "job" as const },
      ]) {
        const r = await run(options);
        expect(r.rules).toEqual([]);
        expect(r.calls).toHaveLength(1);
        expect(r.calls[0]?.env).toEqual(failingEnv);
      }
    });

    it.fails("(ii)(iii) missing and write-mode steps", async () => {
      expect((await run({ step: "echo noop" })).rules).toEqual(["derived-ci-missing"]);
      expect((await run({ step: "ut-tdd regenerate" })).rules).toEqual([
        "derived-ci-missing",
        "derived-ci-write-mode",
      ]);
    });

    it.fails("(iv)(v)(vi)(vii) continue-on-error, skippable and not-required", async () => {
      expect((await run({ stepExtra: "continue-on-error: true" })).rules).toEqual([
        "derived-ci-continue-on-error",
      ]);
      expect((await run({ jobExtra: "continue-on-error: true" })).rules).toEqual([
        "derived-ci-continue-on-error",
      ]);
      expect((await run({ stepExtra: "if: github.event_name == 'push'" })).rules).toEqual([
        "derived-ci-skippable",
      ]);
      expect((await run({ needs: ["classify"] })).rules).toEqual(["derived-ci-not-required"]);
    });

    it.fails("(ix)(x) swallowed exit status", async () => {
      expect((await run({ step: "ut-tdd regenerate --check || true" })).rules).toEqual([
        "derived-ci-swallowed",
      ]);
      expect((await run({ step: "ut-tdd regenerate --check; true" })).rules).toEqual([
        "derived-ci-swallowed",
      ]);
    });

    it.fails("(xi)(xii)(xiii)(xiv) aggregate that ignores, does not use, or cannot interpret the result", async () => {
      const ignores = await run({
        aggregateEnv: ["CLASSIFY_RESULT: ${{ needs.classify.result }}"],
        aggregateRun: 'test "$CLASSIFY_RESULT" = "success"',
      });
      expect(ignores.rules).toEqual(["derived-ci-aggregate-ignores"]);
      expect(ignores.calls).toHaveLength(0);
      const unused = await run({ aggregateRun: 'echo "$CLASSIFY_RESULT $REGEN_RESULT"' });
      expect(unused.rules).toEqual(["derived-ci-aggregate-passes-on-failure"]);
      const literal = await run({
        aggregateEnv: ["CLASSIFY_RESULT: success", "REGEN_RESULT: ${{ needs.regen-check.result }}"],
        aggregateRun: 'test "$CLASSIFY_RESULT" = "success" && echo "$REGEN_RESULT"',
      });
      expect(literal.rules).toEqual(["derived-ci-aggregate-passes-on-failure"]);
      expect(literal.calls[0]?.env).toEqual(failingEnv);
      const unsupported = await run({
        aggregateEnv: [
          "CLASSIFY_RESULT: ${{ needs.classify.result }}",
          "REGEN_RESULT: ${{ needs.regen-check.result }}",
          "X: ${{ github.sha }}",
        ],
      });
      expect(unsupported.rules).toEqual(["derived-ci-unsupported-expression"]);
      expect(unsupported.calls).toHaveLength(0);
    });

    it.fails("(xvi)(xvii) partial and split checks", async () => {
      expect((await run({ step: "ut-tdd regenerate --check --only ac-coverage" })).rules).toEqual([
        "derived-ci-partial",
      ]);
      const split = await run({
        needs: ["classify", "regen-check-a", "regen-check-b"],
        aggregateEnv: [
          "CLASSIFY_RESULT: ${{ needs.classify.result }}",
          "A_RESULT: ${{ needs.regen-check-a.result }}",
          "B_RESULT: ${{ needs.regen-check-b.result }}",
        ],
        aggregateRun: 'test "$A_RESULT" = success || test "$B_RESULT" = success',
        extraJobs: `  regen-check-a:
    runs-on: ubuntu-latest
    steps:
      - run: ut-tdd regenerate --check
  regen-check-b:
    runs-on: ubuntu-latest
    steps:
      - run: ut-tdd regenerate --check
`,
      });
      expect(split.rules).toEqual(["derived-ci-multiple-check"]);
    });
  });

  it.fails("CANDIDATE-U-DERIVE-028: output does not depend on environment, cwd or time", async () => {
    const a = await api();
    const plans: Plan[] = [];
    for (const [tz, lang, user, home, cwd, time] of [
      ["UTC", "C", "alice", "/home/a", "/tmp/a", "2020-01-01T00:00:00Z"],
      ["Asia/Tokyo", "ja_JP.UTF-8", "bob", "C:\\Users\\b", "/work/b", "2031-06-30T12:34:56Z"],
      ["America/New_York", "en_US.UTF-8", "carol", "/root", "/", "2044-12-31T23:59:59Z"],
    ] as const) {
      vi.stubEnv("TZ", tz);
      vi.stubEnv("LANG", lang);
      vi.stubEnv("USER", user);
      vi.stubEnv("HOME", home);
      const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(cwd);
      vi.useFakeTimers();
      vi.setSystemTime(new Date(time));
      try {
        plans.push(
          a.planRegenerate(makeInput(fakeRepo(withOut(X.replace("FR-1 |", "FR-8 |"))), [E1])),
        );
      } finally {
        vi.useRealTimers();
        cwdSpy.mockRestore();
        vi.unstubAllEnvs();
      }
    }
    for (const p of plans) {
      expect(p.entries[0]?.expected).toBe(X);
      expect(p.findings).toEqual(plans[0]?.findings);
      expect(p.findings).toEqual([{ rule: "derived-stale", subject: OUT }]);
    }
    const source = readSnapshotSource(CORE_PATH);
    expect(source, `${CORE_PATH} must exist`).not.toBeNull();
    const file = ts.createSourceFile(CORE_PATH, source ?? "", ts.ScriptTarget.Latest, true);
    const refs: string[] = [];
    const walk = (node: ts.Node) => {
      if (
        ts.isImportDeclaration(node) &&
        /^(node:)?(os|crypto)$/.test((node.moduleSpecifier as ts.StringLiteral).text)
      ) {
        const text = (node.moduleSpecifier as ts.StringLiteral).text;
        if (/os$/.test(text) || node.getText().includes("randomUUID")) refs.push(text);
      }
      if (ts.isPropertyAccessExpression(node)) {
        const name = node.getText();
        if (/^(process\.(env|cwd)|Math\.random|crypto\.randomUUID)$/.test(name)) refs.push(name);
      }
      if (ts.isIdentifier(node) && node.text === "Date") refs.push("Date");
      ts.forEachChild(node, walk);
    };
    walk(file);
    expect(refs).toEqual([]);
  });

  it.fails("CANDIDATE-U-DERIVE-029: source_digest is verified against independent literals", async () => {
    const digestOf = async (files: Record<string, string>, entry: Entry) => {
      const c = await check(files, [entry]);
      const match = /source_digest=sha256:([0-9a-f]{64})/.exec(c.plan.entries[0]?.expected ?? "");
      return match?.[1] ?? "";
    };
    expect(await digestOf(baseFiles(), E1)).toBe(DIGEST);
    expect(await digestOf(baseFiles(), { ...E1, generator: "ac-coverage@2" })).toBe(DIGEST_GEN2);
    expect(
      await digestOf(
        { "docs/acceptance2.md": SRC_TEXT },
        { ...E1, sources: ["docs/acceptance2.md"] },
      ),
    ).toBe(DIGEST_PATH2);
    const files = { ...baseFiles(), "docs/b.md": "AC-4 FR-4\n" };
    const forward = await digestOf(files, { ...E1, sources: [SRC, "docs/b.md"] });
    expect(forward).toBe(
      expectedDigest("ac-coverage@1", { [SRC]: SRC_TEXT, "docs/b.md": "AC-4 FR-4\n" }),
    );
    expect(forward).not.toBe(DIGEST);
    expect(await digestOf(files, { ...E1, sources: ["docs/b.md", SRC] })).toBe(forward);
  });
});
