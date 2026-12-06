# @recurrsive/graph

The Recurrsive knowledge graph: entities and relationships in SQLite, written by the engine as one snapshot per source (upserts and prunes in a transaction), read with recursive-SQL query builders that are tested against a real graph. SQLite is the only backend.

## Installation

```bash
pnpm add @recurrsive/graph
```

## Usage

```typescript
import { createGraphClient } from '@recurrsive/graph';

// SQLite (local, zero-config)
const client = await createGraphClient({
  provider: 'sqlite',
  sqlitePath: '.recurrsive/graph.db',
  autoMigrate: true,
});

// Add entities and relationships
await client.upsertEntity({ id: 'fn-1', type: 'function', name: 'processData', ... });
await client.upsertRelationship({ source: 'fn-1', target: 'fn-2', type: 'calls', ... });

// Query
const neighbors = await client.getNeighbors('fn-1', { depth: 2 });
const stats = await client.getStats();
```

## API

### Client Factory

| Export | Description |
|--------|-------------|
| `createGraphClient(config)` | Create a read-write SQLite graph client |
| `createReadOnlyGraphClient(config)` | Create a read-only client |

### Query Builders

| Function | Description |
|----------|-------------|
| `findDependencyTree()` | Recursive dependency traversal |
| `findCircularDeps()` | Cycle detection in the graph |
| `findEntitiesByPattern()` | Name/pattern matching |
| `findModelUsage()` | Model usage across the graph (`uses_model` edges) |
| `findDeadCode()`, `findCallChain()` | Need `calls` edges, which the engine does not extract: on its graphs they return nothing |
| `findAIWorkflow()`, `findAllPromptsForAgent()` | Need agent, tool and prompt entities, which the engine does not create: on its graphs they return nothing |

### Providers

| Export | Description |
|--------|-------------|
| `SqliteGraphClient` | SQLite provider |
| `createSqliteClient(config)` | SQLite client factory |

### Migrations

| Export | Description |
|--------|-------------|
| `migrate(client)` | Run pending migrations |
| `getMigrationStatements()` | Get SQL migration statements |
| `MIGRATION_NAME` | Current migration version identifier |

## Development

```bash
# Run tests
pnpm test --filter @recurrsive/graph

# Build
pnpm build --filter @recurrsive/graph

# Lint
pnpm lint --filter @recurrsive/graph
```

## License

[Apache-2.0](../../LICENSE)
