/**
 * @module core/utils/credentials
 *
 * Credentials by where they are written: the value a text gives to a name
 * that is a secret's, and the password in a connection string. (Those a
 * provider issues are known by their shape: secrets.ts.) One reader for
 * every use, as there: what the engine reports as committed is what is
 * redacted wherever the file's lines are shown or read by a model, so a
 * finding never hands out the credential it is about.
 *
 * It reads text, line by line, so it holds for every format that gives a
 * name a value: YAML, JSON, TOML, INI, properties, `.env`, a Dockerfile's
 * `ENV`, Terraform, XML, and the `name`/`value` pairs of Kubernetes and ECS;
 * and, where the value is quoted, for every programming language.
 */

/** What the name of a credential ends with. */
const SECRET_WORDS = '(?:passw(?:or)?d|passphrase|secret|secret[_-]?(?:access[_-]?)?key|api[_-]?key|(?:api|auth|access|refresh|bearer|session)[_-]?token|private[_-]?key|(?:signing|encryption|master)[_-]?key|client[_-]?secret)';

/**
 * Names whose string value is a credential (`password = "…"`, `apiKey: '…'`),
 * at the end of a variable, property or key name.
 */
export const SECRET_NAME = new RegExp(`${SECRET_WORDS}$`, 'i');

/**
 * Whether a line says a secret's name anywhere: one that does not gives none
 * a value. Asked first of every line, for nearly none does, and the forms a
 * credential is written in take many times longer to try.
 */
const SAYS_ONE = new RegExp(SECRET_WORDS, 'i');
export const saysASecretsName = (line: string): boolean => SAYS_ONE.test(line);

const PLACEHOLDER = /(example|sample|dummy|placeholder|change[-_]?(me|this|it)|replace[-_]?(me|this|with)|your[-_ ]|xxx|\*\*\*|<[^>]+>|\$\{|\{\{|test|fake|mock|redacted|todo|none|null|undefined|secret|password|0123456789|123456789|abcdefgh)/i;
/** A hash of a password, by the mark of what made it: whoever reads it still has to find the password. */
const HASHED = /^(?:\{[A-Z0-9-]+\}|\$(?:2[abxy]?|argon2\w*|scrypt|pbkdf2[\w-]*|[1-6y]|apr1)\$|(?:md5|sha\d+|pbkdf2\w*|bcrypt\w*|argon2\w*|scrypt)\$)/i;
/** Where the value is, and not the value: a variable (`$DB_PASS`), a call, another tool's expression, an encrypted text, a path, an address in a vault. */
const ELSEWHERE = /^(?:\$[A-Za-z_]\w*$|\$\(|\$?[\w.]+\(|!|ENC\[|%\w+%$|@|arn:|(?:ref\+)?[a-z]*(?:vault|secretsmanager|ssm|op|sm|gsm|keyvault):|(?:~|\.{1,2})\/|\/(?:etc|run|var|opt|home|usr|app|mnt|srv|tmp|data|certs?|keys?|secrets?)\/)/i;
/** Words between slashes say where something is: `os.environ/OPENAI_API_KEY`, `oidc/google/aud`, `auth/reset_passwd`; the parts of a random value are of no one case. */
const WORDS_OF_A_PATH = /^(?:[a-z0-9_.-]+|[A-Z0-9_]+)(?:\/(?:[a-z0-9_.-]+|[A-Z0-9_]+))+$/;
/** A place that is filled in: `{api_key}`. */
const FILLED_IN = /\{[\w.]+\}/;
/** An address on the same host, by its words: `/api/auth/refreshToken`, `/api/v1/session/refresh`. */
const ON_THIS_HOST = /^(?:\/(?:[A-Za-z_.:-]+|v\d+))+$/;
/** YAML's own signs for a value written once and meant again: `&encryption-key`, `*encryption-key`. */
const ANCHOR = /^[&*][A-Za-z_][\w-]*$/;
/** A key its issuer makes for browsers, so that whoever opens the page has it: PostHog's, Stripe's publishable one, Mapbox's public one, Supabase's. */
const FOR_BROWSERS = /^(?:phc_|pk_(?:live|test)_|pk\.eyJ|sb_publishable_)/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Whether a string given to a secret's name reads as a real value: not a placeholder, a name (an identifier, a URN), where the value is found, its hash, an address, prose, or a key that is everybody's. */
export function looksLikeRealSecret(value: string): boolean {
  if (value.length < 8 || value.length > 200) return false;
  // identifiers such as `customer_api_key`, `api-token-name`, a selector `.data-api` or a sentinel `__flat_cost__` are names, not values; a UUID is what an issuer gives
  if (/^[.#_]*[a-z0-9]+([_.-][a-z0-9]+)+_*$/.test(value) && !UUID.test(value)) return false;
  // A word, or words joined as a language joins them, is something said, in any script: "Parolanız", "Mot-de-passe"
  if (/^\p{L}[\p{L}\p{M}]*(?:['’.\-][\p{L}\p{M}]+)*$/u.test(value)) return false;
  // What a value is made of, a letter being a letter in every script (an accented one is no symbol)
  const classes = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{M}\p{N}]/u].filter((re) => re.test(value)).length;
  if (classes < 2) return false;
  if (HASHED.test(value) || [PLACEHOLDER, ELSEWHERE, WORDS_OF_A_PATH, FILLED_IN, ON_THIS_HOST, ANCHOR, FOR_BROWSERS].some((said) => said.test(value))) return false;
  if (/^[A-Z_]+$/.test(value)) return false; // env var name, not a value
  // A name in a registered namespace says what kind of thing something is: `urn:ietf:params:oauth:token-type:access_token`
  if (/^urn:[a-z0-9][a-z0-9-]{0,31}:/i.test(value)) return false;
  // An address, in any scheme, is not the credential: the password written in it is (`scheme://user:password@host`)
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  if (/\s/.test(value)) return false;
  return new Set(value).size >= 6;
}

/** What a name says of its value that makes it none: `ExampleClientSecret`, `hashed_secret`, `encrypted_password`. */
const NO_CREDENTIAL = /example|sample|dummy|fake|mock|placeholder|hash|encrypted|sealed|masked|redacted/i;

/** Whether a name is that of a credential: it is a secret's (`password`, `apiKey`), a name and not a phrase for people, and says nothing that makes its value none. */
export const namesASecret = (name: string): boolean => !/\s/.test(name) && SECRET_NAME.test(name) && !NO_CREDENTIAL.test(name);

/** A credential written in a text. */
export interface WrittenCredential {
  /** What it is given to: `MYSQL_PASSWORD`; null for the password of a connection string, whatever that is given to. */
  name: string | null;
  value: string;
  /** Its line, and where it begins in it, both from 0. */
  line: number;
  column: number;
}

/** What a connection string is written with: an address's password, or a `Password=`. */
const MAY_CONNECT = /:\/\/|pwd/i;

/** Longer lines are data or minified code: nobody wrote a credential there by hand, and reading them takes time. */
const MAX_LINE = 2_000;

const NAME = '([A-Za-z_$][\\w$.-]*)';
/** `password = "…"`, `"apiKey": "…"`, `:client_secret => '…'`. The name starts at a word's start, which keeps the match linear. */
const QUOTED = new RegExp(`(?<![\\w$.-])${NAME}["']?\\s*(?::|=|:=|=>)\\s*(["'\`])([^"'\`\\r\\n]{8,})\\2`, 'dg');
/** PHP's `define('DB_PASSWORD', '…')`. */
const DEFINED = new RegExp(`\\bdefine\\(\\s*["']${NAME}["']\\s*,\\s*(["'])([^"'\\r\\n]{8,})\\2`, 'dg');
/** `{ "name": "DB_PASSWORD", "value": "…" }`, `<add key="DbPassword" value="…" />`. */
const PAIR = new RegExp(`\\b(?:name|key)["']?\\s*[:=]\\s*["']${NAME}["']\\s*,?\\s*["']?value["']?\\s*[:=]\\s*(["'])([^"'\\r\\n]{8,})\\2`, 'dgi');
/** `<password>…</password>`. */
const ELEMENT = new RegExp(`<${NAME}()>([^<>\\r\\n]{8,})</\\1>`, 'dg');
/**
 * A whole line that gives a name a value without quotes, as YAML, INI, properties, `.env` and a Dockerfile write it; and a
 * Dockerfile's older `ENV NAME value`. A colon gives one only with a space after it: `api_key:org_1#read` is one word of YAML.
 */
const BARE = [
  new RegExp(`^\\s*(?:-\\s+)?(?:(?:export|ENV|ARG)\\s+)?["']?${NAME}["']?\\s*(?:=\\s*|:\\s+)([^\\s"'\`#].*)$`, 'd'),
  new RegExp(`^\\s*ENV\\s+${NAME}\\s+([^\\s"'=].*)$`, 'd'),
];
/** The two lines of a pair: `- name: DB_PASSWORD`, then `value: …`. */
const PAIR_NAME = /^\s*(?:-\s+)?["']?(?:name|key)["']?\s*[:=]\s*["']?([A-Za-z_][\w.-]*)["']?\s*,?\s*$/i;
const PAIR_VALUE = /^\s*["']?value["']?\s*[:=]\s*(["']?)([^"'\r\n]{8,}?)\1\s*,?\s*(?:\s#.*)?$/di;
/** `postgres://app:…@db/app`: the scheme starts where no scheme character precedes it, which keeps the match linear. */
const IN_ADDRESS = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/([^\s:@/'"`]*):([^\s@/'"`]+)@([^\s/'"`:?]*)/dgi;
/** `Server=db;User Id=app;Password=…`. */
const IN_CONNECTION = /(?:^|[;"'\s])(?:password|pwd)\s*=\s*([^;"'\s]+)/dgi;
const NAMES_A_SERVER = /\b(?:server|data source|host|user id|uid|initial catalog|database)\s*=/i;
/** A database on the machine that runs the code is its developer's, and one at `host` is an explanation. */
const NO_ONES_SERVER = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?|host\.docker\.internal|host(?:name)?|server|domain|ip|address|(?:.*\.)?example(?:\..*)?)$/i;

type Found = Omit<WrittenCredential, 'line'>;

/** The part of a match a credential stands in. */
const part = (m: RegExpExecArray, group: number): { value: string; column: number } => ({ value: m[group]!, column: m.indices![group]![0] });

/** What a line without quotes gives its name: up to a comment, without the comma or semicolon that ends it. */
const bareValue = (rest: string): string => rest.replace(/\s#.*$/, '').trimEnd().replace(/[,;]$/, '');

/** Those one line gives to a secret's name: with quotes in any text, without them where the text is a configuration. */
function givenOn(text: string, configuration: boolean): Found[] {
  // A form's field has a name and a value too: what a page asks for
  const quoted = (/<input\b/i.test(text) ? [QUOTED] : [QUOTED, DEFINED, PAIR, ELEMENT]).flatMap((form) => [...text.matchAll(form)].map((m) => ({ name: m[1]!, ...part(m, 3) })));
  const bare = (configuration ? BARE : []).flatMap((form) => {
    const m = form.exec(text);
    return m ? [{ name: m[1]!, value: bareValue(m[2]!), column: m.indices![2]![0] }] : [];
  });
  return [...quoted, ...bare].map((f) => ({ ...f, name: f.name.split('.').pop()! })).filter((f) => namesASecret(f.name) && looksLikeRealSecret(f.value));
}

/** The passwords in one line's connection strings, but one that is its user's name or for this machine alone. */
function connecting(text: string): Found[] {
  const inAddresses = text.includes('://')
    ? [...text.matchAll(IN_ADDRESS)].filter((m) => m[2] !== m[1] && !NO_ONES_SERVER.test(m[3]!) && looksLikeRealSecret(m[2]!)).map((m) => part(m, 2))
    : [];
  const inStrings = NAMES_A_SERVER.test(text) ? [...text.matchAll(IN_CONNECTION)].filter((m) => looksLikeRealSecret(m[1]!)).map((m) => part(m, 1)) : [];
  return [...inAddresses, ...inStrings].map((found) => ({ name: null, ...found }));
}

/**
 * The credentials written in a text, in order, each once.
 *
 * @param configuration - Whether the text is a configuration's, where a value needs no quotes; in code, what has none is code.
 */
export function credentialsWritten(lines: readonly string[], configuration: boolean): WrittenCredential[] {
  const out: WrittenCredential[] = [];
  let pairOf: string | null = null; // the name a `value` on the next line belongs to
  for (const [line, text] of lines.entries()) {
    if (text.length > MAX_LINE || !/[:=>,]|^\s*ENV\s/.test(text)) continue;
    if (pairOf === null && !saysASecretsName(text) && !MAY_CONNECT.test(text)) continue;
    const here = [...connecting(text), ...givenOn(text, configuration)];
    const value = pairOf === null ? null : PAIR_VALUE.exec(text);
    if (value && namesASecret(pairOf!) && looksLikeRealSecret(value[2]!)) here.push({ name: pairOf, ...part(value, 2) });
    pairOf = PAIR_NAME.exec(text)?.[1] ?? null;
    // Two forms may read one value: what stands at one place is one credential
    const once = new Map(here.filter((found) => !holdsAnother(found, here)).map((found) => [found.column, found]));
    for (const column of [...once.keys()].sort((a, b) => a - b)) out.push({ ...once.get(column)!, line });
  }
  return out;
}

/** Whether another credential stands in this value: of a connection string given to a secret's name, the password is it. */
const holdsAnother = (found: Found, all: readonly Found[]): boolean =>
  all.some((other) => other !== found && other.name === null && found.name !== null && found.column < other.column && found.column + found.value.length >= other.column + other.value.length);

/** The formats of configuration, by the name of the file: where a line gives a name a value, with or without quotes. */
const CONFIGURATION = /(?:^|\/)(?:\.env[^/]*|[^/]+\.env|(?:Dockerfile|Containerfile)[^/]*|[^/]+\.(?:ya?ml|jsonc?|json5|toml|ini|cfg|cnf|conf|config|properties|tfvars|tf|hcl|xml|plist))$/i;

/** Whether a file is a configuration by its name, whose lines need no quotes to say a value. */
export const isConfiguration = (path: string): boolean => CONFIGURATION.test(path);
