/**
 * The product's name in a text that cannot read it from its definition: a
 * document, a manifest, a workflow. One pass from every form one
 * name takes to the same form of the other, longest first, so an address
 * that stays as it is is not half renamed by the word inside it.
 */

/** Kept as they were written: what was done and said while the product had the name it had. */
export const RECORDS = [/^CHANGELOG\.md$/, /^docs\/ROADMAP\.md$/, /^docs\/.*\d{4}-\d{2}-\d{2}\.md$/];
export const isRecord = (file) => RECORDS.some((r) => r.test(file));

const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const article = (name) => (/^[aeiou]/i.test(name) ? 'an' : 'a');
const asSaid = (was, now) => (was[0] === was[0].toUpperCase() ? now[0].toUpperCase() + now.slice(1) : now);

/** The forms of a name in a text, each with what it becomes. */
function forms(from, to) {
  const owner = (product) => product.repository.replace(/\/.*$/, '');
  return [
    [literal(from.images), () => to.images],
    [literal(from.repository), () => to.repository],
    [`\\b${literal(owner(from))}\\b`, () => owner(to)],
    [`${literal(from.domain)}\\b`, () => to.domain],
    [`${literal(from.vendor)}\\b`, () => to.vendor],
    [literal(from.header), () => to.header],
    // A clone's folder: in a path, after the command that goes there, and where a manifest has the repository in two halves
    [`(?<=/|\\bcd |"repo": ")${literal(from.checkout)}\\b`, () => to.checkout],
    [`\\b[Aa]n? ${literal(from.name)}\\b`, (found) => `${asSaid(found, article(to.name))} ${to.name}`],
    [literal(from.name), () => to.name],
    [literal(from.company), () => to.company],
    [literal(from.id.toUpperCase()), () => to.id.toUpperCase()],
    [literal(from.id), () => to.id],
  ];
}

/** A function that gives a text with one product's names in place of another's. */
export function renaming(from, to) {
  const all = forms(from, to);
  const any = new RegExp(all.map(([pattern]) => `(${pattern})`).join('|'), 'g');
  return (text) => text.replace(any, (found, ...groups) => all[groups.findIndex((g) => g !== undefined)][1](found));
}
