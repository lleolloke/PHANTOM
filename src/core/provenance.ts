import {
  Node,
  SyntaxKind,
  type Identifier,
} from 'ts-morph';

/**
 * Where an identifier comes from. Effect detection uses this to avoid treating
 * a shadowing parameter, local variable, or unrelated import as a well-known
 * global such as `fetch` or `alert`.
 */
export type IdentifierOrigin =
  | 'global'
  | 'import'
  | 'require'
  | 'local'
  | 'unknown';

export interface IdentifierProvenance {
  origin: IdentifierOrigin;
  declarations: Node[];
  /** Module specifier for `import`/`require` origins. */
  moduleSpecifier?: string;
  /** Name of a call used to initialize a local binding (e.g. `useNavigate`). */
  initializerCall?: string;
}

function importDeclarationOf(node: Node): Node | undefined {
  return node.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
}

function isImportLike(node: Node): boolean {
  if (node.getKind() === SyntaxKind.ImportEqualsDeclaration) return true;
  return importDeclarationOf(node) !== undefined;
}

/** True when a binding name (identifier or destructuring pattern) binds `name`. */
function bindsName(nameNode: Node | undefined, name: string): boolean {
  if (!nameNode) return false;
  if (Node.isIdentifier(nameNode)) return nameNode.getText() === name;
  return nameNode
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .some((identifier) => identifier.getText() === name);
}

function requireModule(node: Node | undefined): string | undefined {
  if (!node) return undefined;

  if (Node.isParenthesizedExpression(node) || Node.isAsExpression(node)) {
    return requireModule(node.getExpression());
  }
  if (Node.isAwaitExpression(node)) {
    return requireModule(node.getExpression());
  }
  if (!Node.isCallExpression(node)) return undefined;

  const callee = node.getExpression();
  if (!Node.isIdentifier(callee) || callee.getText() !== 'require') {
    return undefined;
  }
  const argument = node.getArguments()[0];
  if (argument && Node.isStringLiteral(argument)) {
    return argument.getLiteralValue();
  }
  return undefined;
}

function calledFunctionName(node: Node | undefined): string | undefined {
  if (!node) return undefined;

  if (
    Node.isParenthesizedExpression(node) ||
    Node.isAsExpression(node) ||
    Node.isNonNullExpression(node)
  ) {
    return calledFunctionName(node.getExpression());
  }
  if (!Node.isCallExpression(node)) return undefined;

  return node.getExpression().getText();
}

/**
 * Conservative fallback used only when ts-morph cannot resolve a symbol. It
 * looks for a same-named binding in the lexical scope chain. Finding any local
 * binding makes the identifier "local" so effect detection fails closed.
 */
function hasLexicalBinding(identifier: Identifier): boolean {
  const name = identifier.getText();
  let current: Node | undefined = identifier.getParent();

  while (current) {
    if (
      Node.isArrowFunction(current) ||
      Node.isFunctionExpression(current) ||
      Node.isFunctionDeclaration(current) ||
      Node.isMethodDeclaration(current) ||
      Node.isConstructorDeclaration(current) ||
      Node.isGetAccessorDeclaration(current) ||
      Node.isSetAccessorDeclaration(current)
    ) {
      for (const parameter of current.getParameters()) {
        if (bindsName(parameter.getNameNode(), name)) return true;
      }
    }

    if (
      Node.isBlock(current) ||
      Node.isSourceFile(current) ||
      Node.isModuleBlock(current)
    ) {
      for (const statement of current.getStatements()) {
        if (Node.isVariableStatement(statement)) {
          if (
            statement
              .getDeclarations()
              .some((declaration) => bindsName(declaration.getNameNode(), name))
          ) {
            return true;
          }
        }
        if (
          Node.isFunctionDeclaration(statement) &&
          statement.getName() === name
        ) {
          return true;
        }
        if (
          Node.isClassDeclaration(statement) &&
          statement.getName() === name
        ) {
          return true;
        }
      }
    }

    current = current.getParent();
  }

  return identifier
    .getSourceFile()
    .getImportDeclarations()
    .some((declaration) => {
      if (declaration.getDefaultImport()?.getText() === name) return true;
      if (declaration.getNamespaceImport()?.getText() === name) return true;
      return declaration
        .getNamedImports()
        .some(
          (named) =>
            (named.getAliasNode()?.getText() ?? named.getName()) === name,
        );
    });
}

/**
 * Classifies an identifier using its resolved symbol declarations. Declarations
 * in `.d.ts` files (standard library or dependency typings) count as global;
 * anything declared in scanned source is a local binding.
 */
export function describeIdentifier(
  identifier: Identifier,
): IdentifierProvenance {
  const declarations = identifier.getSymbol()?.getDeclarations() ?? [];

  if (declarations.length === 0) {
    return {
      origin: hasLexicalBinding(identifier) ? 'local' : 'unknown',
      declarations,
    };
  }

  let sawGlobal = false;
  let sawImport = false;
  let sawRequire = false;
  let sawLocal = false;
  let moduleSpecifier: string | undefined;
  let initializerCall: string | undefined;

  for (const declaration of declarations) {
    if (declaration.getSourceFile().isDeclarationFile()) {
      sawGlobal = true;
      continue;
    }

    if (isImportLike(declaration)) {
      sawImport = true;
      const importDeclaration = importDeclarationOf(declaration);
      if (importDeclaration && Node.isImportDeclaration(importDeclaration)) {
        moduleSpecifier = importDeclaration.getModuleSpecifierValue();
      } else if (Node.isImportEqualsDeclaration(declaration)) {
        const reference = declaration.getModuleReference();
        if (Node.isExternalModuleReference(reference)) {
          const expression = reference.getExpression();
          if (expression && Node.isStringLiteral(expression)) {
            moduleSpecifier = expression.getLiteralValue();
          }
        }
      }
      continue;
    }

    if (Node.isVariableDeclaration(declaration)) {
      const required = requireModule(declaration.getInitializer());
      if (required) {
        sawRequire = true;
        moduleSpecifier = required;
        continue;
      }
      const call = calledFunctionName(declaration.getInitializer());
      if (call && !initializerCall) initializerCall = call;
    }

    sawLocal = true;
  }

  if (sawLocal) {
    return { origin: 'local', declarations, initializerCall };
  }
  if (sawImport) {
    return { origin: 'import', declarations, moduleSpecifier };
  }
  if (sawRequire) {
    return { origin: 'require', declarations, moduleSpecifier };
  }
  if (sawGlobal) {
    return { origin: 'global', declarations };
  }
  return { origin: 'unknown', declarations };
}

/** True when the identifier is an unshadowed global or an unresolved symbol. */
export function isGlobalIdentifier(identifier: Identifier): boolean {
  const provenance = describeIdentifier(identifier);
  return provenance.origin === 'global' || provenance.origin === 'unknown';
}

/** True when the identifier comes from an import/require of `moduleName`. */
export function isImportedFrom(
  identifier: Identifier,
  moduleName: string,
): boolean {
  const provenance = describeIdentifier(identifier);
  return (
    (provenance.origin === 'import' || provenance.origin === 'require') &&
    provenance.moduleSpecifier === moduleName
  );
}

/**
 * Navigation helpers are commonly local variables from `useNavigate()` or
 * `useRouter()`. Those are accepted, but a parameter or unrelated local
 * function with the same name is not.
 */
export function isNavigationBinding(identifier: Identifier): boolean {
  const provenance = describeIdentifier(identifier);
  if (
    provenance.origin === 'global' ||
    provenance.origin === 'unknown' ||
    provenance.origin === 'import'
  ) {
    return true;
  }
  if (provenance.origin === 'local') {
    const call = provenance.initializerCall ?? '';
    return /(?:^|\.)(?:useNavigate|useRouter)$/.test(call);
  }
  return false;
}
