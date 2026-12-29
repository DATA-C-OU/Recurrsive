/**
 * The facts of one file, read from it alone: its path, its language and its
 * content, no other file and no type checker. What an analysis keeps from one
 * time to the next is made here (`fact-cache.ts`), and so is what the readers
 * beside an analysis give it (`readers.ts`): change this module, or anything
 * it is made of, and every file is read again; change what is done with the
 * facts afterwards, and none is.
 */

import type { Language } from '@recurrsive/core';
import { COMPONENT_LANGUAGES } from '@recurrsive/core';
import { embeddedCode } from './extract/embedded.js';
import type { FileFacts } from './extract/file-facts.js';
import { extractGo } from './extract/go.js';
import { extractPython } from './extract/python.js';
import { forgetTreeParses } from './extract/tree-parser.js';
import { extractTypeScript, forgetTypeScriptParse } from './extract/typescript.js';

/** A code file as it is read. */
export interface CodeFile {
  path: string;
  language: Language;
  content: string;
}

/** Facts as they are kept and handed over: the set of frameworks as a list. */
export type KeptFacts = Omit<FileFacts, 'frameworks'> & { frameworks: string[] };

export const asKept = (facts: FileFacts): KeptFacts => ({ ...facts, frameworks: [...facts.frameworks] });
export const fromKept = (facts: KeptFacts): FileFacts => ({ ...facts, frameworks: new Set(facts.frameworks) });

/**
 * The facts of a component (Vue, Svelte, Astro): those of its script, read at
 * its place in the file. What a component exports is its framework's to read
 * (a Svelte component's props, the options a page declares), not names another
 * module imports: none is kept as an export, so none is ever said to be unused.
 */
function factsOfComponent({ path, language, content }: CodeFile, followed: boolean): FileFacts {
  const embedded = embeddedCode(language, content);
  const facts = extractTypeScript(path, embedded.code, embedded.kind, followed);
  return { ...facts, exports: [], routeModules: [] };
}

/** One file's facts, read from its content. `followed`: whether the calls it makes are read too. */
export function readCodeFile(file: CodeFile, followed: boolean): FileFacts {
  const { path, language, content } = file;
  if (language === 'python') return extractPython(path, content, followed);
  if (language === 'go') return extractGo(path, content, followed);
  return COMPONENT_LANGUAGES.has(language) ? factsOfComponent(file, followed) : extractTypeScript(path, content, undefined, followed);
}

/** Puts the parsers back as they were before a file they did not finish: each keeps what it was doing, and would read the next file with it. */
export function forgetParses(): void {
  forgetTypeScriptParse();
  forgetTreeParses();
}
