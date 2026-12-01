/**
 * 028 (b): `src/derive/regenerate.ts` が環境・cwd・時刻・乱数・locale に触れないことの静的検査。
 * L6 §4 が禁じるのは `process.env` / `process.cwd()` / `node:os` / `Date` / `Math.random` /
 * `crypto.randomUUID` の参照である。同名のローカル識別子 (宣言された `process` など) や、安全な
 * `globalThis.JSON` のような参照は禁じない。別名 (`const { env } = process`、`crypto["randomUUID"]()`)
 * は、参照の形で捕まえる。
 */
import ts from "typescript";

/** 参照が (宣言されていなければ) グローバルを指す識別子。 */
const FORBIDDEN_GLOBALS = new Set(["process", "Date", "performance", "require"]);
/** どの位置 (プロパティ名・文字列の要素アクセス) でも禁じる API 名。 */
const FORBIDDEN_API_NAMES = new Set([
  "localeCompare",
  "randomUUID",
  "randomBytes",
  "randomInt",
  "getRandomValues",
]);
/** `globalThis.<name>` で禁じる名前 (`globalThis.JSON` は可)。 */
const FORBIDDEN_GLOBAL_MEMBERS = new Set([
  ...FORBIDDEN_GLOBALS,
  ...FORBIDDEN_API_NAMES,
  "crypto",
  "Math",
]);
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
  | ts.ImportClause;

function isDeclaration(node: ts.Node): node is Declaration {
  return (
    ts.isVariableDeclaration(node) ||
    ts.isParameter(node) ||
    ts.isBindingElement(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isImportSpecifier(node) ||
    ts.isNamespaceImport(node) ||
    ts.isImportClause(node)
  );
}

function declaredNames(file: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (isDeclaration(node) && node.name && ts.isIdentifier(node.name)) names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

export function forbiddenReferences(source: string): string[] {
  const file = ts.createSourceFile("regenerate.ts", source, ts.ScriptTarget.Latest, true);
  const declared = declaredNames(file);
  const found = new Set<string>();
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
      if (ts.isStringLiteralLike(arg)) {
        if (FORBIDDEN_API_NAMES.has(arg.text) || FORBIDDEN_GLOBAL_MEMBERS.has(arg.text))
          found.add(`["${arg.text}"]`);
      } else if (
        ts.isIdentifier(node.expression) &&
        COMPUTED_ACCESS_TARGETS.has(node.expression.text)
      ) {
        found.add(`${node.expression.text}[computed]`);
      }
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
          !declared.has(node.text)
        )
          found.add(node.text);
        if (node.text === "globalThis" && !isMemberName) {
          const safeMember =
            ts.isPropertyAccessExpression(parent) &&
            parent.expression === node &&
            !FORBIDDEN_GLOBAL_MEMBERS.has(parent.name.text);
          if (!safeMember) found.add("globalThis");
        }
        if (node.text === "Math" && !isMemberName) {
          const plainMember =
            ts.isPropertyAccessExpression(parent) &&
            parent.expression === node &&
            parent.name.text !== "random";
          if (!plainMember) found.add("Math.random");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found].sort();
}
