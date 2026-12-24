/**
 * The language a file's code is colored as, by its name: null when it is
 * shown as plain text. The names are those of the grammars `highlight.ts`
 * loads.
 */

const BY_EXTENSION: Readonly<Record<string, string>> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  py: 'python', pyi: 'python', go: 'go',
  json: 'json', jsonc: 'json', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini',
  html: 'xml', xml: 'xml', svg: 'xml', vue: 'xml', svelte: 'xml', astro: 'xml',
  css: 'css', scss: 'css', less: 'css', sql: 'sql', sh: 'bash', bash: 'bash',
  java: 'java', rb: 'ruby', php: 'php', rs: 'rust', cs: 'csharp',
};

export function codeLanguageOf(file: string): string | null {
  const name = file.split('/').at(-1)?.toLowerCase() ?? '';
  if (/^dockerfile\b|\.dockerfile$/.test(name)) return 'dockerfile';
  if (name.startsWith('.env')) return 'ini';
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  return Object.hasOwn(BY_EXTENSION, extension) ? BY_EXTENSION[extension]! : null;
}
