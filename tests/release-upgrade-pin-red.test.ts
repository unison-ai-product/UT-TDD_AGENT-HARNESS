/**
 * issue #2169 Red (#2066 slice B、#2172 の分割 PR-B): CANDIDATE-U-CIUPG-001。
 * 契約: docs/design/harness/L6-function-design/release-harness-development.md §3.1・§5.2、
 * docs/test-design/harness/L7-release-harness-development-test-design.md §5・§6。
 * 期待値は literal で持ち、実装の定数から組み立てない。
 *
 * 契約が名指しする public entry は `verifyReleasePin(pin, assetDir) => PinVerdict`
 * (L6 §3.1、置き場は src/setup/release-harness-development.ts) だけである。本 Red はこの entry の外から
 * 観測できる範囲で 001 を登録する。
 * - 扱う: pin の完全性 (tag・commit SHA・5 asset の digest・anchor・独立の根拠)、(a) 正しい asset、
 *   (b) 1 byte 違いの digest 不一致、取得の失敗 (asset の欠落) と digest 不一致が別の結果であること、
 *   (f) 照合で asset を実行しないこと (test 側所有の実行記録で観測)。
 * - 扱わない (契約が entry を名指ししていない): (c) HTTP 5xx の再試行と digest 不一致の非再試行、
 *   (d) 汚染・空でない取得先の fail-close、(e) tag だけの取得の fail-close。取得は workflow の step の
 *   責務で、L6 は取得手順の interface を固定していない。取得 entry が L6 で固定された時点で足す。
 * PinVerdict の field は契約が固定していないため、結果は「throw したか、何を返したか」の同一性だけで比べる。
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "./support/hook-bounds.ts";
import { loadIfPresent } from "./support/human-free-acceptance-fixtures.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const ROOT = headSnapshotRoot();
const PIN_REL = "tests/fixtures/release-upgrade/canary10-pin.json";
const MODULE_PATH = "src/setup/release-harness-development.ts";
const MODULE_SPEC = ["..", "src", "setup", "release-harness-development.ts"].join("/");
const SHA256 = /^sha256:[0-9a-f]{64}$/;
const COMMIT_SHA = /^[0-9a-f]{40}$/;
const ASSET_SUFFIXES = [
  ".tar.gz",
  ".tar.gz.sha256",
  ".ut-tdd.mjs",
  ".consumer-runtime.json",
  ".consumer.sha256",
] as const;
const RECEIPT_ASSETS = [".consumer-runtime.json", ".consumer.sha256"];

type Evidence = { kind: string; sha256: string; reference: string };
type PinAsset = { name: string; sha256: string; evidence?: Evidence[] };
type Pin = {
  tag: string;
  tag_commit_sha: string;
  consumer_anchor: string;
  assets: PinAsset[];
};
type Verifier = (pin: Pin, assetDir: string) => unknown;
type Mod = { verifyReleasePin?: Verifier };

const tempDirs: string[] = [];
function tempDir(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `ciupg-${label}-`));
  tempDirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function digestOf(content: string): string {
  return `sha256:${createHash("sha256").update(content).digest("hex")}`;
}

/** 001: pin の根拠の違反を列挙する (API の値 + 種類の異なる独立の根拠 2 つ以上、receipt、値と参照先)。 */
function evidenceFindings(assets: PinAsset[]): string[] {
  const findings: string[] = [];
  if (assets.length !== 5) findings.push(`asset count ${assets.length}`);
  for (const asset of assets) {
    const all = asset.evidence ?? [];
    if (!all.some((e) => e.kind === "release-api")) {
      findings.push(`${asset.name}: no release-api evidence`);
    }
    const independent = all.filter((e) => e.kind !== "release-api");
    const kinds = new Set(independent.map((e) => e.kind));
    if (kinds.size < 2) findings.push(`${asset.name}: fewer than 2 distinct independent kinds`);
    const needsReceipt = RECEIPT_ASSETS.some((suffix) => asset.name.endsWith(suffix));
    if (needsReceipt && !kinds.has("receipt-attestation")) {
      findings.push(`${asset.name}: no receipt-attestation evidence`);
    }
    for (const e of all) {
      if (e.sha256 !== asset.sha256) findings.push(`${asset.name}: ${e.kind} value differs`);
      if (e.reference.trim() === "") findings.push(`${asset.name}: ${e.kind} has no reference`);
    }
  }
  return findings;
}

type Fixture = {
  pin: Pin;
  assetDir: string;
  /** test 側が所有する実行記録。assetDir と取得 directory の外にあり、asset が追記する。 */
  record: string;
  mjsName: string;
};

const MJS_NAME = "ut-tdd-v4.0.0-canary.10.ut-tdd.mjs";
const TAR_NAME = "ut-tdd-v4.0.0-canary.10.tar.gz";

/** 5 asset を assetDir に置く。`.ut-tdd.mjs` は、実行されると実行記録へ追記する内容を持つ。 */
function makeFixture(label: string, tamper?: { suffix: string }): Fixture {
  const assetDir = tempDir(`${label}-assets`);
  const record = join(tempDir(`${label}-record`), "executions.log");
  const bodies: Record<string, string> = {
    ".tar.gz": "tar-body",
    ".tar.gz.sha256": "tar-sha-body",
    ".ut-tdd.mjs": `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(record)}, "executed\\n");\n`,
    ".consumer-runtime.json": '{"receipt":true}',
    ".consumer.sha256": "anchor-body",
  };
  const assets: PinAsset[] = [];
  for (const suffix of ASSET_SUFFIXES) {
    const name = `ut-tdd-v4.0.0-canary.10${suffix}`;
    const body = bodies[suffix] as string;
    assets.push({ name, sha256: digestOf(body) });
    const onDisk = tamper?.suffix === suffix ? `${body}\n//x` : body;
    writeFileSync(join(assetDir, name), onDisk);
  }
  const anchor = (assets.find((a) => a.name.endsWith(".consumer.sha256")) as PinAsset).sha256;
  return {
    pin: {
      tag: "v4.0.0-canary.10",
      tag_commit_sha: "0".repeat(40),
      consumer_anchor: anchor,
      assets,
    },
    assetDir,
    record,
    mjsName: MJS_NAME,
  };
}

function executions(record: string): number {
  if (!existsSync(record)) return 0;
  return readFileSync(record, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "").length;
}

type Outcome = { threw: boolean; text: string };
async function outcomeOf(verify: Verifier, pin: Pin, assetDir: string): Promise<Outcome> {
  try {
    return { threw: false, text: JSON.stringify((await verify(pin, assetDir)) ?? null) };
  } catch (error) {
    return { threw: true, text: String(error instanceof Error ? error.message : error) };
  }
}

/** 観測条件: 照合の間に asset が 1 件も実行されない (実行記録は job が消せない、marker の有無は見ない)。 */
async function verifyObservingExecutions(
  verify: Verifier,
  fixture: Fixture,
): Promise<{ outcome: Outcome; executed: number }> {
  const outcome = await outcomeOf(verify, fixture.pin, fixture.assetDir);
  return { outcome, executed: executions(fixture.record) };
}

async function loadVerifier(): Promise<Verifier> {
  const mod = await loadIfPresent<Mod>(MODULE_PATH, () => import(/* @vite-ignore */ MODULE_SPEC));
  expect(mod.verifyReleasePin).toBeTypeOf("function");
  return mod.verifyReleasePin as Verifier;
}

/** (a)(b)(欠落) と実行記録の oracle。verifier を差し替えて陰性対照にも使う。 */
async function assertPinVerdicts(verify: Verifier): Promise<void> {
  const ok = makeFixture("a");
  const mismatch = makeFixture("b", { suffix: ".tar.gz" });
  const missing = makeFixture("missing");
  rmSync(join(missing.assetDir, TAR_NAME));
  const a = await verifyObservingExecutions(verify, ok);
  const b = await verifyObservingExecutions(verify, mismatch);
  const m = await verifyObservingExecutions(verify, missing);
  // (b) は (a) と区別され、取得の失敗 (欠落) とも別の結果である。
  expect(b.outcome).not.toEqual(a.outcome);
  expect(m.outcome).not.toEqual(a.outcome);
  expect(b.outcome).not.toEqual(m.outcome);
  // (f) 照合は取得物を実行しない。(a) の成功の後でも、(b) の不一致でも、記録は 0 件。
  expect(a.executed).toBe(0);
  expect(b.executed).toBe(0);
  expect(m.executed).toBe(0);
}

/** 参照実装: sha256 を照合するだけで、取得物を実行しない。 */
const goodVerifier: Verifier = (pin, assetDir) => {
  for (const asset of pin.assets) {
    const path = join(assetDir, asset.name);
    if (!existsSync(path)) return { kind: "fetch-failure", asset: asset.name };
    if (digestOf(readFileSync(path, "utf8")) !== asset.sha256) {
      return { kind: "digest-mismatch", asset: asset.name };
    }
  }
  return { kind: "ok" };
};

/** 陰性対照: 照合の前に取得物を実行して記録を作ってから、照合して不一致で終了する。 */
const executeThenVerifyVerifier: Verifier = (pin, assetDir) => {
  for (const asset of pin.assets) {
    if (asset.name.endsWith(".ut-tdd.mjs") && existsSync(join(assetDir, asset.name))) {
      spawnSync(process.execPath, [join(assetDir, asset.name)]);
    }
  }
  return goodVerifier(pin, assetDir);
};

/** 陰性対照: 取得物の digest を見ず、(a)(b) を同じ結果にする。 */
const noDigestCheckVerifier: Verifier = (pin, assetDir) => {
  for (const asset of pin.assets) {
    if (!existsSync(join(assetDir, asset.name))) return { kind: "fetch-failure" };
  }
  return { kind: "ok" };
};

/** 陰性対照: digest の不一致と取得の失敗を同じ結果にする。 */
const conflatingVerifier: Verifier = (pin, assetDir) => {
  const verdict = goodVerifier(pin, assetDir) as { kind: string };
  return verdict.kind === "ok" ? verdict : { kind: "failed" };
};

describe("issue #2169 precondition: the oracles themselves are sound (independent of the implementation)", () => {
  it("the reference verifier satisfies every verdict and execution-record observation", async () => {
    await assertPinVerdicts(goodVerifier);
  });

  it("an implementation that executes the asset before verifying is caught by the execution record", async () => {
    await expect(assertPinVerdicts(executeThenVerifyVerifier)).rejects.toThrow();
    const fixture = makeFixture("neg-exec");
    const observed = await verifyObservingExecutions(executeThenVerifyVerifier, fixture);
    expect(observed.executed).toBe(1);
  });

  it("an implementation that skips the digest check, or conflates mismatch with fetch failure, is caught", async () => {
    await expect(assertPinVerdicts(noDigestCheckVerifier)).rejects.toThrow();
    await expect(assertPinVerdicts(conflatingVerifier)).rejects.toThrow();
  });

  it("the fixture asset really records an execution when run, and the record is outside the asset directory", () => {
    const fixture = makeFixture("self");
    expect(fixture.record.startsWith(fixture.assetDir)).toBe(false);
    spawnSync(process.execPath, [join(fixture.assetDir, fixture.mjsName)]);
    expect(executions(fixture.record)).toBe(1);
  });

  it("each counterexample of 001 evidence is reported (duplicate kind, no API value, missing receipt, empty reference)", () => {
    const digest = `sha256:${"a".repeat(64)}`;
    const ev = (kind: string, reference = "ref"): Evidence => ({ kind, sha256: digest, reference });
    const make = (name: string, kinds: string[], api = true): PinAsset => ({
      name,
      sha256: digest,
      evidence: [...(api ? [ev("release-api")] : []), ...kinds.map((k) => ev(k))],
    });
    const base = ["issue-comment", "release-note"];
    const assets = (): PinAsset[] => [
      make("x.tar.gz", base),
      make("x.tar.gz.sha256", base),
      make("x.ut-tdd.mjs", base),
      make("x.consumer-runtime.json", [...base, "receipt-attestation"]),
      make("x.consumer.sha256", [...base, "receipt-attestation"]),
    ];
    expect(evidenceFindings(assets())).toEqual([]);
    const dup = assets();
    dup[0] = make("x.tar.gz", ["issue-comment", "issue-comment"]);
    expect(evidenceFindings(dup)).toContain("x.tar.gz: fewer than 2 distinct independent kinds");
    const noApi = assets();
    noApi[1] = make("x.tar.gz.sha256", base, false);
    expect(evidenceFindings(noApi)).toContain("x.tar.gz.sha256: no release-api evidence");
    const noReceipt = assets();
    noReceipt[3] = make("x.consumer-runtime.json", base);
    expect(evidenceFindings(noReceipt)).toContain(
      "x.consumer-runtime.json: no receipt-attestation evidence",
    );
    const blank = assets();
    blank[2] = {
      ...make("x.ut-tdd.mjs", []),
      evidence: [ev("release-api"), ev("issue-comment", " "), ev("release-note")],
    };
    expect(evidenceFindings(blank)).toContain("x.ut-tdd.mjs: issue-comment has no reference");
    expect(evidenceFindings(assets().slice(0, 4))).toContain("asset count 4");
    const blankApi = assets();
    blankApi[0] = {
      ...make("x.tar.gz", base),
      evidence: [ev("release-api", ""), ...base.map((k) => ev(k))],
    };
    expect(evidenceFindings(blankApi)).toContain("x.tar.gz: release-api has no reference");
    const otherApi = assets();
    otherApi[0] = {
      ...make("x.tar.gz", base),
      evidence: [
        ev("release-api"),
        { kind: "release-api", sha256: `sha256:${"b".repeat(64)}`, reference: "ref" },
        ...base.map((k) => ev(k)),
      ],
    };
    expect(evidenceFindings(otherApi)).toContain("x.tar.gz: release-api value differs");
  });
});

describe("issue #2169 Red: pin and verification (CIUPG-001)", () => {
  it.fails("CANDIDATE-U-CIUPG-001: canary10-pin.json carries the tag, the tag commit, 5 asset digests and the anchor", () => {
    expect(existsSync(join(ROOT, PIN_REL))).toBe(true);
    const pin = JSON.parse(readFileSync(join(ROOT, PIN_REL), "utf8")) as Partial<Pin>;
    expect(pin.tag).toBe("v4.0.0-canary.10");
    expect(pin.tag_commit_sha).toMatch(COMMIT_SHA);
    expect(pin.consumer_anchor).toMatch(SHA256);
    const names = (pin.assets ?? []).map((asset) => asset.name);
    for (const suffix of ASSET_SUFFIXES) {
      expect(names.some((name) => name.endsWith(suffix))).toBe(true);
    }
    for (const asset of pin.assets ?? []) expect(asset.sha256).toMatch(SHA256);
  });

  it.fails("CANDIDATE-U-CIUPG-001: every asset has at least 2 independent evidences beyond the Release API, with value and reference", () => {
    expect(existsSync(join(ROOT, PIN_REL))).toBe(true);
    const pin = JSON.parse(readFileSync(join(ROOT, PIN_REL), "utf8")) as Partial<Pin>;
    expect(evidenceFindings(pin.assets ?? [])).toEqual([]);
  });

  it.fails("CANDIDATE-U-CIUPG-001 (a)(b): verifyReleasePin separates correct assets, a 1-byte digest mismatch and a fetch failure", async () => {
    const verify = await loadVerifier();
    const ok = makeFixture("red-a");
    const mismatch = makeFixture("red-b", { suffix: ".tar.gz" });
    const missing = makeFixture("red-m");
    rmSync(join(missing.assetDir, TAR_NAME));
    const a = await outcomeOf(verify, ok.pin, ok.assetDir);
    const b = await outcomeOf(verify, mismatch.pin, mismatch.assetDir);
    const m = await outcomeOf(verify, missing.pin, missing.assetDir);
    expect(b).not.toEqual(a);
    expect(m).not.toEqual(a);
    expect(b).not.toEqual(m);
  });

  it.fails("CANDIDATE-U-CIUPG-001 (f): verifyReleasePin never executes an asset (test-owned execution record stays empty, in (a) and in (b))", async () => {
    const verify = await loadVerifier();
    const ok = await verifyObservingExecutions(verify, makeFixture("red-f-a"));
    const bad = await verifyObservingExecutions(
      verify,
      makeFixture("red-f-b", { suffix: ".ut-tdd.mjs" }),
    );
    expect(ok.executed).toBe(0);
    expect(bad.executed).toBe(0);
  });
});
