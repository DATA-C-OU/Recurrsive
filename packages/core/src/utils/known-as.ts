/**
 * What the rest of the world calls a problem: the names people search for
 * ("SSRF"), and the entries of the catalogs other tools report by
 * (`CWE-918`, `WCAG 1.1.1`). An entry has an address in its catalog and a tag
 * that readers of SARIF know, said here once so that no surface makes its own.
 */

export interface KnownName {
  name: string;
  /** Where its catalog describes it, for an entry of one. */
  address?: string;
  /** As readers of SARIF (GitHub code scanning) know an entry of a catalog. */
  tag?: string;
}

/** The success criteria named here, by where they stand in the W3C's document. */
const CRITERIA: Readonly<Record<string, string>> = { '1.1.1': 'non-text-content', '2.1.1': 'keyboard' };

/** A name with what its catalog adds, when it is an entry of one. */
export function knownName(name: string): KnownName {
  const cwe = /^CWE-(\d+)$/.exec(name)?.[1];
  if (cwe) return { name, address: `https://cwe.mitre.org/data/definitions/${cwe}.html`, tag: `external/cwe/cwe-${cwe.padStart(3, '0')}` };
  const criterion = /^WCAG (\d\.\d\.\d+)$/.exec(name)?.[1];
  const place = criterion && CRITERIA[criterion];
  return place ? { name, address: `https://www.w3.org/TR/WCAG22/#${place}`, tag: `external/wcag/${criterion}` } : { name };
}

/** Names in a line, for a surface that shows text: `SQL injection, SQLi, CWE-89`. */
export const namesOf = (known: readonly KnownName[] | undefined): string => (known ?? []).map((k) => k.name).join(', ');
