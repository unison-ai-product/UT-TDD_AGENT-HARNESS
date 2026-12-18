import "../src/runtime/windows-hide.ts";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { buildNodeAliasSources } from "../src/setup/pack-build-aliases.ts";

const root = resolve(process.env.UT_TDD_REPO_ROOT ?? process.cwd());
const output = resolve(process.argv[2] ?? resolve(root, "dist/node-generations/manual/ut-tdd.mjs"));
const metafile = resolve(process.argv[3] ?? `${output}.metafile.json`);

if (process.version !== "v24.22.3") {
  throw new Error(`reviewed Node required: v24.22.3 (got ${process.version})`);
}
const trackedPaths = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\0")
  .filter(Boolean);
const alias = Object.fromEntries(
  Object.entries(buildNodeAliasSources(trackedPaths)).map(([name, path]) => [name, resolve(root, path)]),
);
await mkdir(dirname(output), { recursive: true });
const temporary = `${output}.staging-${process.pid}`;
try {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [resolve(root, "src/cli.ts")],
    outfile: temporary,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    loader: { ".md": "text", ".yaml": "text", ".yml": "text", ".json": "text" },
    alias,
    define: { __UT_TDD_BUNDLED__: "true" },
    // commander is CommonJS and uses a dynamic builtin require. Provide the
    // Node ESM bridge so the sealed output is executable by the Node authority.
    banner: {
      js: 'import { createRequire as __nodeCreateRequire } from "node:module"; import { fileURLToPath as __nodeFileURLToPath } from "node:url"; import { dirname as __nodeDirname } from "node:path"; const require = __nodeCreateRequire(import.meta.url); const __filename = __nodeFileURLToPath(import.meta.url); const __dirname = __nodeDirname(__filename);',
    },
    metafile: true,
    sourcemap: false,
  });
  if (!result.metafile) throw new Error("authoritative Node builder did not produce metafile");
  await writeFile(metafile, `${JSON.stringify(result.metafile)}\n`, "utf8");
  await rename(temporary, output);
} finally {
  await rm(temporary, { force: true });
}
await readFile(output);
