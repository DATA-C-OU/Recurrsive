/**
 * What the values an expression carries become as code makes something of
 * them: put into an object or a list and read back, written into a text,
 * kept where a check says what they may be. The same in every language that
 * is read; how each writes these things is its own reader's
 * (./ts-carried.ts, ./python-carried.ts).
 */

import { ANY_ITEM, isItem, leftAfterReading } from '@recurrsive/core';
import type { CarriedValue } from '@recurrsive/core';

/** What is written before a value that still decides a URL's host: nothing, a scheme, the start of the host itself. */
const BEFORE_HOST = /^\s*(https?:?)?(\/\/[^/?#]*)?$/i;

/** The part of an address whose values the request chooses freely, as each framework names it. */
const QUERY_PART = new Set(['searchParams', 'query', 'args', 'query_params']);

/** A list a value is checked against, by how it is named: `ALLOWED_SORTS`, `validColumns`, `KNOWN`. */
const NAMES_A_LIST = /^[A-Z][A-Z0-9_]+$|allow|valid|permit|support|known|sortable|white_?list/i;
/** And one that names what is refused: `BLOCKED_HOSTS`, `invalidNames`. */
const NAMES_REFUSALS = /invalid|disallow|unsupport|unknown|forbid|block|deny|denied|reserved|banned|black_?list/i;
/** Whether a list is of what is allowed, by its name. */
export const namesAllowed = (name: string): boolean => NAMES_A_LIST.test(name) && !NAMES_REFUSALS.test(name);
/** Whether a name says that what is in the list is refused. */
export const namesRefused = (name: string): boolean => NAMES_REFUSALS.test(name);

/** A function that gives what is kept under what it is handed, by its name: `get_session_by_id(id)`, `findUserByEmail(email)`. What comes back is what was kept, not the key. */
export const LOOKS_UP = /^(get|find|fetch|load|lookup|look_up|retrieve|read|select|query)\w*(_by_|By[A-Z])/;

/** What lets any character through: `.`, `\S`, `\W`, `\D`, a list of what is left out (`[^/]`). */
export const ANY_CHARACTER = /\\[SWD]|\[\^|(^|[^\\])\.(?![^[\]]*\])/;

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

/** What a value is, whichever way it came: two entries of one value differ only in the calls between. */
const keyOf = (v: CarriedValue): string => JSON.stringify([v.parameter ?? 0, v.under ?? 0, v.through ?? 0, v.shaped ?? false, v.leads ?? false, v.itself ?? false, v.except ?? 0]);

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
  return under === false || under === undefined ? [] : [{ ...v, under }];
}

/** The same values, of a list whose items may have moved: at no known position. */
export function moved(values: readonly CarriedValue[]): CarriedValue[] {
  return values.map((v) => {
    const [first, ...rest] = v.under?.split('.') ?? [];
    return first !== undefined && first !== ANY_ITEM && isItem(first) ? { ...v, under: [ANY_ITEM, ...rest].join('.') } : v;
  });
}

/** What is read at a name of what carries `values`: a property, or an item of a list; `name` is undefined when it cannot be read here. */
export function propertyOf(values: readonly CarriedValue[], name: string | undefined): readonly CarriedValue[] {
  return values.flatMap((v): CarriedValue[] => {
    if (v.under !== undefined) {
      const left = leftAfterReading(v.under, name ?? ANY_ITEM);
      if (left === undefined) return [];
      const { under: _under, ...rest } = v;
      return [left === '' ? rest : { ...rest, under: left }];
    }
    if (name !== undefined && v.except?.includes(name)) return [];
    const { except: _except, ...value } = v;
    const last = v.through?.[v.through.length - 1];
    if (v.itself && name !== undefined && last) {
      const gives = deeper(last.gives, name);
      return gives === false || gives === undefined ? [] : [{ ...value, through: [...v.through!.slice(0, -1), { ...last, gives }] }];
    }
    if (v.itself && name !== undefined && v.parameter) {
      const property = deeper(v.parameter.property, name);
      return property === false || property === undefined ? [] : [{ ...value, parameter: { ...v.parameter, property } }];
    }
    return [made(v, v.leads === true || (!v.parameter && name !== undefined && QUERY_PART.has(name)))];
  });
}

/** What of these is in a text made of the expression: what it is, or the items of a list, which are written one after the other. */
export function asText(values: readonly CarriedValue[]): CarriedValue[] {
  return values.flatMap((v): CarriedValue[] => {
    if (v.under === undefined) return [v];
    if (!isItem(v.under)) return [];
    const { under: _under, ...rest } = v;
    return [rest];
  });
}

/** A value somewhere in something made of an object, in no place that can be named. */
export function inside(v: CarriedValue): CarriedValue {
  const { under: _under, ...rest } = made(v);
  return rest;
}

/** What is left of an object when these properties are taken out of it, or written over. */
export function without(values: readonly CarriedValue[], names: readonly string[]): readonly CarriedValue[] {
  if (names.length === 0) return values;
  return values.flatMap((v): CarriedValue[] => {
    if (v.under === undefined) return [{ ...v, except: [...(v.except ?? []), ...names] }];
    return names.some((n) => v.under === n || v.under!.startsWith(`${n}.`)) ? [] : [v];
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

/** What is left of what a value was where these checks hold: nothing of one found in a list; of one a pattern matched whole, the text alone; of an address of a named host, what does not decide the host. */
export function heldTo(values: readonly CarriedValue[], limits: ReadonlySet<Limit>): readonly CarriedValue[] {
  if (limits.size === 0) return values;
  if (limits.has('listed')) return NONE;
  return values.map(({ leads, ...v }) => ({ ...v, ...(limits.has('shaped') ? { shaped: true as const } : {}), ...(leads && !limits.has('placed') ? { leads } : {}) }));
}
