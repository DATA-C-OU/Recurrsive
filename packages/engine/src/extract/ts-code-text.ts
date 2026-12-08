/**
 * What of a TypeScript or JavaScript file is code, and what only says
 * something: the reader every rule uses that asks what code does.
 */

import ts from 'typescript';

/** A stretch of a file that is not code, from a position up to another: what a literal says, or a comment. */
interface Span {
  from: number;
  to: number;
  kind: 'literal' | 'comment';
}

/** Where a literal's own text stands: between its quotes, its backticks or `}` and `${`, its slashes; all of a JSX text. */
function literalInterior(n: ts.Node, sf: ts.SourceFile): [from: number, to: number] | undefined {
  const start = n.getStart(sf);
  switch (n.kind) {
    case ts.SyntaxKind.StringLiteral:
    case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
    case ts.SyntaxKind.TemplateTail:
      return [start + 1, n.end - 1];
    case ts.SyntaxKind.TemplateHead:
    case ts.SyntaxKind.TemplateMiddle:
      return [start + 1, n.end - 2];
    case ts.SyntaxKind.RegularExpressionLiteral:
      return [start + 1, start + sf.text.slice(start, n.end).lastIndexOf('/')];
    case ts.SyntaxKind.JsxText:
      return [n.pos, n.end];
    default:
      return undefined;
  }
}

const NOT_CODE = new WeakMap<ts.SourceFile, Span[]>();

/**
 * Everything in a file that is not code, in order: what its string and
 * template literals, regular expressions and JSX texts say, and its comments.
 * Read once per file: the literals from the syntax tree, the comments from
 * the text between them (a `//` inside a literal is not one).
 */
function notCode(sf: ts.SourceFile): Span[] {
  const known = NOT_CODE.get(sf);
  if (known) return known;
  const literals: Array<{ from: number; to: number; interior: [from: number, to: number] }> = [];
  const collect = (n: ts.Node): void => {
    const interior = literalInterior(n, sf);
    if (interior) literals.push({ from: n.kind === ts.SyntaxKind.JsxText ? n.pos : n.getStart(sf), to: n.end, interior });
    else ts.forEachChild(n, collect);
  };
  collect(sf);
  literals.sort((a, b) => a.from - b.from);

  const text = sf.text;
  const spans: Span[] = [];
  const lineEnd = (from: number): number => {
    const end = text.indexOf('\n', from);
    return end < 0 ? text.length : end;
  };
  let at = 0;
  if (text.startsWith('#!')) {
    at = lineEnd(0);
    spans.push({ from: 0, to: at, kind: 'comment' });
  }
  let next = 0;
  for (;;) {
    const literal = literals[next];
    if (literal && literal.from < at) { next++; continue; }
    const slash = text.indexOf('/', at);
    if (literal && (slash < 0 || literal.from <= slash)) {
      if (literal.interior[1] > literal.interior[0]) spans.push({ from: literal.interior[0], to: literal.interior[1], kind: 'literal' });
      at = Math.max(literal.to, at + 1);
      next++;
    } else if (slash < 0) {
      break;
    } else if (text[slash + 1] === '/') {
      at = lineEnd(slash);
      spans.push({ from: slash, to: at, kind: 'comment' });
    } else if (text[slash + 1] === '*') {
      const close = text.indexOf('*/', slash + 2);
      at = close < 0 ? text.length : close + 2;
      spans.push({ from: slash, to: at, kind: 'comment' });
    } else {
      at = slash + 1;
    }
  }
  NOT_CODE.set(sf, spans);
  return spans;
}

/**
 * The code of a node, with everything that is not code blanked: what its
 * string and template literals, regular expressions and JSX texts say, and
 * its comments. A rule that asks what code does (`Math.random(`, `getUser(`,
 * `req.body`) reads this: a name inside a string, a pattern or a comment is
 * not a call. A rule that also reads the values the code is written with
 * (`type: 'json_schema'`, an environment variable's name) keeps the
 * `literals`: then only comments are blanked.
 */
export function codeText(node: ts.Node, sf: ts.SourceFile, keep: 'code' | 'literals' = 'code'): string {
  const start = node.getStart(sf);
  const end = node.end;
  const spans = notCode(sf);
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid]!.to <= start) lo = mid + 1;
    else hi = mid;
  }
  let code = '';
  let at = start;
  for (let k = lo; k < spans.length && spans[k]!.from < end; k++) {
    const span = spans[k]!;
    if (keep === 'literals' && span.kind === 'literal') continue;
    const from = Math.max(span.from, at);
    const to = Math.min(span.to, end);
    if (to <= from) continue;
    code += sf.text.slice(at, from) + ' '.repeat(to - from);
    at = to;
  }
  return code + sf.text.slice(at, end);
}
