/**
 * @module @recurrsive/cli/config/loader
 *
 * Configuration loading and validation for the Recurrsive CLI.
 *
 * Searches for configuration files in standard locations, merges with
 * sensible defaults, validates against the Zod schema from
 * `@recurrsive/core`, and resolves relative paths.
 *
 * @packageDocumentation
 */

import yaml from 'js-yaml';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { RecurrsiveConfigSchema, type GateRulesInForce, type RecurrsiveConfig } from '@recurrsive/core';
import { ConfigError } from '@recurrsive/core';
import { DEFAULT_GATE, PROJECT_CONFIG_FILES, configProblems, readProjectConfigData } from '@recurrsive/engine';

// ---------------------------------------------------------------------------
// Default Config
// ---------------------------------------------------------------------------

/**
 * Minimal default configuration used when no config file is found.
 *
 * @param projectName - Fallback project name.
 * @returns A valid {@link RecurrsiveConfig} with sensible defaults.
 */
function createDefaultConfig(projectName: string): LoadedConfig {
  return { ...RecurrsiveConfigSchema.parse({ version: '1' }), project: { name: projectName } };
}

// ---------------------------------------------------------------------------
// Config File Search
// ---------------------------------------------------------------------------

/**
 * Locate the configuration file by searching upward from `startDir`.
 *
 * @param startDir - Directory to start searching from.
 * @returns Absolute path to the config file, or `null` if not found.
 */
function findConfigFile(startDir: string): string | null {
  let dir = resolve(startDir);

  // Walk up at most 10 levels
  for (let i = 0; i < 10; i++) {
    for (const name of PROJECT_CONFIG_FILES) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break; // filesystem root
    dir = parent;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Options for {@link loadConfig}.
 */
export interface LoadConfigOptions {
  /** Directory to search from (default: `process.cwd()`). */
  cwd?: string;
  /** Explicit path to a config file (skips search). */
  configPath?: string;
  /** Fallback project name when no config is found. */
  projectName?: string;
}

/**
 * Result of loading configuration.
 */
/** A configuration as the commands read it: every part present, the project named. */
export type LoadedConfig = RecurrsiveConfig & { project: { name: string } };

export interface LoadConfigResult {
  /** The validated and merged configuration. */
  config: LoadedConfig;
  /** Path to the config file that was loaded, or `null` if defaults. */
  configPath: string | null;
  /** The project root directory (dirname of config file, or cwd). */
  projectRoot: string;
}

/**
 * Load, validate, and resolve the Recurrsive project configuration.
 *
 * Search order:
 * 1. Explicit `configPath` option.
 * 2. Walk upward from `cwd` looking for standard config file names.
 * 3. Fall back to sensible defaults.
 *
 * @param options - Loading options.
 * @returns The loaded configuration and metadata.
 * @throws {ConfigError} If the config file exists but is invalid.
 */
export async function loadConfig(options?: LoadConfigOptions): Promise<LoadConfigResult> {
  const cwd = resolve(options?.cwd ?? process.cwd());

  // Locate config file
  let configFilePath: string | null = null;
  if (options?.configPath) {
    configFilePath = resolve(cwd, options.configPath);
    if (!existsSync(configFilePath)) {
      throw new ConfigError(
        `Specified config file not found: ${configFilePath}`,
        'CONFIG_NOT_FOUND',
      );
    }
  } else {
    configFilePath = findConfigFile(cwd);
  }

  // Determine project root
  const projectRoot = configFilePath
    ? dirname(configFilePath).replace(/[/\\]\.recurrsive$/, '')
    : cwd;

  // Load or create defaults
  let rawConfig: unknown;
  if (configFilePath) {
    rawConfig = await readProjectConfigData(configFilePath);
  } else {
    // Use defaults with detected project name
    const projectName = options?.projectName ?? inferProjectName(cwd);
    return {
      config: createDefaultConfig(projectName),
      configPath: null,
      projectRoot,
    };
  }

  // Validate with Zod
  const result = RecurrsiveConfigSchema.safeParse(rawConfig);
  if (!result.success) {
    throw new ConfigError(
      `Invalid configuration in ${configFilePath}:\n${configProblems(rawConfig).map((p) => `  ${p}`).join('\n')}`,
      'CONFIG_VALIDATION_ERROR',
      result.error,
    );
  }

  return {
    // A file that does not name the project leaves it its package's or its directory's name
    config: { ...result.data, project: result.data.project ?? { name: options?.projectName ?? inferProjectName(projectRoot) } },
    configPath: configFilePath,
    projectRoot,
  };
}

/** Where `init` writes the config, and where it is written when none exists yet. */
export function defaultConfigPath(projectRoot: string): string {
  return join(projectRoot, '.recurrsive', 'config.json');
}

/**
 * Save a configuration in the format its file name says: YAML for `.yaml` /
 * `.yml`, JSON otherwise.
 *
 * @param config - The configuration object to save.
 * @param configPath - Absolute path to write the config file.
 */
export async function saveConfig(config: RecurrsiveConfig, configPath: string): Promise<void> {
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(dirname(configPath), { recursive: true });
  const text = /\.ya?ml$/.test(configPath) ? yaml.dump(config, { schema: yaml.CORE_SCHEMA }) : `${JSON.stringify(config, null, 2)}\n`;
  await writeFile(configPath, text, 'utf-8');
}

/**
 * Create and return a default configuration.
 *
 * @param projectName - Optional fallback project name.
 * @returns A valid default {@link RecurrsiveConfig}.
 */
export function getDefaultConfig(projectName?: string): RecurrsiveConfig {
  return createDefaultConfig(projectName ?? 'my-project');
}

/**
 * Infer the project name from the directory name or package.json.
 *
 * @param dir - Project root directory.
 * @returns Inferred project name.
 */
function inferProjectName(dir: string): string {
  // Try to read package.json
  const pkgPath = join(dir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const raw = readFileSync(pkgPath, 'utf-8') as string;
      const pkg = JSON.parse(raw) as Record<string, unknown>;
      if (typeof pkg['name'] === 'string') {
        return pkg['name'];
      }
    } catch { // expected
      // Fall through to directory name
    }
  }

  // Use last segment of the path
  const segments = dir.split(/[/\\]/);
  return segments[segments.length - 1] ?? 'my-project';
}

/**
 * The gate rules in force for a loaded configuration: the project's own
 * (`gate` in its file), or the defaults when it states none.
 */
export function gateOf(loaded: Pick<LoadConfigResult, 'config' | 'configPath' | 'projectRoot'>): GateRulesInForce {
  if (!loaded.config.gate || !loaded.configPath) return DEFAULT_GATE;
  return { rules: loaded.config.gate, source: 'repository', file: relative(loaded.projectRoot, loaded.configPath) };
}
