import {
  Node,
  SyntaxKind,
  type FunctionDeclaration,
  type FunctionExpression,
  type ArrowFunction,
  type Identifier,
  type SourceFile,
  type VariableStatement,
} from 'ts-morph';
import type { FindingDraft } from './findings.js';
import { detectHttpCall, type DetectedHttpCall, type HttpContext } from './http.js';
import { truncate } from './events.js';
type FunctionNode = ArrowFunction | FunctionExpression | FunctionDeclaration;

interface Candidate {
  name: string;
  nameNode: Identifier;
  node: FunctionNode;
  sourceFile: SourceFile;
  file: string;
  exported: boolean;
  httpCalls: DetectedHttpCall[];
}

export interface UnusedHelperOptions {
  sourceFiles: SourceFile[];
  relativePaths: Map<SourceFile, string>;
  httpContexts: Map<SourceFile, HttpContext>;
  /** Next.js API route files; framework entry points are never flagged. */
  apiRouteFiles: Set<string>;
  identifierIndex: Map<string, Identifier[]>;
}

function isFunctionLike(node: Node): boolean {
  return (
    Node.isArrowFunction(node) ||
    Node.isFunctionExpression(node) ||
    Node.isFunctionDeclaration(node) ||
    Node.isMethodDeclaration(node)
  );
}

function unwrapFunction(initializer: Node | undefined): FunctionNode | undefined {
  if (!initializer) return undefined;
  if (Node.isParenthesizedExpression(initializer)) {
    return unwrapFunction(initializer.getExpression());
  }
  if (
    Node.isArrowFunction(initializer) ||
    Node.isFunctionExpression(initializer) ||
    Node.isFunctionDeclaration(initializer)
  ) {
    return initializer;
  }
  if (Node.isCallExpression(initializer)) {
    const calleeText = initializer.getExpression().getText();
    if (calleeText === 'useCallback' || calleeText.endsWith('.useCallback')) {
      return unwrapFunction(initializer.getArguments()[0]);
    }
  }
  return undefined;
}

function directHttpCalls(
  node: FunctionNode,
  httpContext: HttpContext,
): DetectedHttpCall[] {
  const calls: DetectedHttpCall[] = [];

  for (const call of node.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const owner = call.getFirstAncestor(isFunctionLike);
    if (owner !== node) continue;
    const detected = detectHttpCall(call, httpContext);
    if (detected) calls.push(detected);
  }

  return calls;
}

function containsJsx(node: FunctionNode): boolean {
  return node
    .getDescendants()
    .some(
      (descendant) =>
        Node.isJsxElement(descendant) ||
        Node.isJsxSelfClosingElement(descendant) ||
        Node.isJsxFragment(descendant),
    );
}

function isExportedFunctionDeclaration(node: FunctionDeclaration): boolean {
  return node.isExported() && !node.isDefaultExport();
}

function isExportedVariableStatement(statement: VariableStatement | undefined): boolean {
  return Boolean(statement?.isExported());
}

function hasNamedExport(sourceFile: SourceFile, name: string): boolean {
  return sourceFile
    .getExportDeclarations()
    .some((declaration) =>
      declaration.getNamedExports().some((named) => named.getName() === name),
    );
}

function isSelfExportReference(identifier: Identifier): boolean {
  const parent = identifier.getParent();
  return Boolean(
    parent &&
      (Node.isExportSpecifier(parent) || Node.isExportAssignment(parent)),
  );
}

function isInsideNode(identifier: Identifier, node: Node): boolean {
  return identifier.getAncestors().includes(node);
}

function collectCandidates(options: UnusedHelperOptions): Candidate[] {
  const candidates: Candidate[] = [];

  const add = (
    name: string,
    nameNode: Identifier,
    node: FunctionNode,
    sourceFile: SourceFile,
    exported: boolean,
  ): void => {
    // Components and hooks are handled by other analyses in later milestones.
    if (/^[A-Z]/.test(name) || /^use[A-Z]/.test(name)) return;
    if (name.length === 0) return;
    if (containsJsx(node)) return;

    const file = options.relativePaths.get(sourceFile) ?? sourceFile.getBaseName();
    const httpContext = options.httpContexts.get(sourceFile);
    if (!httpContext) return;

    const httpCalls = directHttpCalls(node, httpContext);
    if (httpCalls.length === 0) return;

    candidates.push({ name, nameNode, node, sourceFile, file, exported, httpCalls });
  };

  for (const sourceFile of options.sourceFiles) {
    const file = options.relativePaths.get(sourceFile) ?? sourceFile.getBaseName();
    if (options.apiRouteFiles.has(file)) continue;

    for (const declaration of sourceFile.getFunctions()) {
      const name = declaration.getName();
      const nameNode = declaration.getNameNode();
      if (!name || !nameNode) continue;
      if (declaration.isDefaultExport()) continue;

      add(
        name,
        nameNode,
        declaration,
        sourceFile,
        isExportedFunctionDeclaration(declaration) ||
          hasNamedExport(sourceFile, name),
      );
    }

    for (const statement of sourceFile.getVariableStatements()) {
      for (const declaration of statement.getDeclarations()) {
        const nameNode = declaration.getNameNode();
        if (!Node.isIdentifier(nameNode)) continue;
        const name = nameNode.getText();
        const node = unwrapFunction(declaration.getInitializer());
        if (!node) continue;
        if (node.getSourceFile() !== sourceFile) continue;

        add(
          name,
          nameNode,
          node,
          sourceFile,
          isExportedVariableStatement(statement) || hasNamedExport(sourceFile, name),
        );
      }
    }
  }

  return candidates;
}

/**
 * Finds functions that perform HTTP calls and have no name-based references in
 * the scanned files. This is deliberately worded as "potentially unused".
 */
export function detectPotentiallyUnusedApiHelpers(
  options: UnusedHelperOptions,
): FindingDraft[] {
  const drafts: FindingDraft[] = [];

  for (const candidate of collectCandidates(options)) {
    const identifiers = options.identifierIndex.get(candidate.name) ?? [];
    const references = identifiers.filter((identifier) => {
      if (identifier === candidate.nameNode) return false;
      if (isInsideNode(identifier, candidate.node)) return false;
      if (isSelfExportReference(identifier)) return false;
      return true;
    });

    if (references.length > 0) continue;

    const line = candidate.node.getStartLineNumber();
    const requestSummary = candidate.httpCalls
      .slice(0, 3)
      .map((call) => `${call.method} ${call.url}`)
      .join(', ');

    const limitations = [
      'Reference counting is name-based within the scanned files; dynamic access, re-exports, and consumers outside the scan scope are invisible.',
      'Only top-level function declarations and function-valued variables are considered.',
      'HTTP calls inside nested callbacks are not attributed to the enclosing helper.',
    ];
    if (candidate.exported) {
      limitations.push(
        'This symbol is exported and may be consumed by tests, another package, or code outside the scanned directory.',
      );
    }

    drafts.push({
      category: 'api-helper-potentially-unused',
      title: 'API helper is potentially unused',
      file: candidate.file,
      line,
      evidence: truncate(candidate.node.getText()),
      explanation:
        `"${candidate.name}" performs an HTTP request (${requestSummary}) but no other reference to the name was found in the scanned files. ` +
        'It may be unused, or it may be consumed outside the scan scope. This is a static signal, not proof that the code is dead.',
      confidence: candidate.exported ? 'low' : 'medium',
      limitations,
      key: candidate.name,
    });
  }

  return drafts;
}
