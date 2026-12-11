# @recurrsive/core

Foundation type system, schemas, and utilities for the Recurrsive platform. All other packages depend on `@recurrsive/core` for shared types and interfaces.

## Using it

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

## API

### Types

| Export | Description |
|--------|-------------|
| `Entity` | Knowledge graph entity (43 types are defined; the engine creates repository, file, module, function, class, endpoint, model, dependency, pipeline and infrastructure_resource) |
| `Relationship` | Graph edge (43 types are defined; the engine creates contains, imports, depends_on and uses_model) |
| `Finding` | Analysis result from an analyzer |
| `Opportunity` | Improvement suggestion with impact, effort, and validation plan |
| `Analyzer` | Interface the rule analyzers implement |
| `ProjectFacts` | The typed facts the engine extracts and every rule reads |
| `EvolutionSnapshot` | Point-in-time system health snapshot |
| `MaturityScore` | The score of one dimension of the health index, with what it was computed from |
| `RecurrsiveConfig` | Full platform configuration schema |

### Schemas (Zod)

| Export | Description |
|--------|-------------|
| `EntityTypeSchema` | Entity type literals (43 types) |
| `EntitySchema` | Complete entity validation |
| `RelationTypeSchema` | Relationship type literals (43 types) |
| `RelationshipSchema` | Complete relationship validation |
| `OpportunitySchema` | Full opportunity with impact/effort/risk |
| `FindingSchema` | Analysis finding validation |
| `SeveritySchema` | Severity levels (critical, high, medium, low, info) |
| `AnalyzerMetadataSchema` | Analyzer configuration metadata |
| `GateRulesSchema` | A project's gate rules: the severities at which an open opportunity fails the gate or warns |
| `RecurrsiveConfigSchema` | Full platform configuration |

### Utilities

| Export | Description |
|--------|-------------|
| `createLogger()` | Structured JSON logger with level filtering |
| `generateId()` | UUID v4 generator |
| `stableId(...parts)` | The same UUID v5 for the same parts, on every run |
| `nowISO()` | Current time as ISO-8601 string |
| `formatDuration(ms)` | Human-readable duration (e.g., "2m 30s") |
| `batchProcess(items, fn)` | Process items in configurable batches |

### Error Classes

| Export | Description |
|--------|-------------|
| `RecurrsiveError` | Base error with `code` and `cause` chaining |
| `GraphError` | Knowledge graph operations |
| `ReasoningError` | Reasoning engine failures |
| `ConfigError` | Configuration parsing errors |

### Constants

| Export | Description |
|--------|-------------|
| `VERSION` | The version of the workspace, the same in every package |
| `CONFIG_VERSION` | Configuration schema version |
| `DEFAULT_GRAPH_PROVIDER` | Default graph backend |
| `DEFAULT_LLM_PROVIDER` | Default LLM provider |
| `DEFAULT_LLM_MODEL` | Default LLM model |
| `SEVERITY_WEIGHTS` | Numeric weights per severity level |
| `CONFIG_FILE_NAMES` | Supported config file names |

## Development

```bash
# Run tests
pnpm test --filter @recurrsive/core

# Build
pnpm build --filter @recurrsive/core

# Lint
pnpm lint --filter @recurrsive/core
```

## License

[Apache-2.0](../../LICENSE)
