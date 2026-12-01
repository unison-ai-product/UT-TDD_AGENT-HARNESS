/**
 * 028 (b): `src/derive/regenerate.ts` が環境・cwd・時刻・乱数・locale に触れないことの静的検査。
 * L6 §4 が禁じるのは `process.env` / `process.cwd()` / `node:os` / `Date` / `Math.random` /
 * `crypto.randomUUID` / `localeCompare` の参照である。
 * - スコープを解決する: 参照位置から外側へ辿り、宣言が見つかればローカル (例: 引数の `process`) とする。
 *   別の関数の引数宣言では、本物のグローバル参照を隠せない。
 * - `crypto` の import 別名 (`import * as c from "node:crypto"`) の computed 参照 (`c[k]()`) を捕まえる。
 * - 禁じないもの: `globalThis.Math.max`、`Math["max"]`、`data["process"]` のような、禁止 API を指さない参照。
 */
import ts from "typescript";

/** 参照が (ローカルに宣言されていなければ) グローバルを指す識別子。 */
const FORBIDDEN_GLOBALS = new Set(["process", "Date", "performance", "require"]);
/** どの位置 (プロパティ名・文字列の要素アクセス) でも禁じる API 名。 */
const FORBIDDEN_API_NAMES = new Set([
  "localeCompare",
  "randomUUID",
  "randomBytes",
  "randomInt",
  "getRandomValues",
]);
/** `globalThis.<name>` で禁じる名前 (`globalThis.JSON`・`globalThis.Math.max` は可)。 */
const FORBIDDEN_GLOBAL_MEMBERS = new Set([...FORBIDDEN_GLOBALS, ...FORBIDDEN_API_NAMES, "crypto"]);
const COMPUTED_ACCESS_TARGETS = new Set(["globalThis", "process", "Math", "crypto"]);
const FORBIDDEN_MODULES = new Set(["os", "process", "child_process", "worker_threads", "vm"]);

type Declaration =
  | ts.VariableDeclaration
  | ts.ParameterDeclaration
  | ts.BindingElement
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.ImportSpecifier
  | ts.NamespaceImport
  | ts.ImportClause
  | ts.ImportEqualsDeclaration;

function isDeclaration(node: ts.Node): node is Declaration {
  return (
    ts.isVariableDeclaration(node) ||
    ts.isParameter(node) ||
    ts.isBindingElement(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isImportSpecifier(node) ||
    ts.isNamespaceImport(node) ||
    ts.isImportClause(node) ||
    ts.isImportEqualsDeclaration(node)
  );
}

const isFunctionLike = (node: ts.Node): boolean => ts.isFunctionLike(node) && !ts.isTypeNode(node);
const isBlockScope = (node: ts.Node): boolean =>
  ts.isBlock(node) ||
  ts.isSourceFile(node) ||
  ts.isCaseBlock(node) ||
  ts.isModuleBlock(node) ||
  ts.isForStatement(node) ||
  ts.isForInStatement(node) ||
  ts.isForOfStatement(node) ||
  ts.isCatchClause(node);

function ancestor(node: ts.Node, test: (n: ts.Node) => boolean): ts.Node {
  let current: ts.Node | undefined = node.parent;
  while (current && !test(current)) current = current.parent;
  return current ?? node.getSourceFile();
}

/** 宣言が束縛されるスコープの node。 */
function declaringScope(declaration: Declaration): ts.Node {
  if (
    ts.isImportSpecifier(declaration) ||
    ts.isNamespaceImport(declaration) ||
    ts.isImportClause(declaration) ||
    ts.isImportEqualsDeclaration(declaration)
  )
    return declaration.getSourceFile();
  if (ts.isFunctionDeclaration(declaration) || ts.isClassDeclaration(declaration))
    return ancestor(declaration, isBlockScope);
  let root: ts.Node = declaration;
  while (root.parent && !ts.isVariableDeclaration(root) && !ts.isParameter(root))
    root = root.parent;
  if (ts.isParameter(root)) return root.parent;
  const list = root.parent;
  if (ts.isVariableDeclarationList(list) && list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))
    return ancestor(root, isBlockScope);
  return ancestor(root, (n) => isFunctionLike(n) || ts.isSourceFile(n));
}

function collectScopes(file: ts.SourceFile): Map<ts.Node, Set<string>> {
  const scopes = new Map<ts.Node, Set<string>>();
  const add = (scope: ts.Node, name: string) => {
    const names = scopes.get(scope) ?? new Set<string>();
    names.add(name);
    scopes.set(scope, names);
  };
  const visit = (node: ts.Node): void => {
    if (isDeclaration(node) && node.name && ts.isIdentifier(node.name))
      add(declaringScope(node), node.name.text);
    if ((ts.isFunctionExpression(node) || ts.isClassExpression(node)) && node.name)
      add(node, node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return scopes;
}

function resolvesLocally(
  node: ts.Identifier,
  scopes: Map<ts.Node, Set<string>>,
  declarationName: boolean,
): boolean {
  let current: ts.Node | undefined = declarationName ? node.parent?.parent : node.parent;
  while (current) {
    if (scopes.get(current)?.has(node.text)) return true;
    current = current.parent;
  }
  return false;
}

export function forbiddenReferences(source: string): string[] {
  const file = ts.createSourceFile("regenerate.ts", source, ts.ScriptTarget.Latest, true);
  const scopes = collectScopes(file);
  const cryptoAliases = new Set<string>();
  const found = new Set<string>();
  const collectAliases = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text.replace(/^node:/, "");
      const clause = node.importClause;
      if (spec === "crypto" && clause) {
        if (clause.name) cryptoAliases.add(clause.name.text);
        if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings))
          cryptoAliases.add(clause.namedBindings.name.text);
      }
    }
    ts.forEachChild(node, collectAliases);
  };
  collectAliases(file);

  const isGlobalThis = (node: ts.Node): boolean =>
    ts.isIdentifier(node) && node.text === "globalThis";
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const spec = node.moduleSpecifier.text.replace(/^node:/, "");
      if (FORBIDDEN_MODULES.has(spec)) found.add(`import:${spec}`);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      found.add("dynamic-import");
    if (ts.isElementAccessExpression(node)) {
      const arg = node.argumentExpression;
      const target = node.expression;
      if (ts.isStringLiteralLike(arg)) {
        if (FORBIDDEN_API_NAMES.has(arg.text)) found.add(`["${arg.text}"]`);
        else if (isGlobalThis(target) && FORBIDDEN_GLOBAL_MEMBERS.has(arg.text))
          found.add(`["${arg.text}"]`);
        else if (ts.isIdentifier(target) && target.text === "Math" && arg.text === "random")
          found.add("Math.random");
      } else if (
        ts.isIdentifier(target) &&
        (COMPUTED_ACCESS_TARGETS.has(target.text) || cryptoAliases.has(target.text))
      ) {
        found.add(`${target.text}[computed]`);
      }
    }
    if (ts.isPropertyAccessExpression(node)) {
      // globalThis.Math.random
      if (
        node.name.text === "random" &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "Math" &&
        isGlobalThis(node.expression.expression)
      )
        found.add("Math.random");
    }
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const isDeclarationName = isDeclaration(parent) && parent.name === node;
      const isMemberName = ts.isPropertyAccessExpression(parent) && parent.name === node;
      const isPropertyKey =
        (ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent)) && parent.name === node;
      if (!isDeclarationName) {
        if (FORBIDDEN_API_NAMES.has(node.text) && !isPropertyKey) found.add(node.text);
        if (
          !isMemberName &&
          !isPropertyKey &&
          FORBIDDEN_GLOBALS.has(node.text) &&
          !resolvesLocally(node, scopes, false)
        )
          found.add(node.text);
        if (node.text === "globalThis" && !isMemberName) {
          const safeMember =
            (ts.isPropertyAccessExpression(parent) &&
              parent.expression === node &&
              !FORBIDDEN_GLOBAL_MEMBERS.has(parent.name.text)) ||
            (ts.isElementAccessExpression(parent) &&
              parent.expression === node &&
              ts.isStringLiteralLike(parent.argumentExpression) &&
              !FORBIDDEN_GLOBAL_MEMBERS.has(parent.argumentExpression.text));
          if (!safeMember) found.add("globalThis");
        }
        if (node.text === "Math" && !isMemberName && !resolvesLocally(node, scopes, false)) {
          const plainMember =
            (ts.isPropertyAccessExpression(parent) &&
              parent.expression === node &&
              parent.name.text !== "random") ||
            (ts.isElementAccessExpression(parent) &&
              parent.expression === node &&
              ts.isStringLiteralLike(parent.argumentExpression) &&
              parent.argumentExpression.text !== "random");
          if (!plainMember && !found.has("Math.random")) found.add("Math.random");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found].sort();
}
