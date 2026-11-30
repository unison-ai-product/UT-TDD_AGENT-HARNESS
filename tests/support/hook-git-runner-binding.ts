import ts from "typescript";

type RunnerBinding = {
  checker: ts.TypeChecker;
  executableDeclaration: (symbol: ts.Symbol | undefined) => ts.Declaration | undefined;
  isSharedRunner: (declaration: ts.Node | undefined) => boolean;
};

function isAccess(node: ts.Node): node is ts.PropertyAccessExpression | ts.ElementAccessExpression {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
}

function isBindingName(node: ts.Identifier): boolean {
  const { parent } = node;
  return (
    ts.isImportClause(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isExportSpecifier(parent) ||
    (ts.isFunctionDeclaration(parent) && parent.name === node) ||
    (ts.isPropertyAccessExpression(parent) && parent.name === node)
  );
}

/** Only an actual direct invocation can be checked by the runner argv oracle. */
export function sharedRunnerReferenceEscapes(node: ts.Node, binding: RunnerBinding): boolean {
  const { checker, executableDeclaration, isSharedRunner } = binding;
  const { parent } = node;
  if (ts.isIdentifier(node) && isBindingName(node)) return false;
  if (!ts.isIdentifier(node) && !isAccess(node)) {
    return (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      !!node.arguments[0] &&
      moduleExportsRunner(checker.getSymbolAtLocation(node.arguments[0]), binding)
    );
  }
  const symbol =
    ts.isShorthandPropertyAssignment(parent) && parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(parent)
      : checker.getSymbolAtLocation(node);
  if (isSharedRunner(executableDeclaration(symbol))) {
    return !ts.isCallExpression(parent) || parent.expression !== node;
  }
  if (!moduleExportsRunner(symbol, binding)) return false;
  // A namespace can be used to select a static member. Passing/copying the
  // namespace itself, or selecting an unresolved property from it, can escape.
  if (!isAccess(parent) || parent.expression !== node) return true;
  return (
    (ts.isElementAccessExpression(parent) && !ts.isStringLiteralLike(parent.argumentExpression)) ||
    !checker.getSymbolAtLocation(parent)
  );
}

function moduleExportsRunner(symbol: ts.Symbol | undefined, binding: RunnerBinding): boolean {
  if (!symbol) return false;
  const { checker, executableDeclaration, isSharedRunner } = binding;
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  return (
    !!(target.flags & ts.SymbolFlags.ValueModule) &&
    checker.getExportsOfModule(target).some((entry) => isSharedRunner(executableDeclaration(entry)))
  );
}

export function isUnmodifiedRunnerArgv(
  declaration: ts.FunctionDeclaration,
  launchArgv: ts.Identifier,
  checker: ts.TypeChecker,
): boolean {
  const parameter = declaration.parameters[0]?.name;
  if (!declaration.body || !parameter || !ts.isIdentifier(parameter)) return false;
  const symbol = checker.getSymbolAtLocation(parameter);
  if (!symbol || checker.getSymbolAtLocation(launchArgv) !== symbol) return false;

  function escapes(node: ts.Node): true | undefined {
    if (ts.isTypeNode(node)) return undefined;
    if (node !== launchArgv && ts.isIdentifier(node)) {
      const reference =
        ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node);
      if (node.text === "arguments" || reference === symbol) return true;
    }
    return ts.forEachChild(node, escapes);
  }
  return !escapes(declaration.body);
}
