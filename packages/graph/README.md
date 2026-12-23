# @recurrsive/graph

The Recurrsive knowledge graph: entities and relationships in SQLite, written by the engine as one snapshot per source (upserts and prunes in a transaction), read with recursive-SQL query builders that are tested against a real graph. SQLite is the only backend.

## Using it

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

## Usage

```typescript
import { createGraphClient, exportGraphSnapshot } from '@recurrsive/graph';

// A file, or ':memory:'. Opening it applies the migrations it has not recorded.
const graph = await createGraphClient({ provider: 'sqlite', sqlitePath: '.recurrsive/graph.db' });

// Write: one transaction, all or nothing
await graph.upsertMany(entities, relationships);

// Read
const functions = await graph.getEntities('function');             // every entity of a type (all types when omitted)
const page = await graph.listRelationships({ type: 'imports', limit: 50, offset: 0 });   // { data, total }
const found = await graph.searchEntities('analysis', { limit: 20 });                     // finds runAnalysis; the closest first
const around = await graph.getNeighbors(found[0].id, 2, { limit: 500 });                 // within 2 hops
const snapshot = await exportGraphSnapshot(graph, 'my-project');                         // the whole graph as one document

await graph.dispose();
```

## API

### Client

| Export | Description |
|--------|-------------|
| `createGraphClient(config)` | Open a SQLite graph (a file or `:memory:`) and bring its schema up to date |

### What a client does

| Method | Description |
|--------|-------------|
| `getEntity(id)`, `getEntities(type?)` | One entity; every entity of a type, or of the graph |
| `listEntities(options)`, `listRelationships(options)` | A page (`type`, `limit`, `offset`) in a stable order, and how many there are in all: two queries, however large the graph |
| `searchEntities(query, options)` | Entities whose name, qualified name or description contains a term of the query, wherever in it and whatever its case; ranked the same way on every run (a name that is the query, more terms in the name, a name that begins with it, the shorter name) |
| `getRelationships(id, direction)`, `getNeighbors(id, depth, options)` | An entity's relationships; the entities within some hops, each once, nearest first |
| `upsertMany(entities, relationships)` | Upsert in one transaction: all are written, or none |
| `syncSnapshot(source, entities, relationships)` | Make the graph hold exactly this for a source: upsert, then remove what is no longer there, in one transaction. How an analysis is stored |
| `getStats()` | Counts of entities and relationships, by type |

### The graph as a file

One definition for every surface that offers the download (the server's route, the CLI's `graph --export`). Nothing reads such a file back into a graph: an analysis is a graph's one source.

| Export | Description |
|--------|-------------|
| `exportGraphSnapshot(graph, project)` | The whole graph as one document, with counts of what it holds |
| `renderGraphExport(snapshot, format)` | That document as the text of a format: `json` (everything the graph holds) or `graphml` (a node for each entity with its name, type, qualified name and file, an edge for each relationship with its type) |
| `GRAPH_EXPORT_FORMATS`, `GRAPH_EXPORT_FILE_TYPES`, `graphExportFormatOf(name)` | The formats, how each is served and saved, and the format a name asks for (null when it is not one) |

### Query Builders

| Function | Description |
|----------|-------------|
| `findDependencyTree()` | Recursive dependency traversal (`depends_on`, `imports`, `references`), cycle-safe; MCP's `trace_dependencies` uses it |

### Providers

| Export | Description |
|--------|-------------|
| `SqliteGraphClient` | SQLite provider |
| `createSqliteClient(config)` | SQLite client factory |

### Migrations

| Export | Description |
|--------|-------------|
| `migrate(db)` | Apply the migrations the database has not recorded: each once, in order, in a transaction of its own |
| `MIGRATIONS` | Every migration, in order. Append-only: a released one is not edited |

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
