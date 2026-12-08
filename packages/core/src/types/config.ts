import { z } from 'zod';

/**
 * A project's Recurrsive configuration: what `recurrsive analyze` reads, and
 * nothing else. Kept at `.recurrsive/config.json` (written by `recurrsive
 * init`), `.recurrsive/config.yaml` / `.yml`, or `recurrsive.config.json` at
 * the project root. The knowledge graph is `graph.db` in the output
 * directory. Keys this schema does not name are dropped when it is read.
 */
export const RecurrsiveConfigSchema = z.object({
  /** Config schema version. */
  version: z.string().default('1'),

  /** The project, as reports and the knowledge graph name it. */
  project: z.object({
    /** Project display name. */
    name: z.string(),
  }),

  /** Which analyzers run (`--analyzers` on the command line overrides both lists). */
  analyzers: z
    .object({
      /** Analyzer IDs or globs to run (`['*']` = all). */
      enabled: z.array(z.string()).default(['*']),
      /** Analyzer IDs or globs to skip. */
      disabled: z.array(z.string()).default([]),
    })
    .prefault({}),

  /** What `analyze` writes, and where. */
  output: z
    .object({
      /** Format of the report analyze writes (`--format` overrides): the one report, as `recurrsive report` prints it. */
      format: z.enum(['markdown', 'html', 'json', 'sarif']).default('markdown'),
      /** Output directory, relative to the project root: results, reports and graph.db. */
      directory: z.string().default('.recurrsive'),
    })
    .prefault({}),
});

/** Inferred TypeScript type for {@link RecurrsiveConfigSchema}. */
export type RecurrsiveConfig = z.infer<typeof RecurrsiveConfigSchema>;
