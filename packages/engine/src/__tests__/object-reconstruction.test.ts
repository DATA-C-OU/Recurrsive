import { describe, expect, it } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const source = [
  'interface ProjectRecord {',
  '  id: string;',
  '  name: string;',
  '  slug: string;',
  '  description: string;',
  '  repository: string;',
  '  branch?: string | null;',
  '  language: string | null;',
  '  frameworks: string[];',
  '  healthScore: number | null;',
  '  lookupVulnerabilities?: boolean | null;',
  '  lastAnalysis: string | null;',
  '  createdAt: string;',
  '  updatedAt: string;',
  '}',
  'function newProjectRecord(): ProjectRecord { return {} as ProjectRecord; }',
  'async function update(store: { all<T>(name: string): Promise<T[]> }, input: unknown) {',
  "  const projects = await store.all<ProjectRecord>('projects');",
  '  const existing = projects.find((project) => project.id === input);',
  '  const base = existing ?? newProjectRecord();',
  '  const record: ProjectRecord = {',
  '    id: base.id,',
  '    name: base.name,',
  '    slug: base.slug,',
  '    description: base.description,',
  '    repository: base.repository,',
  '    branch: base.branch ?? null,',
  "    language: 'typescript',",
  '    frameworks: [],',
  '    healthScore: base.healthScore ?? null,',
  '    lastAnalysis: base.lastAnalysis ?? null,',
  '    createdAt: base.createdAt,',
  '    updatedAt: new Date().toISOString(),',
  '  };',
  '  return record;',
  '}',
  'async function elsewhere(store: { all<T>(name: string): Promise<T[]> }) {',
  "  const projects = await store.all<ProjectRecord>('elsewhere');",
  '  const existing = projects.find((candidate) => candidate.id.length > 0);',
  '  return existing;',
  '}',
].join('\n');

describe('object reconstruction extraction', () => {
  it('finds a same-type record rebuilt field by field while omitting an optional field', () => {
    const found = extractTypeScript('src/project-records.ts', source).objectReconstructions;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      typeName: 'ProjectRecord',
      source: 'base',
      copiedFields: ['branch', 'createdAt', 'description', 'healthScore', 'id', 'lastAnalysis', 'name', 'repository', 'slug'],
      omittedFields: ['lookupVulnerabilities'],
      loc: { file: 'src/project-records.ts', line: 21 },
    });
  });

  it('reads the source where the copy is written: a name spelled the same in another function is another binding', () => {
    // The defect the rule is for (fixed by #115) sat beside `uniqueSlug(base: string, ...)`: a parameter of the same
    // spelling, and a string, in another function of the file
    const code = `${source}\nexport function uniqueSlug(base: string, taken: Iterable<string>): string {\n  return base;\n}`;
    expect(extractTypeScript('src/project-records.ts', code).objectReconstructions).toMatchObject([{ source: 'base', omittedFields: ['lookupVulnerabilities'] }]);

    // and the other way round: where the source's own binding has no type the file can name, nothing elsewhere lends it one
    const untyped = code.replace('  const base = existing ?? newProjectRecord();', '  const base = JSON.parse(String(input));');
    expect(extractTypeScript('src/project-records.ts', untyped).objectReconstructions).toEqual([]);
  });

  it('does not report a spread copy with intentional overrides', () => {
    const code = source.replace(
      /  const record: ProjectRecord = \{[\s\S]*?  \};/,
      "  const record: ProjectRecord = { ...base, language: 'typescript', frameworks: [], updatedAt: new Date().toISOString() };",
    );
    expect(extractTypeScript('src/project-records.ts', code).objectReconstructions).toEqual([]);
  });

  it('does not report a deliberate projection to a different type', () => {
    const code = source.replace('const record: ProjectRecord = {', 'const record: Pick<ProjectRecord, "id" | "name"> = {')
      .replace(/    slug: base\.slug,\n[\s\S]*?    updatedAt: new Date\(\)\.toISOString\(\),\n/, '');
    expect(extractTypeScript('src/project-records.ts', code).objectReconstructions).toEqual([]);
  });

  it('does not infer a same type from an unknown source or an imported base type', () => {
    const unknownSource = source.replace('const base = existing ?? newProjectRecord();', 'const base = getSomething();');
    expect(extractTypeScript('src/project-records.ts', unknownSource).objectReconstructions).toEqual([]);

    const importedType = [
      "import type { ProjectRecord } from './models.js';",
      'function update(base: ProjectRecord) {',
      '  const record: ProjectRecord = { id: base.id, name: base.name, slug: base.slug };',
      '  return record;',
      '}',
    ].join('\n');
    expect(extractTypeScript('src/update.ts', importedType).objectReconstructions).toEqual([]);
  });

  it('does not report when every field in the local type is copied', () => {
    const code = source.replace(
      '    updatedAt: new Date().toISOString(),',
      '    updatedAt: base.updatedAt,\n    lookupVulnerabilities: base.lookupVulnerabilities,',
    );
    expect(extractTypeScript('src/project-records.ts', code).objectReconstructions).toEqual([]);
  });
});
