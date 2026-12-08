import "../src/runtime/windows-hide.ts";
// UTV4-AC-083 (c)(e) acceptance (Issue #2421). Contract: docs/design/harness/L6-function-design/restructure-upgrade-acceptance.md,
// oracles CANDIDATE-U-RSTUP-001..007 (docs/test-design/harness/L7-restructure-upgrade-acceptance-test-design.md).
// An old-layout consumer installed from canary.14 / canary.15 is upgraded in place to the post-restructure version,
// must keep its records and settings, and must roll back. Same procedure and pin format as .github/workflows/release-upgrade.yml.
// Usage: node scripts/at-restructure-upgrade-083.mjs --source-dir <repo> --work <new empty dir> [--origin canary14|canary15|both]
//        [--evidence <file>] [--rehearse-without-restructure]
// Exit: 0 pass, 1 check failed, 2 input/fetch error, 3 pin mismatch, 4 no post-restructure version (P0).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const EXIT = Object.freeze({ PASS: 0, CHECK: 1, INPUT: 2, PIN: 3, NO_POST: 4 });
export const ORIGINS = Object.freeze(["canary14", "canary15"]);
const MOVE_TABLE_DIR = "docs/governance/candidates/v4-roadmap/migration";
const MOVE_TABLE_RE = /^issue\d+-move-table-production.*\.json$/;
const SEED_KEY = "acceptanceSeed";
const CURRENT_TAG = "v0.2.0-canary.99";
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

class Stop extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// P0 (CANDIDATE-U-RSTUP-001): the production move table exists and none of its moved sources remain in the tree.
export function checkRestructurePrecondition(sourceRoot) {
  const dir = join(sourceRoot, MOVE_TABLE_DIR);
  const tables = existsSync(dir) ? readdirSync(dir).filter((n) => MOVE_TABLE_RE.test(n)) : [];
  if (tables.length === 0) return { present: false, remainingFrom: [], ok: false, tables };
  const remainingFrom = [];
  for (const name of tables) {
    const table = JSON.parse(readFileSync(join(dir, name), "utf8"));
    for (const move of table.moves ?? []) {
      if (existsSync(join(sourceRoot, move.from))) remainingFrom.push(move.from);
    }
  }
  return { present: true, remainingFrom, ok: remainingFrom.length === 0, tables };
}

// File list of a tree as { rel -> "mode sha" }, skipping directories named in `skip` (relative, posix).
export function listTree(root, skip = []) {
  const out = new Map();
  const visit = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const rel = relative(root, path).split(sep).join("/");
      if (skip.some((s) => rel === s || rel.startsWith(`${s}/`))) continue;
      const stat = statSync(path);
      if (stat.isDirectory()) visit(path);
      else out.set(rel, `${(stat.mode & 0o777).toString(8)} ${sha(readFileSync(path))}`);
    }
  };
  visit(root);
  return out;
}

// Records present before must be present after with the same mode and bytes (additions are allowed).
export function missingOrChanged(before, after) {
  const bad = [];
  for (const [rel, value] of before) if (after.get(rel) !== value) bad.push(rel);
  return bad;
}

// canary.15 origin: settings may not change at all except additions. canary.14 origin: only PreToolUse hook registration may change.
export function settingsProblems(origin, before, after) {
  const problems = [];
  if (after[SEED_KEY] !== before[SEED_KEY]) problems.push(`user setting ${SEED_KEY} not kept`);
  const strip = (s) => {
    const copy = JSON.parse(JSON.stringify(s));
    if (origin === "canary14" && copy.hooks) delete copy.hooks.PreToolUse;
    return copy;
  };
  const b = strip(before);
  const a = strip(after);
  for (const key of Object.keys(b)) {
    if (JSON.stringify(b[key]) !== JSON.stringify(a[key])) problems.push(`settings key changed: ${key}`);
  }
  if (origin === "canary14") {
    const matchers = (s) => (s.hooks?.PreToolUse ?? []).map((e) => e.matcher).sort().join(",");
    if (matchers(before) !== matchers(after)) problems.push("PreToolUse matchers changed");
  }
  return problems;
}

export function combineOrigins(results) {
  if (results.length === 0) return EXIT.INPUT;
  const bad = results.map((r) => r.exit).filter((c) => c !== EXIT.PASS);
  if (bad.length === 0) return EXIT.PASS;
  return Math.max(...bad);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", windowsHide: true, ...opts });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function must(label, cmd, args, opts) {
  const r = run(cmd, args, opts);
  if (r.status !== 0) {
    throw new Stop(EXIT.CHECK, `${label} failed (exit ${r.status}): ${(r.stderr || r.stdout).slice(-1500)}`);
  }
  return r.stdout;
}

async function fetchOrigin(pinPath, dir, log) {
  const pin = JSON.parse(readFileSync(pinPath, "utf8"));
  mkdirSync(dir);
  for (const asset of pin.assets) {
    const url = `https://github.com/${pin.repository}/releases/download/${pin.tag}/${asset.name}`;
    let bytes;
    for (let attempt = 0; attempt < 3 && !bytes; attempt += 1) {
      try {
        const res = await fetch(url, { redirect: "follow" });
        if (res.ok) bytes = Buffer.from(await res.arrayBuffer());
      } catch {
        // retry fetch failures only
      }
    }
    if (!bytes) throw new Stop(EXIT.INPUT, `fetch failed: ${asset.name}`);
    writeFileSync(join(dir, asset.name), bytes);
  }
  const mismatches = pin.assets
    .filter((a) => `sha256:${sha(readFileSync(join(dir, a.name)))}` !== a.sha256)
    .map((a) => a.name);
  if (mismatches.length > 0) throw new Stop(EXIT.PIN, `digest mismatch: ${mismatches.join(", ")}`);
  log(`pin verified: ${pin.tag}`);
  return pin;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function activeIdentity(consumer) {
  const pointer = readJson(join(consumer, ".ut-tdd/runtime/activation/active.json"));
  const manifest = readJson(join(pointer.bundle_path, "bundle-manifest.json"));
  return { pointer, bundlePath: pointer.bundle_path, esm: manifest.identity.compiled_esm_digest };
}

function smoke(consumer) {
  const r = run("node", [".ut-tdd/bin/ut-tdd.mjs", "doctor", "--setup-smoke"], { cwd: consumer });
  const m = /checked=(\d+), failed=(\d+)/.exec(r.stdout);
  return { exit: r.status, checked: m ? Number(m[1]) : -1, failed: m ? Number(m[2]) : -1 };
}

// Builds the post-restructure 5 assets from the source (same sequence as release-upgrade.yml, CI-only, never published).
function buildPostAssets(sourceDir, work, log) {
  const home = join(work, "privacy-home");
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  must("synthetic denylist", "node", [join(sourceDir, "tests/support/release-upgrade-ci-home.ts"), home], { env });
  const pack = join(work, "pack");
  const out = join(work, "post-assets");
  const cli = join(sourceDir, "src/cli.ts");
  const sourceSha = must("source sha", "git", ["rev-parse", "HEAD"], { cwd: sourceDir }).trim();
  must("clone pack", "git", ["-c", "core.autocrlf=false", "clone", "--quiet", "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS-Pack.git", pack]);
  for (const [k, v] of [["core.autocrlf", "false"], ["user.name", "UT-TDD restructure acceptance"], ["user.email", "acceptance@example.invalid"]]) {
    must("git config", "git", ["-C", pack, "config", k, v]);
  }
  const packMain = must("pack main", "git", ["-C", pack, "rev-parse", "HEAD"]).trim();
  must("sync-pack", "node", [cli, "distribution", "sync-pack", "--repo-dir", pack, "--tag", CURRENT_TAG, "--prune-local", "--json"], { env });
  must("add", "git", ["-C", pack, "add", "-A"]);
  must("chmod", "git", ["-C", pack, "update-index", "--chmod=+x", "--", "scripts/ut-tdd", "scripts/git-hooks/pre-push"]);
  must("C1", "git", ["-C", pack, "commit", "--quiet", "-m", `chore: sync clean pack ${CURRENT_TAG}`, "-m", `Source-Commit: ${sourceSha}`]);
  const c1 = must("c1 sha", "git", ["-C", pack, "rev-parse", "HEAD"]).trim();
  must("c2-manifest", "node", [cli, "distribution", "c2-manifest", "--c1", c1, "--tag", CURRENT_TAG, "--previous", packMain, "--json"], { cwd: pack, env });
  must("add release", "git", ["-C", pack, "add", "--", "release/"]);
  must("C2", "git", ["-C", pack, "commit", "--quiet", "-m", `chore: release manifest ${CURRENT_TAG}`]);
  must("tag", "git", ["-C", pack, "tag", CURRENT_TAG]);
  mkdirSync(out, { recursive: true });
  const pkg = JSON.parse(must("package", "node", [cli, "distribution", "package", "--tag", CURRENT_TAG, "--out", out, "--json"], { cwd: pack, env }));
  const anchor = `sha256:${sha(readFileSync(join(out, `${CURRENT_TAG}.consumer.sha256`)))}`;
  log(`post assets built from source ${sourceSha} (C1 ${c1})`);
  return { out, anchor, sourceSha, c1, packageKeys: Object.keys(pkg) };
}

// One origin: steps 2..7 of L6 section 3.
export async function runOrigin({ origin, sourceDir, work, post, pinPath, log }) {
  const steps = [];
  const t0 = Date.now();
  const mark = (id, ok, detail) => {
    steps.push({ id, ok, detail, seconds: Math.round((Date.now() - t0) / 1000) });
    log(`${origin} ${id}: ${ok ? "ok" : "FAIL"}${detail ? ` - ${detail}` : ""}`);
    if (!ok) throw new Stop(EXIT.CHECK, `${origin} ${id}: ${detail}`);
  };
  try {
    const originDir = join(work, `${origin}-assets`);
    const pin = await fetchOrigin(pinPath, originDir, log);
    const consumer = join(work, `${origin}-consumer`);
    mkdirSync(consumer);
    const g = (...a) => must("git", "git", a, { cwd: consumer });
    g("init", "--initial-branch=main");
    g("config", "user.name", "UT-TDD restructure acceptance");
    g("config", "user.email", "acceptance@example.invalid");
    g("config", "core.autocrlf", "false");
    g("remote", "add", "origin", "https://github.com/ut-tdd-fixture/restructure-upgrade-acceptance.git");
    writeFileSync(join(consumer, "README.md"), "# Disposable restructure-upgrade consumer\n");
    g("add", "README.md");
    g("commit", "-m", "test: initialize disposable consumer");
    writeFileSync(join(consumer, ".git/info/exclude"), "\n.ut-tdd/\n", { flag: "a" });
    must("origin setup", "node", [join(originDir, `${pin.tag}.ut-tdd.mjs`), "setup", "--solo", "--consumer-runtime-release", originDir, "--expected-consumer-digest", pin.consumer_anchor], { cwd: consumer });
    const settingsPath = join(consumer, ".claude/settings.json");
    // Seed: a user setting, a tracked consumer record, an untracked runtime-side record.
    const seeded = readJson(settingsPath);
    seeded[SEED_KEY] = "kept";
    writeFileSync(settingsPath, `${JSON.stringify(seeded, null, 2)}\n`);
    mkdirSync(join(consumer, "docs/records"), { recursive: true });
    writeFileSync(join(consumer, "docs/records/acceptance-seed.md"), "# seeded consumer record\n");
    mkdirSync(join(consumer, ".ut-tdd/records"), { recursive: true });
    writeFileSync(join(consumer, ".ut-tdd/records/acceptance-seed.json"), '{"seed":"record"}\n');
    g("add", "-A");
    g("commit", "-m", "test: record origin setup and seeded records");
    const status0 = run("node", [".ut-tdd/bin/ut-tdd.mjs", "status"], { cwd: consumer });
    const smoke0 = smoke(consumer);
    mark("002-origin-works", status0.status === 0 && smoke0.exit === 0 && smoke0.failed === 0, `status=${status0.status} checked=${smoke0.checked} failed=${smoke0.failed}`);
    const originId = activeIdentity(consumer);
    const skip = [".git", ".ut-tdd/runtime", ".ut-tdd/bin", ".claude/settings.json"];
    const recordsBefore = listTree(consumer, skip);
    const bundleBefore = listTree(originId.bundlePath);
    const saved = join(work, `${origin}-saved`);
    mkdirSync(saved);
    cpSync(join(consumer, ".ut-tdd/runtime/activation/active.json"), join(saved, "active.json"));
    cpSync(settingsPath, join(saved, "settings.json"));
    const settingsBefore = readJson(settingsPath);
    const headBefore = g("rev-parse", "HEAD").trim();

    // Step 4: in-place upgrade (same root, no clone).
    must("upgrade setup", "node", [join(post.out, `${CURRENT_TAG}.ut-tdd.mjs`), "setup", "--solo", "--consumer-runtime-release", post.out, "--expected-consumer-digest", post.anchor], { cwd: consumer });

    // Step 5: update checks (003, 004).
    const lost = missingOrChanged(recordsBefore, listTree(consumer, skip));
    mark("003-records-kept", lost.length === 0, lost.length ? `lost or changed: ${lost.slice(0, 5).join(", ")}` : `${recordsBefore.size} records`);
    const sp = settingsProblems(origin, settingsBefore, readJson(settingsPath));
    mark("003-settings-kept", sp.length === 0, sp.join("; "));
    const now = activeIdentity(consumer);
    mark("004-active-is-post", now.esm !== originId.esm && existsSync(now.bundlePath), `esm=${now.esm}`);
    const status1 = run("node", [".ut-tdd/bin/ut-tdd.mjs", "status"], { cwd: consumer });
    const smoke1 = smoke(consumer);
    mark("004-post-works", status1.status === 0 && smoke1.exit === 0 && smoke1.failed === 0 && smoke1.checked >= smoke0.checked, `status=${status1.status} checked=${smoke1.checked} failed=${smoke1.failed}`);
    const bundleAfter = listTree(originId.bundlePath);
    mark("004-origin-bundle-kept", missingOrChanged(bundleBefore, bundleAfter).length === 0 && bundleBefore.size === bundleAfter.size, `${bundleBefore.size} files`);
    mark("004-in-place", g("rev-parse", "HEAD").trim() === headBefore, "consumer HEAD unchanged");

    // Step 6: rollback (the documented pointer restore; active.json is read-only).
    const active = join(consumer, ".ut-tdd/runtime/activation/active.json");
    rmSync(active, { force: true });
    cpSync(join(saved, "active.json"), active);
    cpSync(join(saved, "settings.json"), settingsPath);
    // Step 7: rollback checks (005).
    const back = activeIdentity(consumer);
    mark("005-active-is-origin", back.esm === originId.esm, `esm=${back.esm}`);
    mark("005-settings-cmp", readFileSync(settingsPath).equals(readFileSync(join(saved, "settings.json"))), "settings.json byte-identical to the pre-upgrade copy");
    const lost2 = missingOrChanged(recordsBefore, listTree(consumer, skip));
    mark("005-records-kept", lost2.length === 0, lost2.slice(0, 5).join(", "));
    const status2 = run("node", [".ut-tdd/bin/ut-tdd.mjs", "status"], { cwd: consumer });
    const smoke2 = smoke(consumer);
    mark("005-origin-works-again", status2.status === 0 && smoke2.exit === 0 && smoke2.failed === 0 && smoke2.checked === smoke0.checked, `status=${status2.status} checked=${smoke2.checked} failed=${smoke2.failed}`);
    return { origin, exit: EXIT.PASS, steps, smoke: { origin: smoke0, post: smoke1, rolledBack: smoke2 } };
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return { origin, exit: error.code, error: error.message, steps };
  }
}

function parseArgs(argv) {
  const args = { origin: "both", rehearse: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--rehearse-without-restructure") args.rehearse = true;
    else if (["--source-dir", "--work", "--origin", "--evidence"].includes(a)) args[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
    else throw new Stop(EXIT.INPUT, `unknown argument: ${a}`);
  }
  return args;
}

export async function main(argv) {
  const log = (m) => process.stderr.write(`[at-083] ${m}\n`);
  const started = Date.now();
  let results = [];
  let exit;
  let post;
  let args;
  try {
    args = parseArgs(argv);
    if (!args.sourceDir || !args.work) throw new Stop(EXIT.INPUT, "usage: --source-dir <repo> --work <new empty dir> [--origin canary14|canary15|both] [--evidence file] [--rehearse-without-restructure]");
    const sourceDir = resolve(args.sourceDir);
    const work = resolve(args.work);
    const origins = args.origin === "both" ? [...ORIGINS] : [args.origin];
    if (origins.some((o) => !ORIGINS.includes(o))) throw new Stop(EXIT.INPUT, `unknown origin: ${args.origin}`);
    if (existsSync(work)) throw new Stop(EXIT.INPUT, `work directory already exists: ${work}`);
    const pre = checkRestructurePrecondition(sourceDir);
    log(`P0: table=${pre.present} remainingFrom=${pre.remainingFrom.length}`);
    if (!pre.ok && !args.rehearse) {
      results = origins.map((origin) => ({ origin, exit: EXIT.NO_POST, error: pre.present ? `moved sources remain: ${pre.remainingFrom.slice(0, 5).join(", ")}` : "no production move table: post-restructure version does not exist" }));
      exit = combineOrigins(results);
    } else {
      mkdirSync(work, { recursive: true });
      post = buildPostAssets(sourceDir, work, log);
      for (const origin of origins) {
        results.push(await runOrigin({ origin, sourceDir, work, post, pinPath: join(sourceDir, `tests/fixtures/release-upgrade/${origin}-pin.json`), log }));
      }
      exit = combineOrigins(results);
    }
    const evidence = { schema: "ut-tdd.at-restructure-upgrade-083/v1", rehearsal: args.rehearse && !pre.ok, acceptance: exit === EXIT.PASS && pre.ok, exit, precondition: pre, post: post && { sourceSha: post.sourceSha, c1: post.c1 }, results, seconds: Math.round((Date.now() - started) / 1000) };
    if (args.evidence) {
      mkdirSync(dirname(resolve(args.evidence)), { recursive: true });
      writeFileSync(args.evidence, `${JSON.stringify(evidence, null, 2)}\n`);
    }
    process.stdout.write(`${JSON.stringify({ exit, acceptance: evidence.acceptance, rehearsal: evidence.rehearsal, origins: results.map((r) => ({ origin: r.origin, exit: r.exit, error: r.error })), seconds: evidence.seconds })}\n`);
    return exit;
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    process.stderr.write(`${error.message}\n`);
    return error.code;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
