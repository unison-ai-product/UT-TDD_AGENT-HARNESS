/**
 * 028 (b): `src/derive/regenerate.ts` が環境・cwd・時刻・乱数・locale に触れないことの静的検査。
 * 識別子の別名 (`const { env, cwd } = process`、`import * as c from "node:crypto"`) でも見逃さないよう、
 * 禁止する識別子 (randomUUID など) と import を、使われ方によらず 1 件でもあれば報告する。
 * crypto は import の形 (namespace・named・type) によらず許し、乱数の API の参照だけを禁じる。
 */
import ts from "typescript";

const FORBIDDEN_IDENTIFIERS = new Set([
  "process",
  "globalThis",
  "Date",
  "performance",
  "localeCompare",
  "randomUUID",
  "randomBytes",
  "randomInt",
  "getRandomValues",
  "require",
]);
const FORBIDDEN_MODULES = new Set(["os", "process", "child_process", "worker_threads", "vm"]);

export function forbiddenReferences(source: string): string[] {
  const file = ts.createSourceFile("regenerate.ts", source, ts.ScriptTarget.Latest, true);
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
    if (ts.isIdentifier(node)) {
      if (FORBIDDEN_IDENTIFIERS.has(node.text)) found.add(node.text);
      if (node.text === "Math") {
        const parent = node.parent;
        const plainMember =
          ts.isPropertyAccessExpression(parent) &&
          parent.expression === node &&
          parent.name.text !== "random";
        if (!plainMember) found.add("Math.random");
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found].sort();
}
