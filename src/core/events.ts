import {
  Node,
  type Expression,
  type JsxAttribute,
  type JsxOpeningElement,
  type JsxSelfClosingElement,
  type SourceFile,
} from 'ts-morph';
import { redactSensitiveText } from './redact.js';

/**
 * Supported JSX event attributes. React event prop names are case-sensitive.
 */
export const ANALYZED_EVENTS = [
  'onClick',
  'onSubmit',
  'onChange',
  'onInput',
  'onKeyDown',
  'onKeyUp',
  'onBlur',
  'onFocus',
  'onMouseEnter',
  'onMouseLeave',
  'onPointerDown',
  'onPointerUp',
] as const;

export interface EventBinding {
  sourceFile: SourceFile;
  node: JsxOpeningElement | JsxSelfClosingElement;
  attribute: JsxAttribute;
  expression: Expression | undefined;
  element: string;
  event: string;
  line: number;
  column: number;
  elementText: string;
}

export function truncate(value: string, length = 180): string {
  // Redact before truncating: a cut-off excerpt could otherwise leave a
  // partially redacted credential without its closing quote.
  const collapsed = redactSensitiveText(value.replace(/\s+/g, ' ').trim());
  return collapsed.length > length ? `${collapsed.slice(0, length - 1)}…` : collapsed;
}

/**
 * Finds JSX elements with a supported event attribute (see
 * `ANALYZED_EVENTS`), including custom components such as
 * `<Button onClick={...}>`.
 */
export function findEventBindings(sourceFile: SourceFile): EventBinding[] {
  const bindings: EventBinding[] = [];

  for (const node of sourceFile.getDescendants()) {
    if (!Node.isJsxOpeningElement(node) && !Node.isJsxSelfClosingElement(node)) {
      continue;
    }

    for (const attribute of node.getAttributes()) {
      if (!Node.isJsxAttribute(attribute)) continue;
      const event = attribute.getNameNode().getText();
      if (!(ANALYZED_EVENTS as readonly string[]).includes(event)) continue;

      const initializer = attribute.getInitializer();
      let expression: Expression | undefined;
      if (initializer && Node.isJsxExpression(initializer)) {
        expression = initializer.getExpression();
      }

      const position = expression?.getStart() ?? attribute.getStart();
      const location = sourceFile.getLineAndColumnAtPos(position);

      bindings.push({
        sourceFile,
        node,
        attribute,
        expression,
        element: node.getTagNameNode().getText(),
        event,
        line: location.line,
        column: location.column,
        elementText: truncate(node.getText()),
      });
    }
  }

  return bindings;
}
