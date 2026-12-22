/**
 * The programming languages a repository's code is written in, as Recurrsive
 * knows them: one table for what it reads and what it only recognizes.
 *
 * A language that is `parsed` has its code read: functions, calls, imports
 * and routes become facts, and the rules that read code check them. A
 * language that is not is recognized by its files' extension, so its files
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

interface ProgrammingLanguage {
  /** The language's name as it is written in a sentence. */
  name: string;
  /** File extensions, lower case, with the dot. */
  extensions: readonly string[];
  /** Its code is read: facts are extracted from it and the rules that read code check them. */
  parsed?: true;
}

export const PROGRAMMING_LANGUAGES = {
  typescript: { name: 'TypeScript', extensions: ['.ts', '.tsx', '.mts', '.cts'], parsed: true },
  javascript: { name: 'JavaScript', extensions: ['.js', '.jsx', '.mjs', '.cjs'], parsed: true },
  python: { name: 'Python', extensions: ['.py', '.pyi'], parsed: true },
  go: { name: 'Go', extensions: ['.go'] },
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
  vue: { name: 'Vue', extensions: ['.vue'] },
  svelte: { name: 'Svelte', extensions: ['.svelte'] },
  astro: { name: 'Astro', extensions: ['.astro'] },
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

/** "TypeScript, JavaScript and Python": the languages whose code is read, as a sentence names them. */
export function parsedLanguageNames(): string {
  const names = [...PARSED_LANGUAGES].map(languageName);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('');
}
