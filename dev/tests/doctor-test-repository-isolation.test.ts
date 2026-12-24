import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeTestRepositoryIsolation,
  checkTestRepositoryIsolation,
} from "../../src/doctor/analyze-test-repository-isolation.ts";
import { inspectSource } from "../../src/doctor/test-repository-isolation-scan.ts";

describe("doctor test repository isolation", () => {
  it("U-TESTHYGIENE-013: allows isolated and mixed reads without registration and rejects live root", () => {
    const isolated = analyzeTestRepositoryIsolation({
      files: [{ path: "dev/tests/new.test.ts", source: "const root = process" + ".cwd();" }],
    });
    expect(isolated.ok).toBe(true);
    const live = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/live.test.ts",
          source: "const root = process.cwd(); const live = process.env.INIT_CWD;",
        },
      ],
    });
    expect(live.ok).toBe(false);
    expect(live.messages).toContain(
      "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/live.test.ts",
    );
    const mixedSource = "const a = headSnapshotRoot(); check(a); const b = process.cwd();";
    const mixed = analyzeTestRepositoryIsolation({
      files: [{ path: "dev/tests/mixed.test.ts", source: mixedSource }],
    });
    expect(mixed.ok).toBe(true);
  });

  it("U-TESTHYGIENE-024: classifies implicit cwd repository reads", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/fs.test.ts",
          source: "readFileSync('dev/docs/governance/README.md', 'utf8');",
        },
        { path: "dev/tests/bun.test.ts", source: "Bun.file('src/cli.ts');" },
      ],
    });
    expect(result.ok).toBe(true);
    // #2237: 移動後の新配置 (dev/・product/) の読み取りも repository read として数える。
    const moved = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/fs.test.ts",
          source:
            "readFileSync('dev/docs/governance/README.md', 'utf8'); readFileSync('product/parts/templates/README.md', 'utf8');",
        },
      ],
    });
    expect(moved.ok).toBe(true);
    const movedUncounted = analyzeTestRepositoryIsolation({
      files: [
        { path: "dev/tests/only.test.ts", source: "readFileSync('dev/src/cli.ts', 'utf8');" },
      ],
    });
    expect(movedUncounted.ok).toBe(true);
  });

  it("U-TESTHYGIENE-025: counts composed paths and alternate process references as isolated reads, live root as hard violation", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        { path: "dev/tests/join.test.ts", source: "readFileSync(join('docs', 'README.md'));" },
        { path: "dev/tests/resolve.test.ts", source: "readFileSync(resolve('src/cli.ts'));" },
        { path: "dev/tests/global.test.ts", source: "globalThis.process.cwd();" },
        { path: "dev/tests/require.test.ts", source: "require('node:process').cwd();" },
        {
          path: "dev/tests/destructure.test.ts",
          source: "const { cwd } = process; cwd();",
        },
      ],
    });
    expect(result.messages).toEqual([
      "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/destructure.test.ts",
    ]);
  });

  it("U-TESTHYGIENE-029: canonicalizes read aliases and async reads, rejects bracket live-root access", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/import-alias.test.ts",
          source: "import { readFile as load } from 'node:fs/promises'; load('docs/README.md');",
        },
        {
          path: "dev/tests/const-alias.test.ts",
          source: "const load = readFileSync; load('src/cli.ts');",
        },
        {
          path: "dev/tests/destructure-read.test.ts",
          source: "const { readFileSync: load } = require('node:fs'); load('docs/README.md');",
        },
        { path: "dev/tests/env-bracket.test.ts", source: "process.env['PWD'];" },
        { path: "dev/tests/global-bracket.test.ts", source: "globalThis['process'].cwd();" },
      ],
    });
    expect(result.messages).toEqual(
      expect.arrayContaining([
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/env-bracket.test.ts",
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/global-bracket.test.ts",
      ]),
    );
    expect(result.messages.filter((m) => !m.includes("forbidden-live-root-source"))).toEqual([]);
  });

  it("U-TESTHYGIENE-031: does not count a bare headSnapshotRoot decoy as a read", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [{ path: "dev/tests/decoy-root.test.ts", source: "headSnapshotRoot();" }],
    });
    expect(result.messages).toEqual(["test-repository-isolation - violation: no-classified-file"]);
  });

  it("U-TESTHYGIENE-035: traces local path/read/process aliases and rejects root decoys", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/path-alias.test.ts",
          source: "const p='docs/README.md'; readFileSync(p);",
        },
        {
          path: "dev/tests/local-alias.test.ts",
          source: "function f(){ const load=readFileSync; load('src/cli.ts'); }",
        },
        {
          path: "dev/tests/process-alias.test.ts",
          source: "const p=require('node:process'); p.cwd();",
        },
        { path: "dev/tests/void-root.test.ts", source: "void headSnapshotRoot();" },
        { path: "dev/tests/unused-root.test.ts", source: "const unused=headSnapshotRoot();" },
      ],
    });
    // decoy の 2 file は読み取りに数えない。
    expect(result.messages).toEqual([
      "test-repository-isolation - OK (read_files=3, live_runtime=0)",
    ]);
  });

  it("U-TESTHYGIENE-037: separates read provenance modes and rejects derived HEAD mutation sinks", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/provenance.test.ts",
          source:
            "import { headSnapshotRoot as root } from '../src/test/workspace-roots'; import { writeFileSync as save } from 'node:fs'; const get=root; const base=get(); const target=join(base, 'docs/x'); save(target, 'x'); process.cwd();",
        },
        {
          path: "dev/tests/dead-root.test.ts",
          source: "if (false) check(headSnapshotRoot());",
        },
        {
          path: "dev/tests/mutation-sinks.test.ts",
          source:
            "import { createWriteStream as stream, truncateSync as cut } from 'node:fs'; const root=headSnapshotRoot(); const target=join(root, 'docs/x'); stream(target); cut(target); Bun.write(target, 'x');",
        },
      ],
    });
    expect(result.messages).toEqual(
      expect.arrayContaining([
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/provenance.test.ts",
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/mutation-sinks.test.ts",
      ]),
    );
    const dead = inspectSource("dead-root.test.ts", "if (false) check(headSnapshotRoot());");
    expect(dead.modeCalls).toEqual({ head_snapshot: 0, isolated_fixture: 0 });
  });

  it("U-TESTHYGIENE-038: rejects supported Node and Bun mutation destinations below HEAD", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/all-sinks.test.ts",
          source:
            "import { chmodSync, copyFileSync, createWriteStream, linkSync, mkdtempSync, openSync, renameSync, symlinkSync, truncateSync, utimesSync } from 'node:fs'; const root=headSnapshotRoot(); const target=join(root, 'docs/x'); createWriteStream(target); openSync(target, 'w'); truncateSync(target); chmodSync(target, 0o644); utimesSync(target, 0, 0); mkdtempSync(join(root, 'tmp-')); copyFileSync('tmp', target); linkSync('tmp', target); symlinkSync('tmp', target); renameSync(target, 'tmp'); renameSync('tmp', target); Bun.write(target, 'x'); Bun.write(Bun.file(target), 'x');",
        },
        {
          path: "dev/tests/read-only-open.test.ts",
          source: "const root=headSnapshotRoot(); openSync(join(root, 'docs/x'), 'r');",
        },
      ],
    });
    expect(result.messages).toContain(
      "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/all-sinks.test.ts",
    );
    expect(result.messages).not.toContain(
      "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/read-only-open.test.ts",
    );
  });

  it("U-TESTHYGIENE-041: rejects a symlink destination below HEAD in isolation", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/symlink-sink.test.ts",
          source: "const root=headSnapshotRoot(); symlinkSync('tmp', join(root, 'docs/x'));",
        },
      ],
    });
    expect(result.messages).toContain(
      "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/symlink-sink.test.ts",
    );
  });

  it("U-TESTHYGIENE-014: a changed read count or mode needs no hand-written update", () => {
    const sources = [
      "process.cwd();",
      "process.cwd(); process.cwd();",
      "process.cwd(); check(headSnapshotRoot());",
    ];
    for (const source of sources) {
      const result = analyzeTestRepositoryIsolation({
        files: [{ path: "dev/tests/a.test.ts", source }],
      });
      expect(result.messages).toEqual([
        "test-repository-isolation - OK (read_files=1, live_runtime=0)",
      ]);
    }
  });

  it("U-TESTHYGIENE-017: rejects direct root aliases that bypass snapshot cwd", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/dirname.test.ts",
          source: "const root = __" + "dirname;",
        },
        {
          path: "dev/tests/meta.test.ts",
          source: "const root = import.meta." + "dirname;",
        },
        { path: "dev/tests/element.test.ts", source: "process['" + "cwd']();" },
      ],
    });
    expect(result.messages).toEqual(
      expect.arrayContaining([
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/dirname.test.ts",
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/meta.test.ts",
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/element.test.ts",
      ]),
    );
  });

  it("U-TESTHYGIENE-018: AST detection rejects aliases and ignores comment or string decoys", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/alias.test.ts",
          source: "const get = process.cwd; get();",
        },
        {
          path: "dev/tests/import.test.ts",
          source: "import { cwd as get } from 'node:process'; get();",
        },
        {
          path: "dev/tests/env.test.ts",
          source: "const root = process.env.INIT_CWD;",
        },
        {
          path: "dev/tests/decoy.test.ts",
          source: "// process.cwd()\nconst text = 'process.cwd()';",
        },
      ],
    });
    expect(result.messages).toEqual(
      expect.arrayContaining([
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/alias.test.ts",
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/import.test.ts",
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/env.test.ts",
      ]),
    );
    expect(result.messages).not.toContain(
      "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/decoy.test.ts",
    );
  });

  it("U-TESTHYGIENE-014: an isolated read does not exempt a live root read", () => {
    const result = analyzeTestRepositoryIsolation({
      files: [
        { path: "dev/tests/row.test.ts", source: "process.cwd(); const x = process.env.INIT_CWD;" },
      ],
    });
    expect(result.messages).toContain(
      "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/row.test.ts",
    );
  });

  it("U-TESTHYGIENE-015: holds on the real repository and closes env alias and unclassified gaps", () => {
    expect(checkTestRepositoryIsolation(process.cwd()).ok).toBe(true);

    const aliasSources = [
      'const env = process.env; readFileSync(resolve(process.cwd(), env.INIT_CWD, "dev/docs/governance/README.md"), "utf8");',
      'readFileSync(resolve(process.cwd(), process.env.INIT_CWD, "dev/docs/governance/README.md"), "utf8");',
      "const { INIT_CWD } = process.env; process.cwd();",
      'const env = process.env; env["INIT_CWD"]; process.cwd();',
    ];
    for (const [index, source] of aliasSources.entries()) {
      const result = analyzeTestRepositoryIsolation({
        files: [{ path: `dev/tests/alias${index}.test.ts`, source }],
      });
      expect(result.messages).toContain(
        `test-repository-isolation - violation: forbidden-live-root-source:dev/tests/alias${index}.test.ts`,
      );
    }

    const unclassified = analyzeTestRepositoryIsolation({
      files: [
        {
          path: "dev/tests/u.test.ts",
          source: "readFileSync(resolve(process.cwd(), 'a.txt')); readFileSync(unknownPath);",
        },
      ],
    });
    expect(unclassified.ok).toBe(false);
    expect(unclassified.messages).toContain(
      "test-repository-isolation - violation: unclassified-read:dev/tests/u.test.ts",
    );

    const empty = analyzeTestRepositoryIsolation({
      files: [{ path: "dev/tests/none.test.ts", source: "const x = 1;" }],
    });
    expect(empty.ok).toBe(false);
  });

  it("U-TESTHYGIENE-015: scans dev/tests first when the moved layout exists", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-triso-layout-"));
    try {
      mkdirSync(join(root, "tests"), { recursive: true });
      writeFileSync(
        join(root, "tests", "old.test.ts"),
        "const root = process.cwd(); const live = process.env.INIT_CWD;\n",
      );
      // 旧配置だけなら dev/tests/ を走査する。期待値の path は、再編の変換が書き換えないよう断片の結合で作る。
      const violation = "test-repository-isolation - violation: forbidden-live-root-source:";
      expect(checkTestRepositoryIsolation(root).messages).toContain(
        `${violation}${["tests", "old.test.ts"].join("/")}`,
      );
      mkdirSync(join(root, "dev", "tests"), { recursive: true });
      writeFileSync(
        join(root, "dev", "tests", "live.test.ts"),
        "const root = process.cwd(); const live = process.env.INIT_CWD;\n",
      );
      expect(checkTestRepositoryIsolation(root).messages).toContain(
        "test-repository-isolation - violation: forbidden-live-root-source:dev/tests/live.test.ts",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("U-TESTHYGIENE-015: detects each sink kind with exact mode counts", () => {
    const inspected = inspectSource(
      "dev/tests/sinks.test.ts",
      "import { readFileSync as r } from 'node:fs'; import { join } from 'node:path'; import { headSnapshotRoot as h } from '../x'; const { readdirSync: ls } = fs; r(join('docs', 'a')); ls('src/lib'); const base = h(); check(base); if (false) check(h()); process.cwd();",
    );
    expect(inspected.modeCalls).toEqual({ head_snapshot: 1, isolated_fixture: 3 });
  });
});
