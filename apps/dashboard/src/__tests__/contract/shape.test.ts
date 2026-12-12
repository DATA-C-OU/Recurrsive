// @vitest-environment node
/**
 * The shape check finds what it is for, in each form a type takes: a
 * required property missing, a value outside a literal union, `null` where
 * the type does not allow it, a wrong kind inside a list or a record, and it
 * accepts what the type allows (an optional property left out, a property the
 * type does not name, a union member).
 */

import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { mismatches } from './shape';

const SOURCE = `
  export interface Item { id: string; count: number; status: 'open' | 'closed'; note?: string; owner: string | null; flags: boolean }
  export interface Page { data: Item[]; total: number; byKind: Record<string, number>; anything: unknown }
  export type Answer = Page | null;
`;

/** The probe types, compiled once for the file: building a program is the slow part. */
const probe = (() => {
  const file = 'probe.ts';
  const host = ts.createCompilerHost({ strict: true });
  const read = host.getSourceFile;
  host.getSourceFile = (f, v) => (f === file ? ts.createSourceFile(file, SOURCE, v, true) : read(f, v));
  const program = ts.createProgram([file], { strict: true, noEmit: true }, host);
  const checker = program.getTypeChecker();
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(file)!)!);
  return { checker, typeOf: (name: string) => checker.getDeclaredTypeOfSymbol(exports.find((s) => s.getName() === name)!) };
})();

const item = { id: 'a', count: 1, status: 'open', owner: null, flags: true };
const page = { data: [item], total: 1, byKind: { bug: 2 }, anything: { x: 1 } };

function found(name: string, value: unknown): string[] {
  return mismatches(probe.checker, probe.typeOf(name), value).map((m) => `${m.path}: ${m.actual}`);
}

describe('the shape check', () => {
  it('accepts a value the type allows: an optional property left out, one the type does not name, null where allowed', () => {
    expect(found('Page', page)).toEqual([]);
    expect(found('Page', { ...page, extra: 'the server may say more' })).toEqual([]);
    expect(found('Answer', null)).toEqual([]);
    expect(found('Item', { ...item, note: 'with its optional note' })).toEqual([]);
  });

  it('finds a required property missing, a literal outside its union, null where not allowed, a wrong kind', () => {
    expect(found('Item', Object.fromEntries(Object.entries(item).filter(([k]) => k !== 'owner')))).toEqual(['$.owner: missing']);
    expect(found('Item', { ...item, status: 'done' })).toEqual(['$.status: "done"']);
    expect(found('Item', { ...item, id: null })).toEqual(['$.id: null']);
    expect(found('Item', { ...item, count: '1' })).toEqual(['$.count: "1"']);
    expect(found('Item', { ...item, flags: 'yes' })).toEqual(['$.flags: "yes"']);
  });

  it('looks inside lists, records and unions, and says where', () => {
    expect(found('Page', { ...page, data: [item, { ...item, count: null }] })).toEqual(['$.data[1].count: null']);
    expect(found('Page', { ...page, data: 'not a list' })).toEqual(['$.data: "not a list"']);
    expect(found('Page', { ...page, byKind: { bug: 'two' } })).toEqual(['$.byKind["bug"]: "two"']);
    expect(found('Answer', { ...page, total: undefined })).toEqual(['$.total: missing']);
    expect(found('Answer', 'neither')).toEqual(['$: "neither"']);
  });
});
