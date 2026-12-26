/**
 * How every surface writes: counts, hours, lists, an opportunity's kind, and
 * code in a sentence. The command line, the reports, the API and MCP have it
 * from this package; the dashboard, which is built apart from it and runs in
 * a browser, reads this one file as it is. So it imports nothing.
 */

/**
 * A count with its noun: "1 finding", "3 findings", "1 opportunity",
 * "1,450 findings". Every count a person reads goes through it, so none says
 * "1 findings" (a guard test scans the sources for counts that do not).
 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${counted(n)} ${n === 1 ? one : many}`;
}

/**
 * A count with its separators, as every surface writes one: "1,450". A page
 * that said "1450" beside a sentence that said "1,450" is why no surface
 * formats a number itself (a guard test refuses `toLocaleString` elsewhere).
 */
export function counted(n: number): string {
  return n.toLocaleString('en');
}

/** Hours as every surface writes them: "0.6 h", "13 h", "2,800 h". */
export function hoursSaid(hours: number): string {
  return `${hours.toLocaleString('en', { maximumFractionDigits: 1 })} h`;
}

/** Names in a sentence: `a`, `a and b`, `a, b and c`. */
export const listed = (names: readonly string[], last: 'and' | 'or' = 'and'): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}` : names.join(''));

/**
 * What a person reads for an opportunity's kind. The whole list is
 * "opportunities", so the kind stored as `opportunity` is said as what it
 * is: an improvement (something to gain: speed, cost, reach), beside a risk
 * (something that can go wrong) and debt (something that costs later). One
 * wording for every surface a person reads; records keep the stored word.
 */
export const OPPORTUNITY_KINDS: Readonly<Record<'risk' | 'debt' | 'opportunity', { one: string; many: string }>> = {
  risk: { one: 'risk', many: 'risks' },
  debt: { one: 'debt', many: 'debt' },
  opportunity: { one: 'improvement', many: 'improvements' },
};

/** A text's pieces, each code or not, as CommonMark reads code spans: a run of backticks opens one, the next run as long closes it. */
export function inlinePieces(text: string): Array<{ text: string; code: boolean }> {
  const runs = [...text.matchAll(/`+/g)].map((m) => ({ at: m.index, end: m.index + m[0].length, closedBy: -1 }));
  const nextOfLength = new Map<number, number>();
  for (let i = runs.length - 1; i >= 0; i--) {
    const length = runs[i]!.end - runs[i]!.at;
    runs[i]!.closedBy = nextOfLength.get(length) ?? -1;
    nextOfLength.set(length, i);
  }
  const pieces: Array<{ text: string; code: boolean }> = [];
  let from = 0;
  for (let i = 0; i < runs.length; i++) {
    const open = runs[i]!;
    const close = runs[open.closedBy];
    if (!close) continue; // nothing closes it: backticks as written
    if (open.at > from) pieces.push({ text: text.slice(from, open.at), code: false });
    const inside = text.slice(open.end, close.at);
    // A space at each end keeps a backtick at the edge of the code apart from those around it
    pieces.push({ text: inside.startsWith(' ') && inside.endsWith(' ') && inside.trim() !== '' ? inside.slice(1, -1) : inside, code: true });
    from = close.end;
    i = open.closedBy;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), code: false });
  return pieces;
}

/** What no analysis can see of a fix stands under these words, wherever a person or an agent reads it. */
export const CHECK_YOURSELF = 'Check yourself';
