import { describe, it, expect } from 'vitest';
import { validate } from 'uuid';
import { generateId, stableId } from '../../utils/id.js';

// ---------------------------------------------------------------------------
// generateId
// ---------------------------------------------------------------------------
describe('generateId', () => {
  it('returns a string', () => {
    const id = generateId();
    expect(typeof id).toBe('string');
  });

  it('returns a non-empty string', () => {
    const id = generateId();
    expect(id.length).toBeGreaterThan(0);
  });

  it('returns a valid UUID v4 format (8-4-4-4-12 hex groups)', () => {
    const id = generateId();
    const uuidV4Regex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(id).toMatch(uuidV4Regex);
  });

  it('returns unique values on repeated calls', () => {
    const ids = new Set(Array.from({ length: 100 }, () => generateId()));
    expect(ids.size).toBe(100);
  });

  it('is a well-formed UUID', () => {
    expect(validate(generateId())).toBe(true);
  });

  it('returns exactly 36 characters (UUID canonical form)', () => {
    const id = generateId();
    expect(id.length).toBe(36);
  });
});

// ---------------------------------------------------------------------------
// stableId
// ---------------------------------------------------------------------------
describe('stableId', () => {
  it('gives the same UUID for the same parts, on every call', () => {
    const id = stableId('function', 'src/a.ts', 'foo');
    expect(validate(id)).toBe(true);
    expect(stableId('function', 'src/a.ts', 'foo')).toBe(id);
    expect(id).toBe('7744dcf8-4a9c-567e-897d-7a102a23d2fe'); // fixed: an ID is the same on every machine and in every release
  });

  it('gives different UUIDs for different parts, and keeps the parts apart', () => {
    expect(stableId('function', 'src/a.ts', 'foo')).not.toBe(stableId('function', 'src/a.ts', 'bar'));
    expect(stableId('ab', 'c')).not.toBe(stableId('a', 'bc'));
    expect(stableId('a', 1)).toBe(stableId('a', '1'));
  });
});
