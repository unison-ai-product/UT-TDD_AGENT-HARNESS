import ts from "typescript";

export const argumentExecutors = new Set(["execFile", "execFileSync", "spawn", "spawnSync"]);
export const shellExecutors = new Set(["exec", "execSync"]);

const childProcessModules = new Set(["node:child_process", "child_process"]);
const moduleLoaders = new Set(["node:module", "module"]);
const namespace = "namespace";
const unresolvedMember = "unresolved-member";

export function literal(node: ts.Node | undefined): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

export function isChildProcessModule(node: ts.Expression | undefined): boolean {
  return childProcessModules.has(literal(node) ?? "");
}

function isAccess(node: ts.Node): node is ts.PropertyAccessExpression | ts.ElementAccessExpression {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
}

function transparent(
  node: ts.Node,
): node is
  | ts.AsExpression
  | ts.TypeAssertion
  | ts.SatisfiesExpression
  | ts.ParenthesizedExpression
  | ts.NonNullExpression {
  return (
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node)
  );
}

function outerUse(node: ts.Expression): ts.Expression {
  let current = node;
  while (transparent(current.parent) && current.parent.expression === current)
    current = current.parent;
  return current;
}

function namedImport(
  node: ts.Declaration,
): node is ts.ImportSpecifier | ts.NamespaceImport | ts.ImportClause | ts.ExportSpecifier {
  return (
    ts.isImportSpecifier(node) ||
    ts.isNamespaceImport(node) ||
    ts.isImportClause(node) ||
    ts.isExportSpecifier(node)
  );
}

function importOwner(node: ts.Node): ts.ImportDeclaration | ts.ExportDeclaration | undefined {
  let current: ts.Node | undefined = node;
  while (current && !ts.isImportDeclaration(current) && !ts.isExportDeclaration(current)) {
    current = current.parent;
  }
  return current;
}

function isLocalAlias(declaration: ts.VariableDeclaration): boolean {
  return (
    ts.isIdentifier(declaration.name) &&
    ts.isVariableDeclarationList(declaration.parent) &&
    (declaration.parent.flags & ts.NodeFlags.Const) !== 0 &&
    (!ts.isVariableStatement(declaration.parent.parent) ||
      !declaration.parent.parent.modifiers?.some(
        (token) => token.kind === ts.SyntaxKind.ExportKeyword,
      ))
  );
}

function isLocalBindingElement(declaration: ts.BindingElement): boolean {
  const pattern = declaration.parent;
  if (!ts.isObjectBindingPattern(pattern) || !ts.isVariableDeclaration(pattern.parent))
    return false;
  const variable = pattern.parent;
  return (
    ts.isVariableDeclarationList(variable.parent) &&
    (variable.parent.flags & ts.NodeFlags.Const) !== 0 &&
    (!ts.isVariableStatement(variable.parent.parent) ||
      !variable.parent.parent.modifiers?.some(
        (token) => token.kind === ts.SyntaxKind.ExportKeyword,
      ))
  );
}

function isProcessBuiltinModuleLoad(
  node: ts.CallExpression,
  modules: ReadonlySet<string>,
): boolean {
  const callee = node.expression;
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === "getBuiltinModule" &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === "process" &&
    modules.has(literal(node.arguments[0]) ?? "")
  );
}

export function childProcessBindings(checker: ts.TypeChecker) {
  function executableDeclaration(symbol: ts.Symbol | undefined): ts.Declaration | undefined {
    if (!symbol) return undefined;
    const binding = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    return (
      binding.declarations?.find((entry) => ts.isFunctionDeclaration(entry) && entry.body) ??
      binding.valueDeclaration
    );
  }

  function exportDeclaration(node: ts.Node): ts.Declaration | undefined {
    return executableDeclaration(checker.getSymbolAtLocation(node));
  }

  function resolveBinding(
    expression: ts.Expression,
    modules: ReadonlySet<string>,
    inheritedMember?: string,
    seen = new Set<ts.Symbol>(),
  ): string | undefined {
    if (transparent(expression))
      return resolveBinding(expression.expression, modules, inheritedMember, seen);
    if (ts.isCallExpression(expression) && isProcessBuiltinModuleLoad(expression, modules))
      return inheritedMember ?? namespace;
    if (isAccess(expression)) {
      const member = ts.isPropertyAccessExpression(expression)
        ? expression.name.text
        : (literal(expression.argumentExpression) ?? unresolvedMember);
      return resolveBinding(
        expression.expression,
        modules,
        inheritedMember ? unresolvedMember : member,
        seen,
      );
    }
    const symbol = checker.getSymbolAtLocation(expression);
    if (!symbol || seen.has(symbol)) return undefined;
    seen.add(symbol);
    return memberOfSymbol(symbol, modules, inheritedMember, seen);
  }

  function memberOfSymbol(
    symbol: ts.Symbol,
    modules: ReadonlySet<string>,
    member: string | undefined,
    seen: Set<ts.Symbol>,
  ): string | undefined {
    for (const declaration of symbol.declarations ?? []) {
      if (namedImport(declaration)) {
        const specifier = importOwner(declaration)?.moduleSpecifier;
        if (modules.has(literal(specifier) ?? "")) {
          return ts.isImportSpecifier(declaration) || ts.isExportSpecifier(declaration)
            ? member
              ? unresolvedMember
              : (declaration.propertyName ?? declaration.name).text
            : (member ?? namespace);
        }
        const alias = checker.getImmediateAliasedSymbol(symbol);
        if (alias && !seen.has(alias)) {
          seen.add(alias);
          const resolved = memberOfSymbol(alias, modules, member, seen);
          if (resolved) return resolved;
        }
      }
      if (
        ts.isVariableDeclaration(declaration) &&
        declaration.initializer &&
        isLocalAlias(declaration)
      ) {
        const resolved = resolveBinding(declaration.initializer, modules, member, seen);
        if (resolved) return resolved;
      }
      if (ts.isBindingElement(declaration) && isLocalBindingElement(declaration)) {
        const pattern = declaration.parent;
        if (!ts.isObjectBindingPattern(pattern) || !ts.isVariableDeclaration(pattern.parent))
          continue;
        const initializer = pattern.parent.initializer;
        if (!initializer) continue;
        const property = declaration.propertyName ?? declaration.name;
        const sourceMember = ts.isIdentifier(property)
          ? property.text
          : (literal(property) ?? unresolvedMember);
        const resolved = resolveBinding(
          initializer,
          modules,
          member ? unresolvedMember : sourceMember,
          seen,
        );
        if (resolved) return resolved;
      }
    }
    return undefined;
  }

  function executorName(node: ts.Expression): string | undefined {
    return resolveBinding(node, childProcessModules);
  }

  function isRequire(node: ts.Expression, seen = new Set<ts.Expression>()): boolean {
    if (seen.has(node)) return false;
    seen.add(node);
    if (transparent(node)) return isRequire(node.expression, seen);
    if (ts.isIdentifier(node) && node.text === "require") return true;
    if (ts.isCallExpression(node)) {
      return resolveBinding(node.expression, moduleLoaders) === "createRequire";
    }
    const declaration = exportDeclaration(node);
    return (
      !!declaration &&
      ts.isVariableDeclaration(declaration) &&
      !!declaration.initializer &&
      isRequire(declaration.initializer, seen)
    );
  }

  function unresolvedLoad(node: ts.CallExpression): boolean {
    const specifier = literal(node.arguments[0]);
    if (
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "getBuiltinModule" &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "process"
    )
      return specifier === undefined || childProcessModules.has(specifier);
    if (specifier !== undefined && !childProcessModules.has(specifier)) return false;
    return node.expression.kind === ts.SyntaxKind.ImportKeyword || isRequire(node.expression);
  }

  function unresolvedReference(node: ts.Node, path: string): boolean {
    if (!ts.isIdentifier(node) && !isAccess(node)) return false;
    const use = outerUse(node);
    const parent = use.parent;
    if (ts.isIdentifier(node)) {
      const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration as
        | ts.NamedDeclaration
        | undefined;
      if (declaration?.name === node || (isAccess(parent) && parent.expression !== node))
        return false;
    }
    if (isAccess(parent) && parent.expression === use) return false;
    const name = executorName(node);
    if (!name) return false;
    if (name === unresolvedMember) return true;
    if (name !== namespace && !argumentExecutors.has(name) && !shellExecutors.has(name))
      return false;
    if (ts.isCallExpression(parent) && parent.expression === use) return name === namespace;
    if (ts.isVariableDeclaration(parent) && parent.initializer === use && isLocalAlias(parent))
      return false;

    // The Windows shim supplies the module to its existing windowsHide adapter at startup.
    if (
      path === "src/runtime/windows-hide.ts" &&
      name === namespace &&
      ts.isIdentifier(node) &&
      node.text === "childProcess" &&
      ts.isCallExpression(parent) &&
      ts.isIdentifier(parent.expression) &&
      parent.expression.text === "applyWindowsHideDefault" &&
      parent.arguments.length === 1 &&
      parent.arguments[0] === use
    )
      return false;

    return true;
  }

  return {
    executorName,
    unresolvedLoad,
    unresolvedReference,
    exportDeclaration,
    executableDeclaration,
  };
}
