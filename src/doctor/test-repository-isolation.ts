import ts from "typescript";

export type RepositoryReadMode = "head_snapshot" | "isolated_fixture";

export function isProcessReference(node: ts.Expression): boolean {
  if (ts.isIdentifier(node) && node.text === "process") return true;
  if (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "globalThis" &&
    node.name.text === "process"
  )
    return true;
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "require" &&
    node.arguments.length === 1 &&
    ts.isStringLiteralLike(node.arguments[0]) &&
    ["process", "node:process"].includes(node.arguments[0].text)
  );
}

export const REPOSITORY_READ_APIS = new Set([
  "access",
  "accessSync",
  "existsSync",
  "file",
  "lstat",
  "lstatSync",
  "readFile",
  "readFileSync",
  "readdir",
  "readdirSync",
  "stat",
  "statSync",
]);
export const REPOSITORY_WRITE_APIS = new Set([
  "appendFile",
  "appendFileSync",
  "chmod",
  "chmodSync",
  "chown",
  "chownSync",
  "createWriteStream",
  "cp",
  "cpSync",
  "copyFile",
  "copyFileSync",
  "lchmod",
  "lchmodSync",
  "lchown",
  "lchownSync",
  "link",
  "linkSync",
  "lutimes",
  "lutimesSync",
  "mkdir",
  "mkdirSync",
  "mkdtemp",
  "mkdtempSync",
  "open",
  "openSync",
  "rename",
  "renameSync",
  "rm",
  "rmSync",
  "symlink",
  "symlinkSync",
  "truncate",
  "truncateSync",
  "unlink",
  "unlinkSync",
  "utimes",
  "utimesSync",
  "writeFile",
  "writeFileSync",
]);
export const MUTATION_TARGET_ARGS: Readonly<Record<string, readonly number[]>> = {
  "Bun.write": [0],
  appendFile: [0],
  appendFileSync: [0],
  chmod: [0],
  chmodSync: [0],
  chown: [0],
  chownSync: [0],
  createWriteStream: [0],
  cp: [1],
  cpSync: [1],
  copyFile: [1],
  copyFileSync: [1],
  lchmod: [0],
  lchmodSync: [0],
  lchown: [0],
  lchownSync: [0],
  link: [1],
  linkSync: [1],
  lutimes: [0],
  lutimesSync: [0],
  mkdir: [0],
  mkdirSync: [0],
  mkdtemp: [0],
  mkdtempSync: [0],
  rename: [0, 1],
  renameSync: [0, 1],
  rm: [0],
  rmSync: [0],
  truncate: [0],
  truncateSync: [0],
  symlink: [1],
  symlinkSync: [1],
  unlink: [0],
  unlinkSync: [0],
  utimes: [0],
  utimesSync: [0],
  writeFile: [0],
  writeFileSync: [0],
};
// #2237: 移動後の新配置 (dev/・product/) も repository read として数える。
const REPOSITORY_PATH =
  /^(?:\.?(?:\/|\\))?(?:\.claude|\.codex|\.github|\.ut-tdd|dev|docs|product|scripts|skills|src|tests)(?:\/|\\)|^(?:AGENTS\.md|CLAUDE\.md|package\.json|tsconfig\.json|vitest\.config\.ts)$/;

export function staticPath(
  node: ts.Expression,
  paths: ReadonlyMap<string, string> = new Map(),
): string | null {
  if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isIdentifier(node)) return paths.get(node.text) ?? null;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticPath(node.left, paths);
    const right = staticPath(node.right, paths);
    return left !== null && right !== null ? left + right : null;
  }
  if (
    ts.isCallExpression(node) &&
    ((ts.isIdentifier(node.expression) && ["join", "resolve"].includes(node.expression.text)) ||
      (ts.isPropertyAccessExpression(node.expression) &&
        ["join", "resolve"].includes(node.expression.name.text)))
  ) {
    const parts = node.arguments.map((argument) => staticPath(argument, paths));
    return parts.every((part): part is string => part !== null) ? parts.join("/") : null;
  }
  return null;
}

export function memberName(node: ts.Expression): string | null {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return node.argumentExpression.text;
  return null;
}

export function writeApiName(
  node: ts.CallExpression,
  aliases: ReadonlyMap<string, string>,
): string | null {
  const rawName = memberName(node.expression);
  const alias = rawName ? (aliases.get(rawName) ?? rawName) : null;
  if (alias && REPOSITORY_WRITE_APIS.has(alias)) return alias;
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === "Bun" &&
    node.expression.name.text === "write"
  )
    return "Bun.write";
  return null;
}

export function isWriteCapableOpen(node: ts.CallExpression, name: string): boolean {
  if (name === "createWriteStream") return true;
  if (name !== "open" && name !== "openSync") return false;
  const flag = node.arguments[1];
  if (!flag || !ts.isStringLiteralLike(flag)) return true;
  return /[wa+]/.test(flag.text);
}

export function isDirectRepositoryRead(
  node: ts.CallExpression,
  aliases: ReadonlyMap<string, string>,
  paths: ReadonlyMap<string, string>,
): boolean {
  const rawName = memberName(node.expression);
  const name = rawName ? (aliases.get(rawName) ?? rawName) : null;
  const target = node.arguments[0] ? staticPath(node.arguments[0], paths) : null;
  return Boolean(name && REPOSITORY_READ_APIS.has(name) && target && REPOSITORY_PATH.test(target));
}
