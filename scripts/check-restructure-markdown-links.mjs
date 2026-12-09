#!/usr/bin/env node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkMarkdownLinkDiff } from "../src/restructure/markdown-link-check.ts";
import { loadMoveTableInput } from "../src/restructure/move-table-input.ts";

const FLAGS = [
  "--base-commit",
  "--exact-head",
  "--codemod-commit",
  "--move-table",
  "--move-table-sha256",
];

function parse(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (!FLAGS.includes(flag) || Object.hasOwn(options, flag))
      throw new Error(`unknown or duplicate argument: ${flag}`);
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value`);
    options[flag] = value;
    index += 1;
  }
  const missing = FLAGS.filter((flag) => !options[flag]);
  if (missing.length) throw new Error(`required arguments: ${missing.join(", ")}`);
  return options;
}

export function main(args = process.argv.slice(2)) {
  let options;
  try {
    options = parse(args);
    const repoRoot = process.cwd();
    const table = loadMoveTableInput({
      repo: repoRoot,
      baseCommit: options["--base-commit"],
      codemodCommit: options["--codemod-commit"],
      moveTablePath: options["--move-table"],
      expectedSha256: options["--move-table-sha256"],
    });
    const result = checkMarkdownLinkDiff({
      repoRoot,
      baseCommit: table.baseCommit,
      head: options["--exact-head"],
      moves: table.moves,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    process.stderr.write(
      `restructure-markdown-links: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 2;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
