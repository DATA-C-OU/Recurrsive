/**
 * What the product is called, written once. A page, a message, a command, a
 * setting, a header, an address and a test all read it from here, so another
 * name is one change here and `node scripts/rename.mjs` for the files that
 * cannot read it (documents, manifests, workflows, compose files). A test
 * refuses the name written anywhere else in code (product-name.test.ts).
 *
 * What is stored never carries the name: a database, its tables and the ids
 * in it would be lost with it. The dashboard, the website and the scripts
 * read this one file as it is, so it imports nothing.
 */

/** What has to be said of a product: the rest of what it goes by follows from it. */
export interface Said {
  /** As a person reads it. */
  readonly name: string;
  /** Who makes it. */
  readonly company: string;
  /** Where its website is, without `https://`. */
  readonly domain: string;
  /** Its source on GitHub: `owner/repository`. */
  readonly repository: string;
  /** The word it goes by where a name must be one word: a command, a folder, a package. The name, in small letters and digits, unless another is said. */
  readonly id?: string;
}

/** What its makers can be told: that a rule is wrong, that something does not work, that something is missing. */
export type Told = 'wrong-rule' | 'problem' | 'idea';

/** Everything a product goes by, from what is said of it. */
export function productOf(said: Said) {
  const id = said.id ?? said.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return {
    name: said.name,
    company: said.company,
    id,
    /** What is typed in a terminal. */
    command: id,
    /** What an agent starts beside a person's editor. */
    mcpCommand: `${id}-mcp`,
    /** Where an analysis is kept, in a project; what a person keeps for every project is in one of this name at home. */
    folder: `.${id}`,
    /** The file that says what is left out of an analysis. */
    ignoreFile: `.${id}ignore`,
    /** The comment that accepts one finding where it stands. */
    ignoreMarker: `${id}-ignore`,
    /** What its packages are published under. */
    scope: `@${id}`,
    /** What a setting's name starts with; {@link setting} writes one whole. */
    settings: `${id.toUpperCase()}_`,
    /** A setting's name in the environment: `setting('API_KEY')`. */
    setting: (name: string): string => `${id.toUpperCase()}_${name}`,
    /** What its own HTTP headers start with. */
    header: `X-${said.name.replace(/[^A-Za-z0-9]/g, '')}-`,
    /** What the address of a resource an agent reads starts with. */
    scheme: `${id}://`,
    /** What its keys start with where other makers' stand beside them. */
    vendor: said.domain.split('.').reverse().join('.'),
    domain: said.domain,
    site: `https://${said.domain}`,
    /** Where its maker's own server is reached: the website sends whoever installs the command line there. */
    server: `https://app.${said.domain}`,
    repository: said.repository,
    /** The folder a clone of it makes. */
    checkout: said.repository.replace(/^.*\//, ''),
    source: `https://github.com/${said.repository}`,
    /**
     * Where somebody tells its makers that something is wrong or missing: a
     * form of its repository (.github/ISSUE_TEMPLATE/<about>.yml) with what is
     * known filled in, by the ids of its fields. Anybody can read what is sent
     * there, so what is filled in is the product's own (a rule, a page, a
     * version), never of a project; and whoever sends it sees it first.
     */
    tell: (about: Told, known: Readonly<Partial<Record<'rule' | 'where' | 'version', string>>> = {}): string =>
      `https://github.com/${said.repository}/issues/new?${new URLSearchParams({ template: `${about}.yml`, ...known })}`,
    /** What its image is called in the registry; the one an agent starts is `${images}-mcp`. */
    images: `ghcr.io/${said.repository.replace(/\/.*$/, '').toLowerCase()}/${id}`,
  } as const;
}

/** This product. */
export const PRODUCT = productOf({
  name: 'Recurrsive',
  company: 'DATA C',
  domain: 'recurrsive.com',
  repository: 'DATA-C-OU/Recurrsive',
});
