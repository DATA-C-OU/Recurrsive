/**
 * Which files can hold a text, told without reading them again. Of each file
 * the runs of three characters it is made of are kept, each as one bit of a
 * small table (what code search engines do with an index on disk). A text is
 * in a file only if all of its own runs are: a file that lacks one is ruled
 * out by a few bits, and one that has them all is searched. Two runs may
 * share a bit, so the table rules out and never says yes.
 *
 * On a repository of 10,545 files, 103 texts were looked for in 1.1 s with
 * the tables, made in 0.24 s of it and 13 MB in all, and in 4.5 s without.
 */

/** A table: as many bits as the file has characters, to the next power of two, between these. */
const FEWEST_BITS = 1 << 10;
const MOST_BITS = 1 << 18;

/** A number for three characters, its low bits well mixed: a table keeps only those. */
const numberOf = (a: number, b: number, c: number): number => {
  const n = Math.imul(Math.imul(a, 0x9e37) ^ b, 0x85eb) ^ c;
  return n ^ (n >>> 13);
};

/** The runs of three characters of a text, each as its number. */
export function runsOf(text: string): number[] {
  const out: number[] = [];
  for (let i = 2; i < text.length; i++) out.push(numberOf(text.charCodeAt(i - 2), text.charCodeAt(i - 1), text.charCodeAt(i)));
  return out;
}

/** The table of a file's text. */
export function tableOf(text: string): Uint32Array {
  let bits = FEWEST_BITS;
  while (bits < text.length && bits < MOST_BITS) bits *= 2;
  const table = new Uint32Array(bits / 32);
  let a = text.charCodeAt(0);
  let b = text.charCodeAt(1);
  for (let i = 2; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const at = numberOf(a, b, c) & (bits - 1);
    table[at >>> 5]! |= 1 << (at & 31);
    a = b;
    b = c;
  }
  return table;
}

/** Whether a file with this table can hold a text made of these runs; always, for a text shorter than a run. */
export function canHold(table: Uint32Array, runs: readonly number[]): boolean {
  const mask = table.length * 32 - 1;
  for (const run of runs) {
    const at = run & mask;
    if ((table[at >>> 5]! & (1 << (at & 31))) === 0) return false;
  }
  return true;
}
