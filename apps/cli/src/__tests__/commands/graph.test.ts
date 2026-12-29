/**
 * Unit tests for the `graph` command.
 *
 * Tests cover:
 * - `graph --stats` shows entity/relationship counts
 * - `graph --type <type>` lists entities by type
 * - `graph --search <pattern>` finds entities by name
 * - `graph --neighbors <id>` is tested on a real graph (graph-neighbors.test.ts)
 * - Error handling when graph is not initialized
 */

import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

// ---------------------------------------------------------------------------
// Mock external dependencies
// ---------------------------------------------------------------------------

// vi.hoisted runs before vi.mock hoisting, so these are available in factories
const {
  mockGetStats,
  mockMap,
  mockGetEntities,
  mockListEntities,
  mockSearchEntities,
  mockGetEntity,
  mockDispose,
} = vi.hoisted(() => ({
  mockGetStats: vi.fn(),
  mockMap: vi.fn(),
  mockGetEntities: vi.fn(),
  mockListEntities: vi.fn(),
  mockSearchEntities: vi.fn(),
  mockGetEntity: vi.fn(),
  mockDispose: vi.fn(),
}));

vi.mock('../../config/loader.js', () => ({
  loadConfig: vi.fn(),
}));

// the graph client is replaced; what the package computes without one (the export's formats) is the real thing
vi.mock('#graph', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createGraphClient: vi.fn().mockResolvedValue({
    getStats: mockGetStats,
    map: mockMap,
    getEntities: mockGetEntities,
    listEntities: mockListEntities,
    searchEntities: mockSearchEntities,
    getEntity: mockGetEntity,
    dispose: mockDispose,
  }),
}));

// The graph is opened through the shared helper; route it to the mocked client
// (the real helper first checks that the SQLite file exists).
vi.mock('../../local/analysis-output.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../local/analysis-output.js')>();
  const graph = await import('#graph');
  return {
    ...actual,
    openProjectGraph: vi.fn(() => graph.createGraphClient({ provider: 'sqlite', sqlitePath: `/project/${PRODUCT.folder}/graph.db` })),
  };
});

vi.mock('../../output/terminal.js', () => ({
  header: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  bold: vi.fn((t: string) => t),
  cyan: vi.fn((t: string) => t),
  dim: vi.fn((t: string) => t),
  table: vi.fn((_headers: string[], _rows: string[][]) => '<table>'),
  progressBar: vi.fn((_val: number, _max: number, _w: number) => '[████████]'),
}));

import { loadConfig } from '../../config/loader.js';
import { createGraphClient } from '#graph';
import { registerGraphCommand } from '../../commands/graph.js';
import {
  header,
  error as termError,
  info,
  table,
} from '../../output/terminal.js';
import { PRODUCT } from '#core';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Default loadConfig mock return value. */
const defaultConfigResult = {
  config: {
    output: { directory: PRODUCT.folder },
    graph: { provider: 'sqlite' as const },
  },
  configPath: `/project/${PRODUCT.folder}/config.json`,
  projectRoot: '/project',
};

/** Sample graph stats. */
const sampleStats = {
  totalEntities: 42,
  totalRelationships: 128,
  entityCountsByType: {
    file: 20,
    function: 15,
    class: 7,
  },
  relationshipCountsByType: {
    IMPORTS: 50,
    CONTAINS: 40,
    CALLS: 38,
  },
};

/** Sample entity list. */
const sampleEntities = [
  {
    id: 'aaaa-bbbb-cccc-dddd',
    name: 'UserService',
    type: 'class',
    qualified_name: 'src/services/UserService.ts::UserService',
    source: 'src/services/UserService.ts',
  },
  {
    id: 'eeee-ffff-0000-1111',
    name: 'AuthController',
    type: 'class',
    qualified_name: 'src/controllers/AuthController.ts::AuthController',
    source: 'src/controllers/AuthController.ts',
  },
];

/**
 * Create a fake Commander program that captures the action handler
 * for the `graph` command.
 */
function createFakeProgram() {
  let actionHandler: ((opts: Record<string, unknown>) => Promise<void>) | null = null;

  const commandChain = {
    description: vi.fn().mockReturnThis(),
    option: vi.fn().mockReturnThis(),
    action: vi.fn((fn: typeof actionHandler) => {
      actionHandler = fn;
      return commandChain;
    }),
  };

  const program = {
    command: vi.fn().mockReturnValue(commandChain),
  };

  registerGraphCommand(program as any);

  return {
    program,
    commandChain,
    runAction: (opts: {
      stats?: boolean;
      type?: string;
      search?: string;
      neighbors?: string;
      depth?: number;
    } = {}) => {
      if (!actionHandler) throw new Error('action not registered');
      return actionHandler(opts);
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('registerGraphCommand', () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    (loadConfig as Mock).mockResolvedValue(defaultConfigResult);
    mockGetStats.mockResolvedValue(sampleStats);
    mockGetEntities.mockResolvedValue(sampleEntities);
    mockListEntities.mockResolvedValue({ data: sampleEntities.map((e, i) => ({ ...e, dependents: i === 0 ? 1307 : 0 })), total: sampleEntities.length });
    mockGetEntity.mockResolvedValue(null);
    mockDispose.mockResolvedValue(undefined);
    consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  // ── Command Registration ───────────────────────────────────────────────

  describe('command registration', () => {
    it('registers the "graph" command', () => {
      const { program } = createFakeProgram();
      expect(program.command).toHaveBeenCalledWith('graph');
    });

    it('has --stats, --type, --search, and --neighbors options', () => {
      const { commandChain } = createFakeProgram();
      expect(commandChain.option).toHaveBeenCalledWith(
        '--stats',
        'Show entity/relationship counts by type',
      );
      expect(commandChain.option).toHaveBeenCalledWith(
        '--type <entityType>',
        'List entities of a specific type',
      );
      expect(commandChain.option).toHaveBeenCalledWith(
        '--search <pattern>',
        'Find entities whose name, path or description contains the pattern',
      );
    });
  });

  // ── graph --stats ──────────────────────────────────────────────────────

  describe('graph --stats', () => {
    it('shows entity and relationship counts', async () => {
      const { runAction } = createFakeProgram();
      await runAction({ stats: true });

      expect(header).toHaveBeenCalledWith('Knowledge Graph Statistics');
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('42'),
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('128'),
      );
    });

    it('displays entity counts by type as a table', async () => {
      const { runAction } = createFakeProgram();
      await runAction({ stats: true });

      expect(table).toHaveBeenCalledWith(
        ['Type', 'Count', 'Distribution'],
        expect.any(Array),
      );
    });

    it('displays relationship counts by type as a table', async () => {
      const { runAction } = createFakeProgram();
      await runAction({ stats: true });

      expect(table).toHaveBeenCalledWith(
        ['Type', 'Count'],
        expect.any(Array),
      );
    });

    it('shows the parts of the project when asked for nothing else, with the circles and the imports that close them', async () => {
      const part = (path: string, files: number) => ({ path, files, lines: 1, languages: ['TypeScript'], folders: 0, layer: 0 });
      mockMap.mockResolvedValue({
        within: null, unread: 3, circles: [['api', 'jobs']], parts: [part('api', 12), part('jobs', 1)],
        uses: [{ from: 'api', to: 'jobs', files: 2, by: [] }, { from: 'jobs', to: 'api', files: 1, against: true, by: [{ file: 'jobs/run.ts', imports: 'api/send.ts' }] }],
      });
      const { runAction } = createFakeProgram();
      await runAction({});

      expect(mockMap).toHaveBeenCalledWith(null);
      expect(mockGetStats).not.toHaveBeenCalled();
      const said = vi.mocked(console.log).mock.calls.map((c) => String(c[0])).join('\n');
      expect(said).toContain('imports jobs (2)');
      expect(said).toContain('api, jobs import each other round in a circle');
      expect(said).toContain('jobs imports api, against the order: jobs/run.ts imports api/send.ts');
      expect(said).toContain('3 source files in languages whose imports are not read');
    });

    it('--map <folder> shows the parts of a folder, and fails where there is none', async () => {
      mockMap.mockResolvedValue({ within: 'apps/api', unread: 0, circles: [], parts: [], uses: [] });
      const { runAction } = createFakeProgram();
      await runAction({ map: './apps/api/' });

      expect(mockMap).toHaveBeenCalledWith('apps/api');
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
    });

    it('handles empty entity/relationship types', async () => {
      mockGetStats.mockResolvedValue({
        totalEntities: 0,
        totalRelationships: 0,
        entityCountsByType: {},
        relationshipCountsByType: {},
      });

      const { runAction } = createFakeProgram();
      await runAction({ stats: true });

      expect(header).toHaveBeenCalledWith('Knowledge Graph Statistics');
      // Should still show totals even if zero
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('0'),
      );
    });
  });

  // ── graph --type ───────────────────────────────────────────────────────

  describe('graph --type', () => {
    it('lists entities by type', async () => {
      const { runAction } = createFakeProgram();
      await runAction({ type: 'class' });

      expect(header).toHaveBeenCalledWith('Entities: class');
      // the listing a person reads: what the most depends on first, with how many depend on each
      expect(mockListEntities).toHaveBeenCalledWith({ type: 'class', limit: 50 });
      expect(table).toHaveBeenCalledWith(
        ['Name', 'Qualified Name', 'Depend on it', 'ID'],
        expect.any(Array),
      );
      const rows = (table as Mock).mock.calls.at(-1)![1] as string[][];
      expect(rows.map((r) => r[2])).toEqual(['1,307', '']);
    });

    it('shows info when no entities of given type', async () => {
      mockListEntities.mockResolvedValue({ data: [], total: 0 });

      const { runAction } = createFakeProgram();
      await runAction({ type: 'endpoint' });

      expect(info).toHaveBeenCalledWith(
        expect.stringContaining('No entities of type "endpoint"'),
      );
    });
  });

  // ── graph --search ─────────────────────────────────────────────────────

  describe('graph --search', () => {
    it('asks the graph\'s own search, one more than it shows', async () => {
      mockSearchEntities.mockResolvedValue([sampleEntities[0]]);
      const { runAction } = createFakeProgram();
      await runAction({ search: 'user' });

      expect(mockSearchEntities).toHaveBeenCalledWith('user', { limit: 51 });
      expect(table).toHaveBeenCalledWith(
        ['Name', 'Type', 'Qualified Name', 'ID'],
        [['UserService', 'class', 'src/services/UserService.ts::UserService', 'aaaa-bbb']],
      );
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('Found 1 match:'));
    });

    it('shows info when no matches found', async () => {
      mockSearchEntities.mockResolvedValue([]);

      const { runAction } = createFakeProgram();
      await runAction({ search: 'nonexistent' });

      expect(info).toHaveBeenCalledWith(
        expect.stringContaining('No entities matching "nonexistent"'),
      );
    });

    it('shows the closest 50 and says there are more', async () => {
      mockSearchEntities.mockResolvedValue(Array.from({ length: 51 }, (_, i) => ({ ...sampleEntities[0]!, id: `id-${i}-0000`, name: `Service${i}` })));
      const { runAction } = createFakeProgram();
      await runAction({ search: 'Service' });

      const rows = (table as Mock).mock.calls.at(-1)![1] as string[][];
      expect(rows).toHaveLength(50);
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('The closest 50 of more matches'));
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining(`${PRODUCT.command} search "Service" --limit <n>`));
    });
  });

  // ── Error Handling ─────────────────────────────────────────────────────

  describe('error handling', () => {
    it('handles graph initialization errors', async () => {
      (createGraphClient as Mock).mockRejectedValue(
        new Error('SQLITE_CANTOPEN: unable to open database file'),
      );

      const { runAction } = createFakeProgram();
      await runAction({ stats: true });

      expect(termError).toHaveBeenCalledWith(
        expect.stringContaining('Graph error'),
      );
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
    });

    it('tells the user to run analyze when no graph database exists', async () => {
      const { openProjectGraph } = await import('../../local/analysis-output.js');
      (openProjectGraph as Mock).mockResolvedValueOnce(null);

      const { runAction } = createFakeProgram();
      await runAction({ stats: true });

      expect(termError).toHaveBeenCalledWith(expect.stringContaining(`${PRODUCT.command} analyze`));
      expect(process.exitCode).toBe(1);
      process.exitCode = 0;
    });

    it('disposes graph client even after errors', async () => {
      mockGetStats.mockRejectedValue(new Error('query failed'));

      // Reset createGraphClient to succeed (so client is created)
      (createGraphClient as Mock).mockResolvedValue({
        getStats: mockGetStats,
        getEntities: mockGetEntities,
        listEntities: mockListEntities,
        searchEntities: mockSearchEntities,
        getEntity: mockGetEntity,
            dispose: mockDispose,
      });

      const { runAction } = createFakeProgram();
      await runAction({ stats: true });

      expect(mockDispose).toHaveBeenCalled();
    });
  });
});
