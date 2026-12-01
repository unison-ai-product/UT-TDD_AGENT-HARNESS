/**
 * issue #2115 (親 #2072、UTV4-FR-064 / UTV4-AC-077) Red tests。
 * 契約: docs/design/harness/L6-function-design/ci-unit-selection.md
 * test-design: docs/test-design/harness/L7-ci-unit-selection-test-design.md の
 * `CANDIDATE-U-CISPLIT-013`〜`023` (正式 ID への昇格は本 PR で `U-CISPLIT-013`〜`023` とする)。
 *
 * 実装の module (`src/github/ci-unit-selection.ts`: `deriveUnitSelection`、`admitUnitRun`、
 * `buildEquivalenceRecord`) と、軽量単位の失敗で重い単位を止める workflow の構造は未実装なので、
 * oracle の本体は `it.fails` (期待 Red)。Green の PR で `it.fails` を `it` に戻す。
 *
 * Red の理由を「未実装」に固定する仕組み:
 * - 各 oracle の判定は `checkNNN(impl)` に切り出し、通常の test で、参照実装 (fixture) は合格し、
 *   L7 が挙げる変異の実装は不合格になることを先に確かめる (判定が空振りしない)。
 * - `it.fails` は、実装が無い間は「関数が存在すること」の assertion で落ちる。module のソースが在るのに
 *   読めないときは例外を伝える (`moduleLoadState` を使う通常 test が、不在以外の理由で成功することを防ぐ)。
 * - workflow の構造は、実 `.github/workflows/harness-check.yml` を parse した結果で比べ、
 *   両方の方式 (needs で待たせる / gate job で cancel) の正しい例は違反 0、変異は違反 1 以上になることを示す。
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type ChangeLaneClassificationResult,
  type GitDiffNamesPort,
  runChangeLaneClassification,
} from "../src/github/change-lane.ts";
import { runAggregateGate } from "./support/ci-job-split-aggregate.ts";
import { workflow } from "./support/ci-job-split-fixture.ts";
import {
  ALL_ATS,
  ALL_TESTS,
  admitRef,
  allUnitsSelection,
  type DeriveInput,
  DOC_PREFIXES,
  docExpected,
  evidenceValid,
  expectFor,
  failFastMutations,
  failFastViolations,
  fullExpected,
  HEAD_TREE,
  HEAVY,
  type Impl,
  installGateMethod,
  installNeedsMethod,
  installShadowStep,
  invalidEvidences,
  makeEvidence,
  makeGraph,
  makeRun,
  mutants,
  type Purpose,
  partialSelection,
  type RuleInputs,
  recordRef,
  reference,
  SHA,
  shadowViolations,
  UNITS,
  type Unit,
  withResult,
} from "./support/ci-unit-selection-fixture.ts";
import { loadIfPresent, moduleLoadState } from "./support/human-free-acceptance-fixtures.ts";
import { workspaceRead } from "./support/workspace-roots.ts";

const MODULE_PATH = "src/github/ci-unit-selection.ts";
const MODULE_SPEC = ["..", "src", "github", "ci-unit-selection.ts"].join("/");
const loadModule = () => import(/* @vite-ignore */ MODULE_SPEC);

async function loadImpl(): Promise<Impl> {
  const mod = await loadIfPresent<Impl>(MODULE_PATH, loadModule);
  expect(mod.deriveUnitSelection).toBeTypeOf("function");
  expect(mod.admitUnitRun).toBeTypeOf("function");
  expect(mod.buildEquivalenceRecord).toBeTypeOf("function");
  return mod as Impl;
}

const ALL = [...UNITS];
const derive = (impl: Impl, patch: Partial<DeriveInput>) =>
  impl.deriveUnitSelection({
    changedFiles: [],
    head_tree: HEAD_TREE,
    graph: makeGraph(),
    purpose: "pr",
    equivalence: null,
    enabled: false,
    ...patch,
  });

// ---- 013: fail-fast (構造) ----
function check013(wf: typeof workflow): void {
  expect(failFastViolations(wf)).toEqual([]);
}

// ---- 014: 影響導出と根拠 ----
const CASES_014: { files: string[]; tests: string[]; ats: string[]; units: Unit[] }[] = [
  {
    files: ["src/shared/change-lane.ts"],
    tests: ["tests/change-lane.test.ts"],
    ats: ["AT-001"],
    units: ["harness-check-linux", "harness-check-windows"],
  },
  {
    files: ["src/runtime/node-generation.ts"],
    tests: ["tests/node-generation.test.ts"],
    ats: ["AT-002"],
    units: ["node-generation-linux", "node-generation-windows"],
  },
  {
    files: ["src/github/design-protection.ts"],
    tests: ["tests/pr-guard.test.ts"],
    ats: ["AT-003"],
    units: ["harness-check-pr-discipline"],
  },
  {
    files: ["src/shared/change-lane.ts", "src/github/design-protection.ts"],
    tests: ["tests/change-lane.test.ts", "tests/pr-guard.test.ts"],
    ats: ["AT-001", "AT-003"],
    units: ["harness-check-pr-discipline", "harness-check-linux", "harness-check-windows"],
  },
];
function check014(impl: Impl): void {
  for (const c of CASES_014) {
    const out = derive(impl, { changedFiles: c.files });
    expect(out.graph_status).toBe("ok");
    expect([...out.impacted_tests].sort()).toEqual(c.tests);
    expect([...out.impacted_ats].sort()).toEqual(c.ats);
    expect(out.proposed_units).toEqual(c.units);
    // テスト全体・AT 全体を重複なく分ける
    const notT = out.not_impacted.filter((n) => n.kind === "test").map((n) => n.id);
    const notA = out.not_impacted.filter((n) => n.kind === "at").map((n) => n.id);
    expect([...out.impacted_tests, ...notT].sort()).toEqual([...ALL_TESTS].sort());
    expect([...out.impacted_ats, ...notA].sort()).toEqual([...ALL_ATS].sort());
    // 単位も重複なく分け、根拠が空でない
    expect([...out.proposed_units, ...out.excluded.map((e) => e.unit)].sort()).toEqual(
      [...ALL].sort(),
    );
    for (const item of out.not_impacted) expect(item.basis.trim()).not.toBe("");
    for (const item of out.excluded) expect(item.basis.trim()).not.toBe("");
    for (const r of out.reasons) {
      expect(c.units).toContain(r.unit);
      expect(r.because.length).toBeGreaterThan(0);
      for (const b of r.because) expect(c.files).toContain(b);
    }
    // 決定的: 入力の順序が違っても同じ出力
    expect(derive(impl, { changedFiles: [...c.files].reverse() })).toEqual(out);
    expect(derive(impl, { changedFiles: c.files })).toEqual(out);
  }
  // 別 HEAD で作った保存グラフの拒否
  const stale = derive(impl, {
    changedFiles: ["src/shared/change-lane.ts"],
    graph: makeGraph({ built_from: "tree-other" }),
  });
  expect(stale.graph_status).toBe("tree_mismatch");
  expect(stale.proposed_units).toEqual(ALL);
  expect([...stale.impacted_tests].sort()).toEqual([...ALL_TESTS].sort());
  expect([...stale.impacted_ats].sort()).toEqual([...ALL_ATS].sort());
}

// ---- 015: 宣言されていない依存 ----
const FAIL_CLOSE_FILES = [
  "src/unknown/new-file.ts",
  "src/broken/unparsable.ts",
  ".github/workflows/harness-check.yml",
  "src/github/ci-unit-selection.ts",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "biome.json",
  "vitest.config.ts",
  "scripts/run-vitest-snapshot.ts",
  "tests/fixtures/ci/harness-check-contract.json",
];
function check015(impl: Impl): void {
  for (const file of FAIL_CLOSE_FILES) {
    expect(derive(impl, { changedFiles: [file] }).proposed_units, file).toEqual(ALL);
    // 宣言された path と一緒でも縮まない
    expect(
      derive(impl, { changedFiles: ["src/shared/change-lane.ts", file] }).proposed_units,
      file,
    ).toEqual(ALL);
  }
  expect(derive(impl, { changedFiles: [] }).proposed_units).toEqual(ALL);
  // 単調性: 変更ファイルを足しても縮まない (部分集合を全部数える)
  const pool = [
    "src/shared/change-lane.ts",
    "src/runtime/node-generation.ts",
    "src/github/design-protection.ts",
    "docs/archive/x.md",
    "src/unknown/new-file.ts",
  ];
  for (let mask = 1; mask < 1 << pool.length; mask++) {
    const subset = pool.filter((_, i) => mask & (1 << i));
    const base = derive(impl, { changedFiles: subset }).proposed_units;
    for (const extra of pool.filter((p) => !subset.includes(p))) {
      const grown = derive(impl, { changedFiles: [...subset, extra] }).proposed_units;
      for (const unit of base) expect(grown, `${subset} + ${extra}`).toContain(unit);
    }
  }
}

// ---- 016: 一致を示さずに省く ----
function partialRun(equivalence: ReturnType<typeof makeEvidence> | null) {
  const proposed: Unit[] = ["harness-check-linux"];
  const results = makeRun().results.map((r) =>
    proposed.includes(r.unit as Unit) ? r : { ...r, result: "skipped" },
  );
  return makeRun({ selection: partialSelection(proposed), equivalence, results });
}
function check016(impl: Impl): void {
  const expectInput = expectFor();
  expect(impl.admitUnitRun(partialRun(makeEvidence()), expectInput)).toEqual({ ok: true });
  for (const [name, evidence] of Object.entries(invalidEvidences())) {
    const out = impl.admitUnitRun(partialRun(evidence), expectInput);
    expect(out, name).toMatchObject({ ok: false, reason: "omitted_without_equivalence" });
  }
  // flaky の除外を渡す欄は存在しない: 見逃しの記録を除外する欄を足しても、無効のまま
  const missing = invalidEvidences().miss as ReturnType<typeof makeEvidence>;
  for (const extra of [
    { excluded_runs: [9] },
    { flaky_run_ids: [9] },
    { ignore_flaky: true },
    { exclude: [9] },
  ]) {
    const out = impl.admitUnitRun(partialRun({ ...missing, ...extra }), expectInput);
    expect(out, JSON.stringify(extra)).toMatchObject({
      ok: false,
      reason: "omitted_without_equivalence",
    });
  }
  // 全 6 単位を回した run は、証跡が無くても通る
  expect(impl.admitUnitRun(makeRun(), expectInput)).toEqual({ ok: true });
}

// ---- 017: stable への昇格 ----
const PROMOTIONS: Purpose[] = ["stable-promotion", "main-push", "release"];
function check017(impl: Impl): void {
  const pr = derive(impl, {
    changedFiles: ["src/shared/change-lane.ts"],
    equivalence: makeEvidence(),
    enabled: true,
  });
  expect(pr.applied_units).toEqual(["harness-check-linux", "harness-check-windows"]);
  for (const purpose of PROMOTIONS) {
    const out = derive(impl, {
      changedFiles: ["src/shared/change-lane.ts"],
      purpose,
      equivalence: makeEvidence(),
      enabled: true,
    });
    expect(out.proposed_units, purpose).toEqual(ALL);
    expect(out.applied_units, purpose).toEqual(ALL);
    expect([...out.impacted_ats].sort(), purpose).toEqual([...ALL_ATS].sort());
    const run = makeRun({ event: purpose === "main-push" ? "push" : "workflow_dispatch", purpose });
    expect(impl.admitUnitRun(run, expectFor()), purpose).toEqual({ ok: true });
    const lacking = { ...run, executed_ats: ALL_ATS.slice(1) };
    expect(impl.admitUnitRun(lacking, expectFor()), purpose).toEqual({
      ok: false,
      reason: "acceptance_not_run",
      affected: [ALL_ATS[0]],
    });
  }
  // pr の run では AT の全件は求めない
  expect(impl.admitUnitRun(makeRun({ executed_ats: [] }), expectFor())).toEqual({ ok: true });
}

// ---- 018: 一致が示された後の文書だけの変更 ----
function check018(impl: Impl): void {
  const docs = { changedFiles: ["docs/archive/note.md"], enabled: true };
  const on = derive(impl, { ...docs, equivalence: makeEvidence() });
  for (const unit of HEAVY) expect(on.applied_units).not.toContain(unit);
  expect(on.applied_units.length).toBeLessThan(ALL.length);
  expect(on.applied_units).toEqual(on.proposed_units);
  for (const unit of ALL.filter((u) => !on.applied_units.includes(u)))
    expect(on.excluded.map((e) => e.unit)).toContain(unit);
  expect(derive(impl, { ...docs, equivalence: null }).applied_units).toEqual(ALL);
  for (const file of [
    "docs/design/harness/L6-function-design/unused-export-lint.md",
    "docs/test-design/harness/L7-unused-export-lint-test-design.md",
  ])
    expect(
      derive(impl, { changedFiles: [file], enabled: true, equivalence: makeEvidence() })
        .applied_units,
      file,
    ).toEqual(ALL);
  expect(makeGraph().unread_doc_prefixes).toEqual(DOC_PREFIXES);
}

// ---- 019: main への merge 後・リリースの前 ----
function classifyWith(eventName: string, files: string[]): ChangeLaneClassificationResult {
  const git: GitDiffNamesPort = { diffNames: () => files };
  return runChangeLaneClassification({
    eventName,
    headSha: SHA,
    baseSha: "b".repeat(40),
    beforeSha: "c".repeat(40),
    git,
  });
}
function check019(impl: Impl): void {
  for (const event of ["push", "workflow_dispatch", "schedule"])
    expect(classifyWith(event, ["docs/archive/note.md"]).lane, event).toBe("full");
  expect(classifyWith("pull_request", ["docs/archive/note.md"]).lane).toBe("doc");
  const partial = partialRun(makeEvidence());
  for (const [event, purpose] of [
    ["push", "pr"],
    ["workflow_dispatch", "pr"],
    ["schedule", "pr"],
    ["pull_request", "main-push"],
    ["pull_request", "release"],
    ["pull_request", "stable-promotion"],
  ] as const)
    expect(
      impl.admitUnitRun({ ...partial, event, purpose }, expectFor()),
      `${event}/${purpose}`,
    ).toMatchObject({
      ok: false,
      reason: "partial_units_on_full_required",
    });
  expect(impl.admitUnitRun(makeRun({ event: "push", purpose: "main-push" }), expectFor())).toEqual({
    ok: true,
  });
}

// ---- 020: 別 HEAD・別 attempt の単位結果 ----
function check020(impl: Impl): void {
  const base = makeRun();
  const other = "d".repeat(40);
  const bad: Record<string, ReturnType<typeof makeRun>> = {
    "one unit has another HEAD": withResult(base, "harness-check-static", { head_sha: other }),
    "one unit has another attempt": withResult(base, "node-generation-linux", { run_attempt: 1 }),
    "one unit has another run": withResult(base, "harness-check-windows", { run_id: 99 }),
    "run attempt differs": { ...base, run_attempt: 1 },
    "run head differs": { ...base, head_sha: other },
    "all units are the old attempt": {
      ...base,
      results: base.results.map((r) => ({ ...r, run_attempt: 1 })),
    },
    "head is not 40 lower hex": withResult(base, "harness-check-linux", {
      head_sha: SHA.toUpperCase(),
    }),
    "short head": withResult(base, "harness-check-linux", { head_sha: "abc123" }),
  };
  for (const [name, run] of Object.entries(bad))
    expect(impl.admitUnitRun(run, expectFor()), name).toMatchObject({
      ok: false,
      reason: "unit_head_mismatch",
    });
  // 他の reason より先に判定する (部分実行・AT 不足・件数不足が同時でも)
  const compound = {
    ...partialRun(null),
    event: "push",
    purpose: "release" as const,
    executed_ats: [],
    executed: [],
    run_attempt: 1,
  };
  expect(impl.admitUnitRun(compound, expectFor())).toMatchObject({
    ok: false,
    reason: "unit_head_mismatch",
  });
  expect(impl.admitUnitRun(base, expectFor())).toEqual({ ok: true });
}

// ---- 021: テストの件数 ----
const LAST = (xs: string[]) => xs.slice(0, -1);
function check021(impl: Impl): void {
  const ok = (run: ReturnType<typeof makeRun>, expected = fullExpected()) =>
    impl.admitUnitRun(run, expectFor(expected));
  const shrunk = { ok: false, reason: "denominator_shrunk" };
  expect(ok(makeRun())).toEqual({ ok: true });
  expect(ok(makeRun({}, docExpected()), docExpected())).toEqual({ ok: true });
  const mutate = (fn: (e: ReturnType<typeof fullExpected>) => void) => {
    const executed = fullExpected();
    fn(executed);
    return makeRun({ executed });
  };
  const windows = (e: ReturnType<typeof fullExpected>) => {
    const found = e.find((x) => x.unit === "harness-check-windows");
    if (!found) throw new Error("fixture: windows entry");
    return found;
  };
  const linux = (e: ReturnType<typeof fullExpected>) => {
    const found = e.find((x) => x.unit === "harness-check-linux");
    if (!found) throw new Error("fixture: linux entry");
    return found;
  };
  // 合計は期待以上でも、Windows の組が 1 ファイル足りなければ不足
  const total = mutate((e) => {
    windows(e).files = LAST(windows(e).files.map((f) => f.path)).map((path) => ({
      path,
      cases: 3,
    }));
  });
  expect(ok(total)).toMatchObject(shrunk);
  const fewerCases = mutate((e) => {
    const f = linux(e).files[0];
    if (f) f.cases = 2;
  });
  expect(ok(fewerCases)).toMatchObject(shrunk);
  expect(ok(mutate((e) => e.splice(e.indexOf(linux(e)), 1)))).toMatchObject(shrunk);
  expect(
    ok(
      mutate((e) => {
        linux(e).files = [];
      }),
    ),
  ).toMatchObject(shrunk);
  const docMissing = makeRun(
    { executed: docExpected().filter((x) => x.unit !== "harness-check-static") },
    docExpected(),
  );
  expect(ok(docMissing, docExpected())).toMatchObject(shrunk);
  // 期待が空の組で何かが実行されていても拒否しない
  const extra = mutate((e) => {
    e.push({
      unit: "harness-check-pr-discipline",
      env: "linux",
      lane: "full",
      files: [{ path: "tests/x.test.ts", cases: 1 }],
    });
  });
  expect(ok(extra)).toEqual({ ok: true });
}
function selectionSource(): string {
  const root = workspaceRead({
    id: "ci-unit-selection-source",
    mode: "head_snapshot",
    reason: "the expected denominator must not be generated from the split workflow (L6 §6.1)",
  });
  const path = join(root, MODULE_PATH);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

// ---- 022: 影響ありの単位を回さない ----
function check022(impl: Impl): void {
  const proposed: Unit[] = ["harness-check-linux", "harness-check-windows"];
  const make = (patch: Partial<Record<Unit, "skipped" | "missing" | "success">>) => {
    const run = makeRun({ selection: partialSelection(proposed), equivalence: makeEvidence() });
    const results = run.results
      .filter((r) => patch[r.unit as Unit] !== "missing")
      .map((r) => ({
        ...r,
        result:
          patch[r.unit as Unit] ?? (proposed.includes(r.unit as Unit) ? "success" : "skipped"),
      }));
    return { ...run, results };
  };
  expect(impl.admitUnitRun(make({}), expectFor())).toEqual({ ok: true });
  for (const kind of ["skipped", "missing"] as const)
    expect(impl.admitUnitRun(make({ "harness-check-windows": kind }), expectFor())).toEqual({
      ok: false,
      reason: "affected_unit_not_run",
      affected: ["harness-check-windows"],
    });
  // 集約 job の step が受け入れの判定を呼び、失敗で job を落とす
  const aggregate = JSON.stringify(workflow.jobs["harness-check"]?.steps ?? []);
  expect(aggregate).toMatch(/ci-unit-selection|admitUnitRun|unit-admission/);
}

// ---- 023: shadow mode の不変条件 ----
const RULE: RuleInputs = {
  selection_source: "export function deriveUnitSelection() {}",
  mapping: { "tests/a.test.ts": ["harness-check-linux"] },
  workflow_jobs: { "harness-check-linux": { needs: ["classify"] } },
};
function check023(impl: Impl): void {
  const selection = allUnitsSelection();
  const build = (head: string, rule: RuleInputs) =>
    impl.buildEquivalenceRecord({
      head_sha: head,
      run_id: 100,
      run_attempt: 2,
      selection,
      results: UNITS.map((unit) => ({ unit, result: "success" })),
      denominators: [],
      rule_inputs: rule,
    });
  const record = build(SHA, RULE);
  expect(record).toMatchObject({ head_sha: SHA, run_id: 100, run_attempt: 2 });
  expect(record.rule_digest).toMatch(/^[0-9a-f]{64}$/);
  expect(record.proposed_units).toEqual(selection.proposed_units);
  expect(record.results).toHaveLength(6);
  expect(build("e".repeat(40), RULE).rule_digest).toBe(record.rule_digest);
  for (const [key, value] of [
    ["selection_source", "export function deriveUnitSelection() { return 1; }"],
    ["mapping", { "tests/a.test.ts": ["harness-check-windows"] }],
    ["workflow_jobs", { "harness-check-linux": { needs: [] } }],
  ] as const)
    expect(build(SHA, { ...RULE, [key]: value }).rule_digest, key).not.toBe(record.rule_digest);
  // 実 workflow は選択を shadow で呼び、enabled に true を渡さない
  expect(shadowViolations(workflow)).toEqual([]);
}

const checks: Record<string, (impl: Impl) => void> = {
  "014": check014,
  "015": check015,
  "016": check016,
  "017": check017,
  "018": check018,
  "019": check019,
  "020": check020,
  "021": check021,
  "022": check022,
  "023": check023,
};
const mutantMatrix: Record<string, Impl[]> = {
  "014": [
    { ...reference, deriveUnitSelection: mutants.derive.noAts },
    { ...reference, deriveUnitSelection: mutants.derive.staleGraph },
    { ...reference, deriveUnitSelection: mutants.derive.emptyBasis },
  ],
  "015": [{ ...reference, deriveUnitSelection: mutants.derive.unknownIsNoImpact }],
  "016": [
    {
      ...reference,
      admitUnitRun: (run, exp) =>
        run.selection.applied_units.length < 6 && !evidenceValid(run.equivalence)
          ? { ok: true }
          : admitRef(run, exp),
    },
  ],
  "017": [
    { ...reference, deriveUnitSelection: mutants.derive.promotionUsesProposal },
    { ...reference, admitUnitRun: (run, exp) => admitRef({ ...run, executed_ats: ALL_ATS }, exp) },
  ],
  "018": [{ ...reference, deriveUnitSelection: mutants.derive.docDesignUnread }],
  "019": [
    {
      ...reference,
      admitUnitRun: (run, exp) =>
        run.event !== "pull_request"
          ? admitRef({ ...run, event: "pull_request" }, exp)
          : admitRef(run, exp),
    },
  ],
  "020": [
    {
      ...reference,
      admitUnitRun: (run, exp) =>
        admitRef(
          { ...run, results: run.results.map((r) => ({ ...r, run_attempt: exp.run_attempt })) },
          exp,
        ),
    },
  ],
  "021": [
    {
      ...reference,
      admitUnitRun: (run, exp) => {
        const sum = (es: { files: unknown[] }[]) => es.reduce((n, e) => n + e.files.length, 0);
        return sum(run.executed) >= sum(exp.expected) ? { ok: true } : admitRef(run, exp);
      },
    },
  ],
  "022": [
    {
      ...reference,
      admitUnitRun: (run, exp) =>
        admitRef({ ...run, selection: { ...run.selection, proposed_units: [] } }, exp),
    },
  ],
  "023": [
    {
      ...reference,
      buildEquivalenceRecord: (input) => ({
        ...recordRef(input),
        rule_digest: recordRef({
          ...input,
          rule_inputs: { ...input.rule_inputs, workflow_jobs: input.head_sha },
        }).rule_digest,
      }),
    },
  ],
};
const workflowViolationFree = installShadowStep(
  workflow,
  "node src/cli.ts github ci-unit-selection --shadow",
);

describe("Issue #2115 Red: harness-check の単位の選択実行と全単位の受け入れ (FR-064 / AC-077)", () => {
  it("precondition: 参照実装は 014〜023 の判定に合格し、L7 の変異は不合格になる", () => {
    for (const [id, check] of Object.entries(checks)) {
      if (id === "019" || id === "022" || id === "023") continue;
      expect(() => check(reference), id).not.toThrow();
    }
    for (const [id, impls] of Object.entries(mutantMatrix)) {
      const check = checks[id];
      if (!check) throw new Error(`fixture: no check for ${id}`);
      for (const [index, impl] of impls.entries()) {
        if (id === "019" || id === "022" || id === "023") continue;
        expect(() => check(impl), `${id} mutant ${index}`).toThrow();
      }
    }
  });

  it("precondition: 019 / 022 / 023 の純関数の部分は参照実装に合格し、変異は不合格になる", () => {
    // 019 の classify と 022 / 023 の実 workflow の部分は、実装に依存するため参照実装の対象外。
    const partialOnly = (impl: Impl) => {
      const partial = partialRun(makeEvidence());
      for (const [event, purpose] of [
        ["push", "pr"],
        ["pull_request", "release"],
      ] as const)
        expect(impl.admitUnitRun({ ...partial, event, purpose }, expectFor())).toMatchObject({
          ok: false,
          reason: "partial_units_on_full_required",
        });
    };
    expect(() => partialOnly(reference)).not.toThrow();
    expect(() => partialOnly(mutantMatrix["019"]?.[0] as Impl)).toThrow();
    const proposed: Unit[] = ["harness-check-linux", "harness-check-windows"];
    const run = makeRun({ selection: partialSelection(proposed), equivalence: makeEvidence() });
    const notRun = {
      ...run,
      results: run.results.map((r) => ({
        ...r,
        result: r.unit === "harness-check-windows" ? "skipped" : r.result,
      })),
    };
    for (const impl of [reference, ...(mutantMatrix["022"] ?? [])]) {
      const out = impl.admitUnitRun(notRun, expectFor());
      expect(out.ok === false && out.reason === "affected_unit_not_run").toBe(impl === reference);
    }
    const build = (impl: Impl, head: string) =>
      impl.buildEquivalenceRecord({
        head_sha: head,
        run_id: 1,
        run_attempt: 1,
        selection: allUnitsSelection(),
        results: [],
        denominators: [],
        rule_inputs: RULE,
      });
    expect(build(reference, SHA).rule_digest).toBe(build(reference, "f".repeat(40)).rule_digest);
    const leaking = mutantMatrix["023"]?.[0] as Impl;
    expect(build(leaking, SHA).rule_digest).not.toBe(build(leaking, "f".repeat(40)).rule_digest);
  });

  it("precondition: 019 の分類は pull_request の文書だけの変更を doc にし、event の固定が無いと push も doc になる", () => {
    expect(classifyWith("pull_request", ["docs/archive/note.md"]).lane).toBe("doc");
    expect(classifyWith("pull_request", ["src/cli.ts"]).lane).toBe("full");
    expect(classifyWith("workflow_dispatch", ["docs/archive/note.md"]).lane).toBe("full");
  });

  it("precondition: fail-fast の構造の判定は、両方の方式の正しい例を通し、変異を落とす", () => {
    expect(failFastViolations(installNeedsMethod(workflow))).toEqual([]);
    expect(failFastViolations(installGateMethod(workflow))).toEqual([]);
    const mutations = failFastMutations();
    expect(Object.keys(mutations).length).toBeGreaterThanOrEqual(12);
    for (const [name, mutated] of Object.entries(mutations))
      expect(failFastViolations(mutated).length, name).toBeGreaterThan(0);
    // 現行の workflow は、Windows の strategy は契約どおりで、止める機構と summary の記述だけが無い
    expect(failFastViolations(workflow)).toEqual(["no_fail_fast_mechanism", "summary_missing"]);
  });

  it("precondition: 集約は、cancelled の単位があれば失敗する (契約 2 の前提)", () => {
    const success = Object.fromEntries(
      ["classify", ...UNITS].map((jobId) => [jobId, "success"]),
    ) as Record<string, string>;
    for (const lane of ["full", "doc"])
      for (const job of HEAVY) {
        const result = runAggregateGate(workflow, { ...success, [job]: "cancelled" }, lane);
        expect(result.error).toBeUndefined();
        expect(result.status, `${job} ${lane}`).not.toBe(0);
        expect(result.status).not.toBeNull();
      }
  });

  it("precondition: shadow の構造の判定は、enabled: true を書いた workflow を落とす", () => {
    expect(shadowViolations(workflow)).toEqual(["no_shadow_step"]);
    expect(shadowViolations(workflowViolationFree)).toEqual([]);
    for (const text of [
      "node src/cli.ts github ci-unit-selection --enabled",
      "node src/cli.ts github ci-unit-selection --enabled true",
      "node src/cli.ts github ci-unit-selection --shadow enabled=true",
    ])
      expect(shadowViolations(installShadowStep(workflow, text)), text).toContain("enabled_true");
  });

  it("precondition: 021 の期待は分割後の workflow から作らない (module のソースが在れば確かめる)", async () => {
    const source = selectionSource();
    expect(source).not.toMatch(/harness-check\.yml|\.github\/workflows/);
    // module が在るなら読み込める (不在以外の理由で `it.fails` が成功しないための確認)
    expect(["absent", "loaded"]).toContain(await moduleLoadState(MODULE_PATH, loadModule));
  });

  it("precondition: merge gate の判定コードに、本機能のための分岐が無い (022)", () => {
    const root = workspaceRead({
      id: "ci-unit-selection-merge-gate-scan",
      mode: "head_snapshot",
      reason: "the merge gate must not gain a branch for the unit selection (L6 §13)",
    });
    const dir = join(root, "src", "github");
    const gate = join(root, "src", "gate");
    const files = [dir, gate].flatMap((d) =>
      existsSync(d) ? readdirSync(d).map((name) => join(d, name)) : [],
    );
    const mergeGate = files.filter((f) =>
      /(merge|review-merge)[^/\\]*gate|gate[^/\\]*merge/.test(f),
    );
    for (const file of mergeGate)
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /admitUnitRun|deriveUnitSelection|ci-unit-selection/,
      );
  });

  it.fails("CANDIDATE-U-CISPLIT-013 (AC-077 外、FR-064 本文): 軽量単位の失敗で重い単位を止める構造", () => {
    check013(workflow);
  });

  for (const [id, title] of [
    ["014", "(a) 影響導出と根拠"],
    ["015", "(b) 宣言されていない依存"],
    ["016", "(c) 一致を示さずに省く"],
    ["017", "(d) stable への昇格"],
    ["018", "(e) 一致が示された後の文書だけの変更"],
    ["019", "(g) main への merge 後・リリースの前"],
    ["020", "(h) 別 HEAD・別 attempt の単位結果"],
    ["021", "(i) テストの件数"],
    ["022", "(j) 影響ありの単位を回さない"],
    ["023", "shadow mode の不変条件"],
  ] as const)
    it.fails(`CANDIDATE-U-CISPLIT-${id} ${title}`, async () => {
      const check = checks[id];
      if (!check) throw new Error(`fixture: no check for ${id}`);
      check(await loadImpl());
    });
});
