import {
  Node,
  SyntaxKind,
  type CallExpression,
  type SourceFile,
} from 'ts-morph';
import { isGlobalIdentifier, isImportedFrom } from './provenance.js';

export const AXIOS_METHODS = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'head',
  'options',
]);

export interface HttpContext {
  /** Local identifiers that refer to the axios default export or namespace. */
  axiosNames: Set<string>;
  /** Local named imports such as `import { post as createPost } from 'axios'`. */
  axiosMethodBindings: Map<string, string>;
}

export interface DetectedHttpCall {
  source: 'fetch' | 'axios';
  method: string;
  url: string;
  callText: string;
}

/** Collects axios aliases/imports for one file. */
export function collectHttpContext(sourceFile: SourceFile): HttpContext {
  // Only identifiers actually imported/required from axios are treated as
  // axios. A global named `axios` is not assumed to be the library.
  const axiosNames = new Set<string>();
  const axiosMethodBindings = new Map<string, string>();

  for (const declaration of sourceFile.getImportDeclarations()) {
    if (declaration.getModuleSpecifierValue() !== 'axios') continue;

    const defaultImport = declaration.getDefaultImport();
    if (defaultImport) axiosNames.add(defaultImport.getText());

    const namespaceImport = declaration.getNamespaceImport();
    if (namespaceImport) axiosNames.add(namespaceImport.getText());

    for (const namedImport of declaration.getNamedImports()) {
      const importedName = namedImport.getName();
      const localName = namedImport.getAliasNode()?.getText() ?? importedName;
      if (importedName === 'default') {
        axiosNames.add(localName);
        continue;
      }
      if (!AXIOS_METHODS.has(importedName)) continue;
      axiosMethodBindings.set(localName, importedName.toUpperCase());
    }
  }

  // CommonJS: const axios = require('axios')
  for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const callee = call.getExpression();
    if (!Node.isIdentifier(callee) || callee.getText() !== 'require') continue;
    const argument = call.getArguments()[0];
    if (
      !argument ||
      !Node.isStringLiteral(argument) ||
      argument.getLiteralValue() !== 'axios'
    ) {
      continue;
    }
    const parent = call.getParent();
    if (parent && Node.isVariableDeclaration(parent)) {
      axiosNames.add(parent.getName());
    }
  }

  return { axiosNames, axiosMethodBindings };
}

function resolveStringValue(node: Node | undefined, depth = 0): string | undefined {
  if (!node || depth > 3) return undefined;

  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return node.getLiteralValue();
  }

  if (Node.isTemplateExpression(node)) {
    const raw = node.getText().replace(/^`|`$/g, '');
    return raw.replace(/\$\{[^}]*\}/g, '*');
  }

  if (Node.isParenthesizedExpression(node)) {
    return resolveStringValue(node.getExpression(), depth + 1);
  }

  if (Node.isIdentifier(node)) {
    const declaration = node
      .getSymbol()
      ?.getDeclarations()
      .find((candidate) => Node.isVariableDeclaration(candidate));
    if (declaration && Node.isVariableDeclaration(declaration)) {
      return resolveStringValue(declaration.getInitializer(), depth + 1);
    }
  }

  return undefined;
}

function readObjectStringProperty(
  node: Node | undefined,
  propertyName: string,
): string | undefined {
  if (!node || !Node.isObjectLiteralExpression(node)) return undefined;
  const property = node.getProperty(propertyName);
  if (!property) return undefined;
  if (Node.isPropertyAssignment(property)) {
    return resolveStringValue(property.getInitializer());
  }
  return undefined;
}

function detectFetch(call: CallExpression): DetectedHttpCall {
  const args = call.getArguments();
  const url = resolveStringValue(args[0]) ?? '<dynamic url>';
  const method = readObjectStringProperty(args[1], 'method')?.toUpperCase() ?? 'GET';
  return {
    source: 'fetch',
    method,
    url,
    callText: call.getText(),
  };
}

function detectAxios(
  call: CallExpression,
  fallbackMethod: string,
  config: Node | undefined,
): DetectedHttpCall {
  const args = call.getArguments();
  const url =
    readObjectStringProperty(config, 'url') ??
    (config === args[0] ? undefined : resolveStringValue(args[0])) ??
    '<dynamic url>';
  const method =
    readObjectStringProperty(config, 'method')?.toUpperCase() ??
    fallbackMethod.toUpperCase();
  return {
    source: 'axios',
    method,
    url,
    callText: call.getText(),
  };
}

/**
 * Recognizes `fetch(...)` and common axios call shapes. Returns undefined for
 * anything else, which lets callers continue tracing local functions.
 */
export function detectHttpCall(
  call: CallExpression,
  context: HttpContext,
): DetectedHttpCall | undefined {
  const callee = call.getExpression();
  const args = call.getArguments();

  if (Node.isIdentifier(callee)) {
    const name = callee.getText();
    if (name === 'fetch' && isGlobalIdentifier(callee)) return detectFetch(call);
    if (context.axiosNames.has(name) && isImportedFrom(callee, 'axios')) {
      const config = Node.isObjectLiteralExpression(args[0]) ? args[0] : args[1];
      return detectAxios(call, 'GET', config);
    }
    const boundMethod = context.axiosMethodBindings.get(name);
    if (boundMethod && isImportedFrom(callee, 'axios')) {
      return {
        source: 'axios',
        method: boundMethod,
        url: resolveStringValue(args[0]) ?? '<dynamic url>',
        callText: call.getText(),
      };
    }
    return undefined;
  }

  if (!Node.isPropertyAccessExpression(callee)) return undefined;

  const base = callee.getExpression();
  const property = callee.getName();

  if (
    Node.isIdentifier(base) &&
    ['window', 'globalThis', 'self'].includes(base.getText()) &&
    property === 'fetch'
  ) {
    return isGlobalIdentifier(base) ? detectFetch(call) : undefined;
  }

  if (
    Node.isIdentifier(base) &&
    context.axiosNames.has(base.getText()) &&
    isImportedFrom(base, 'axios') &&
    AXIOS_METHODS.has(property)
  ) {
    return detectAxios(call, property, args[1]);
  }

  if (
    Node.isIdentifier(base) &&
    context.axiosNames.has(base.getText()) &&
    isImportedFrom(base, 'axios') &&
    property === 'request'
  ) {
    return detectAxios(call, 'GET', args[0]);
  }

  return undefined;
}
