/**
 * Where a value stands inside an object or a list, as a path of names:
 * `options.url`, `2` for the third item of a list written out, `[].name`
 * for the name of an item whose position is not known.
 */

/** An item of a list, at no known position. */
export const ANY_ITEM = '[]';

/** A value an object holds under a name that is not known (`filters[key] = value`): what reading any name of it may give, and going through it as a list does not. */
export const ANY_NAME = '*';

/** Whether a name of a path is an item of a list. */
export const isItem = (name: string): boolean => name === ANY_ITEM || /^\d+$/.test(name);

/** Whether reading at one name can give what is at another: the same name, two items of which one is at no known position, or two names of which one is not known. */
const meets = (a: string, b: string): boolean => a === b || (isItem(a) === isItem(b) && [ANY_ITEM, ANY_NAME].some((any) => a === any || b === any));

/**
 * What reading an object at `read` gives of a value known to be at `at` in
 * it (undefined for the object itself): `''` when what is read is the value
 * or a part of it, the path the value is still at when what is read holds
 * it, undefined when the value is elsewhere in the object.
 */
export function leftAfterReading(at: string | undefined, read: string | undefined): string | undefined {
  if (at === undefined) return '';
  if (read === undefined) return at;
  const held = at.split('.');
  const names = read.split('.');
  for (let i = 0; i < held.length && i < names.length; i++) if (!meets(held[i]!, names[i]!)) return undefined;
  return held.slice(names.length).join('.');
}
