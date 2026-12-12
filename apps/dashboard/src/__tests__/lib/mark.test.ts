/**
 * One mark for the product: the dashboard and the website serve the same
 * drawing as their icon and show it in their headers.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const APPS = join(__dirname, '..', '..', '..', '..');

describe('the product\'s mark', () => {
  it('is one drawing in the dashboard and on the website', () => {
    const dashboard = readFileSync(join(APPS, 'dashboard', 'src', 'app', 'icon.svg'), 'utf8');
    const website = readFileSync(join(APPS, 'website', 'src', 'app', 'icon.svg'), 'utf8');
    expect(website).toBe(dashboard);
    expect(dashboard).toContain('<svg');
  });
});
