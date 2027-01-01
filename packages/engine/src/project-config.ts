/**
 * A project's the product configuration, read from its repository: the file
 * the CLI loads and the one an analysis of a clone reads the project's gate
 * rules from. One reader, so a file means the same wherever it is read.
 */

import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { ANALYZER_DEFINITIONS } from '#analyzers';
import { PRODUCT, ConfigError, DEFAULT_GATE_RULES, ProjectConfigSchema, type GateRulesInForce, type ProjectConfig } from '#core';

/** Where a project keeps its configuration, relative to its root, in the order they are looked for. */
export const PROJECT_CONFIG_FILES: readonly string[] = [
  `${PRODUCT.folder}/config.json`,
  `${PRODUCT.folder}/config.yaml`,
  `${PRODUCT.folder}/config.yml`,
  `${PRODUCT.id}.config.json`,
];

/** The most a configuration file is read: far above any real one, far below what would weigh on a server analyzing someone's repository. */
const MAX_CONFIG_BYTES = 256 * 1024;

/** The configuration file at a project's root (relative to it), or null when it has none. */
export async function projectConfigFileAt(root: string): Promise<string | null> {
  const there = await Promise.all(PROJECT_CONFIG_FILES.map((name) => stat(join(root, name)).then(() => true, () => false)));
  return PROJECT_CONFIG_FILES[there.indexOf(true)] ?? null;
}

/** The file's content as data: JSON, or YAML for a `.yaml`/`.yml` file (the core schema: plain data, no custom types or code). */
function parse(raw: string, filePath: string): unknown {
  if (/\.ya?ml$/.test(filePath)) {
    try {
      return yaml.load(raw, { schema: yaml.CORE_SCHEMA, filename: filePath }) ?? {};
    } catch (err) {
      throw new ConfigError(`Failed to parse YAML config file: ${filePath}`, 'CONFIG_PARSE_ERROR', err);
    }
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new ConfigError(`Failed to parse config file as JSON: ${filePath}`, 'CONFIG_PARSE_ERROR', err);
  }
}

/**
 * A configuration file's content, unvalidated. Throws a {@link ConfigError}
 * that says which file and what is wrong with it.
 */
export async function readProjectConfigData(filePath: string): Promise<unknown> {
  let raw: string;
  try {
    // The file may be any repository's: one larger than a configuration ever is, is not read
    const { size } = await stat(filePath);
    if (size > MAX_CONFIG_BYTES) throw new Error(`it is ${size} bytes, and a configuration file is read up to ${MAX_CONFIG_BYTES}`);
    raw = await readFile(filePath, 'utf-8');
  } catch (err) {
    throw new ConfigError(`Cannot read config file: ${filePath}`, 'CONFIG_READ_ERROR', err);
  }
  return parse(raw, filePath);
}

/** What is wrong with a configuration, one statement per key: `gate.fail_on: Invalid option…`. */
export function configProblems(data: unknown): string[] {
  const result = ProjectConfigSchema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''}${issue.message}`);
}

/**
 * The gate rules in force for the project at `root`: those its configuration
 * file states, or the defaults when it has no file or states none. A file
 * that cannot be read or is not valid is a problem the gate then fails on,
 * saying so: the defaults would pass what the project meant to stop.
 */
export async function gateRulesOf(root: string): Promise<GateRulesInForce> {
  const file = await projectConfigFileAt(root);
  if (!file) return { rules: DEFAULT_GATE_RULES, source: 'default' };
  let data: unknown;
  try {
    data = await readProjectConfigData(join(root, file));
  } catch (err) {
    return { rules: DEFAULT_GATE_RULES, source: 'repository', file, problem: `${file} could not be read: ${err instanceof ConfigError && err.cause instanceof Error ? err.cause.message : String(err)}` };
  }
  const config = ProjectConfigSchema.safeParse(data);
  if (!config.success) return { rules: DEFAULT_GATE_RULES, source: 'repository', file, problem: `${file} is not valid: ${configProblems(data).join('; ')}` };
  return config.data.gate ? { rules: config.data.gate, source: 'repository', file } : { rules: DEFAULT_GATE_RULES, source: 'default' };
}

/**
 * What the project at `root` states in its configuration, defaults filled
 * in; null when it has no file, or one that cannot be read or is not valid:
 * such a file states nothing, and the gate says what is wrong with it.
 */
export async function projectConfigOf(root: string): Promise<ProjectConfig | null> {
  const file = await projectConfigFileAt(root);
  if (!file) return null;
  try {
    const config = ProjectConfigSchema.safeParse(await readProjectConfigData(join(root, file)));
    return config.success ? config.data : null;
  } catch {
    return null;
  }
}

/**
 * What the project at `root` says about the lookup of known vulnerabilities
 * (`vulnerabilities.lookup` in its configuration): true or false when it
 * says, undefined when it says nothing. A file that cannot be read or is not
 * valid says nothing here; the gate says what is wrong with it.
 */
export async function vulnerabilityChoice(root: string): Promise<boolean | undefined> {
  return (await projectConfigOf(root))?.vulnerabilities?.lookup;
}

/**
 * Whether the project at `root` asks for the lookup itself. Without a file
 * that says so, nothing is asked: the lookup sends what the project
 * installs to a third party, which is the project's to decide.
 */
export async function asksForVulnerabilities(root: string): Promise<boolean> {
  return (await vulnerabilityChoice(root)) === true;
}

/**
 * Whether an analysis asks for the lookup, from the choices made at each
 * level: the most specific one that was made wins. A choice for this run or
 * this project (`chosen`, e.g. `--vulnerabilities` or the project's setting
 * on a server), then the repository's own configuration, then the default of
 * the workspace it is analyzed in; nothing asked when none was made.
 */
export function decideVulnerabilityLookup(levels: { chosen?: boolean | undefined; repository?: boolean | undefined; byDefault?: boolean | undefined }): boolean {
  return levels.chosen ?? levels.repository ?? levels.byDefault ?? false;
}

const ANALYZER_IDS = ANALYZER_DEFINITIONS.map((a) => a.id);

/** Escape a literal for a regular expression. */
const escapeRegExp = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** `ai`, `*` or `a*`: an analyzer ID or a glob over them. */
function matches(pattern: string, id: string): boolean {
  if (!pattern.includes('*')) return pattern === id;
  return new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`).test(id);
}

/**
 * The analyzers to run: `--analyzers` when given, else the config's
 * `analyzers.enabled` minus `analyzers.disabled`. `ids` is undefined when
 * every analyzer runs. Names that match no analyzer are returned to be reported.
 */
export function selectAnalyzers(flag: string | undefined, enabled: string[], disabled: string[]): { ids: string[] | undefined; unknown: string[] } {
  const wanted = flag ? flag.split(',').map((x) => x.trim()).filter(Boolean) : enabled;
  const off = flag ? [] : disabled;
  const unknown = [...wanted, ...off].filter((p) => !ANALYZER_IDS.some((id) => matches(p, id)));
  const ids = ANALYZER_IDS.filter((id) => wanted.some((p) => matches(p, id)) && !off.some((p) => matches(p, id)));
  return { ids: ids.length === ANALYZER_IDS.length ? undefined : ids, unknown };
}
