# @recurrsive/graph

The Recurrsive knowledge graph: entities and relationships in SQLite, written by the engine as one snapshot per source (upserts and prunes in a transaction), walked one distance at a time, so an answer never depends on how many ways lead from one entity to another. SQLite is the only backend.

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
const kinds = await graph.connections(found[0].id, { limit: 20 });                       // "Imported by", 1307, the first 20
const users = await graph.reach(found[0].id, { direction: 'in', types: ['imports'] });   // everything that imports it, directly or not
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
| `named(word)` | The entity a word names: its id or its first characters, its path or qualified name, or its name when only one has it; several are given as candidates, never one of them picked |
| `listEntities(options)`, `listRelationships(options)` | A page (`type`, `limit`, `offset`) in a stable order, and how many there are in all: two queries, however large the graph |
| `searchEntities(query, options)` | Entities whose name, qualified name or description contains a term of the query, wherever in it and whatever its case; ranked the same way on every run (a name or a path that is the query, a path that ends with it, more terms in the name, a name that begins with it, the shorter name) |
| `connections(id, options)` | An entity's own relationships a kind at a time (one type, one way), in words ("Imported by"): how many there are, and a page of them with the entity at the other end |
| `reach(id, options)` | The entities within reach along some types of relationship, one way or both, each once at its shortest distance, with the one it was reached from: what depends on an entity, what it depends on, and by which chain |
| `getNeighbors(id, depth, options)` | The entities within some hops along every relationship, and the relationships between them |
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
