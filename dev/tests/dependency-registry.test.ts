import { describe, expect, it } from "vitest";
import {
  analyzeDependencyRegistry,
  collectDirectDependencies,
  computeNewDependencies,
  type DependencyRegistry,
  parseDependencyRegistry,
  type RegistryEntry,
} from "../../src/lint/dependency-registry.ts";

const entry = (over: Partial<RegistryEntry> = {}): RegistryEntry => ({
  name: "zod",
  version: "3.0.0",
  license: "MIT",
  purpose: "スキーマ検証",
  decision: "adopted",
  ...over,
});
const reg = (entries: RegistryEntry[]): DependencyRegistry => ({
  schema_version: "dependency-registry.v2",
  entries,
});
const regText = (entries: unknown[], schema = "dependency-registry.v2") =>
  JSON.stringify({ schema_version: schema, entries });
const rules = (r: { findings: { rule: string }[] }) => r.findings.map((x) => x.rule);
const run = (
  news: { name: string; spec: string }[],
  entries: RegistryEntry[],
  lock: Record<string, string | null> = { zod: "MIT" },
) =>
  analyzeDependencyRegistry({
    newDependencies: news,
    registry: reg(entries),
    lockfileLicenses: lock,
  });
const zod = [{ name: "zod", spec: "3.0.0" }];

describe("dependency registry (#871)", () => {
  it("CANDIDATE-U-DEPREG-001 collects dependencies and devDependencies only", () => {
    const text = JSON.stringify({
      dependencies: { yaml: "2.8.1", inner: "workspace:*", f: "file:../x", l: "link:../y" },
      devDependencies: { vitest: "4.0.0" },
      peerDependencies: { peer: "1.0.0" },
      optionalDependencies: { opt: "1.0.0" },
    });
    expect(collectDirectDependencies(text)).toEqual({ yaml: "2.8.1", vitest: "4.0.0" });
  });

  it("CANDIDATE-U-DEPREG-002 broken JSON is null, empty package.json is an empty map", () => {
    expect(collectDirectDependencies("{oops")).toBeNull();
    expect(collectDirectDependencies("[]")).toBeNull();
    expect(collectDirectDependencies("{}")).toEqual({});
  });

  it("CANDIDATE-U-DEPREG-003 only names absent from base are new, sorted, order independent", () => {
    expect(computeNewDependencies({}, { zod: "1.0.0" })).toEqual([{ name: "zod", spec: "1.0.0" }]);
    expect(computeNewDependencies({ yaml: "^2.0.0" }, { yaml: "^2.1.0" })).toEqual([]);
    expect(computeNewDependencies({ vitest: "1" }, { vitest: "1" })).toEqual([]);
    expect(computeNewDependencies({ old: "1.0.0" }, {})).toEqual([]);
    const a = computeNewDependencies(
      { x: "1", y: "1" },
      { y: "1", x: "1", c: "1", a: "1", b: "1" },
    );
    const b = computeNewDependencies(
      { y: "1", x: "1" },
      { b: "1", a: "1", c: "1", x: "1", y: "1" },
    );
    expect(a.map((d) => d.name)).toEqual(["a", "b", "c"]);
    expect(b).toEqual(a);
  });

  it("CANDIDATE-U-DEPREG-004 parse accepts valid registries and rejects malformed ones", () => {
    const ok = {
      name: "a",
      version: "1.2.3",
      license: "MIT",
      purpose: "p",
      decision: "adopted",
    };
    expect(parseDependencyRegistry(regText([ok]))?.entries).toHaveLength(1);
    expect(parseDependencyRegistry(regText([], "v1"))).toBeNull();
    expect(parseDependencyRegistry(regText([{ ...ok, purpose: "" }]))).toBeNull();
    expect(parseDependencyRegistry(regText([{ ...ok, decision: "maybe" }]))).toBeNull();
    for (const version of ["^1.2.3", "1.x", "latest", "~1.2.3", "*"])
      expect(parseDependencyRegistry(regText([{ ...ok, version }]))).toBeNull();
    expect(parseDependencyRegistry("{broken")).toBeNull();
    for (const license of [
      "MIT OR Apache-2.0",
      "(MIT OR ISC) AND Apache-2.0",
      "GPL-2.0-only WITH Classpath-exception-2.0",
      "MIT+",
      "GPL-2.0+ WITH Classpath-exception-2.0",
    ])
      expect(parseDependencyRegistry(regText([{ ...ok, license }]))).not.toBeNull();
    for (const license of ["MIT OR", "", "(MIT", "MIT AND AND ISC", "+", "MIT++", "MIT+Apache-2.0"])
      expect(parseDependencyRegistry(regText([{ ...ok, license }]))).toBeNull();
    const unsorted = parseDependencyRegistry(regText([{ ...ok, name: "b" }, ok]));
    expect(unsorted).not.toBeNull();
    expect(
      rules(
        analyzeDependencyRegistry({
          newDependencies: [],
          registry: unsorted as DependencyRegistry,
          lockfileLicenses: {},
        }),
      ),
    ).toEqual(["dependency-registry-unsorted"]);
  });

  it("CANDIDATE-U-DEPREG-005 unregistered / duplicate / unsorted / unused entries", () => {
    expect(run(zod, [entry()]).ok).toBe(true);
    const unreg = run(zod, []);
    expect(rules(unreg)).toEqual(["dependency-unregistered"]);
    expect(unreg.findings[0]?.message).toContain("PO にその場で確認");
    expect(unreg.findings[0]?.message).toContain('"name":"zod"');
    expect(rules(run(zod, [entry(), entry()]))).toEqual(["dependency-registry-duplicate"]);
    expect(run([], [entry({ name: "a" }), entry({ name: "b" }), entry({ name: "c" })]).ok).toBe(
      true,
    );
    expect(run([], []).ok).toBe(true);
    expect(rules(run([], [entry({ name: "b" }), entry({ name: "a" })]))).toEqual([
      "dependency-registry-unsorted",
    ]);
  });

  it("CANDIDATE-U-DEPREG-006 rejected entries block only when the dependency is new", () => {
    const rej = entry({ name: "left-pad", decision: "rejected", purpose: "標準で足りる" });
    expect(rules(run([{ name: "left-pad", spec: "3.0.0" }], [rej], { "left-pad": "MIT" }))).toEqual(
      ["dependency-rejected"],
    );
    expect(run([], [rej]).ok).toBe(true);
    expect(run(zod, [entry()]).ok).toBe(true);
  });

  it("CANDIDATE-U-DEPREG-007 only the exact registered version passes", () => {
    const e = entry({ name: "yaml", version: "2.8.1" });
    const lock = { yaml: "MIT" };
    expect(run([{ name: "yaml", spec: "2.8.1" }], [e], lock).ok).toBe(true);
    for (const spec of ["^2.8.1", "2.9.0", "latest"])
      expect(rules(run([{ name: "yaml", spec }], [e], lock))).toEqual([
        "dependency-registry-version-mismatch",
      ]);
  });

  it("CANDIDATE-U-DEPREG-008 license must match the lockfile as a whole expression", () => {
    const yaml = [{ name: "yaml", spec: "3.0.0" }];
    const y = (license: string) => entry({ name: "yaml", license });
    expect(run(yaml, [y("ISC")], { yaml: "ISC" }).ok).toBe(true);
    expect(rules(run(yaml, [y("ISC")], { yaml: "GPL-3.0-only" }))).toEqual([
      "dependency-license-mismatch",
    ]);
    expect(rules(run(yaml, [y("ISC")], { yaml: null }))).toEqual([
      "dependency-license-unverifiable",
    ]);
    expect(rules(run(yaml, [y("ISC")], {}))).toEqual(["dependency-license-unverifiable"]);
    const both = "MIT OR Apache-2.0";
    expect(run(yaml, [y(both)], { yaml: both }).ok).toBe(true);
    expect(rules(run(yaml, [y(both)], { yaml: "MIT" }))).toEqual(["dependency-license-mismatch"]);
    expect(run(yaml, [y(both)], { yaml: "MIT  OR  Apache-2.0" }).ok).toBe(true);
  });

  it("CANDIDATE-U-DEPREG-009 reinforcement-only purpose is denied for adopted entries", () => {
    const p = (purpose: string, decision: "adopted" | "rejected" = "adopted") =>
      run(zod, [entry({ purpose, decision })]);
    expect(rules(p("v4 の補強のため"))).toEqual(["dependency-reinforcement-only"]);
    expect(rules(p("REINFORCE the harness"))).toEqual(["dependency-reinforcement-only"]);
    expect(p("workflow の YAML 構文解析").ok).toBe(true);
    expect(rules(p("v4 の補強のため", "rejected"))).toEqual(["dependency-rejected"]);
  });

  it("CANDIDATE-U-DEPREG-010 an empty registry with no new dependency passes (no baseline)", () => {
    const r = run([], []);
    expect(r.ok).toBe(true);
    expect(r.findings).toEqual([]);
  });

  it("CANDIDATE-U-DEPREG-011 semantic findings are independent of input order", () => {
    const news = [
      { name: "c", spec: "1.0.0" },
      { name: "zod", spec: "9.9.9" },
    ];
    const es = [entry({ name: "a" }), entry({ name: "zod" })];
    const fwd = run(news, es);
    const rev = run([...news].reverse(), [...es].reverse());
    const sem = (r: ReturnType<typeof run>) =>
      r.findings.filter((x) => x.rule !== "dependency-registry-unsorted");
    expect(sem(rev)).toEqual(sem(fwd));
    expect(sem(fwd).map((x) => `${x.rule}:${x.name}`)).toEqual([
      "dependency-registry-version-mismatch:zod",
      "dependency-unregistered:c",
    ]);
    expect(rules(fwd)).not.toContain("dependency-registry-unsorted");
    expect(rules(rev)).toContain("dependency-registry-unsorted");
  });

  it("CANDIDATE-U-DEPREG-012 ok and summary track the finding count", () => {
    expect(run(zod, [entry()]).summary).toBe("new=1 registered=1 findings=0");
    const bad = run(
      [
        { name: "x", spec: "1.0.0" },
        { name: "y", spec: "1.0.0" },
        { name: "z", spec: "1.0.0" },
      ],
      [],
    );
    expect(bad.ok).toBe(false);
    expect(bad.summary).toBe("new=3 registered=0 findings=3");
  });
});
