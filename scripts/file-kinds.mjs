#!/usr/bin/env node
/**
 * Writes packages/core/src/file-kinds.ts: what kind of file each extension
 * is, from the table GitHub's Linguist keeps (npm `linguist-languages`, MIT).
 * Run it when Linguist has learned languages worth naming:
 *
 *   node scripts/file-kinds.mjs [--version 9.6.0]
 *
 * The package is fetched into a temporary directory and read, not installed.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const at = process.argv.indexOf('--version');
const version = at > 0 ? process.argv[at + 1] : '9.6.0';
const OUT = resolve(import.meta.dirname, '../packages/core/src/file-kinds.ts');

/**
 * What Linguist calls programming languages and no rule that reads code was
 * written for: shells, builds, configuration and infrastructure, queries,
 * templates. Saying of every repository that its Makefile was not read would
 * say nothing.
 */
const NOT_ASKED_FOR = new Set([
  'Shell', 'Batchfile', 'PowerShell', 'Nushell', 'Elvish', 'Awk', 'sed', 'Tcsh', 'fish', 'Expect',
  'Makefile', 'CMake', 'Meson', 'Starlark', 'BitBake', 'QMake', 'Just', 'Earthly', 'M4', 'M4Sugar', 'NSIS', 'Inno Setup', 'WiX', 'Linker Script', 'GCC Machine Description', 'Module Management System',
  'Dockerfile', 'HCL', 'Nix', 'Jsonnet', 'CUE', 'Dhall', 'Pkl', 'Bicep', 'Puppet', 'Singularity', 'Procfile', 'Nickel', 'KCL', 'TypeSpec', 'Smithy', 'Slice', 'Thrift', 'RPC', 'ASN.1',
  'PLSQL', 'PLpgSQL', 'TSQL', 'SQLPL', 'HiveQL', 'SPARQL', 'Cypher', 'KQL', 'PromQL', 'PRQL', 'Kusto', 'JSONiq', 'XQuery',
  'Smarty', 'Mako', 'Go Template', 'FreeMarker', 'Gherkin', 'Gnuplot', 'POV-Ray SDL', 'Asymptote', 'TeX', 'BibTeX Style', 'Typst', 'AsciiDoc', 'Text', 'Markdown', 'RobotFramework', 'Public Key',
]);
/** Text of no language that projects keep, which Linguist leaves out: copies, examples and keys, output, settings. */
const NOR_CODE = [
  '.bak', '.orig', '.old', '.tmp', '.example', '.sample', '.template', '.tmpl', '.dist', '.default', '.disabled', '.in', '.out', '.log', '.lock', '.map', '.patch', '.diff', '.golden', '.expected', '.snap',
  '.pem', '.crt', '.cer', '.csr', '.key', '.pub', '.lic', '.license', '.txt', '.text', '.csv', '.tsv', '.dat', '.data', '.conf', '.cfg', '.config', '.ini', '.env', '.properties', '.plist', '.pid',
  '.woff', '.po', '.pot', '.mo', '.xlf', '.xliff', '.resx', '.strings', '.xcconfig', '.pbxproj', '.storyboard', '.xib', '.entitlements', '.modulemap', '.svg', '.eml', '.ics', '.vcf', '.url', '.webloc',
  '.sha256', '.sha512', '.md5', '.sum', '.srt', '.vtt', '.eps', '.ps', '.obj', '.stl', '.gltf', '.geojson', '.wkt', '.fasta', '.fa', '.pdb', '.ipynb', '.rtf', '.nix', '.service', '.socket', '.timer', '.desktop', '.rules',
  '.babelrc', '.eslintrc', '.prettierrc', '.swcrc', '.browserslistrc', '.npmrc', '.nvmrc', '.editorconfig', '.gitkeep', '.gitignore', '.gitattributes', '.gitmodules', '.dockerignore', '.npmignore', '.prettierignore', '.eslintignore', '.mdc', '.code-workspace', '.code-snippets', '.iml',
];

const dir = mkdtempSync(join(tmpdir(), 'file-kinds-'));
try {
  execFileSync('npm', ['pack', `linguist-languages@${version}`, '--silent', '--pack-destination', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('tar', ['xzf', join(dir, `linguist-languages-${version}.tgz`), '-C', dir]);
  const languages = [];
  for (const file of readdirSync(join(dir, 'package/data')).sort()) {
    if (file.endsWith('.js')) languages.push((await import(pathToFileURL(join(dir, 'package/data', file)).href)).default);
  }
  const isCode = (l) => l.type === 'programming' && !NOT_ASKED_FOR.has(l.name) && !NOT_ASKED_FOR.has(l.group ?? '');
  const byExtension = new Map();
  for (const language of languages) for (const extension of new Set((language.extensions ?? []).map((e) => e.toLowerCase()))) byExtension.set(extension, [...(byExtension.get(extension) ?? []), language]);
  const named = {};
  const shared = [];
  const others = new Set(NOR_CODE);
  for (const [extension, all] of [...byExtension].sort(([a], [b]) => (a < b ? -1 : 1))) {
    // `.d.ts`-like endings say no more than their last part
    if (extension.lastIndexOf('.') > 0 || others.has(extension)) continue;
    const names = new Set(all.map((l) => l.group ?? l.name));
    if (!all.some(isCode)) others.add(extension);
    else if (!all.every(isCode)) continue; // code or not: nothing is said of it
    else if (names.size === 1) named[extension] = [...names][0];
    else shared.push(extension);
  }
  const wrapped = (items) => {
    const lines = [''];
    for (const item of items) {
      if (lines.at(-1).length + item.length + 1 > 170) lines.push('');
      lines[lines.length - 1] += `${lines.at(-1) === '' ? '' : ' '}${item}`;
    }
    return lines.map((line) => `  ${line}`).join('\n');
  };
  const quoted = (s) => `'${s.replace(/'/g, "\\'")}'`;
  writeFileSync(OUT, `/**
 * What kind of file each extension is, as GitHub's Linguist knows it.
 *
 * Generated by scripts/file-kinds.mjs from linguist-languages ${version} (MIT,
 * https://github.com/ikatyang-collab/linguist-languages, after
 * https://github.com/github-linguist/linguist). Do not edit: run the script.
 */

/** The extensions of one programming language, with its name. */
export const CODE_BY_EXTENSION: Readonly<Record<string, string>> = {
${wrapped(Object.entries(named).map(([extension, name]) => `${quoted(extension)}: ${quoted(name)},`))}
};

/** The extensions several programming languages share: code, in a language the name does not say. */
export const CODE_OF_SEVERAL: readonly string[] = [
${wrapped(shared.map((e) => `${quoted(e)},`))}
];

/** The extensions of what is no code a rule could read: data, markup, prose, configuration, builds, shells. */
export const NO_CODE: readonly string[] = [
${wrapped([...others].sort().map((e) => `${quoted(e)},`))}
];
`);
  console.log(`${Object.keys(named).length} extensions of one language, ${shared.length} of several, ${others.size} of no code; written to ${OUT}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
