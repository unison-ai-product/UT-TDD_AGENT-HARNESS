import ts from "typescript";

const commandBuilders = new Set([
  "addArgument",
  "addHelpText",
  "addOption",
  "alias",
  "allowExcessArguments",
  "allowUnknownOption",
  "argument",
  "arguments",
  "command",
  "createCommand",
  "description",
  "option",
  "requiredOption",
  "summary",
]);

export function createEagerModuleInspector({
  checker,
  executableDeclaration,
  isLocal,
  inspectReference,
  inspectLaunch,
  isSeparateAction,
}: {
  checker: ts.TypeChecker;
  executableDeclaration: (symbol: ts.Symbol | undefined) => ts.Declaration | undefined;
  isLocal: (file: ts.SourceFile) => boolean;
  inspectReference: (node: ts.Node, file: ts.SourceFile) => void;
  inspectLaunch: (node: ts.CallExpression, file: ts.SourceFile) => void;
  isSeparateAction: (node: ts.CallExpression, file: ts.SourceFile) => boolean;
}) {
  const invoked = new Set<ts.Node>();

  function inspectInvoked(node: ts.Node): void {
    if (invoked.has(node) || !isLocal(node.getSourceFile())) return;
    invoked.add(node);

    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node)
    ) {
      node.parameters.forEach(inspectImmediate);
      if (node.body) inspectImmediate(node.body);
      return;
    }
    if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) {
      if (node.initializer) inspectInvoked(node.initializer);
      return;
    }
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      inspectInvoked(node.expression);
      return;
    }
    const declaration = executableDeclaration(callableSymbol(node));
    if (declaration) inspectInvoked(declaration);
  }

  function callableSymbol(node: ts.Node): ts.Symbol | undefined {
    if (ts.isShorthandPropertyAssignment(node)) {
      return checker.getShorthandAssignmentValueSymbol(node);
    }
    if (ts.isElementAccessExpression(node)) {
      const key = node.argumentExpression;
      if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) {
        return checker.getTypeAtLocation(node.expression).getProperty(key.text);
      }
    }
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      return checker.getSymbolAtLocation(node);
    }
    return undefined;
  }

  function importsCommand(node: ts.Node): boolean {
    const binding = checker.getSymbolAtLocation(node)?.declarations?.[0];
    if (!binding || !ts.isImportSpecifier(binding)) return false;
    const owner = binding.parent.parent.parent;
    return (
      (binding.propertyName ?? binding.name).text === "Command" &&
      ts.isImportDeclaration(owner) &&
      ts.isStringLiteral(owner.moduleSpecifier) &&
      owner.moduleSpecifier.text === "commander"
    );
  }

  function isCommandReceiver(node: ts.Expression, seen = new Set<ts.Expression>()): boolean {
    if (seen.has(node)) return false;
    seen.add(node);
    if (ts.isNewExpression(node)) return importsCommand(node.expression);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      return (
        commandBuilders.has(node.expression.name.text) &&
        isCommandReceiver(node.expression.expression, seen)
      );
    }
    if (!ts.isIdentifier(node)) return false;
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (!declaration || (!ts.isVariableDeclaration(declaration) && !ts.isParameter(declaration))) {
      return false;
    }
    const type = declaration.type;
    return (
      (!!type && ts.isTypeReferenceNode(type) && importsCommand(type.typeName)) ||
      (!!declaration.initializer && isCommandReceiver(declaration.initializer, seen))
    );
  }

  function isCommanderAction(callee: ts.Expression): boolean {
    // Source snapshots can lack Commander typings. Resolve its lexical import in that case.
    return (
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === "action" &&
      isCommandReceiver(callee.expression)
    );
  }

  function inspectImmediate(node: ts.Node): void {
    if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return;
    const file = node.getSourceFile();
    inspectReference(node, file);
    if (ts.isCallExpression(node)) {
      inspectLaunch(node, file);
      inspectInvoked(node.expression);
      if (!isSeparateAction(node, file) && !isCommanderAction(node.expression)) {
        node.arguments.forEach(inspectInvoked);
      }
    } else if (ts.isNewExpression(node)) {
      node.arguments?.forEach(inspectInvoked);
    }
    ts.forEachChild(node, inspectImmediate);
  }

  return inspectImmediate;
}
