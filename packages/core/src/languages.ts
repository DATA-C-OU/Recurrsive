/**
 * The programming languages a repository's code is written in, as Recurrsive
 * knows them: one table for what it reads and what it only recognizes.
 *
 * A language that is `parsed` has its code read: functions, calls, imports
 * and routes become facts, and the rules that read code check them. Of a
 * `component` (a Vue, Svelte or Astro file) the code is the script it holds
 * inside its markup: the script is read at its place in the file, the markup
 * and the styles are not, and a sentence that names what is read says so. A
 * language that is not parsed is recognized by its files' extension, so its files
 * count as the project's source (their size, their history, the credentials
 * written in them are read as any text is), and every surface can say that
 * the rules that read code did not read them. An extension two languages
 * share (`.m`, `.fs`) is left out: a file is never named as a language it
 * may not be in.
 *
 * Markup, styles, data and shell are not in it: no rule that reads code was
 * written for them, and saying of every repository that its shell scripts
 * were not read would say nothing.
 */

import type { Ecosystem } from './types/facts.js';
import { listed } from './utils/text.js';

interface ProgrammingLanguage {
  /** The language's name as it is written in a sentence. */
  name: string;
  /** File extensions, lower case, with the dot. */
  extensions: readonly string[];
  /** Its code is read: facts are extracted from it and the rules that read code check them. */
  parsed?: true;
  /** Its files hold their code inside markup: of one, the script is what is read. */
  component?: true;
  /** Where the packages its code imports are published. */
  ecosystem?: Ecosystem;
}

export const PROGRAMMING_LANGUAGES = {
  typescript: { name: 'TypeScript', extensions: ['.ts', '.tsx', '.mts', '.cts'], parsed: true, ecosystem: 'npm' },
  javascript: { name: 'JavaScript', extensions: ['.js', '.jsx', '.mjs', '.cjs'], parsed: true, ecosystem: 'npm' },
  python: { name: 'Python', extensions: ['.py', '.pyi'], parsed: true, ecosystem: 'pypi' },
  go: { name: 'Go', extensions: ['.go'], parsed: true, ecosystem: 'go' },
  java: { name: 'Java', extensions: ['.java'] },
  kotlin: { name: 'Kotlin', extensions: ['.kt', '.kts'] },
  csharp: { name: 'C#', extensions: ['.cs'] },
  c: { name: 'C', extensions: ['.c', '.h'] },
  cpp: { name: 'C++', extensions: ['.cc', '.cpp', '.cxx', '.hpp', '.hh', '.hxx'] },
  rust: { name: 'Rust', extensions: ['.rs'] },
  ruby: { name: 'Ruby', extensions: ['.rb'] },
  php: { name: 'PHP', extensions: ['.php'] },
  swift: { name: 'Swift', extensions: ['.swift'] },
  scala: { name: 'Scala', extensions: ['.scala'] },
  dart: { name: 'Dart', extensions: ['.dart'] },
  elixir: { name: 'Elixir', extensions: ['.ex', '.exs'] },
  erlang: { name: 'Erlang', extensions: ['.erl'] },
  haskell: { name: 'Haskell', extensions: ['.hs'] },
  clojure: { name: 'Clojure', extensions: ['.clj', '.cljs', '.cljc'] },
  groovy: { name: 'Groovy', extensions: ['.groovy'] },
  lua: { name: 'Lua', extensions: ['.lua'] },
  perl: { name: 'Perl', extensions: ['.pl', '.pm'] },
  r: { name: 'R', extensions: ['.r'] },
  julia: { name: 'Julia', extensions: ['.jl'] },
  zig: { name: 'Zig', extensions: ['.zig'] },
  solidity: { name: 'Solidity', extensions: ['.sol'] },
  vue: { name: 'Vue', extensions: ['.vue'], parsed: true, component: true, ecosystem: 'npm' },
  svelte: { name: 'Svelte', extensions: ['.svelte'], parsed: true, component: true, ecosystem: 'npm' },
  astro: { name: 'Astro', extensions: ['.astro'], parsed: true, component: true, ecosystem: 'npm' },
} as const satisfies Record<string, ProgrammingLanguage>;

/** A programming language Recurrsive knows a file to be in. */
export type ProgrammingLanguageId = keyof typeof PROGRAMMING_LANGUAGES;

const IDS = Object.keys(PROGRAMMING_LANGUAGES) as ProgrammingLanguageId[];

/** Whether a language (as a file's `language` says it) is a programming language. */
export function isProgrammingLanguage(language: string): language is ProgrammingLanguageId {
  return Object.hasOwn(PROGRAMMING_LANGUAGES, language);
}

/** The languages whose code is read. */
export const PARSED_LANGUAGES: ReadonlySet<string> = new Set<string>(
  IDS.filter((id) => 'parsed' in PROGRAMMING_LANGUAGES[id]),
);

/** The language each extension says a file is in. */
export const PROGRAMMING_LANGUAGE_BY_EXTENSION: ReadonlyMap<string, ProgrammingLanguageId> = new Map(
  IDS.flatMap((id) => PROGRAMMING_LANGUAGES[id].extensions.map((extension) => [extension, id] as const)),
);

/** A language's name as written in a sentence ("C#", "TypeScript"); another kind of file's language as it is. */
export function languageName(language: string): string {
  return isProgrammingLanguage(language) ? PROGRAMMING_LANGUAGES[language].name : language;
}

/** The ecosystem whose packages code in a language imports, when it is one whose packages are read. */
export function ecosystemOf(language: string): Ecosystem | undefined {
  const known: ProgrammingLanguage | undefined = isProgrammingLanguage(language) ? PROGRAMMING_LANGUAGES[language] : undefined;
  return known?.ecosystem;
}

/** The languages whose files hold their code inside markup: of one, the script is what is read. */
export const COMPONENT_LANGUAGES: ReadonlySet<string> = new Set<string>(
  IDS.filter((id) => 'component' in PROGRAMMING_LANGUAGES[id]),
);

/**
 * "TypeScript, JavaScript and Python, and the script of Vue, Svelte and Astro
 * components": what is read, as a sentence names it. A component is named
 * for what is read of it, never as a language read whole.
 */
export function parsedLanguageNames(): string {
  const whole = [...PARSED_LANGUAGES].filter((id) => !COMPONENT_LANGUAGES.has(id)).map(languageName);
  const components = [...PARSED_LANGUAGES].filter((id) => COMPONENT_LANGUAGES.has(id)).map(languageName);
  return components.length > 0 ? `${listed(whole)}, and the script of ${listed(components)} components` : listed(whole);
}
