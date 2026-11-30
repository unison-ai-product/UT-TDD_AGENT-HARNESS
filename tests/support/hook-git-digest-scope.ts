import ts from "typescript";
import { literal } from "./hook-child-process-bindings.ts";

export function createSessionDigestScope(
  checker: ts.TypeChecker,
  pathOf: (file: ts.SourceFile) => string,
) {
  function localDigestCall(
    use: ts.Node,
    declaration: ts.Declaration,
  ): declaration is ts.FunctionDeclaration {
    if (
      !ts.isFunctionDeclaration(declaration) ||
      declaration.name?.text !== "selectSessionStartDigest" ||
      pathOf(declaration.getSourceFile()) !== "src/handover/session-start-digest.ts" ||
      !ts.isCallExpression(use.parent) ||
      use.parent.expression !== use
    )
      return false;
    const input = use.parent.arguments[2];
    if (!input || !ts.isObjectLiteralExpression(input)) return false;
    if (
      input.properties.some(
        (prop) =>
          (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) ||
          ts.isComputedPropertyName(prop.name) ||
          literal(prop.name) === "__proto__" ||
          prop.name.getText() === "__proto__",
      )
    )
      return false;
    const options = input.properties.filter(
      (prop) => prop.name?.getText() === "externalObservationsStatus",
    );
    const [status] = options;
    return (
      !!status &&
      options.length === 1 &&
      ts.isPropertyAssignment(status) &&
      literal(status.initializer) === "not_checked"
    );
  }

  function skipsExternalObservations(
    node: ts.ConditionalExpression,
    digest: ts.FunctionDeclaration,
  ): boolean {
    const condition = node.condition;
    if (
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.BarBarToken
    )
      return false;
    const parameter = digest.parameters[2]?.name;
    const db = digest.parameters[0]?.name;
    if (!parameter || !db || !ts.isIdentifier(parameter) || !ts.isIdentifier(db) || !digest.body)
      return false;

    const parameterSymbol = checker.getSymbolAtLocation(parameter);
    function matches(
      guard: ts.Expression,
      owner: ts.Symbol | undefined,
      property: string,
      value: string,
    ): boolean {
      return (
        !!owner &&
        ts.isBinaryExpression(guard) &&
        guard.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
        ts.isPropertyAccessExpression(guard.left) &&
        guard.left.name.text === property &&
        checker.getSymbolAtLocation(guard.left.expression) === owner &&
        literal(guard.right) === value
      );
    }
    const guards = [condition.left, condition.right];
    if (
      !guards.some((guard) =>
        matches(guard, parameterSymbol, "externalObservationsStatus", "not_checked"),
      ) ||
      !guards.some((guard) => matches(guard, checker.getSymbolAtLocation(db), "path", ":memory:"))
    )
      return false;

    // Before this guard the options may only be read via the current defaulted data fields.
    let dataReadsOnly = true;
    function inspectEarlierUse(use: ts.Node): void {
      if (!dataReadsOnly || use.getStart() >= node.getStart()) return;
      if (ts.isIdentifier(use) && checker.getSymbolAtLocation(use) === parameterSymbol) {
        const access = use.parent;
        dataReadsOnly =
          ts.isPropertyAccessExpression(access) &&
          access.expression === use &&
          ts.isBinaryExpression(access.parent) &&
          access.parent.left === access &&
          access.parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken;
      }
      ts.forEachChild(use, inspectEarlierUse);
    }
    inspectEarlierUse(digest.body);
    return dataReadsOnly;
  }

  return { localDigestCall, skipsExternalObservations };
}
