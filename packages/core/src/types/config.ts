import { z } from 'zod';
import { GateRulesSchema } from './gate.js';
import { PRODUCT } from '../product.js';

/**
 * A project's the product configuration: what `analyze` reads, and
 * nothing else. Kept at `<folder>/config.json` (written by `<product>
 * init`), `<folder>/config.yaml` / `.yml`, or `<product>.config.json` at
 * the project root. The knowledge graph is `graph.db` in the output
 * directory. Every part has a default: a file states only what it changes
 * (its gate rules alone, say). Keys this schema does not name at the top
 * are dropped when it is read; inside `gate` they are errors.
 */
export const ProjectConfigSchema = z.object({
  /** Config schema version. */
  version: z.string().default('1'),

  /** The project, as reports and the knowledge graph name it; left out, it is named after its package or its directory. */
  project: z
    .object({
      /** Project display name. */
      name: z.string(),
    })
    .optional(),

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
      /** Format of the report analyze writes (`--format` overrides): the one report, as `report` prints it. */
      format: z.enum(['markdown', 'html', 'json', 'sarif']).default('markdown'),
      /** Output directory, relative to the project root: results, reports and graph.db. */
      directory: z.string().default(PRODUCT.folder),
      /**
       * Whether an analysis keeps the lines of code its results point at,
       * credentials redacted, so that whoever reads a result sees the code:
       * in the output directory here, with the project's analysis on a
       * server. `false` keeps none anywhere.
       */
      code: z.boolean().default(true),
    })
    .prefault({}),

  /** The gate's rules for this project (see {@link GateRulesSchema}); the defaults when left out. */
  gate: GateRulesSchema.optional(),

  /**
   * Known vulnerabilities of what the project installs. `lookup: true` asks
   * an advisory database (osv.dev) about every package version the lockfiles
   * install, in every analysis; `--vulnerabilities` asks for one run. Off
   * unless stated: it sends those names and versions to that database. A key
   * it does not name is an error, never dropped: a misspelled one would
   * otherwise ask nothing.
   */
  vulnerabilities: z.strictObject({ lookup: z.boolean().default(false) }).optional(),
});

/** Inferred TypeScript type for {@link ProjectConfigSchema}. */
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
