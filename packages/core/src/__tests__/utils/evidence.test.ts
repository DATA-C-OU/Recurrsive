/**
 * Evidence as every surface reads it: the commits a finding made from the
 * history counted, read from `data` at one boundary and written one way.
 */

import { describe, it, expect } from 'vitest';
import { commitLine, evidenceLines, historyEvidenceOf, repairsItsFiles } from '../../utils/evidence.js';
import { HISTORY_DEFAULTS } from '../../constants/index.js';

const commits = [
  { id: '5f3a2b1c9d', at: '2026-03-08T10:00:00.000Z', subject: 'fix: upload fails for docx', fix: true },
  { id: '0a1b2c3d4e', at: '2026-02-27T09:00:00.000Z', subject: 'Add retries', fix: false },
];
const historical = { type: 'historical' as const, description: 'src/upload.ts: the 2 commits that changed it since 2025-06-23', data: { file: 'src/upload.ts', commits, total: 2 } };

describe('evidence made from the history', () => {
  it('writes a commit on one line: its day, its id, whether it was read as a fix, its subject', () => {
    expect(commits.map(commitLine)).toEqual(['2026-03-08 5f3a2b1c9d [fix] fix: upload fails for docx', '2026-02-27 0a1b2c3d4e Add retries']);
  });

  it('lists what a piece of evidence holds: what it is, then its commits', () => {
    expect(evidenceLines(historical)).toEqual([historical.description, '2026-03-08 5f3a2b1c9d [fix] fix: upload fails for docx', '2026-02-27 0a1b2c3d4e Add retries']);
    expect(evidenceLines({ type: 'code', description: 'src/upload.ts:12', data: { file: 'src/upload.ts', line: 12 } })).toEqual(['src/upload.ts:12']);
  });

  it('reads commits only from historical evidence whose data has that shape', () => {
    expect(historyEvidenceOf(historical)).toEqual({ file: 'src/upload.ts', commits, total: 2 });
    expect(historyEvidenceOf({ ...historical, type: 'code' })).toBeNull();
    expect(historyEvidenceOf({ type: 'historical', data: { file: 'src/upload.ts', commits: [{ id: 1 }] } })).toBeNull();
    expect(historyEvidenceOf({ type: 'historical' })).toBeNull();
  });

  it('counts a commit as a repair of its files when its subject says so and it is not a mass edit', () => {
    const max = HISTORY_DEFAULTS.maxChangeset;
    expect(repairsItsFiles({ fix: true, files: 1 })).toBe(true);
    expect(repairsItsFiles({ fix: true, files: max })).toBe(true);
    expect(repairsItsFiles({ fix: true, files: max + 1 })).toBe(false); // "fix lint everywhere"
    expect(repairsItsFiles({ fix: false, files: 1 })).toBe(false);
  });
});
