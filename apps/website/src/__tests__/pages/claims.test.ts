/**
 * The public site must describe the product as it is. These phrases named
 * features that never existed; they must not come back.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../app');
const FORBIDDEN = [/specialist debate|multi-agent/i, /\b13 analyzers\b/i, /\b89\+? rules\b/i, /\b14 (data )?collectors\b/i, /simulat(e|ion)s?\b(?![^']*Removed)/i, /forecast/i, /digital twin/i, /160\+ (REST )?endpoints/i, /plugin sdk/i, /apache age/i, /\b42 (MCP )?tools\b/i, /\b16 resources\b/i, /\b21 prompts\b/i];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|json)$/.test(f) ? [p] : [];
  });
}

describe('public claims', () => {
  it('no page names a feature that does not exist', () => {
    const offenders: string[] = [];
    for (const file of files(ROOT)) {
      const lines = readFileSync(file, 'utf8').split('\n').filter((l) => !/Removed:/.test(l));
      for (const re of FORBIDDEN) if (lines.some((l) => re.test(l))) offenders.push(`${file.replace(ROOT, 'app')}: ${re}`);
    }
    expect(offenders).toEqual([]);
  });
});
