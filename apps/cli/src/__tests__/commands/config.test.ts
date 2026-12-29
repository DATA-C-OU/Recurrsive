/**
 * Unit tests for the `config` command.
 *
 * Tests cover:
 * - `config view` shows configuration when config file exists
 * - `config view --json` outputs valid JSON
 * - `config view` shows defaults when no config file found
 * - `config validate` succeeds with valid config
 * - `config validate` reports errors with invalid config
 * - `config path` prints the config file path
 * - `config path` handles missing config
 * - `config get` displays value for known key
 * - `config get` shows error for unknown key
 * - `config set` updates value
 * - `config reset` creates default config
 */

import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

// ---------------------------------------------------------------------------
// Mock external dependencies
// ---------------------------------------------------------------------------

vi.mock('../../config/loader.js', () => ({
  loadConfig: vi.fn(),
  saveConfig: vi.fn().mockResolvedValue(undefined),
  getDefaultConfig: vi.fn(),
  defaultConfigPath: vi.fn((root: string) => `${root}/${PRODUCT.folder}/config.json`),
}));

vi.mock('#core', async (original) => {
  const actual = {
    ...await original<typeof import('#core')>(),
    ProjectConfigSchema: {
      safeParse: vi.fn(),
    },
    ConfigError: class ConfigError extends Error {
      code: string | undefined;
      constructor(message: string, code?: string) {
        super(message);
        this.name = 'ConfigError';
        this.code = code;
      }
    },
  };
  return actual;
});

vi.mock('../../output/terminal.js', () => ({
  banner: vi.fn(),
  header: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
  bold: vi.fn((t: string) => t),
  cyan: vi.fn((t: string) => t),
  dim: vi.fn((t: string) => t),
  green: vi.fn((t: string) => t),
  yellow: vi.fn((t: string) => t),
  red: vi.fn((t: string) => t),
}));

import { loadConfig, saveConfig, getDefaultConfig } from '../../config/loader.js';
import { PRODUCT, ProjectConfigSchema, ConfigError } from '#core';
import { registerConfigCommand } from '../../commands/config.js';
import {
  banner,
  header,
  success,
  error as termError,
  warning,
  info,
} from '../../output/terminal.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A valid config object matching the resolved shape. */
const validConfig = {
  version: '1',
  project: { name: 'test-project' },
  analyzers: { enabled: ['*'], disabled: [] },
  output: { format: 'markdown', directory: PRODUCT.folder },
};

/** Default loadConfig mock return value with config file present. */
const withConfigFile = {
  config: validConfig,
  configPath: `/project/${PRODUCT.folder}/config.json`,
  projectRoot: '/project',
};

/** Default loadConfig mock return value without config file. */
const withoutConfigFile = {
  config: validConfig,
  configPath: null,
  projectRoot: '/project',
};

/**
 * Create a fake Commander program that captures the action handlers
 * for the `config` subcommands.
 */
function createFakeProgram() {
  const actions: Record<string, (...args: unknown[]) => Promise<void>> = {};

  const makeSubcommandChain = (name: string) => {
    const chain = {
      description: vi.fn().mockReturnThis(),
      option: vi.fn().mockReturnThis(),
      argument: vi.fn().mockReturnThis(),
      action: vi.fn((fn: (...args: unknown[]) => Promise<void>) => {
        actions[name] = fn;
        return chain;
      }),
    };
    return chain;
  };

  const configChain = {
    description: vi.fn().mockReturnThis(),
    command: vi.fn((name: string) => makeSubcommandChain(name)),
  };

  const program = {
    command: vi.fn().mockReturnValue(configChain),
  };

  registerConfigCommand(program as any);

  return {
    program,
    runView: (opts: { json?: boolean } = {}) => {
      if (!actions['view']) throw new Error('view action not registered');
      return actions['view'](opts);
    },
    runValidate: () => {
      if (!actions['validate']) throw new Error('validate action not registered');
      return actions['validate']({});
    },
    runPath: () => {
      if (!actions['path']) throw new Error('path action not registered');
      return actions['path']({});
    },
    runGet: (key: string) => {
      if (!actions['get']) throw new Error('get action not registered');
      return actions['get'](key);
    },
    runSet: (key: string, value: string) => {
      if (!actions['set']) throw new Error('set action not registered');
      return actions['set'](key, value);
    },
    runReset: () => {
      if (!actions['reset']) throw new Error('reset action not registered');
      return actions['reset']();
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('registerConfigCommand', () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let processExitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    (loadConfig as Mock).mockResolvedValue({ ...withConfigFile, config: structuredClone(validConfig) });
    consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
  });

  afterEach(() => {
    consoleSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  // ── Command Registration ───────────────────────────────────────────────

  describe('command registration', () => {
    it('registers the "config" command', () => {
      const { program } = createFakeProgram();
      expect(program.command).toHaveBeenCalledWith('config');
    });
  });

  // ── config view ────────────────────────────────────────────────────────

  describe('config view', () => {
    it('shows configuration when config file exists', async () => {
      const { runView } = createFakeProgram();
      await runView();

      expect(banner).toHaveBeenCalled();
      expect(header).toHaveBeenCalledWith('Resolved Configuration');
      expect(info).toHaveBeenCalledWith(
        expect.stringContaining(`/project/${PRODUCT.folder}/config.json`),
      );
    });

    it('outputs valid JSON with --json flag', async () => {
      const { runView } = createFakeProgram();
      await runView({ json: true });

      expect(consoleSpy).toHaveBeenCalledTimes(1);
      const output = JSON.parse(consoleSpy.mock.calls[0]![0] as string);
      expect(output).toEqual(validConfig);
      // Should NOT call banner in JSON mode
      expect(banner).not.toHaveBeenCalled();
    });

    it('shows defaults when no config file found', async () => {
      (loadConfig as Mock).mockResolvedValue(withoutConfigFile);
      const { runView } = createFakeProgram();
      await runView();

      expect(banner).toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        expect.stringContaining('defaults'),
      );
    });

    it('prints the project root', async () => {
      const { runView } = createFakeProgram();
      await runView();

      expect(info).toHaveBeenCalledWith(
        expect.stringContaining('/project'),
      );
    });
  });

  // ── config validate ────────────────────────────────────────────────────

  describe('config validate', () => {
    it('succeeds with valid config', async () => {
      (ProjectConfigSchema.safeParse as Mock).mockReturnValue({
        success: true,
        data: validConfig,
      });

      const { runValidate } = createFakeProgram();
      await runValidate();

      expect(banner).toHaveBeenCalled();
      expect(header).toHaveBeenCalledWith('Configuration Validation');
      expect(success).toHaveBeenCalledWith(
        expect.stringContaining('valid'),
      );
    });

    it('shows summary details after successful validation', async () => {
      (ProjectConfigSchema.safeParse as Mock).mockReturnValue({
        success: true,
        data: validConfig,
      });

      const { runValidate } = createFakeProgram();
      await runValidate();

      // Should display the project name and the output format
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('test-project'),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('markdown'),
      );
    });

    it('reports errors with invalid config', async () => {
      (ProjectConfigSchema.safeParse as Mock).mockReturnValue({
        success: false,
        error: {
          issues: [
            { path: ['project', 'name'], message: 'Required' },
            { path: ['output', 'format'], message: 'Invalid enum value' },
          ],
        },
      });

      const { runValidate } = createFakeProgram();
      await runValidate();

      expect(termError).toHaveBeenCalledWith(
        expect.stringContaining('validation errors'),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('project.name'),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('output.format'),
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('warns when no config file found', async () => {
      (loadConfig as Mock).mockResolvedValue(withoutConfigFile);

      const { runValidate } = createFakeProgram();
      await runValidate();

      expect(warning).toHaveBeenCalledWith(
        expect.stringContaining('No config file found'),
      );
    });

    it('handles ConfigError from loadConfig', async () => {
      (loadConfig as Mock).mockRejectedValue(
        new ConfigError('Bad config file', 'CONFIG_READ_ERROR'),
      );

      const { runValidate } = createFakeProgram();
      await runValidate();

      expect(termError).toHaveBeenCalledWith(
        expect.stringContaining('Bad config file'),
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('handles unexpected errors from loadConfig', async () => {
      (loadConfig as Mock).mockRejectedValue(new Error('Disk failure'));

      const { runValidate } = createFakeProgram();
      await runValidate();

      expect(termError).toHaveBeenCalledWith(
        expect.stringContaining('Disk failure'),
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });

  // ── config path ────────────────────────────────────────────────────────

  describe('config path', () => {
    it('prints the config file path', async () => {
      const { runPath } = createFakeProgram();
      await runPath();

      expect(consoleSpy).toHaveBeenCalledWith(
        `/project/${PRODUCT.folder}/config.json`,
      );
    });

    it('handles missing config with error output', async () => {
      (loadConfig as Mock).mockResolvedValue(withoutConfigFile);

      const { runPath } = createFakeProgram();
      await runPath();

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('No config file found'),
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('prints project root when no config file', async () => {
      (loadConfig as Mock).mockResolvedValue(withoutConfigFile);

      const { runPath } = createFakeProgram();
      await runPath();

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('/project'),
      );
    });
  });

  // ── config get ─────────────────────────────────────────────────────────

  describe('config get', () => {
    it('displays value for known key', async () => {
      const { runGet } = createFakeProgram();
      await runGet('output.format');

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('output.format'),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('markdown'),
      );
    });

    it('knows no key that nothing reads (graph.provider, governance.*, reports.*)', async () => {
      for (const key of ['graph.provider', 'governance.pii_detection', 'reports.format', 'analysis.max_findings']) {
        vi.clearAllMocks();
        const { runGet } = createFakeProgram();
        await runGet(key);
        expect(termError).toHaveBeenCalledWith(expect.stringContaining('Unknown config key'));
      }
    });

    it('shows error for unknown key', async () => {
      const { runGet } = createFakeProgram();
      await runGet('nonexistent.key');

      expect(termError).toHaveBeenCalledWith(
        expect.stringContaining('Unknown config key'),
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('lists known keys when key is unknown', async () => {
      const { runGet } = createFakeProgram();
      await runGet('bad.key');

      expect(info).toHaveBeenCalledWith(
        expect.stringContaining('output.format'),
      );
    });
  });

  // ── config set ─────────────────────────────────────────────────────────

  describe('config set', () => {
    it('updates the value in the file the config was read from', async () => {
      const saved = { ...validConfig, output: { ...validConfig.output, format: 'json' } };
      (ProjectConfigSchema.safeParse as Mock).mockReturnValue({ success: true, data: saved });
      const { runSet } = createFakeProgram();
      await runSet('output.format', 'json');

      expect(saveConfig).toHaveBeenCalledWith(saved, `/project/${PRODUCT.folder}/config.json`);
      expect(success).toHaveBeenCalledWith(expect.stringContaining('output.format'));
      expect(success).toHaveBeenCalledWith(expect.stringContaining('json'));
    });

    it('keeps a YAML config YAML: writes the file it read', async () => {
      (loadConfig as Mock).mockResolvedValue({ ...withConfigFile, config: structuredClone(validConfig), configPath: `/project/${PRODUCT.folder}/config.yaml` });
      (ProjectConfigSchema.safeParse as Mock).mockReturnValue({ success: true, data: validConfig });
      const { runSet } = createFakeProgram();
      await runSet('output.directory', 'out');
      expect(saveConfig).toHaveBeenCalledWith(validConfig, `/project/${PRODUCT.folder}/config.yaml`);
    });

    it('writes <folder>/config.json when there is no config yet', async () => {
      (loadConfig as Mock).mockResolvedValue({ ...withoutConfigFile, config: structuredClone(validConfig) });
      (ProjectConfigSchema.safeParse as Mock).mockReturnValue({ success: true, data: validConfig });
      const { runSet } = createFakeProgram();
      await runSet('project.name', 'web');
      expect(saveConfig).toHaveBeenCalledWith(validConfig, `/project/${PRODUCT.folder}/config.json`);
    });

    it('refuses a value analyze could not read, and saves nothing', async () => {
      (ProjectConfigSchema.safeParse as Mock).mockReturnValue({ success: false, error: { issues: [{ path: ['output', 'format'], message: 'Invalid enum value' }] } });
      const { runSet } = createFakeProgram();
      await runSet('output.format', 'pdf');
      expect(termError).toHaveBeenCalledWith(expect.stringContaining('Not set: output.format: Invalid enum value'));
      expect(saveConfig).not.toHaveBeenCalled();
    });

    it('shows error for unknown key', async () => {
      const { runSet } = createFakeProgram();
      await runSet('unknown.setting', 'value');

      expect(termError).toHaveBeenCalledWith(
        expect.stringContaining('Unknown config key'),
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
      expect(saveConfig).not.toHaveBeenCalled();
    });

  });

  // ── config reset ───────────────────────────────────────────────────────

  describe('config reset', () => {
    it('creates default config and writes to file', async () => {
      const defaultCfg = { ...validConfig, project: { name: 'my-project' } };
      (getDefaultConfig as Mock).mockReturnValue(defaultCfg);

      const { runReset } = createFakeProgram();
      await runReset();

      expect(getDefaultConfig).toHaveBeenCalledWith('test-project'); // the project keeps its name
      expect(saveConfig).toHaveBeenCalledWith(defaultCfg, `/project/${PRODUCT.folder}/config.json`);
      expect(success).toHaveBeenCalledWith(
        expect.stringContaining('reset to defaults'),
      );
    });

    it('shows the output path', async () => {
      const defaultCfg = { ...validConfig };
      (getDefaultConfig as Mock).mockReturnValue(defaultCfg);

      const { runReset } = createFakeProgram();
      await runReset();

      expect(info).toHaveBeenCalledWith(
        expect.stringContaining(`${PRODUCT.folder}/config.json`),
      );
    });
  });
});
