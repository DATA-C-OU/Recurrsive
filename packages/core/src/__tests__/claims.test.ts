/**
 * Claims the repository's documents make, held to what is true.
 *
 * Installing: no package or image of this workspace is published to a
 * registry (docs/ROADMAP.md, "Installing"), so no document may tell anyone to
 * install or pull one from there.
 *
 * Exports: every name a package's README lists as an export is one the
 * package exports, read from its entry point by the TypeScript compiler.
 *
 * The repository's address: stated once, in the root manifest; every other
 * mention of it agrees.
 *
 * The kinds of opportunity: the dashboard does not depend on this package,
 * so it keeps the words a person reads for them in a table of its own, held
 * here to this package's.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { PRODUCT } from '../product.js';

const ROOT = resolve(__dirname, '../../../..');
const SKIPPED = new Set(['node_modules', 'dist', '.next', '.turbo', '.git', '.claude', PRODUCT.folder, 'coverage', '__tests__']);

/** Documents people read: Markdown anywhere, and the website's pages. */
function documents(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIPPED.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return documents(path);
    const rel = relative(ROOT, path);
    return /\.mdx?$/.test(name) || (rel.startsWith(join('apps', 'website', 'src')) && /\.(tsx|json)$/.test(name)) ? [path] : [];
  });
}

/** A command that fetches a package from a registry: `pnpm add core`, `npm i -g <product>`, `npx <product>`. */
const REGISTRY_INSTALL = new RegExp(`\\b(?:(?:pnpm|yarn|bun)\\s+(?:add|dlx)|npm\\s+(?:install|i|add|exec)|npx|pnpx|bunx)\\s+(?:-\\S+\\s+)*@?${PRODUCT.id}\\b`);

/** An image of the product's in the registry CI publishes to, on whichever line of a command it stands: `docker run … ghcr.io/<owner>/<product>`. */
const REGISTRY_IMAGE = new RegExp(`\\bghcr\\.io/[\\w.-]+/${PRODUCT.id}`, 'i');

describe('what the documents say about installing', () => {
  const files = documents(ROOT);

  it('reads the documents of the repository', () => {
    expect(files.map((f) => relative(ROOT, f))).toEqual(expect.arrayContaining(['README.md', join('packages', 'graph', 'README.md'), join('docs', 'ROADMAP.md')]));
    expect(files.some((f) => relative(ROOT, f).startsWith(join('apps', 'website', 'src')))).toBe(true);
  });

  it('none tells anyone to install a package or pull an image from a registry: none is published', () => {
    const offending: string[] = [];
    for (const file of files) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        // The roadmap names the command as what does not exist yet
        if ((REGISTRY_INSTALL.test(line) || REGISTRY_IMAGE.test(line)) && !/⛔/.test(line)) offending.push(`${relative(ROOT, file)}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(offending, 'say how it is used from the repository (README.md, "Use it"), or publish it first, see that anyone can fetch it, and remove its half of this guard').toEqual([]);
  });

  it('recognizes the commands it guards against', () => {
    for (const line of [`pnpm add ${PRODUCT.scope}/core`, `npm install -g ${PRODUCT.id}`, `npm i ${PRODUCT.scope}/cli`, `npx ${PRODUCT.command} analyze .`, `yarn add ${PRODUCT.scope}/graph`, `npx -y ${PRODUCT.scope}/mcp`]) {
      expect(REGISTRY_INSTALL.test(line), line).toBe(true);
    }
    for (const line of ['pnpm install && pnpm build', 'node apps/cli/dist/bin.js analyze .', `${PRODUCT.command} analyze .`, `pnpm --filter ${PRODUCT.scope}/graph build`, 'npx playwright test']) {
      expect(REGISTRY_INSTALL.test(line), line).toBe(false);
    }
    for (const line of [`docker pull ${PRODUCT.images}`, `  ${PRODUCT.images}-mcp:latest`, `docker run --rm ${PRODUCT.images} analyze`]) {
      expect(REGISTRY_IMAGE.test(line), line).toBe(true);
    }
    for (const line of [`docker run --rm --volume "$PWD:/repo" ${PRODUCT.command} analyze`, 'CI publishes the images to ghcr.io', 'docker pull ghcr.io/astral-sh/uv']) {
      expect(REGISTRY_IMAGE.test(line), line).toBe(false);
    }
  });
});

/** The names in the first column of every table of a README headed "Export" or "Function": `name`, `name(args)`, several to a cell. */
function exportsNamed(readme: string): Array<{ name: string; line: number }> {
  const named: Array<{ name: string; line: number }> = [];
  let inTable = false;
  readme.split('\n').forEach((line, i) => {
    const cells = line.startsWith('|') ? line.split('|').slice(1, -1).map((c) => c.trim()) : [];
    if (cells.length === 0) inTable = false;
    else if (/^(Export|Function)s?$/.test(cells[0]!)) inTable = true;
    else if (inTable && !/^:?-+:?$/.test(cells[0]!)) {
      for (const m of cells[0]!.matchAll(/`([A-Za-z_$][\w$]*)[^`]*`/g)) named.push({ name: m[1]!, line: i + 1 });
    }
  });
  return named;
}

/** Every name a package's entry point exports, through its re-exports. */
function exportsOfEntry(entry: string): Set<string> {
  const program = ts.createProgram([entry], { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022, noEmit: true, skipLibCheck: true, jsx: ts.JsxEmit.Preserve });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const symbol = source && checker.getSymbolAtLocation(source);
  return new Set(symbol ? checker.getExportsOfModule(symbol).map((s) => s.name) : []);
}

describe('what the package READMEs say they export', () => {
  const packages = ['packages', 'apps'].flatMap((group) => readdirSync(join(ROOT, group)).map((name) => join(ROOT, group, name)))
    .filter((dir) => existsSync(join(dir, 'README.md')) && existsSync(join(dir, 'src', 'index.ts')));
  const claims = packages.map((dir) => ({ dir, named: exportsNamed(readFileSync(join(dir, 'README.md'), 'utf8')) })).filter((p) => p.named.length > 0);

  it('reads the export tables of the READMEs that have them', () => {
    expect(claims.map((p) => relative(ROOT, p.dir))).toEqual(expect.arrayContaining([join('packages', 'core'), join('packages', 'graph')]));
    expect(exportsNamed('| Export | Description |\n|---|---|\n| `a(x)` / `b` | two |\n| `C` | a `d` in the description |\n\ntext\n| Method | Description |\n|---|---|\n| `m()` | not an export |')).toEqual([{ name: 'a', line: 3 }, { name: 'b', line: 3 }, { name: 'C', line: 4 }]);
  });

  it('tells an export from a name the package does not export', { timeout: 120_000 }, () => {
    const core = exportsOfEntry(join(ROOT, 'packages', 'core', 'src', 'index.ts'));
    expect(core.has('stableId') && core.has('Entity') && core.has('VERSION')).toBe(true); // a function, a type, a constant
    expect(core.has('CollectorError')).toBe(false); // the README listed it for months; it never existed
  });

  it('every name listed is exported by the package', { timeout: 120_000 }, () => {
    const missing: string[] = [];
    for (const { dir, named } of claims) {
      const exported = exportsOfEntry(join(dir, 'src', 'index.ts'));
      expect(exported.size, `${relative(ROOT, dir)}: its entry point was read`).toBeGreaterThan(0);
      for (const { name, line } of named) if (!exported.has(name)) missing.push(`${relative(ROOT, join(dir, 'README.md'))}:${line}: ${name}`);
    }
    expect(missing, 'remove the row, or export what it names').toEqual([]);
  });
});

/**
 * Where the repository lives is stated once, in the root manifest. A
 * repository moves (this one did, to another owner), and every link, clone
 * command, action reference and deployment template that names the old
 * address then points at a redirect at best: the published packages' own
 * manifests are refused by the registry when they name another repository
 * than the one that built them.
 */
describe('where the repository lives', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { repository: { url: string } };
  const address = /github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(manifest.repository.url)?.[1] ?? '';
  const [owner = '', name = ''] = address.split('/');
  /** Records of what was done or measured, under the name the repository had then. */
  const RECORDS = [join('docs', 'ROADMAP.md'), 'CHANGELOG.md', 'evaluation', join('docs', 'ASSESSMENT-')];
  /** A mention: the repository's name under any owner, in an address or as an action a workflow uses. */
  const MENTION = new RegExp(String.raw`(?:github\.com[/:]|uses:\s*)([\w.-]+/${name})(?![\w-])`, 'gi');

  function textFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      if (SKIPPED.has(entry)) return [];
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return textFiles(path);
      return /\.(mdx?|tsx?|m?js|json|ya?ml)$/.test(entry) && entry !== 'pnpm-lock.yaml' ? [path] : [];
    });
  }

  it('is read from the root manifest', () => {
    expect(address).toMatch(/^[\w.-]+\/[\w.-]+$/);
  });

  it('every mention of it, in documents, pages, code, examples and templates, is that address', () => {
    const offending: string[] = [];
    for (const file of textFiles(ROOT)) {
      const rel = relative(ROOT, file);
      if (RECORDS.some((record) => rel.startsWith(record))) continue;
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        for (const mention of line.matchAll(MENTION)) {
          if (mention[1] !== address) offending.push(`${rel}:${i + 1}: ${mention[1]}`);
        }
      });
    }
    expect(offending, `the repository is ${address} (package.json, "repository")`).toEqual([]);
  });

  it('the deployment template builds from it', () => {
    const template = JSON.parse(readFileSync(join(ROOT, 'easypanel.json'), 'utf8')) as { services: Array<{ data: { source?: { owner?: string; repo?: string } } }> };
    const sources = template.services.map((service) => service.data.source).filter((source) => source?.owner !== undefined);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) expect(`${source!.owner}/${source!.repo}`).toBe(`${owner}/${name}`);
  });

  it('recognizes an address under another owner', () => {
    const found = (line: string): string[] => [...line.matchAll(MENTION)].map((m) => m[1]!);
    expect(found(`git clone https://github.com/someone-else/${name}.git`)).toEqual([`someone-else/${name}`]);
    expect(found(`      - uses: Someone/${name}@v1`)).toEqual([`Someone/${name}`]);
    expect(found(`https://github.com/${address}/blob/main/LICENSE`)).toEqual([address]);
    expect(found('https://github.com/expressjs/express')).toEqual([]);
  });
});

describe('what a person reads for an opportunity\'s kind', () => {
  it('has words for every kind, and never names a kind as the whole list is named', async () => {
    const { OPPORTUNITY_KINDS: product, OpportunityTypeSchema } = await import('../types/opportunities.js');
    expect(Object.keys(product).sort()).toEqual([...OpportunityTypeSchema.options].sort());
    // The list is "opportunities": no kind is called that, so a count of one kind is never read as the count of all
    for (const kind of Object.values(product)) {
      expect(kind.one).not.toMatch(/^opportunit/);
      expect(kind.many).not.toMatch(/^opportunit/);
    }
  });
});

describe('words.ts, how every surface writes', () => {
  it('imports nothing: the dashboard reads the file as it is, built apart from the rest of this package', () => {
    const text = readFileSync(join(ROOT, 'packages/core/src/words.ts'), 'utf8');
    expect(text).not.toMatch(/^\s*(?:import|export)\b[^;]*\bfrom\s/m);
    expect(text).not.toMatch(/\bimport\s*\(|\brequire\s*\(/);
  });
});
