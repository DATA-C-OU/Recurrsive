/**
 * The one way a file is parsed with tree-sitter, whatever its language: a
 * parser for each grammar, made when the first file needs it, a bound on how
 * long one file may take, and the plain tree every reader walks
 * (./syntax-tree.ts).
 */

import { createRequire } from 'node:module';
import { plainTree, type SyntaxNode, type TreeCursor } from './syntax-tree.js';
import { OutOfTime, stretched } from '../reading.js';

const require = createRequire(import.meta.url);

/** The languages read with tree-sitter, and the package that holds each one's grammar. */
const GRAMMARS = { python: 'tree-sitter-python', go: 'tree-sitter-go' } as const;
type Grammar = keyof typeof GRAMMARS;

interface TreeParser {
  setLanguage(lang: unknown): void;
  /** Nothing when the parser ran out of the time it was given. */
  parse(input: string): { walk(): TreeCursor; rootNode: { hasError: boolean } } | null;
  setTimeoutMicros(micros: number): void;
  /** Forgets a parse that was cut short: without it the next one resumes where that one stopped. */
  reset(): void;
}

/**
 * How long the parser may take on one file: two seconds, and eight more for
 * each megabyte. Code parses at more than a megabyte a second; text made to
 * cost the parser does not (a Python file of nothing but line continuations
 * takes it 15 s at 80 KB and four minutes at 300 KB). A file that runs out is
 * not read, and is named with why.
 */
const PARSE_MICROS = 2_000_000;
const PARSE_MICROS_PER_CHARACTER = 8;

const parsers = new Map<Grammar, TreeParser>();

function parserOf(grammar: Grammar): TreeParser {
  let parser = parsers.get(grammar);
  if (!parser) {
    const Parser = require('tree-sitter') as new () => TreeParser;
    parser = new Parser();
    parser.setLanguage(require(GRAMMARS[grammar]));
    parsers.set(grammar, parser);
  }
  return parser;
}

/** The parsers forget a parse they did not finish: without this the next file's parse resumes where that one stopped. */
export function forgetTreeParses(): void {
  for (const parser of parsers.values()) parser.reset();
}

/** What the parser made of a file, or an error that says it ran out of time. */
function parsed(grammar: Grammar, content: string): { walk(): TreeCursor; rootNode: { hasError: boolean } } {
  const parser = parserOf(grammar);
  const own = PARSE_MICROS + content.length * PARSE_MICROS_PER_CHARACTER;
  // A file the time ran out on is read once more with a longer watch, and the parser's is stretched as the reading's is
  parser.setTimeoutMicros(stretched(own));
  const tree = parser.parse(content);
  if (tree) return tree;
  parser.reset();
  throw new OutOfTime(`the parser did not finish it in the ${Math.round(own / 1_000_000)} s a file of its size is given`);
}

/** A file's tree. */
export const treeOf = (grammar: Grammar, content: string): SyntaxNode => plainTree(parsed(grammar, content), content);

/** Whether the whole of a file is code of the language: a tree is made of any text, with what it could not place marked in it. */
export const isWhole = (grammar: Grammar, content: string): boolean => !parsed(grammar, content).rootNode.hasError;
