import {
  Node,
  SyntaxKind,
  type ArrowFunction,
  type CallExpression,
  type Expression,
  type FunctionDeclaration,
  type FunctionExpression,
  type SourceFile,
} from 'ts-morph';
import type { EventBinding } from './events.js';
import { truncate } from './events.js';
import { detectHttpCall, type HttpContext } from './http.js';
import {
  describeIdentifier,
  isGlobalIdentifier,
  isNavigationBinding,
} from './provenance.js';
import { matchApiRoute } from './routes.js';
import type {
  HandlerAnalysis,
  HandlerEffect,
  HandlerStatus,
  RouteInfo,
} from './types.js';

type FunctionNode = ArrowFunction | FunctionExpression | FunctionDeclaration;

/** Setter name → the binding element that declares it. */
export type StateSetterIndex = Map<string, Node>;

interface FunctionTarget {
  node: FunctionNode;
  sourceFile: SourceFile;
  name: string;
}

export interface TraceOptions {
  relativePaths: Map<SourceFile, string>;
  routes: RouteInfo[];
  stateSettersByFile: Map<SourceFile, StateSetterIndex>;
  httpContexts: Map<SourceFile, HttpContext>;
}

interface TraceContext extends TraceOptions {
  effects: HandlerEffect[];
  unresolved: Set<string>;
  limitations: Set<string>;
  chain: string[];
  visitedFunctions: Set<Node>;
  depth: number;
  callbackDepth: number;
}

const MAX_CALL_DEPTH = 10;
const MAX_CALLBACK_DEPTH = 3;

const TIMER_CALLS = new Set([
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'queueMicrotask',
]);

const NAVIGATION_IDENTIFIERS = new Set(['navigate', 'redirect']);
const DIALOG_IDENTIFIERS = new Set(['alert', 'confirm', 'prompt']);

const NEUTRAL_IDENTIFIERS = new Set([
  'parseInt',
  'parseFloat',
  'Number',
  'String',
  'Boolean',
  'isNaN',
  'isFinite',
  'encodeURIComponent',
  'decodeURIComponent',
  'require',
]);

const NEUTRAL_MEMBERS = new Set([
  'preventDefault',
  'stopPropagation',
  'stopImmediatePropagation',
  'persist',
  'json',
  'text',
  'blob',
  'arrayBuffer',
  'formData',
  'clone',
  'then',
  'catch',
  'finally',
  'toString',
  'valueOf',
  'trim',
  'toLowerCase',
  'toUpperCase',
  'split',
  'join',
  'slice',
  'substring',
  'substr',
  'includes',
  'startsWith',
  'endsWith',
  'replace',
  'replaceAll',
  'map',
  'filter',
  'forEach',
  'find',
  'findIndex',
  'some',
  'every',
  'reduce',
  'flat',
  'flatMap',
  'concat',
  'sort',
  'reverse',
  'pop',
  'shift',
  'unshift',
  'push',
  'splice',
  'padStart',
  'padEnd',
  'localeCompare',
  'getTime',
  'toISOString',
  'toLocaleString',
  'toFixed',
  'has',
  'delete',
  'clear',
  'add',
  'call',
  'apply',
  'bind',
]);

const NEUTRAL_NAMESPACES = new Set([
  'console',
  'Math',
  'JSON',
  'Object',
  'Array',
  'Date',
  'Promise',
  'Reflect',
  'Intl',
  'crypto',
]);

/**
 * Finds `useState`/`useReducer` setters so calls like `setOpen(true)` can be
 * recognized as local state updates.
 */
export function collectStateSetters(sourceFile: SourceFile): StateSetterIndex {
  const setters: StateSetterIndex = new Map();

  for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const calleeText = call.getExpression().getText();
    if (
      !['useState', 'useReducer', 'React.useState', 'React.useReducer'].includes(
        calleeText,
      )
    ) {
      continue;
    }

    const variable = call.getFirstAncestorByKind(SyntaxKind.VariableDeclaration);
    if (!variable) continue;
    const nameNode = variable.getNameNode();
    if (!Node.isArrayBindingPattern(nameNode)) continue;

    const second = nameNode.getElements()[1];
    if (!second || !Node.isBindingElement(second)) continue;

    const setter = second.getNameNode();
    if (Node.isIdentifier(setter)) setters.set(setter.getText(), second);
  }

  return setters;
}

function unwrapFunctionExpression(
  node: Node | undefined,
  depth = 0,
): FunctionNode | undefined {
  if (!node || depth > 4) return undefined;

  if (Node.isParenthesizedExpression(node)) {
    return unwrapFunctionExpression(node.getExpression(), depth + 1);
  }
  if (Node.isAsExpression(node)) {
    return unwrapFunctionExpression(node.getExpression(), depth + 1);
  }
  if (Node.isNonNullExpression(node)) {
    return unwrapFunctionExpression(node.getExpression(), depth + 1);
  }
  if (
    Node.isArrowFunction(node) ||
    Node.isFunctionExpression(node) ||
    Node.isFunctionDeclaration(node)
  ) {
    return node;
  }
  if (Node.isCallExpression(node)) {
    const calleeText = node.getExpression().getText();
    if (calleeText === 'useCallback' || calleeText.endsWith('.useCallback')) {
      return unwrapFunctionExpression(node.getArguments()[0], depth + 1);
    }
  }

  return undefined;
}

function declarationToFunction(declaration: Node): FunctionNode | undefined {
  if (Node.isFunctionDeclaration(declaration)) return declaration;
  if (Node.isVariableDeclaration(declaration)) {
    return unwrapFunctionExpression(declaration.getInitializer());
  }
  if (Node.isExportAssignment(declaration)) {
    return unwrapFunctionExpression(declaration.getExpression());
  }
  if (Node.isPropertyAssignment(declaration)) {
    return unwrapFunctionExpression(declaration.getInitializer());
  }
  return undefined;
}

function findExportedFunction(
  sourceFile: SourceFile,
  exportName: string,
): FunctionTarget | undefined {
  const declarations = sourceFile.getExportedDeclarations().get(exportName) ?? [];
  for (const declaration of declarations) {
    const node = declarationToFunction(declaration);
    if (node) {
      return {
        node,
        sourceFile: node.getSourceFile(),
        name: exportName === 'default' ? 'default export' : exportName,
      };
    }
  }
  return undefined;
}

function findFunctionByName(
  sourceFile: SourceFile,
  name: string,
): FunctionTarget | undefined {
  for (const declaration of sourceFile.getFunctions()) {
    if (declaration.getName() === name) {
      return { node: declaration, sourceFile, name };
    }
  }
  for (const declaration of sourceFile.getDescendantsOfKind(
    SyntaxKind.VariableDeclaration,
  )) {
    if (declaration.getName() !== name) continue;
    const node = unwrapFunctionExpression(declaration.getInitializer());
    if (node) return { node, sourceFile: declaration.getSourceFile(), name };
  }
  return undefined;
}

function resolveImportedFunction(
  expression: Expression,
  sourceFile: SourceFile,
): FunctionTarget | undefined {
  const name = expression.getText();

  for (const declaration of sourceFile.getImportDeclarations()) {
    const targetSourceFile = declaration.getModuleSpecifierSourceFile();
    if (!targetSourceFile) continue;

    const defaultImport = declaration.getDefaultImport();
    if (defaultImport?.getText() === name) {
      const target = findExportedFunction(targetSourceFile, 'default');
      if (target) return target;
    }

    for (const namedImport of declaration.getNamedImports()) {
      const localName = namedImport.getAliasNode()?.getText() ?? namedImport.getName();
      if (localName !== name) continue;
      const target = findExportedFunction(targetSourceFile, namedImport.getName());
      if (target) return target;
    }

    const namespaceImport = declaration.getNamespaceImport();
    if (
      namespaceImport &&
      Node.isPropertyAccessExpression(expression) &&
      namespaceImport.getText() === expression.getExpression().getText()
    ) {
      const target = findExportedFunction(targetSourceFile, expression.getName());
      if (target) return target;
    }
  }

  return undefined;
}

function resolveFunctionTarget(expression: Node): FunctionTarget | undefined {
  const direct = unwrapFunctionExpression(expression);
  if (direct) {
    return {
      node: direct,
      sourceFile: direct.getSourceFile(),
      name: Node.isFunctionDeclaration(direct)
        ? direct.getName() ?? '<anonymous>'
        : '<inline>',
    };
  }

  if (Node.isPropertyAccessExpression(expression)) {
    const base = expression.getExpression();
    if (Node.isIdentifier(base)) {
      const namespaceName = base.getText();
      for (const declaration of expression
        .getSourceFile()
        .getImportDeclarations()) {
        if (declaration.getNamespaceImport()?.getText() !== namespaceName) continue;
        const targetSourceFile = declaration.getModuleSpecifierSourceFile();
        if (!targetSourceFile) continue;
        return findExportedFunction(targetSourceFile, expression.getName());
      }
    }
    return undefined;
  }

  if (!Node.isIdentifier(expression)) return undefined;

  const name = expression.getText();
  const symbol = expression.getSymbol();
  const aliased = symbol?.getAliasedSymbol() ?? symbol;
  const declarations = (aliased ?? symbol)?.getDeclarations() ?? [];

  for (const declaration of declarations) {
    const node = declarationToFunction(declaration);
    if (!node) continue;
    const targetSourceFile = node.getSourceFile();
    return {
      node,
      sourceFile: targetSourceFile,
      name: Node.isFunctionDeclaration(node)
        ? node.getName() ?? name
        : name,
    };
  }

  return (
    resolveImportedFunction(expression, expression.getSourceFile()) ??
    findFunctionByName(expression.getSourceFile(), name)
  );
}

function isEmptyFunction(node: FunctionNode): boolean {
  const body = node.getBody();
  if (!body) return true;
  if (Node.isBlock(body)) return body.getStatements().length === 0;
  if (Node.isIdentifier(body) && body.getText() === 'undefined') return true;
  if (body.getKind() === SyntaxKind.NullKeyword) return true;
  if (Node.isVoidExpression(body)) return true;
  return false;
}

function isFunctionLike(node: Node): boolean {
  return (
    Node.isArrowFunction(node) ||
    Node.isFunctionExpression(node) ||
    Node.isFunctionDeclaration(node) ||
    Node.isMethodDeclaration(node) ||
    Node.isGetAccessorDeclaration(node) ||
    Node.isSetAccessorDeclaration(node)
  );
}

function fileOf(context: TraceContext, node: Node): string {
  const sourceFile = node.getSourceFile();
  return context.relativePaths.get(sourceFile) ?? sourceFile.getBaseName();
}

function pushEffect(context: TraceContext, effect: HandlerEffect): void {
  const serialized = JSON.stringify(effect);
  if (context.effects.some((existing) => JSON.stringify(existing) === serialized)) {
    return;
  }
  context.effects.push(effect);
}

function detectStateEffect(
  call: CallExpression,
  context: TraceContext,
): HandlerEffect | undefined {
  const callee = call.getExpression();
  const sourceFile = call.getSourceFile();
  const file = fileOf(context, call);

  if (Node.isIdentifier(callee)) {
    const setters = context.stateSettersByFile.get(sourceFile);
    const declaration = setters?.get(callee.getText());
    const declarations = callee.getSymbol()?.getDeclarations() ?? [];
    if (declaration && declarations.includes(declaration)) {
      return {
        kind: 'state-update',
        file,
        line: call.getStartLineNumber(),
        setter: callee.getText(),
        callText: truncate(call.getText()),
      };
    }
  }

  if (
    Node.isPropertyAccessExpression(callee) &&
    callee.getName() === 'setState' &&
    callee.getExpression().getText() === 'this'
  ) {
    return {
      kind: 'state-update',
      file,
      line: call.getStartLineNumber(),
      setter: 'this.setState',
      callText: truncate(call.getText()),
    };
  }

  return undefined;
}

/**
 * A router/navigation base that is a local parameter (or an unrelated local
 * function) is not assumed to navigate. Local values initialized from
 * `useNavigate()`/`useRouter()` remain valid.
 */
function isShadowedNavigationBase(node: Node): boolean {
  let current: Node = node;
  while (
    Node.isPropertyAccessExpression(current) ||
    Node.isNonNullExpression(current) ||
    Node.isParenthesizedExpression(current)
  ) {
    current = current.getExpression();
  }
  if (!Node.isIdentifier(current)) return false;
  const provenance = describeIdentifier(current);
  if (provenance.origin !== 'local') return false;
  return !/(?:^|\.)(?:useNavigate|useRouter)$/.test(
    provenance.initializerCall ?? '',
  );
}

function detectNavigationEffect(
  call: CallExpression,
  context: TraceContext,
): HandlerEffect | undefined {
  const callee = call.getExpression();
  const file = fileOf(context, call);
  const line = call.getStartLineNumber();
  const firstArgument = call.getArguments()[0];
  const target = firstArgument ? truncate(firstArgument.getText(), 80) : '<dynamic>';

  if (
    Node.isIdentifier(callee) &&
    NAVIGATION_IDENTIFIERS.has(callee.getText()) &&
    isNavigationBinding(callee)
  ) {
    return {
      kind: 'navigation',
      file,
      line,
      target,
      callText: truncate(call.getText()),
    };
  }

  if (Node.isPropertyAccessExpression(callee)) {
    const property = callee.getName();
    const base = callee.getExpression().getText();
    const normalizedBase = base.toLowerCase();
    const shadowedBase = isShadowedNavigationBase(callee.getExpression());

    if (
      !shadowedBase &&
      (property === 'push' || property === 'replace') &&
      (normalizedBase.includes('router') || normalizedBase.includes('navigat'))
    ) {
      return {
        kind: 'navigation',
        file,
        line,
        target,
        callText: truncate(call.getText()),
      };
    }

    if (
      !shadowedBase &&
      (property === 'pushState' || property === 'replaceState') &&
      normalizedBase === 'history'
    ) {
      return {
        kind: 'navigation',
        file,
        line,
        target,
        callText: truncate(call.getText()),
      };
    }

    if (
      !shadowedBase &&
      base === 'window.location' &&
      (property === 'assign' || property === 'replace')
    ) {
      return {
        kind: 'navigation',
        file,
        line,
        target,
        callText: truncate(call.getText()),
      };
    }

    if (!shadowedBase && base === 'window' && property === 'open') {
      return {
        kind: 'navigation',
        file,
        line,
        target,
        callText: truncate(call.getText()),
      };
    }
  }

  return undefined;
}

function detectUiEffect(
  call: CallExpression,
  context: TraceContext,
): HandlerEffect | undefined {
  const callee = call.getExpression();
  if (!Node.isIdentifier(callee) || !DIALOG_IDENTIFIERS.has(callee.getText())) {
    return undefined;
  }
  if (!isGlobalIdentifier(callee)) {
    return undefined;
  }
  return {
    kind: 'ui',
    file: fileOf(context, call),
    line: call.getStartLineNumber(),
    description: `${callee.getText()} dialog`,
    callText: truncate(call.getText()),
  };
}

function isNeutralCall(call: CallExpression): boolean {
  const callee = call.getExpression();

  if (Node.isIdentifier(callee)) {
    return NEUTRAL_IDENTIFIERS.has(callee.getText());
  }

  if (Node.isPropertyAccessExpression(callee)) {
    const property = callee.getName();
    if (NEUTRAL_MEMBERS.has(property)) return true;
    const baseRoot = callee.getExpression().getText().split('.')[0] ?? '';
    if (NEUTRAL_NAMESPACES.has(baseRoot)) return true;
  }

  return false;
}

function traceInlineCallbacks(call: CallExpression, context: TraceContext): void {
  if (context.callbackDepth >= MAX_CALLBACK_DEPTH) return;

  for (const argument of call.getArguments()) {
    if (!Node.isArrowFunction(argument) && !Node.isFunctionExpression(argument)) {
      continue;
    }
    const target = resolveFunctionTarget(argument);
    if (!target) continue;
    context.limitations.add(
      'Callbacks passed as arguments are followed statically; PHANTOM cannot confirm the receiving function invokes them.',
    );
    context.callbackDepth += 1;
    traceFunction(target, context);
    context.callbackDepth -= 1;
  }
}

function handleCall(call: CallExpression, context: TraceContext): void {
  const http = detectHttpCall(
    call,
    context.httpContexts.get(call.getSourceFile()) ?? {
      axiosNames: new Set(),
      axiosMethodBindings: new Map(),
    },
  );
  if (http) {
    const matchedRoute = matchApiRoute(http.url, context.routes);
    pushEffect(context, {
      kind: 'http',
      file: fileOf(context, call),
      line: call.getStartLineNumber(),
      source: http.source,
      method: http.method,
      url: http.url,
      callText: truncate(http.callText),
      ...(matchedRoute ? { matchedRoute: matchedRoute.route } : {}),
    });
    return;
  }

  const navigation = detectNavigationEffect(call, context);
  if (navigation) {
    pushEffect(context, navigation);
    return;
  }

  const state = detectStateEffect(call, context);
  if (state) {
    pushEffect(context, state);
    return;
  }

  const ui = detectUiEffect(call, context);
  if (ui) {
    pushEffect(context, ui);
    return;
  }

  const callee = call.getExpression();

  if (callee.getKind() === SyntaxKind.ImportKeyword) {
    context.unresolved.add('dynamic import()');
    return;
  }

  if (Node.isIdentifier(callee) && TIMER_CALLS.has(callee.getText())) {
    context.limitations.add(
      'Deferred callbacks (setTimeout/setInterval and similar) are followed statically; invocation timing is not verified.',
    );
    const firstArgument = call.getArguments()[0];
    if (firstArgument) {
      const target = resolveFunctionTarget(firstArgument);
      if (target) traceFunction(target, context);
      else context.unresolved.add(`${callee.getText()} callback`);
    }
    return;
  }

  if (isNeutralCall(call)) {
    traceInlineCallbacks(call, context);
    return;
  }

  const target = resolveFunctionTarget(callee);
  if (target && context.relativePaths.has(target.sourceFile)) {
    traceFunction(target, context);
    traceInlineCallbacks(call, context);
    return;
  }

  context.unresolved.add(truncate(callee.getText(), 80));
  traceInlineCallbacks(call, context);
}

function detectLocationAssignment(node: Node, context: TraceContext): void {
  if (!Node.isBinaryExpression(node)) return;
  if (node.getOperatorToken().getKind() !== SyntaxKind.EqualsToken) return;

  const left = node.getLeft().getText();
  if (!/^(?:window\.)?location\.(?:href|pathname)$/.test(left)) return;

  pushEffect(context, {
    kind: 'navigation',
    file: fileOf(context, node),
    line: node.getStartLineNumber(),
    target: truncate(node.getRight().getText(), 80),
    callText: truncate(node.getText()),
  });
}

function walkNode(node: Node, context: TraceContext): void {
  if (isFunctionLike(node)) return;

  if (Node.isCallExpression(node)) {
    handleCall(node, context);
  } else if (Node.isBinaryExpression(node)) {
    detectLocationAssignment(node, context);
  }

  for (const child of node.getChildren()) {
    walkNode(child, context);
  }
}

function traceFunction(target: FunctionTarget, context: TraceContext): void {
  if (context.visitedFunctions.has(target.node)) return;
  if (context.depth >= MAX_CALL_DEPTH) {
    context.limitations.add(
      'The call chain exceeded the analysis depth limit; deeper calls were not followed.',
    );
    return;
  }

  context.visitedFunctions.add(target.node);
  context.depth += 1;
  if (
    target.name !== '<inline>' &&
    target.name !== '<anonymous>' &&
    !context.chain.includes(target.name)
  ) {
    context.chain.push(target.name);
  }

  const body = target.node.getBody();
  if (body) walkNode(body, context);

  context.depth -= 1;
}

function createContext(options: TraceOptions): TraceContext {
  return {
    ...options,
    effects: [],
    unresolved: new Set(),
    limitations: new Set(),
    chain: [],
    visitedFunctions: new Set(),
    depth: 0,
    callbackDepth: 0,
  };
}

function finalizeStatus(context: TraceContext): HandlerStatus {
  if (context.effects.length > 0) return 'connected';
  if (context.unresolved.size > 0) return 'unresolved';
  return 'no-observable-effect';
}

/**
 * Traces one event binding.
 *
 * The analysis follows inline handlers, local function declarations, and
 * functions imported from other scanned files. It never executes code.
 */
export function analyzeEventBinding(
  binding: EventBinding,
  options: TraceOptions,
): HandlerAnalysis {
  const context = createContext(options);
  const expression = binding.expression;

  if (!expression) {
    context.unresolved.add('handler attribute has no expression');
  } else {
    const target = resolveFunctionTarget(expression);
    if (target && options.relativePaths.has(target.sourceFile)) {
      if (isEmptyFunction(target.node)) {
        return buildResult(binding, context, 'empty');
      }
      traceFunction(target, context);
    } else if (target) {
      context.unresolved.add(`external function '${target.name}'`);
      context.limitations.add(
        'Calls into external packages are not followed; their effects are unknown to PHANTOM.',
      );
    } else if (Node.isCallExpression(expression)) {
      handleCall(expression, context);
    } else {
      context.unresolved.add(truncate(expression.getText(), 80));
    }
  }

  return buildResult(binding, context, finalizeStatus(context));
}

function buildResult(
  binding: EventBinding,
  context: TraceContext,
  status: HandlerStatus,
): HandlerAnalysis {
  const limitations = [...context.limitations];

  if (status === 'empty') {
    limitations.push(
      'This is a static observation about an empty handler body; it does not prove a runtime defect.',
    );
  }
  if (status === 'no-observable-effect') {
    limitations.push(
      'Only HTTP requests, state setters, navigation, dialogs, and resolvable local calls are recognized. Logging, analytics, and third-party side effects may still occur.',
    );
  }
  if (status === 'unresolved') {
    limitations.push(
      'Unresolved code may perform effects at runtime through external libraries, dependency injection, or dynamic dispatch.',
    );
  }

  return {
    file:
      context.relativePaths.get(binding.sourceFile) ??
      binding.sourceFile.getBaseName(),
    line: binding.line,
    column: binding.column,
    element: binding.element,
    event: binding.event,
    expression: binding.expression ? truncate(binding.expression.getText(), 160) : '',
    elementText: binding.elementText,
    status,
    chain: [...context.chain],
    effects: [...context.effects],
    unresolvedCalls: [...context.unresolved].sort(),
    limitations: [...new Set(limitations)],
  };
}
