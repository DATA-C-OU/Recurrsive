/**
 * What the values an expression carries become as code makes something of
 * them: put into an object or a list and read back, written into a text,
 * kept where a check says what they may be. The same in every language that
 * is read; how each writes these things is its own reader's
 * (./ts-carried.ts, ./python-carried.ts).
 */

import { ANY_ITEM, ANY_NAME, isItem, leftAfterReading } from '@recurrsive/core';
import type { CarriedValue } from '@recurrsive/core';

/** What is written before a value that still decides a URL's host: nothing, a scheme, the start of the host itself. */
const BEFORE_HOST = /^\s*(https?:?)?(\/\/[^/?#]*)?$/i;

/** The part of an address whose values the request chooses freely, as each framework names it. */
const QUERY_PART = new Set(['searchParams', 'query', 'args', 'query_params']);

/** A function that gives what is kept under what it is handed, by its name: `get_session_by_id(id)`, `findUserByEmail(email)`. What comes back is what was kept, not the key. */
export const LOOKS_UP = /^(get|find|fetch|load|lookup|look_up|retrieve|read|select|query)\w*(_by_|By[A-Z])/;

/** What lets any character through: `.`, `\S`, `\W`, `\D`, a list of what is left out (`[^/]`). */
const ANY_CHARACTER = /\\[SWD]|\[\^|(^|[^\\])\.(?![^[\]]*\])/;
/** Whether a pattern lets any character through; one longer than a person writes is taken to. */
export const letsAnyThrough = (pattern: string): boolean => pattern.length > 1000 || ANY_CHARACTER.test(pattern);
/** Whether a pattern says what every character of a text may be: with nothing in it that lets any character through, and matched to the text's end. */
export const isPlainPattern = (pattern: string | undefined, whole: boolean): boolean => pattern !== undefined && (whole || /(\$|\\Z)$/.test(pattern)) && !letsAnyThrough(pattern);

/** An address written with the whole of its host: what starts with it goes there and nowhere else. One without the `/` after the host does not say so (`https://api.example.com` starts `https://api.example.com.evil.net` too). */
export const WHOLE_HOST = /^https?:\/\/[^/?#]+\//i;
/** More values than this in one expression: those past it are left out, the request's own kept first. */
const MOST_VALUES = 16;
/** A value deeper than this in an object is not followed: past it, nothing hands the object on by name. */
const MOST_NAMES = 4;
/** More calls than this between a value and where it is used, and it is not followed further. */
export const MOST_CALLS = 4;

export const NONE: readonly CarriedValue[] = [];

/** What a check says of a value: it is one of a list, a pattern of plain characters matched all of it, or it is an address of a host the check names. */
export type Limit = 'listed' | 'shaped' | 'placed';

/** Whether a value is still what someone chose freely: it can end the text it is written into, or decide a host. */
export const isFree = (v: CarriedValue): boolean => !v.shaped || v.leads === true;

/** What a value is, as one text: two of the same say nothing more than one. */
function keyOf(v: CarriedValue): string {
  const p = v.parameter;
  const flags = (v.shaped ? 1 : 0) + (v.leads ? 2 : 0) + (v.itself ? 4 : 0) + (v.request ? 8 : 0);
  return `${p ? `${p.of}\0${p.at}\0${p.property ?? ''}` : ''}\0${v.under ?? ''}\0${flags}${v.through ? JSON.stringify(v.through) : ''}${v.except ? `\0${v.except.join('\0')}` : ''}${v.notAt ? `\0not ${v.notAt.join(' ')}` : ''}${v.readInto ? `\0${v.readInto.type} ${v.readInto.property ?? ''}` : ''}`;
}

/**
 * Whether what a value is checked against comes from elsewhere than the
 * value: the code's own, or another argument of the function
 * (`field in model.names()`). Of what the request sent beside it, or the
 * same argument holds, a check says nothing.
 */
export const isFromElsewhere = (against: readonly CarriedValue[], asked: readonly CarriedValue[]): boolean =>
  against.every((v) => v.parameter !== undefined && !asked.some((a) => a.parameter?.of === v.parameter!.of && a.parameter.at === v.parameter!.at));

/** Several expressions' values together, each once. */
export function together(lists: ReadonlyArray<readonly CarriedValue[]>): readonly CarriedValue[] {
  const some = lists.filter((l) => l.length > 0);
  return some.length < 2 && (some[0]?.length ?? 0) < 2 ? some[0] ?? NONE : distinctValues(some.flat());
}

/** Values, each once, and no more than an expression is read to carry. */
export function distinctValues(values: readonly CarriedValue[]): CarriedValue[] {
  const seen = new Set<string>();
  const out: CarriedValue[] = [];
  for (const v of values) {
    const key = keyOf(v);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out.length <= MOST_VALUES ? out : [...out.filter((v) => !v.parameter), ...out.filter((v) => v.parameter)].slice(0, MOST_VALUES);
}

/** A value something was made of: no longer the value itself. */
export function made(v: CarriedValue, leads = v.leads === true): CarriedValue {
  const { itself: _itself, except: _except, leads: _leads, ...rest } = v;
  return leads ? { ...rest, leads: true } : rest;
}

/** A path inside another (`options` and `url`: `options.url`); false for one too deep to follow. */
function deeper(path: string | undefined, name: string | undefined): string | undefined | false {
  if (path === undefined || name === undefined) return path ?? name;
  const all = `${path}.${name}`;
  return all.split('.').length <= MOST_NAMES && all;
}

/** A value put into an object under a name, or into a list. */
export function put(v: CarriedValue, name: string): CarriedValue[] {
  const under = deeper(name, v.under);
  const { notAt: _positions, ...rest } = v;
  return under === false || under === undefined ? [] : [{ ...rest, under }];
}

/** The same values, of a list whose items may have moved: at no known position. */
export function moved(values: readonly CarriedValue[]): CarriedValue[] {
  return values.map((v) => {
    const [first, ...rest] = v.under?.split('.') ?? [];
    if (first === undefined || !isItem(first)) return v;
    const { notAt: _positions, ...item } = v;
    return { ...item, under: [ANY_ITEM, ...rest].join('.') };
  });
}

/** Whether a name taken out of an object is this one: the same, or an item when every item was. */
const covers = (out: string, name: string): boolean => out === name || (out === ANY_ITEM && isItem(name));

/** What was taken out of an object, of what is read of it at a name: undefined when that is all of what was read. */
function takenOutOf(except: readonly string[], name: string): string[] | undefined {
  const left: string[] = [];
  for (const path of except) {
    const [first = '', ...rest] = path.split('.');
    if (!covers(first, name)) continue;
    if (rest.length === 0) return undefined;
    left.push(rest.join('.'));
  }
  return left;
}

/** Where in the object a request was read into a part of it stands; nothing for one too deep to follow. */
function readFurther(into: NonNullable<CarriedValue['readInto']>, name: string): Pick<CarriedValue, 'readInto'> {
  const property = deeper(into.property, name);
  return property === false || property === undefined ? { readInto: undefined } : { readInto: { type: into.type, property } };
}

/** What is read at a name of what carries `values`: a property, or an item of a list; `name` is undefined when it cannot be read here. */
export function propertyOf(values: readonly CarriedValue[], name: string | undefined): readonly CarriedValue[] {
  return values.flatMap((v): CarriedValue[] => {
    const { except, ...value } = v;
    if (v.under !== undefined) {
      if (name !== undefined && v.notAt?.includes(name)) return [];
      const left = leftAfterReading(v.under, name ?? ANY_ITEM);
      if (left === undefined) return [];
      const { under: _under, notAt: _positions, ...rest } = v;
      return [left === '' ? rest : { ...rest, under: left }];
    }
    const out = except && name !== undefined ? takenOutOf(except, name) : [];
    if (out === undefined) return [];
    const less = { ...(out.length > 0 ? { except: out } : {}), ...(v.itself && v.readInto && name !== undefined ? readFurther(v.readInto, name) : {}) };
    const last = v.through?.[v.through.length - 1];
    if (v.itself && name !== undefined && last) {
      const gives = deeper(last.gives, name);
      return gives === false || gives === undefined ? [] : [{ ...value, ...less, through: [...v.through!.slice(0, -1), { ...last, gives }] }];
    }
    if (v.itself && name !== undefined && v.parameter) {
      const property = deeper(v.parameter.property, name);
      return property === false || property === undefined ? [] : [{ ...value, ...less, parameter: { ...v.parameter, property } }];
    }
    const read = made(v, v.leads === true || (!v.parameter && name !== undefined && QUERY_PART.has(name)));
    // Of what the request says, a part read by its name is as it was sent
    return [v.itself && !v.parameter && name !== undefined ? { ...read, itself: true, ...less } : read];
  });
}

/** What of these is in a text made of the expression: what it is, or the items of a list, which are written one after the other. */
export function asText(values: readonly CarriedValue[]): CarriedValue[] {
  return values.flatMap((v): CarriedValue[] => {
    if (v.under === undefined) return [v];
    if (!isItem(v.under)) return [];
    const { under: _under, notAt: _positions, ...rest } = v;
    return [rest];
  });
}

/** A value somewhere in something made of an object, in no place that can be named. */
export function inside(v: CarriedValue): CarriedValue {
  const { under: _under, notAt: _positions, ...rest } = made(v);
  return rest;
}

/** What is left of an object when what is at these paths is taken out of it, or written over. */
export function without(values: readonly CarriedValue[], paths: readonly string[]): readonly CarriedValue[] {
  if (paths.length === 0) return values;
  return values.flatMap((v): CarriedValue[] => {
    if (v.under === undefined) return [{ ...v, except: [...new Set([...(v.except ?? []), ...paths])] }];
    const names = v.under.split('.');
    // One at no known position may be there: it is known not to be
    const places = names[0] === ANY_ITEM ? paths.filter((path) => path !== ANY_ITEM && isItem(path)) : [];
    if (places.length > 0) return [{ ...v, notAt: [...new Set([...(v.notAt ?? []), ...places])] }];
    return paths.some((path) => path.split('.').every((p, i) => names[i] !== undefined && covers(p, names[i]!))) ? [] : [v];
  });
}

/** A piece of a text: what is written there, or the values put there; `scheme` when it is a URL's own (`url.protocol`), whatever it is. */
export type Piece = string | { values: readonly CarriedValue[]; scheme?: boolean };

/** What is in a text, written piece by piece: only what nothing but a scheme stands before leads it. */
export function writtenInOrder(pieces: Iterable<Piece>): readonly CarriedValue[] {
  let before = '';
  let first = true;
  const lists: Array<readonly CarriedValue[]> = [];
  for (const piece of pieces) {
    if (typeof piece === 'string') { before += piece; continue; }
    if (first && piece.scheme) { before += 'https:'; continue; }
    const leads = first ? BEFORE_HOST.test(before) : /:\/\/$/.test(before);
    lists.push(asText(piece.values).map((v) => made(v, leads && v.leads === true)));
    first = false;
    before = '';
  }
  return together(lists);
}

/** What a value is known to be where a check of it held: of one found in a list, or of plain characters, a text that cannot end where it stands; of the first, and of an address of a named host, nothing that decides one. */
const heldTo = (values: readonly CarriedValue[], limit: Limit): CarriedValue[] => values.map(({ leads, ...v }) => ({ ...v, ...(limit === 'placed' ? {} : { shaped: true as const }), ...(leads && limit === 'shaped' ? { leads } : {}) }));

/**
 * What an expression carries where what is at a path of it is made something
 * else: the whole of it (an empty path), one property, or, for what is known
 * of each item of a list, every item.
 */
export function changedAt(values: readonly CarriedValue[], path: string, change: (there: readonly CarriedValue[]) => readonly CarriedValue[]): readonly CarriedValue[] {
  if (values.length === 0) return values;
  if (path === '') return change(values);
  const names = path.split('.');
  const there = names.reduce<readonly CarriedValue[]>((at, name) => propertyOf(at, name), values);
  if (there.length === 0) return values;
  return together([without(values, [path]), names.reduceRight<readonly CarriedValue[]>((at, name) => at.flatMap((v) => put(v, name)), change(there))]);
}

/** What an expression carries where what is at a path of it was checked. */
export const limitedAt = (values: readonly CarriedValue[], path: string, limit: Limit): readonly CarriedValue[] => changedAt(values, path, (there) => heldTo(there, limit));

/** What reading an object or a list by a key nobody knows gives: any of what it holds. */
export const anyOf = (values: readonly CarriedValue[]): CarriedValue[] => values.flatMap((v) => [...propertyOf([v], v.under === undefined ? undefined : isItem(v.under.split('.', 1)[0]!) ? ANY_ITEM : ANY_NAME)]);

/** The pieces of a text, in a list: what the text starts with is in the first; what is written further on is somewhere after it. */
export const pieces = (values: readonly CarriedValue[]): CarriedValue[] => values.flatMap((v) => [...(v.leads ? put(made(v), '0') : []), ...put(made(v), ANY_ITEM)]);

/** Every value of a list or an object as one text's: what is written of it, wherever it is in it. */
export const inOne = (values: readonly CarriedValue[]): CarriedValue[] => values.flatMap((v) => (v.under !== undefined ? [inside(v)] : v.itself && !v.through ? [...propertyOf([v], ANY_ITEM)] : [v]));

/** A text cut where a pattern matches, each match put in its place. */
export function cut(text: string, pattern: RegExp, put: (match: RegExpMatchArray) => Piece): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    pieces.push(text.slice(at, match.index), put(match));
    at = match.index + match[0].length;
  }
  return [...pieces, text.slice(at)];
}
