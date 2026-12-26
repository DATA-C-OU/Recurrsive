/**
 * SARIF output must validate against the official OASIS 2.1.0 schema
 * (vendored in fixtures/), and follow the conventions code-scanning tools rely on.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv-draft-04';
import addFormats from 'ajv-formats';
import { knownName, type Opportunity } from '@recurrsive/core';
import { exportToSarif, toSarifUri } from '../sarif.js';

const schema = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'sarif-schema-2.1.0.json'), 'utf8')) as object;
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

function opp(over: Partial<Opportunity> = {}): Opportunity {
  return {
    id: '3f2b6c1e-8a1d-5a4b-9c7e-0d2f4a6b8c9e', title: 'Credentials committed to the repository (2 in 2 files)', type: 'risk',
    category: 'security', severity: 'critical', problem: 'p', evidence: [], recommendation: 'Rotate the credential.',
    expected_impact: { summary: 'Anyone with read access can use it.', metrics: [], affected_services: [], quantification: { status: 'not_quantified', missing_data: [] } },
    confidence: 0.9, effort: { t_shirt: 'xs', estimated_hours: 3, skills_required: [], dependencies: [] },
    risk: { level: 'critical', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: 'rule:security.hardcoded-credential' },
    locations: [
      { file: 'src/config files/a key.ts', start_line: 2, start_column: 1 },
      { file: 'src/b.ts', start_line: 5 },
    ],
    related: [], status: 'proposed', tags: ['security.hardcoded-credential', 'security'],
    created_at: '2026-11-27T00:00:00.000Z', updated_at: '2026-11-27T00:00:00.000Z',
    ...over,
  };
}

describe('SARIF export', () => {
  it('validates against the official 2.1.0 schema', () => {
    const log = JSON.parse(exportToSarif([opp(), opp({ id: 'x', tags: ['performance.sequential-await-in-loop'], category: 'performance', severity: 'low', locations: [{ file: 'a.ts', start_line: 1, start_column: 3, end_line: 4 }] })]));
    const ok = validate(log);
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it('uses rule IDs, 1-based regions, encoded relative URIs and security-severity', () => {
    const log = JSON.parse(exportToSarif([opp()]));
    const run = log.runs[0];
    expect(run.tool.driver.rules[0].id).toBe('security.hardcoded-credential');
    expect(run.tool.driver.rules[0].properties['security-severity']).toBe('9.5');
    const r = run.results[0];
    expect(r.ruleId).toBe('security.hardcoded-credential');
    expect(r.ruleIndex).toBe(0);
    expect(r.locations[0].physicalLocation.artifactLocation).toEqual({ uri: 'src/config%20files/a%20key.ts', uriBaseId: '%SRCROOT%' });
    expect(r.locations[0].physicalLocation.region).toEqual({ startLine: 2, startColumn: 1 });
    expect(run.results).toHaveLength(2);
  });

  it('says the entry of a public catalog as readers of SARIF know it, and every name in its help', () => {
    const log = JSON.parse(exportToSarif([opp({ known_as: [knownName('leaked secret'), knownName('CWE-798')] })]));
    expect(validate(log)).toBe(true);
    const [rule] = log.runs[0].tool.driver.rules;
    expect(rule.properties.tags).toEqual(['security', 'external/cwe/cwe-798']);
    expect(rule.help.markdown).toContain('**Also called:** leaked secret, [CWE-798](https://cwe.mitre.org/data/definitions/798.html)');
  });

  it('shows each rule in its help: an example in the language of its first place, and the page that says the rest', () => {
    const change = " import express from 'express';\n-app.get('/', (q) => run('```' + q));\n+app.get('/', () => run('list'));";
    const asked: unknown[] = [];
    const log = JSON.parse(exportToSarif([opp(), opp({ id: 'x', tags: ['old.rule-that-is-no-more'] })], {
      exampleFor: (id, file) => {
        asked.push([id, file]);
        return id.startsWith('old.') ? null : { language: 'TypeScript', files: [{ file: 'src/app.ts', change }] };
      },
    }));
    expect(validate(log)).toBe(true);
    const [shown, gone] = log.runs[0].tool.driver.rules;
    expect(asked[0]).toEqual(['security.hardcoded-credential', 'src/config files/a key.ts']);
    expect(shown.help.markdown).toContain(`\`src/app.ts\`\n\n\`\`\`\`diff\n${change}\n\`\`\`\``);
    expect(shown.helpUri).toBe('https://recurrsive.com/docs/rules/security/hardcoded-credential');
    expect(gone).not.toHaveProperty('helpUri');
    expect(gone.help.markdown).not.toContain('example');
  });

  it('says how a place is reached as a flow that ends at the place, and none where it all happens there', () => {
    const way = [{ says: 'GET /cats', file: 'src/app.ts', start_line: 5 }, { says: 'find()', file: 'src/app.ts', start_line: 6 }];
    const log = JSON.parse(exportToSarif([opp({ title: 'SQL built from request input (2)', locations: [{ file: 'src/db.ts', start_line: 4, way }, { file: 'src/b.ts', start_line: 5 }] })]));
    expect(validate(log)).toBe(true);
    const [reached, here] = log.runs[0].results;
    const steps = reached.codeFlows[0].threadFlows[0].locations as Array<{ location: { message: { text: string }; physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } } } }>;
    expect(steps.map(({ location: { message, physicalLocation: p } }) => `${message.text} ${p.artifactLocation.uri}:${p.region.startLine}`)).toEqual([
      'GET /cats src/app.ts:5', 'find() src/app.ts:6', 'SQL built from request input src/db.ts:4',
    ]);
    expect(here).not.toHaveProperty('codeFlows');
  });

  it('names the place another is read beside as related to it', () => {
    const beside = { says: 'the same code since the fix in c0', file: 'src/orders.ts', start_line: 6, end_line: 7 };
    const log = JSON.parse(exportToSarif([opp({ locations: [{ file: 'src/invoices.ts', start_line: 4, beside }, { file: 'src/b.ts', start_line: 5 }] })]));
    expect(validate(log)).toBe(true);
    const [left, alone] = log.runs[0].results;
    expect(left.relatedLocations).toEqual([{ physicalLocation: { artifactLocation: { uri: 'src/orders.ts', uriBaseId: '%SRCROOT%' }, region: { startLine: 6, endLine: 7 } }, message: { text: beside.says } }]);
    expect(alone).not.toHaveProperty('relatedLocations');
  });

  it('gives a place that says how severe it is its own level', () => {
    const log = JSON.parse(exportToSarif([opp({ severity: 'high', locations: [{ file: 'src/a.ts', start_line: 2 }, { file: 'src/b.ts', start_line: 5, severity: 'medium' }] })]));
    expect(validate(log)).toBe(true);
    expect(log.runs[0].results.map((r: { level: string; properties: Record<string, string> }) => [r.level, r.properties['security-severity']])).toEqual([['error', '8.0'], ['warning', '5.5']]);
  });

  it('emits a location-less result for project-level opportunities', () => {
    const log = JSON.parse(exportToSarif([opp({ locations: [] })]));
    expect(validate(log)).toBe(true);
    expect(log.runs[0].results).toHaveLength(1);
    expect(log.runs[0].results[0].locations).toEqual([]);
  });

  it('omits closed opportunities', () => {
    const log = JSON.parse(exportToSarif([opp({ status: 'validated' }), opp({ status: 'rejected' })]));
    expect(log.runs[0].results).toEqual([]);
  });

  it('encodes each path segment', () => {
    expect(toSarifUri('./a b/c#d.ts')).toBe('a%20b/c%23d.ts');
  });
});
