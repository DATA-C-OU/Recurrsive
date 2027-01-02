/**
 * Whoever tells us that something is wrong opens a form of the repository
 * with what the product knows filled in. GitHub fills in a field by its id
 * and says nothing of one that is not there, so the two are held together
 * here; and what is filled in is the product's own, whoever asks.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT, productOf, type Told } from '../product.js';

const FORMS = resolve(__dirname, '../../../../.github/ISSUE_TEMPLATE');
const form = (file: string): string => readFileSync(resolve(FORMS, file), 'utf8');
/** What each surface fills in. */
const KNOWN: Record<Told, Parameters<typeof PRODUCT.tell>[1]> = {
  'wrong-rule': { rule: 'security.sql-built-from-input', version: '0.5.7 (1a2b3c4)' },
  problem: { where: 'Dashboard, /projects/…/map', version: '1a2b3c4d5e6f' },
  idea: { where: 'Website' },
};

describe('what somebody tells us', () => {
  it('has a form for each thing, and none that nothing opens', () => {
    expect(readdirSync(FORMS).sort()).toEqual([...Object.keys(KNOWN).map((about) => `${about}.yml`), 'config.yml'].sort());
  });

  it.each(Object.entries(KNOWN) as Array<[Told, Record<string, string>]>)('%s: fills in fields its form has, as text', (about, known) => {
    const address = new URL(PRODUCT.tell(about, known));
    expect(address.origin + address.pathname).toBe(`${PRODUCT.source}/issues/new`);
    expect(Object.fromEntries(address.searchParams)).toEqual({ template: `${about}.yml`, ...known });
    const text = form(`${about}.yml`);
    for (const id of Object.keys(known)) expect(text, id).toMatch(new RegExp(`- type: (?:input|textarea)\\n    id: ${id}\\n`));
    // Whoever writes there is told first that anybody reads it
    expect(text.indexOf('Anybody can read what you write here')).toBeGreaterThan(0);
  });

  it('goes where the repository is, whatever the product is called', () => {
    expect(productOf({ name: 'Other', company: 'X', domain: 'other.test', repository: 'x/other' }).tell('idea')).toBe('https://github.com/x/other/issues/new?template=idea.yml');
    for (const file of ['problem.yml', 'config.yml']) expect(form(file)).toContain(`${PRODUCT.source}/security/advisories/new`);
  });
});
