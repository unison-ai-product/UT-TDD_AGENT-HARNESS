import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSetupSmoke } from "../../src/doctor/setup-smoke.ts";
import {
  mergeHarnessHooks,
  mergeValidatedHarnessHooks,
} from "../../src/setup/consumer-hook-merge.ts";
import {
  assertConsumerSettingsPreflight,
  assertConsumerSettingsTargetWritable,
  consumerSettingsWritePaths,
} from "../../src/setup/consumer-settings-preflight.ts";
import { emitSetup, planSetup, runSetup } from "../../src/setup/index.ts";
import { nodeSetupDeps } from "../../src/setup/node-setup-deps.ts";
import { BUILTIN_GITHUB_TEMPLATES } from "../../src/setup/templates.ts";
import { mockDeps } from "./support/setup-test-helpers.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const claudePath = join(".claude", "settings.json");
const codexPath = join(".codex", "hooks.json");
const ownHook = { hooks: [{ type: "command", command: "npm run lint" }] };
type SettingsPreflightInput = {
  readonly repoRoot: string;
  readonly readText: (path: string) => string | null;
  readonly readBytes?: (path: string) => Uint8Array | null;
  readonly writePaths?: readonly string[];
  readonly assertWritable?: (path: string) => void;
};
const assertSettingsPreflight = assertConsumerSettingsPreflight as unknown as (
  input: SettingsPreflightInput,
) => void;

function setup(existing: Record<string, string>) {
  const deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
  for (const [path, text] of Object.entries(existing)) deps.files.set(join("/repo", path), text);
  const run = () => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps);
  const written = run();
  return {
    written,
    run,
    text: (path: string) => deps.files.get(join("/repo", path)) ?? "",
    write: (path: string, text: string) => deps.files.set(join("/repo", path), text),
    smoke: () => checkSetupSmoke(deps),
  };
}

describe("B09: existing hook settings", () => {
  it("U-RTUPD-016: strips a UTF-8 BOM when merging a valid consumer hook settings file", () => {
    const existing = '\uFEFF{"permissions":{"allow":["テスト"]}}';
    const merged = mergeHarnessHooks(
      claudePath,
      existing,
      JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: "node" }] }] } }),
    );
    expect(merged).not.toBeNull();
    expect(merged?.startsWith("\uFEFF")).toBe(false);
    expect(JSON.parse(merged ?? "{}").permissions.allow).toEqual(["テスト"]);
    const alreadyInstalled =
      '\uFEFF{"hooks":{"Stop":[{"command":"node .ut-tdd/bin/ut-tdd.mjs"}]},"other":"keep"}';
    const stripped = mergeHarnessHooks(claudePath, alreadyInstalled, JSON.stringify({ hooks: {} }));
    expect(stripped).toBe(alreadyInstalled.slice(1));
    const validReplacement = JSON.stringify({ env: { NOTE: "valid \uFFFD text" } });
    expect(() =>
      assertSettingsPreflight({
        repoRoot: "/repo",
        readText: (path) => (path.endsWith("settings.json") ? validReplacement : null),
        readBytes: (path) =>
          path.endsWith("settings.json") ? Buffer.from(validReplacement, "utf8") : null,
      }),
    ).not.toThrow();
    expect(
      mergeValidatedHarnessHooks(
        claudePath,
        validReplacement,
        JSON.stringify({ hooks: { Stop: [{ hooks: [] }] } }),
      ),
    ).not.toBeNull();
  });

  it("plans BOM cleanup for installed hooks and rejects it when the target is read-only", () => {
    const existing = Buffer.from(
      '\uFEFF{"hooks":{"Stop":[{"command":"node .ut-tdd/bin/ut-tdd.mjs"}]}}',
      "utf8",
    );
    const readText = () => existing.toString("utf8");
    const rendered = [{ path: claudePath, content: JSON.stringify({ hooks: {} }) }];
    expect(
      consumerSettingsWritePaths({
        repoRoot: "/repo",
        rendered,
        readText,
        readBytes: () => existing,
      }),
    ).toEqual([claudePath]);
    expect(() =>
      assertSettingsPreflight({
        repoRoot: "/repo",
        readText,
        readBytes: () => existing,
        writePaths: [claudePath],
        assertWritable: () => {
          throw new Error(`${claudePath}: settings not writable`);
        },
      }),
    ).toThrow(`${claudePath}: settings not writable`);
  });

  it("does not treat text fallback as byte-validated when readBytes returns null", () => {
    const text = JSON.stringify({ env: { NOTE: "valid \uFFFD text" } });
    expect(
      consumerSettingsWritePaths({
        repoRoot: "/repo",
        rendered: [{ path: claudePath, content: JSON.stringify({ hooks: { Stop: [ownHook] } }) }],
        readText: () => text,
        readBytes: () => null,
      }),
    ).toEqual([]);
  });

  it("U-RTUPD-018: setup reports invalid JSON without exposing its contents", () => {
    const marker = "FAKE_SECRET_MARKER_3182";
    const deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
    deps.files.set(join("/repo", claudePath), `{"private":"${marker}",}`);
    const result = () => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps);
    expect(result).toThrow();
    let message = "";
    try {
      result();
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain(claudePath);
    expect(message).not.toContain(marker);
  });

  it("rejects invalid UTF-8 bytes before writing either settings file", () => {
    const deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
    const invalid = '{"env":{"NOTE":"fake"}}';
    deps.files.set(join("/repo", claudePath), invalid);
    deps.readBytes = (path) =>
      path.endsWith(claudePath) ? Buffer.from([0x7b, 0x22, 0xff, 0x7d]) : null;
    deps.files.set(join("/repo", codexPath), JSON.stringify({}));
    const before = new Map(deps.files);
    expect(() => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps)).toThrow();
    expect(deps.files).toEqual(before);
  });

  it("U-RTUPD-016: reports distinct invalid UTF-8 and NUL byte reasons", () => {
    expect(assertConsumerSettingsPreflight.length).toBe(1);
    for (const [bytes, reason] of [
      [Buffer.from([0x7b, 0x22, 0xff, 0x7d]), "invalid UTF-8"],
      [Buffer.from('{"note":"a\0b"}', "utf8"), "NUL byte is not allowed"],
    ] as const) {
      expect(() =>
        assertSettingsPreflight({
          repoRoot: "/repo",
          readText: () => "{}",
          readBytes: (path) => (path.endsWith(claudePath) ? bytes : null),
        }),
      ).toThrow(`${claudePath}: ${reason}`);
    }
  });

  it("U-RTUPD-020: rejects live and dangling symlinks before reading their targets", () => {
    for (const dangling of [false, true]) {
      const root = mkdtempSync(join(tmpdir(), "ut-settings-link-preflight-"));
      try {
        mkdirSync(join(root, ".claude"), { recursive: true });
        const settings = join(root, claudePath);
        const target = join(root, dangling ? "missing-target.json" : "settings-target.json");
        if (!dangling) writeFileSync(target, JSON.stringify({ hooks: { Stop: [] } }));
        symlinkSync(target, settings, process.platform === "win32" ? "file" : undefined);
        const reads: string[] = [];
        expect(() =>
          assertSettingsPreflight({
            repoRoot: root,
            readText: (path) => {
              reads.push(path);
              if (path === settings) throw new Error("symlink-target-read");
              return null;
            },
            readBytes: () => null,
          }),
        ).toThrow(`${claudePath}: settings target not writable`);
        expect(reads).not.toContain(settings);
      } finally {
        removeTestTree(root);
      }
    }
  });

  it("U-RTUPD-019: rejects unreadable and malformed settings with path-only reasons", () => {
    expect(() =>
      assertSettingsPreflight({
        repoRoot: "/repo",
        readText: (path) => {
          if (path.endsWith(claudePath)) throw new Error("FAKE_SECRET_MARKER_READ");
          return null;
        },
      }),
    ).toThrow(`${claudePath}: settings unreadable`);

    for (const [settings, reason] of [
      ["[]", "expected JSON object"],
      ['{"hooks":[]} ', "hooks must be an object"],
      ['{"hooks":{"Custom":"bad"}}', "hooks event value must be an array"],
    ] as const) {
      let message = "";
      try {
        assertSettingsPreflight({
          repoRoot: "/repo",
          readText: (path) => (path.endsWith(claudePath) ? settings : null),
        });
      } catch (error) {
        message = String(error);
      }
      expect(message).toContain(`${claudePath}: ${reason}`);
      expect(message).not.toContain("FAKE_SECRET_MARKER_READ");
    }
  });

  it("U-RTUPD-016: accepts a valid literal replacement character", () => {
    const text = JSON.stringify({ env: { NOTE: "valid \uFFFD text" } });
    expect(() =>
      assertSettingsPreflight({
        repoRoot: "/repo",
        readText: (path) => (path.endsWith("settings.json") ? text : null),
        readBytes: (path) => (path.endsWith("settings.json") ? Buffer.from(text, "utf8") : null),
      }),
    ).not.toThrow();
    expect(
      mergeValidatedHarnessHooks(
        claudePath,
        text,
        JSON.stringify({ hooks: { Stop: [{ hooks: [] }] } }),
      ),
    ).not.toBeNull();
  });

  it("refuses replacement characters when the source bytes were not validated", () => {
    const existing = JSON.stringify({ env: { NOTE: "valid \uFFFD text" } });
    expect(
      mergeHarnessHooks(claudePath, existing, JSON.stringify({ hooks: { Stop: [{ hooks: [] }] } })),
    ).toBeNull();
  });
  it("U-RTUPD-020: preflights both settings before writing either file", () => {
    const deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
    deps.files.set(join("/repo", claudePath), JSON.stringify({}));
    deps.files.set(join("/repo", codexPath), JSON.stringify({ hooks: { Custom: "invalid" } }));
    const before = new Map(deps.files);
    expect(() => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps)).toThrow();
    expect(deps.files).toEqual(before);
  });

  it("checks real writable parents and rejects a settings directory", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-settings-preflight-"));
    try {
      const deps = nodeSetupDeps(root);
      expect(() => deps.assertWritable?.(join(root, claudePath))).not.toThrow();
      mkdirSync(join(root, claudePath), { recursive: true });
      expect(() => deps.assertWritable?.(join(root, claudePath))).toThrow();
      expect(existsSync(join(root, claudePath))).toBe(true);
    } finally {
      removeTestTree(root);
    }
  });

  it("accepts a junction as the settings parent when its target is writable", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-settings-junction-"));
    try {
      const target = join(root, "target");
      const linked = join(root, "linked");
      mkdirSync(join(target, ".claude"), { recursive: true });
      mkdirSync(linked);
      symlinkSync(
        join(target, ".claude"),
        join(linked, ".claude"),
        process.platform === "win32" ? "junction" : "dir",
      );
      expect(() =>
        assertConsumerSettingsTargetWritable(linked, join(linked, claudePath)),
      ).not.toThrow();
    } finally {
      removeTestTree(root);
    }
  });

  it("treats a root reached through an alias spelling as the same root", () => {
    // Windows 8.3 short and long spellings of one directory reach the code as
    // different strings; a directory alias reproduces that without Windows.
    const root = mkdtempSync(join(tmpdir(), "ut-settings-alias-"));
    const alias = join(tmpdir(), `ut-settings-alias-link-${process.pid}-${Date.now()}`);
    try {
      symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
      expect(() =>
        assertConsumerSettingsTargetWritable(alias, join(root, claudePath)),
      ).not.toThrow();
    } finally {
      rmSync(alias, { force: true });
      removeTestTree(root);
    }
  });

  it("rejects a dangling settings symlink instead of treating it as missing", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-settings-dangling-"));
    try {
      mkdirSync(join(root, ".claude"), { recursive: true });
      symlinkSync(
        join(root, "absent-target.json"),
        join(root, claudePath),
        process.platform === "win32" ? "file" : undefined,
      );
      expect(() => assertConsumerSettingsTargetWritable(root, join(root, claudePath))).toThrow(
        "settings target not writable",
      );
    } finally {
      removeTestTree(root);
    }
  });

  it("checks directory settings during setup dry-run without writing setup files", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-settings-dry-run-"));
    try {
      const deps = { ...nodeSetupDeps(root), templates: BUILTIN_GITHUB_TEMPLATES };
      mkdirSync(join(root, claudePath), { recursive: true });
      expect(() => runSetup({ dryRun: true, applyBranchProtection: false }, deps)).toThrow(
        `${claudePath}: settings target not writable`,
      );
      expect(existsSync(join(root, claudePath))).toBe(true);
      expect(existsSync(join(root, ".ut-tdd", "state", "setup.json"))).toBe(false);
      expect(existsSync(join(root, ".claude", "CLAUDE.md"))).toBe(false);
    } finally {
      removeTestTree(root);
    }
  });

  it("rejects invalid settings during setup dry-run without writing setup files", () => {
    const deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
    deps.files.set(join("/repo", claudePath), '{"hooks":{"Custom":"bad"}}');
    const before = new Map(deps.files);
    expect(() => runSetup({ dryRun: true, applyBranchProtection: false }, deps)).toThrow(
      `${claudePath}: hooks event value must be an array`,
    );
    expect(deps.files).toEqual(before);
  });

  it("rejects a read-only settings target before writing other setup files", () => {
    const deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
    deps.files.set(join("/repo", claudePath), JSON.stringify({ permissions: { allow: [] } }));
    deps.assertWritable = (path) => {
      if (path.endsWith(claudePath)) throw new Error(`${claudePath}: settings not writable`);
    };
    const before = new Map(deps.files);
    expect(() => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps)).toThrow(
      "settings not writable",
    );
    expect(deps.files).toEqual(before);
  });

  it("uses real nodeSetupDeps to append hooks to existing consumer settings", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-real-settings-"));
    try {
      const deps = { ...nodeSetupDeps(root), templates: BUILTIN_GITHUB_TEMPLATES };
      mkdirSync(join(root, ".claude"), { recursive: true });
      const settings = join(root, claudePath);
      writeFileSync(settings, '{"permissions":{"allow":["npm test"]}}\n', "utf8");
      emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps);
      expect(JSON.parse(readFileSync(settings, "utf8")).hooks).toBeDefined();
      expect(JSON.parse(readFileSync(settings, "utf8")).permissions.allow).toEqual(["npm test"]);
    } finally {
      removeTestTree(root);
    }
  });

  it("uses real nodeSetupDeps to remove a UTF-8 BOM while preserving consumer settings", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-real-settings-"));
    try {
      const deps = { ...nodeSetupDeps(root), templates: BUILTIN_GITHUB_TEMPLATES };
      mkdirSync(join(root, ".claude"), { recursive: true });
      const settings = join(root, claudePath);
      writeFileSync(settings, '\uFEFF{"env":{"NOTE":"keep"}}\n', "utf8");
      emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps);
      expect(
        readFileSync(settings)
          .subarray(0, 3)
          .equals(Buffer.from([0xef, 0xbb, 0xbf])),
      ).toBe(false);
      expect(JSON.parse(readFileSync(settings, "utf8")).env.NOTE).toBe("keep");
    } finally {
      removeTestTree(root);
    }
  });

  it("uses real nodeSetupDeps to refuse CP932 settings without changing bytes", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-real-settings-"));
    try {
      const deps = { ...nodeSetupDeps(root), templates: BUILTIN_GITHUB_TEMPLATES };
      mkdirSync(join(root, ".claude"), { recursive: true });
      const settings = join(root, claudePath);
      const cp932 = Buffer.from([0x7b, 0x22, 0x6e, 0x22, 0x3a, 0x22, 0x83, 0x65, 0x83, 0x58, 0x7d]);
      writeFileSync(settings, cp932);
      expect(() => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps)).toThrow(
        "settings.json: invalid UTF-8",
      );
      expect(readFileSync(settings)).toEqual(cp932);
    } finally {
      removeTestTree(root);
    }
  });

  it("U-RTUPD-019: rejects an invalid consumer-only event even when the template omits it", () => {
    const existing = JSON.stringify({ hooks: { CustomEvent: { command: "echo" } } });
    expect(
      mergeHarnessHooks(claudePath, existing, JSON.stringify({ hooks: { Stop: [{ hooks: [] }] } })),
    ).toBeNull();
  });

  it("adds the harness hooks to settings that have none and keeps the consumer's own", () => {
    const result = setup({
      [claudePath]: JSON.stringify({ permissions: { allow: ["Bash(ls:*)"] } }),
      [codexPath]: JSON.stringify({ hooks: { Stop: [ownHook] } }),
    });
    expect(result.written).toEqual(expect.arrayContaining([claudePath, codexPath]));
    expect(JSON.parse(result.text(claudePath)).permissions).toEqual({ allow: ["Bash(ls:*)"] });
    expect(JSON.parse(result.text(codexPath)).hooks.Stop[0]).toEqual(ownHook);
    expect(result.smoke().messages).toEqual([
      expect.stringContaining("setup-smoke - OK (checked=23, failed=0)"),
    ]);
    expect(result.run()).toEqual([]);
  });

  it("keeps partly wired settings and rejects unreadable or unexpected settings untouched", () => {
    const partly = JSON.stringify({
      hooks: { Stop: [{ hooks: [{ command: "node .ut-tdd/bin/ut-tdd.mjs session summary" }] }] },
    });
    expect(setup({ [claudePath]: partly }).text(claudePath)).toBe(partly);
    const cp932Bytes = Buffer.from([
      0x7b, 0x22, 0x6e, 0x22, 0x3a, 0x22, 0x83, 0x65, 0x83, 0x58, 0x22, 0x7d,
    ]);
    for (const text of ["{ // comment\n}", "[]", '{"hooks":[]}']) {
      const deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
      deps.files.set(join("/repo", claudePath), text);
      const before = new Map(deps.files);
      expect(() => emitSetup(planSetup("0-A", { dryRun: false }), deps.templates, deps)).toThrow();
      expect(deps.files).toEqual(before);
    }
    const cp932Deps = mockDeps({ templates: BUILTIN_GITHUB_TEMPLATES });
    cp932Deps.files.set(join("/repo", claudePath), cp932Bytes.toString("utf8"));
    cp932Deps.readBytes = (path) =>
      path.endsWith(claudePath) ? cp932Bytes : Buffer.from(cp932Deps.files.get(path) ?? "", "utf8");
    const cp932Before = new Map(cp932Deps.files);
    expect(() =>
      emitSetup(planSetup("0-A", { dryRun: false }), cp932Deps.templates, cp932Deps),
    ).toThrow();
    expect(cp932Deps.files).toEqual(cp932Before);
  });

  it("smoke accepts an extra consumer hook but rejects a harness hook outside the launcher", () => {
    const result = setup({});
    const settings = JSON.parse(result.text(claudePath));
    const withHook = (command: string) =>
      JSON.stringify({
        ...settings,
        hooks: { ...settings.hooks, Stop: [...settings.hooks.Stop, { hooks: [{ command }] }] },
      });
    result.write(claudePath, withHook("npm run lint"));
    expect(result.smoke().ok).toBe(true);
    result.write(claudePath, withHook("node /opt/ut-tdd/src/cli.ts session summary"));
    expect(result.smoke().messages.join("\n")).toContain("missing portable-hook-paths");
    result.write(claudePath, JSON.stringify({ hooks: { Stop: [ownHook] } }));
    expect(result.smoke().messages.join("\n")).toContain("missing claude-hook:");
  });
});
