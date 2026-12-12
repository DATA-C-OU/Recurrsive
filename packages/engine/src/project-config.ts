/**
 * A project's Recurrsive configuration, read from its repository: the file
 * the CLI loads and the one an analysis of a clone reads the project's gate
 * rules from. One reader, so a file means the same wherever it is read.
 */

import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { ConfigError, DEFAULT_GATE_RULES, RecurrsiveConfigSchema, type GateRulesInForce } from '@recurrsive/core';

/** Where a project keeps its configuration, relative to its root, in the order they are looked for. */
export const PROJECT_CONFIG_FILES: readonly string[] = [
  '.recurrsive/config.json',
  '.recurrsive/config.yaml',
  '.recurrsive/config.yml',
  'recurrsive.config.json',
];

/** The most a configuration file is read: far above any real one, far below what would weigh on a server analyzing someone's repository. */
const MAX_CONFIG_BYTES = 256 * 1024;

/** The configuration file at a project's root (relative to it), or null when it has none. */
export function projectConfigFileAt(root: string): string | null {
  return PROJECT_CONFIG_FILES.find((name) => existsSync(join(root, name))) ?? null;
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
  const result = RecurrsiveConfigSchema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''}${issue.message}`);
}

/**
 * The gate rules in force for the project at `root`: those its configuration
 * file states, or the defaults when it has no file or states none. A file
 * that cannot be read or is not valid is a problem the gate then fails on,
 * saying so: the defaults would pass what the project meant to stop.
 */
export async function gateRulesOf(root: string): Promise<GateRulesInForce> {
  const file = projectConfigFileAt(root);
  if (!file) return { rules: DEFAULT_GATE_RULES, source: 'default' };
  let data: unknown;
  try {
    data = await readProjectConfigData(join(root, file));
  } catch (err) {
    return { rules: DEFAULT_GATE_RULES, source: 'repository', file, problem: `${file} could not be read: ${err instanceof ConfigError && err.cause instanceof Error ? err.cause.message : String(err)}` };
  }
  const config = RecurrsiveConfigSchema.safeParse(data);
  if (!config.success) return { rules: DEFAULT_GATE_RULES, source: 'repository', file, problem: `${file} is not valid: ${configProblems(data).join('; ')}` };
  return config.data.gate ? { rules: config.data.gate, source: 'repository', file } : { rules: DEFAULT_GATE_RULES, source: 'default' };
}

/**
 * Whether the project at `root` asks for the lookup of known
 * vulnerabilities (`vulnerabilities.lookup` in its configuration). Without a
 * file that says so, nothing is asked: the lookup sends what the project
 * installs to a third party, which is the project's to decide. A file that
 * cannot be read or is not valid asks for nothing here; the gate says what
 * is wrong with it.
 */
export async function asksForVulnerabilities(root: string): Promise<boolean> {
  const file = projectConfigFileAt(root);
  if (!file) return false;
  try {
    const config = RecurrsiveConfigSchema.safeParse(await readProjectConfigData(join(root, file)));
    return config.success && config.data.vulnerabilities?.lookup === true;
  } catch {
    return false;
  }
}
